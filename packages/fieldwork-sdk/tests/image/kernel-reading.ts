import { kernel } from "../../src/adapters/kernel.js";
import { Fieldwork } from "../../src/index.js";
import { fakeFetch } from "../helpers.js";

const created = { body: { cdp_ws_url: "wss://cdp.test", session_id: "s1" } };
// Kernel answers 204; the fake cannot build a 204 with a body, so an empty 200 stands in.
const deleted = { text: "" };
const billed = { body: { usage: { uptime_ms: 4200 }, usage_status: "ready" } };

/** A Fieldwork over Kernel whose read renders `html` at `url` with `status`. */
export const kernelReading = (url: string, html: string, status = 200) => {
  const { calls, fetch } = fakeFetch(
    created,
    { body: { result: { html, status, title: "", url }, success: true } },
    deleted,
    billed
  );
  const web = new Fieldwork({
    adapter: kernel({ apiKey: "kernel-key", fetch, retries: 0 }),
  });
  return { calls, web };
};
