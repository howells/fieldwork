import { kernel } from "../../src/adapters/kernel.js";
import { fieldwork } from "../../src/index.js";
import { fakeFetch } from "../helpers.js";

const created = { body: { cdp_ws_url: "wss://cdp.test", session_id: "s1" } };

// Kernel answers 204; the fake cannot build a 204 with a body, so an empty 200 stands in.
const deleted = { text: "" };
const billed = { body: { usage: { uptime_ms: 4200 }, usage_status: "ready" } };

/** Kernel's reply to a script: its value, or its error. */
interface Executed {
  success: boolean;
  result?: object;
  error?: string;
}

/** Kernel's replies to one session that runs a script. */
const session = (execute: Executed) => [
  created,
  { body: execute },
  deleted,
  billed,
];

/** A Fieldwork over Kernel whose read renders `html` at `url` with `status`. */
export const kernelReading = (url: string, html: string, status = 200) => {
  const { calls, fetch } = fakeFetch(
    ...session({ result: { html, status, title: "", url }, success: true })
  );

  const web = fieldwork({
    adapter: kernel({ apiKey: "kernel-key", fetch, retries: 0 }),
  });

  return { calls, web };
};

/** What the render script returns, as a fake Kernel `act` result. */
export interface Rendered {
  url: string;
  status?: number;
  candidates: unknown[];
  measured?: { url: string; width: number; height: number }[];
  failed?: string[];
  blocked?: string | null;
}

/** The render script's value, or its error. */
type Render = Rendered | { error: string };

/**
 * A Fieldwork over Kernel that answers, in order: the read of `read.html`
 * when given, then each render script with the next of `rendered` (its
 * value, or the script's `error`). `failed` is empty unless given: the
 * corpus renders were saved before the script reported the images it could
 * not load.
 */
export const kernelRendering = (options: {
  read?: { url: string; html: string; status?: number };
  rendered: Render | Render[];
}) => {
  const { read, rendered } = options;

  const { calls, fetch } = fakeFetch(
    ...(read === undefined
      ? []
      : session({
          result: {
            html: read.html,
            status: read.status ?? 200,
            title: "",
            url: read.url,
          },
          success: true,
        })),
    ...[rendered]
      .flat()
      .flatMap((render) =>
        session(
          "error" in render
            ? { error: render.error, success: false }
            : { result: { failed: [], ...render }, success: true }
        )
      )
  );

  const web = fieldwork({
    adapter: kernel({ apiKey: "kernel-key", fetch, retries: 0 }),
  });

  return { calls, web };
};

/** The page the render tests render. */
export const URL_APP = "https://app.test/gallery";

/** A candidate as the render script returns it: an img in the content, laid out. */
export const shown = (
  url: string,
  element: number,
  layout: { width: number; height: number; lcp?: boolean },
  declared: { width?: number; height?: number } = {}
) => ({
  context: {
    alt: "",
    chrome: false,
    figure: false,
    layout: { lcp: false, top: 0, ...layout },
  },
  element,
  source: "img",
  url,
  ...declared,
});
