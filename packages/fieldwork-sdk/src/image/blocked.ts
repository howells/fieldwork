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
  const text = (selector: string) =>
    (document.querySelector(selector)?.textContent ?? "").trim();

  const title = text("title");
  const heading = text("h1");

  const has = (selectors: string) =>
    document.querySelectorAll(selectors).length > 0;

  let host = "";

  try {
    host = new URL(url).hostname;
  } catch {
    // An unparseable URL names no consent host.
  }

  const checks: [boolean, string][] = [
    [
      /^just a moment|^attention required!? \| cloudflare/iu.test(title) ||
        has(
          '#challenge-form, #challenge-stage, #cf-challenge-running, .cf-browser-verification, script[src*="challenges.cloudflare.com"]'
        ),
      "a Cloudflare challenge",
    ],
    // PerimeterX's and DataDome's captchas appear only on their block pages;
    // reCAPTCHA and hCaptcha also guard ordinary forms, so they count only
    // under a title that asks for a check.
    [
      has('#px-captcha, iframe[src*="captcha-delivery.com"]') ||
        (/captcha|robot|human|verif|security check/iu.test(title) &&
          has(
            '.g-recaptcha, .h-captcha, iframe[src*="recaptcha"], iframe[src*="hcaptcha"]'
          )),
      "a captcha",
    ],
    [
      /^access denied/iu.test(title) || /^access denied/iu.test(heading),
      "an Access Denied page",
    ],
    [
      /^(?:consent|guce)\./iu.test(host) ||
        has(".sp_veil, .fc-dialog-overlay, #consent-wall"),
      "a consent wall",
    ],
  ];

  return checks.find(([matched]) => matched)?.[1];
};
