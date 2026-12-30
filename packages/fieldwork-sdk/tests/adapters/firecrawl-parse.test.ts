import { describe, expect, it } from "vitest";

import { firecrawl } from "../../src/adapters/firecrawl.js";
import { fieldwork } from "../../src/index.js";
import { fakeFetch, inSequence } from "../helpers.js";

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({
      adapter: firecrawl({ apiKey: "k", fetch, retries: 0 }),
    }),
  };
};

const parsed = () =>
  client({
    body: {
      data: {
        blocks: [],
        markdown: "care",
        metadata: { numPages: 1, scrapeId: "p1", totalPages: 12 },
        pages: [{ markdown: "care", pageNumber: 1 }],
        warning: "page 2 unreadable",
      },
      success: true,
    },
  });

describe("firecrawl parse", () => {
  const care = { data: new Uint8Array([37, 80, 68, 70]), name: "care.pdf" };

  it("uploads a document to parse as multipart", async () => {
    const { web, calls } = parsed();
    await web.parse(care, {
      blocks: true,
      maxPages: 1,
      mode: "fast",
      pageMarkers: true,
      pages: true,
    });
    const form = calls[0]?.body;

    expect(form).toBeInstanceOf(FormData);

    if (!(form instanceof FormData)) {
      return;
    }

    const file = form.get("file");

    expect(file).toMatchObject({ name: "care.pdf", type: "application/pdf" });
    await expect(
      new Response(form.get("options")).json()
    ).resolves.toStrictEqual({
      formats: ["markdown"],
      parsers: [
        {
          blocks: true,
          maxPages: 1,
          mode: "fast",
          pageMarkers: true,
          pages: true,
          type: "pdf",
        },
      ],
    });
  });

  it("returns the pages, the file's page count and what Firecrawl reported", async () => {
    const { web } = parsed();
    const document = await web.parse(care);

    expect(document.pages).toStrictEqual([{ markdown: "care", pageNumber: 1 }]);
    expect(document).toMatchObject({
      meta: { requestId: "p1", warnings: ["page 2 unreadable"] },
      pageCount: 12,
    });
  });

  it("returns blocks with boxes from Firecrawl's corners", async () => {
    const { web } = client({
      body: {
        data: {
          blocks: [
            {
              height: 1100,
              items: [
                {
                  bbox: [0.1, 0.2, 0.6, 0.25],
                  content: "Fire rating",
                  label: "title",
                  type: "title",
                },
                { bbox: [], content: "no box", type: "text" },
              ],
              pageNumber: 2,
              width: 850,
            },
            { items: [{ content: "no page" }] },
          ],
          markdown: "Fire rating",
        },
        success: true,
      },
    });

    const document = await web.parse(care, { blocks: true });

    expect(document.blocks).toStrictEqual([
      {
        box: { height: 0.25 - 0.2, left: 0.1, top: 0.2, width: 0.6 - 0.1 },
        page: 2,
        text: "Fire rating",
        type: "title",
      },
      { page: 2, text: "no box", type: "text" },
    ]);
  });

  it("sends each documented file type with its content type", async () => {
    const types = {
      csv: "text/csv",
      doc: "application/msword",
      docm: "application/vnd.ms-word.document.macroEnabled.12",
      docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      epub: "application/epub+zip",
      htm: "text/html",
      html: "text/html",
      odp: "application/vnd.oasis.opendocument.presentation",
      ods: "application/vnd.oasis.opendocument.spreadsheet",
      odt: "application/vnd.oasis.opendocument.text",
      pdf: "application/pdf",
      ppt: "application/vnd.ms-powerpoint",
      pptm: "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
      pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      rtf: "application/rtf",
      xhtml: "application/xhtml+xml",
      xls: "application/vnd.ms-excel",
      xlsb: "application/vnd.ms-excel.sheet.binary.macroEnabled.12",
      xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
      xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };

    const names = Object.keys(types);

    const { web, calls } = client(
      ...names.map(() => ({ body: { data: { markdown: "" }, success: true } }))
    );

    await inSequence(names, async (extension) => {
      await web.parse({
        data: new Blob(["x"]),
        name: `File.${extension.toUpperCase()}`,
      });
    });

    expect(
      calls.map((call) =>
        call.body instanceof FormData ? call.body.get("file") : undefined
      )
    ).toMatchObject(
      // A Blob stores its content type in lower case, which MIME types allow.
      Object.values(types).map((type) => ({ type: type.toLowerCase() }))
    );
  });

  it("sends the call's timeout as Firecrawl's own limit, up to 300 seconds", async () => {
    const { web, calls } = parsed();
    await web.parse(care, { timeout: 120_000 });
    const form = calls[0]?.body;

    if (!(form instanceof FormData)) {
      throw new TypeError("expected a multipart body");
    }

    await expect(
      new Response(form.get("options")).json()
    ).resolves.toMatchObject({ timeout: 120_000 });
    await expect(web.parse(care, { timeout: 300_001 })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    expect(calls).toHaveLength(1);
  });

  it("refuses files over 50 MB and unknown types before uploading", async () => {
    const { web, calls } = client();

    await expect(
      web.parse({
        data: new Uint8Array(50 * 1024 * 1024 + 1),
        name: "huge.pdf",
      })
    ).rejects.toMatchObject({
      code: "InvalidRequest",
      message: expect.stringContaining("50 MB"),
    });
    await expect(
      web.parse({ data: new Uint8Array(1), name: "photo.png" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });
});
