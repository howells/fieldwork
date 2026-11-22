// What stands in for a page that kept the browser out: a bot check, a
// captcha, an access-denied page or a consent wall. It runs on the read's
// document on the server and, serialised with `toString()`, in the render
// script, so it is one self-contained function, like `resolveOriginal`.

import type { CollectDocument } from "./collect.js";

/**
 * What the page is instead of the page, such as "a Cloudflare challenge", or
 * undefined when nothing marks it. The markers are conservative, and
 * `bestImages` asks only when a page has no images, so a page with content
 * never counts as blocked.
 *
 * Self-contained so it can be serialised into a page script.
 */
export const blockedBy = (
  document: CollectDocument,
  url: string
): string | undefined => {
  const title = (document.querySelector("title")?.textContent ?? "").trim();
  const heading = (document.querySelector("h1")?.textContent ?? "").trim();
  const has = (selectors: string) =>
    document.querySelectorAll(selectors).length > 0;
  if (
    /^just a moment/iu.test(title) ||
    /^attention required!? \| cloudflare/iu.test(title) ||
    has(
      '#challenge-form, #challenge-stage, #cf-challenge-running, .cf-browser-verification, script[src*="challenges.cloudflare.com"]'
    )
  ) {
    return "a Cloudflare challenge";
  }
  // PerimeterX's and DataDome's captchas appear only on their block pages;
  // reCAPTCHA and hCaptcha also guard ordinary forms, so they count only
  // under a title that asks for a check.
  if (
    has('#px-captcha, iframe[src*="captcha-delivery.com"]') ||
    (/captcha|robot|human|verif|security check/iu.test(title) &&
      has(
        '.g-recaptcha, .h-captcha, iframe[src*="recaptcha"], iframe[src*="hcaptcha"]'
      ))
  ) {
    return "a captcha";
  }
  if (/^access denied/iu.test(title) || /^access denied/iu.test(heading)) {
    return "an Access Denied page";
  }
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    // An unparseable URL names no consent host.
  }
  if (
    /^(?:consent|guce)\./iu.test(host) ||
    has(".sp_veil, .fc-dialog-overlay, #consent-wall")
  ) {
    return "a consent wall";
  }
  return undefined;
};
