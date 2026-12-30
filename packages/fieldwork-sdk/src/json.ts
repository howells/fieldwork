// The JSON values Fieldwork passes around: request and response bodies, JSON
// Schemas, entity data, and what a model sends a tool and gets back. The guards
// below are the one place untyped data becomes one of them.

import * as z from "zod/mini";

/** Any JSON value. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | readonly JsonValue[]
  | JsonObject;

/** A JSON object. A key may be undefined, which reads as absent and is not serialized. */
export interface JsonObject {
  [key: string]: JsonValue | undefined;
}

// The four guards below take undefined (an absent key) and answer false for it.

export const isText = (value: JsonValue | undefined): value is string =>
  typeof value === "string";

/** A finite number: JSON has no NaN or Infinity. */
export const isNumber = (value: JsonValue | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value);

export const isFlag = (value: JsonValue | undefined): value is boolean =>
  typeof value === "boolean";

export const isList = (value: JsonValue | undefined): value is JsonValue[] =>
  Array.isArray(value);

/** Checks a value is JSON all the way down, for a body or field that arrives untyped. */
export const jsonValue = z.json();

/** Parses JSON text. Throws `SyntaxError` when the text is not JSON. */
export const parseJsonText = (text: string): JsonValue => {
  const parsed: unknown = JSON.parse(text);

  return z.parse(jsonValue, parsed);
};

/** Narrows anything, such as a value a transport hands over, to a JSON object. */
export const isJsonObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);
