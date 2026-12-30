import { describe, expect, it, vi } from "vitest";

import { parseArguments } from "../src/arguments.ts";
import { createExecutor } from "../src/executor.ts";
import { createPlan } from "../src/plan.ts";
import type { PlanEntry, Provider } from "../src/types.ts";

const parseEntry = (provider: Provider): PlanEntry => {
  const [entry] = createPlan(
    parseArguments([
      "--suite",
      "parse",
      "--providers",
      provider,
      "--limit",
      "1",
    ])
  );

  if (entry === undefined) {
    throw new Error(`Missing parse entry for ${provider}`);
  }

  return entry;
};

const multipart = (init: Parameters<typeof fetch>[1]): FormData => {
  const body = init?.body;

  if (!(body instanceof FormData)) {
    throw new TypeError("Expected multipart PDF upload");
  }

  return body;
};

describe("parse executor requests using fake transports", () => {
  it("asks Firecrawl for blocks and pages on the original PDF", async () => {
    const transport = vi.fn<typeof fetch>(async () =>
      Response.json({
        data: { blocks: [], markdown: "Zurich HB", pages: [] },
        success: true,
      })
    );

    const execute = createExecutor(
      new Map([["firecrawl", "fake-key"]]),
      transport
    );

    await expect(execute(parseEntry("firecrawl"))).resolves.toMatchObject({
      polls: 0,
    });

    const form = multipart(transport.mock.calls[0]?.[1]);

    expect(form.get("file")).toMatchObject({
      name: "alpine-rail-timetable.pdf",
    });
    await expect(
      new Response(form.get("options")).json()
    ).resolves.toMatchObject({
      parsers: [{ blocks: true, pages: true, type: "pdf" }],
    });
    expect(transport).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("requests LlamaParse word, line and cell geometry without retrying a failed upload", async () => {
    const transport = vi.fn<typeof fetch>(async () => {
      throw new Error("Deliberate fake transport failure");
    });

    const execute = createExecutor(
      new Map([["llamaparse", "fake-key"]]),
      transport
    );

    await expect(execute(parseEntry("llamaparse"))).rejects.toMatchObject({
      name: "ExecutionFailureError",
      polls: 0,
    });

    const form = multipart(transport.mock.calls[0]?.[1]);

    await expect(
      new Response(form.get("configuration")).json()
    ).resolves.toMatchObject({
      output_options: { granular_bboxes: ["word", "line", "cell"] },
    });
    expect(transport).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("requests Reducto citations and counts the SDK's completed job poll", async () => {
    const transport = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(input instanceof Request ? input.url : input);

      if (url.pathname === "/upload") {
        return Response.json({ file_id: "reducto://fixture.pdf" });
      }

      if (url.pathname === "/parse_async") {
        return Response.json({ job_id: "offline-job" });
      }

      if (url.pathname === "/job/offline-job") {
        return Response.json({
          result: {
            job_id: "offline-job",
            result: {
              chunks: [{ blocks: [], content: "Zurich HB" }],
              type: "full",
            },
            usage: { num_pages: 1 },
          },
          status: "Completed",
        });
      }

      throw new Error(`Unexpected fake request ${url.pathname}`);
    });

    const execute = createExecutor(
      new Map([["reducto", "fake-key"]]),
      transport
    );

    await expect(execute(parseEntry("reducto"))).resolves.toMatchObject({
      polls: 1,
      result: { id: "offline-job", markdown: "Zurich HB" },
    });
    expect(transport.mock.calls[1]?.[1]?.body).toBe(
      JSON.stringify({
        input: "reducto://fixture.pdf",
        settings: { return_citations: true },
      })
    );
    expect(transport).toHaveBeenCalledTimes(3);
    expect(fetch).not.toHaveBeenCalled();
  });
});
