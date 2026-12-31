import { describe, expect, it } from "vitest";

import { SPECS } from "../../src/tool-specs/index.js";
import { EXCLUDED_BY_DEFAULT, toolsFor } from "../../src/tools.js";
import { fakeFetch } from "../helpers.js";
import {
  alternate,
  baseInput,
  companions,
  isRequired,
  offeredFields,
  providersServing,
  providersWith,
  requestsFor,
  sample,
  toolNamed,
  webFor,
} from "./support.js";

/**
 * The provider lists in tool-specs are claims about each adapter's options.
 * These tests hold every claim to the adapter: a declared (field, provider)
 * pair must change the provider request or the requested output format.
 * Undeclared pairs must be refused before any request is sent.
 */

// A tool with its own operation, such as find_images, takes options of that
// operation rather than of the provider's method; its own tests cover them.
const declared = SPECS.filter((spec) => spec.operation === undefined).flatMap(
  (spec) =>
    providersServing(spec).flatMap((provider) =>
      offeredFields(spec, provider).map((field) => ({
        field,
        provider,
        spec,
      }))
    )
);

// Kitesurf always returns rendered HTML. Its read format determines the tool's output.
const localFormat = ({ spec, field, provider }: (typeof declared)[number]) =>
  spec.name === "read_page" &&
  field.name === "format" &&
  provider === "kitesurf";

const undeclared = SPECS.flatMap((spec) =>
  providersServing(spec).flatMap((provider) => {
    const offered = new Set(
      offeredFields(spec, provider).map((field) => field.name)
    );

    return [...new Set(spec.fields.map((field) => field.name))].flatMap(
      (name) => (offered.has(name) ? [] : [{ name, provider, spec }])
    );
  })
);

const label = (spec: { name: string }, field: string, provider: string) =>
  `${spec.name} ${field} on ${provider}`;

describe("the provider lists in the tool specs", () => {
  it("name only providers that have the capability", () => {
    for (const spec of SPECS) {
      const have = providersWith(spec.capability);

      for (const field of spec.fields) {
        for (const provider of field.providers ?? []) {
          expect(have, label(spec, field.name, provider)).toContain(provider);
        }
      }
    }
  });

  it("never offer one provider two fields of the same name", () => {
    for (const spec of SPECS) {
      for (const provider of providersServing(spec)) {
        const names = offeredFields(spec, provider).map((field) => field.name);

        expect(new Set(names).size, `${spec.name} on ${provider}`).toBe(
          names.length
        );
      }
    }
  });

  it.each(
    SPECS.flatMap((spec) =>
      providersServing(spec).map((provider) => ({ provider, spec }))
    )
  )(
    "keeps maxCharacters out of $provider requests for $spec.name",
    async ({ spec, provider }) => {
      const input = {
        ...baseInput(spec, provider),
        ...companions(spec.name, "maxCharacters", provider),
      };

      const base = await requestsFor(provider, spec.name, input);

      expect(base.length).toBeGreaterThan(0);
      await expect(
        requestsFor(provider, spec.name, {
          ...input,
          maxCharacters: 1000,
        })
      ).resolves.toStrictEqual(base);

      const tool = toolsFor(webFor(provider, fakeFetch().fetch), {
        allow: [...EXCLUDED_BY_DEFAULT],
      }).find((candidate) => candidate.name === spec.name);

      expect(tool?.inputSchema.properties).toHaveProperty("maxCharacters");
      expect(tool?.outputSchema.properties).toHaveProperty("truncated");
    }
  );

  it.each(declared.filter(localFormat))(
    "present the same $provider page as Markdown or raw HTML",
    async ({ spec, provider }) => {
      const html = "<main><h1>Title</h1></main>";
      const body = { result: html, success: true };
      const { calls, fetch } = fakeFetch({ body }, { body });
      const tool = toolNamed(toolsFor(webFor(provider, fetch)), spec.name);
      const { url } = baseInput(spec, provider);

      await expect(tool.execute({ url, format: "raw" })).resolves.toStrictEqual(
        {
          rawHtml: html,
          url,
        }
      );
      await expect(tool.execute({ url })).resolves.toStrictEqual({
        markdown: "# Title",
        url,
      });
      expect(calls).toHaveLength(2);
      expect(calls[0]).toStrictEqual(calls[1]);
    }
  );

  it.each(declared.filter((pair) => !localFormat(pair)))(
    "send $field.name to $provider for $spec.name",
    async ({ field, provider, spec }) => {
      const base = {
        ...baseInput(spec, provider),
        ...companions(spec.name, field.name, provider),
      };

      const required =
        isRequired(field, provider) ||
        (spec.capability === "parse" &&
          ["name", "contentBase64"].includes(field.name));

      const withField =
        spec.capability === "parse" && field.name === "url"
          ? { url: sample(spec.name, field.name) }
          : { ...base, [field.name]: sample(spec.name, field.name) };

      const without = required
        ? { ...base, [field.name]: alternate(spec.name, field.name) }
        : base;

      const sent = await requestsFor(provider, spec.name, withField);
      const other = await requestsFor(provider, spec.name, without);

      expect(sent.length, `${spec.name} sent nothing`).toBeGreaterThan(0);
      expect(sent, label(spec, field.name, provider)).not.toStrictEqual(other);
    }
  );

  it.each(undeclared)(
    "refuse $name on $provider for $spec.name before sending anything",
    async ({ name, provider, spec }) => {
      const { calls, fetch } = fakeFetch();

      const tool = toolsFor(webFor(provider, fetch), {
        allow: [...EXCLUDED_BY_DEFAULT],
      }).find((candidate) => candidate.name === spec.name);

      expect(tool?.inputSchema.properties).not.toHaveProperty(name);
      await expect(
        tool?.execute({
          ...baseInput(spec, provider),
          [name]: sample(spec.name, name),
        })
      ).rejects.toMatchObject({ code: "InvalidRequest" });
      expect(calls).toHaveLength(0);
    }
  );
});
