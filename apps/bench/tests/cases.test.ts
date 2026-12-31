import { fieldwork } from "@howells/fieldwork-sdk";
import type { JsonObject } from "@howells/fieldwork-sdk";
import { toolsFor } from "@howells/fieldwork-sdk/tools";
import { describe, expect, it } from "vitest";

import { CASES } from "../src/cases.ts";
import { PARSE_CASES } from "../src/cases/parse.ts";
import { READ_CASES } from "../src/cases/read.ts";
import { SEARCH_CASES } from "../src/cases/search.ts";
import {
  FACTORIES,
  SEARCH_FILTER_PROVIDERS,
  SUITE_PROVIDERS,
} from "../src/providers.ts";

const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object";

describe("balanced assertion corpora", () => {
  it("has unique IDs and 20 search / 20 read / 6 parse cases with nonempty assertions", () => {
    expect(new Set(CASES.map((entry) => entry.id)).size).toBe(46);
    expect([
      SEARCH_CASES.length,
      READ_CASES.length,
      PARSE_CASES.length,
    ]).toStrictEqual([20, 20, 6]);
    expect(CASES.every((entry) => entry.assertions.length > 0)).toBe(true);
    expect(
      READ_CASES.every((entry) => new URL(entry.url).protocol === "https:")
    ).toBe(true);
    expect(SEARCH_CASES.every((entry) => entry.limit === 5)).toBe(true);
  });

  it.each(["navigational", "exact-keyword", "semantic", "filtered"])(
    "has five %s search cases",
    (archetype) => {
      expect(
        SEARCH_CASES.filter((entry) => entry.archetype === archetype)
      ).toHaveLength(5);
    }
  );

  it("covers six read and parse archetypes without interiors or developer-product subjects", () => {
    expect(new Set(READ_CASES.map((entry) => entry.archetype)).size).toBe(6);
    expect(new Set(PARSE_CASES.map((entry) => entry.archetype)).size).toBe(6);
    expect(JSON.stringify(CASES)).not.toMatch(
      /\b(?:interior|tile|sofa|laptop|SaaS|devtool|developer tool)\b/iu
    );
  });

  it.each([
    "sourdough",
    "Svalbard",
    "Criterion",
    "Tour de France",
    "NASA",
    "rail",
  ])("retains %s coverage", (topic) => {
    expect(JSON.stringify(CASES).toLowerCase()).toContain(topic.toLowerCase());
  });

  it("lists only actual SDK capabilities and matches filter support to the SDK tool schema", () => {
    for (const [suite, providers] of Object.entries(SUITE_PROVIDERS)) {
      for (const provider of providers) {
        const adapter = FACTORIES[provider]({
          apiKey:
            provider === "kitesurf"
              ? "0123456789abcdef0123456789abcdef:test"
              : "offline-schema-only",
          retries: 0,
        });

        expect(Object.hasOwn(adapter.operations, suite)).toBe(true);
      }
    }

    for (const provider of SUITE_PROVIDERS.search) {
      const adapter = FACTORIES[provider]({
        apiKey: "offline-schema-only",
        retries: 0,
      });

      const tool = toolsFor(fieldwork({ adapter })).find(
        (entry) => entry.name === "search_web"
      );

      const properties = tool?.inputSchema.properties;

      if (!isObject(properties)) {
        throw new Error(`Missing SDK tool properties: ${provider}`);
      }

      for (const [option, supported] of Object.entries(
        SEARCH_FILTER_PROVIDERS
      )) {
        expect(Object.hasOwn(properties, option)).toBe(
          supported.includes(provider)
        );
      }
    }
  });
});
