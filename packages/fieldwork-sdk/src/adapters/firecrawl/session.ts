// Firecrawl's browser sessions: opening and closing one, `browser`, and `act`,
// which runs a script in a session it opens or one the caller names.

import * as z from "zod/mini";

import { FieldworkError } from "../../errors.js";
import { segment } from "../../http.js";
import type { RawClient } from "../../http.js";
import type { CallOptions } from "../../types.js";
import { callSettings, requireJobId } from "../../util.js";
import type {
  FirecrawlOperations,
  FirecrawlSessionSettings,
} from "./options.js";
import {
  checkAct,
  REPORT_GRACE_MS,
  scriptRequest,
  sessionBody,
} from "./request.js";
import { actResult, browserSession } from "./response.js";
import { Closed, Execution, Session } from "./shapes.js";
import { provider } from "./shared.js";

/** How long closing a session may take, apart from the call's own deadline. */
const CLOSE_TIMEOUT = 15_000;

/** Opens a browser session. Only a rate limit is retried, since after any other failure the session may already be open and billing. */
const openSession = async (
  raw: RawClient,
  o: FirecrawlSessionSettings,
  call: CallOptions
) => {
  const session = z.parse(
    Session,
    await raw.request("POST", "/interact", {
      body: sessionBody(o),
      creates: true,
      retries: call.retries,
      signal: call.signal,
    })
  );

  return { id: requireJobId(provider, session.value.id), session };
};

/**
 * Closes a session so it stops billing. It runs on its own deadline, so a
 * call that was cancelled or timed out still closes what it opened. A
 * failure is returned rather than thrown: the caller reports it with the
 * session id, so the session can still be closed by hand.
 */
const closeSession = async (raw: RawClient, id: string, call: CallOptions) => {
  try {
    const closed = z.parse(
      Closed,
      await raw.request("DELETE", `/interact/${segment(id)}`, {
        retries: call.retries,
        signal: AbortSignal.timeout(CLOSE_TIMEOUT),
      })
    );

    return { closed, failure: undefined };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    return {
      closed: undefined,
      failure: `firecrawl could not close session ${id}, which may still bill: ${reason}. Close it with DELETE /interact/${id}`,
    };
  }
};

/** `act` and `browser`, calling through `raw`. */
export const browsing = (
  raw: RawClient
): Pick<FirecrawlOperations, "act" | "browser"> => ({
  async act(code, options = {}) {
    // The script's limit goes to Firecrawl, which needs a moment more to report it.
    const { call, rest: o } = callSettings(options, REPORT_GRACE_MS);
    const seconds = checkAct(o, call.timeout);
    const created = o.session === undefined;
    const keep = o.keepSession ?? !created;

    const { id } =
      o.session === undefined
        ? await openSession(raw, o, call)
        : { id: o.session };

    try {
      const result = z.parse(
        Execution,
        await raw.request(
          "POST",
          `/interact/${segment(id)}/execute`,
          // A script can act on the page, so running it twice is not safe.
          {
            ...scriptRequest(code, o.language, call, seconds),
            creates: true,
          }
        )
      );

      if (keep) {
        return actResult(result, id, {});
      }

      const close = await closeSession(raw, id, call);

      // A session that would not close is reported with its id, so it can be closed by hand.
      return actResult(
        result,
        close.failure === undefined ? undefined : id,
        close
      );
    } catch (error) {
      // A session the caller owns and wants kept stays; any other would bill with no way to find it.
      if (!created && keep) {
        throw error;
      }

      const close = await closeSession(raw, id, call);

      if (close.failure === undefined || !(error instanceof FieldworkError)) {
        throw error;
      }

      throw new FieldworkError(
        error.code,
        `${error.message}; ${close.failure}`,
        {
          cause: error,
          provider,
          status: error.status,
        }
      );
    }
  },

  browser: {
    async close(id, options = {}) {
      const { call } = callSettings(options);
      await raw.request("DELETE", `/interact/${segment(id)}`, call);
    },

    async open(options = {}) {
      const { call, rest: o } = callSettings(options);
      const { session } = await openSession(raw, o, call);

      return browserSession(session);
    },
  },
});
