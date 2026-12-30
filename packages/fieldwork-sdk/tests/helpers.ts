export interface RecordedCall {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
}

interface Reply {
  status?: number;
  /** A JSON body. */
  body?: unknown;
  /** A body sent as it is, in place of `body`. */
  text?: string;
  headers?: Record<string, string>;
}

/** Whether a request body is text, which the fake reads as JSON. */
const isText = (body: RequestInit["body"]): body is string =>
  typeof body === "string";

export const fakeFetch = (...replies: Reply[]) => {
  const calls: RecordedCall[] = [];
  const queue = [...replies];

  const fetchImpl: typeof fetch = async (input, init = {}) => {
    const { body } = init;

    const call: RecordedCall = {
      body: isText(body) ? JSON.parse(body) : body,
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      method: init.method ?? "GET",
      url: new URL(input instanceof Request ? input.url : input),
    };

    calls.push(call);
    const reply = queue.shift();

    if (!reply) {
      throw new Error(`unexpected request: ${call.method} ${call.url.href}`);
    }

    return new Response(
      reply.text ??
        (reply.body === undefined ? "" : JSON.stringify(reply.body)),
      { headers: reply.headers, status: reply.status ?? 200 }
    );
  };

  return { calls, fetch: fetchImpl };
};

/** The item at `index`, or a thrown error naming what is missing. */
export const nth = <T>(items: readonly T[], index: number): T => {
  const item = index < 0 ? items.at(index) : items[index];

  if (item === undefined) {
    throw new Error(`no item at index ${index} of ${items.length}`);
  }

  return item;
};

/**
 * Runs `step` on each item in turn, each starting only once the one before has
 * settled, for cases that share one fake client whose replies are queued in order.
 */
export const inSequence = async <T>(
  items: readonly T[],
  step: (item: T) => Promise<void>
): Promise<void> => {
  if (items.length === 0) {
    return;
  }

  await step(nth(items, 0));
  await inSequence(items.slice(1), step);
};
