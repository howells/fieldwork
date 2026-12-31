# fieldwork

One API over Exa, Firecrawl, Tavily, Parallel, Perplexity, Brave, SerpApi, DataForSEO, Browserbase, Kernel, Kitesurf, LlamaParse, Reducto and Zyte. Two packages:

- `packages/fieldwork-sdk`, published as `@howells/fieldwork-sdk`: the client, the adapters and agent tool definitions (`/tools`).
- `packages/fieldwork-mcp`, published as `@howells/fieldwork-mcp`: those tools as an MCP server over stdio, and as an HTTP gateway (`src/gateway/`) with a JSON API, remote MCP and a public OpenAPI description, behind a bearer key per agent. The docs site deploys the gateway at `/api/v1` and `/mcp`.

No plans or task reports in the repo.

## Commands

```sh
pnpm install
pnpm build && pnpm typecheck && pnpm lint && pnpm test
pnpm test:live                                            # real provider calls; ask before a full run
```

Every provider key, and the OpenRouter key, lives in the git-ignored `.env.local` at the repo root, which `pnpm test:live` loads. Production uses the same keys, set on the Vercel project. A provider with no key is skipped.

Lint extends Howells core, or its Next.js preset in the playground. Add the owners overlay everywhere except the SDK, which implements the provider calls. No config switches a rule off.

`pnpm test` uses a fake `fetch` and costs nothing. Adapter changes should have a test in `packages/fieldwork-sdk/tests/` that checks the request the provider receives and the normalized result.

## Rules

- A provider that lacks a capability or option is never called for it. No fallbacks and no emulation: the adapter omits the method, the types refuse the call, the runtime throws `Unsupported`, and the tool schema leaves the option out.
- Every result keeps the provider's response in `raw`. Tools strip it; the SDK never does.
- An error raised after a job starts carries `jobId`, and every asynchronous method accepts `resume`. Run every job through `runJob` in `src/job.ts`, which holds both; never poll by hand.
- Zod, Turndown (browser HTML to Markdown) and domino (`@mixmark-io/domino`, the HTML parser) are the only runtime dependencies. Adapters still call each provider's REST API with `fetch`. Adding any other dependency needs Daniel's sign-off. Use `zod/mini` in `src`.
- Configuration is flags and arguments; the environment holds API keys only.

## Boundaries

Always:

- Keep each provider's option names in its adapter's types, and use the shared names in the README's options table (`limit`, `includeDomains`, `excludeDomains`, `publishedAfter`, `publishedBefore`, `recency`, `maxAge`, `country`, `language`, `schema`, `prompt`, `query`, `content`, `maxTokens`, `maxTokensPerResult`, `maxCharsPerResult`, `maxCharsTotal`, `maxContentChars`, `continueFrom`, `resume`, `interval`) wherever the meaning is the same. A field that takes regular expressions or paths gets its own name, never `includeDomains`.
- Refuse an option combination the provider rejects or ignores with `refuseTogether` before sending.

Ask Daniel first:

- Running all of `pnpm test:live`, which is capped at $5.
- Adding a provider or a capability.
- Changing a published name: a package, export path, tool name or error code.

Never:

- Print, log or commit an API key.
- Run `npm publish` by hand. Releases go out through `.github/workflows/release.yml` on a `@howells/<package>@x.y.z` tag, by npm trusted publishing. The one exception is a package's first publish, which npm requires from a signed-in account.

## Adding an adapter

1. Create `packages/fieldwork-sdk/src/adapters/<provider>.ts`, with option types in `<provider>/options.ts` and response parsing in `<provider>/parse.ts` once the file nears the 600-line lint limit. Export a factory that calls `requireKey`, builds `createRawClient`, and returns `defineAdapter({ name, operations, raw })`. Give `operations` only the capabilities the provider has, each typed with that provider's options.
2. Add the entry to `tsdown.config.ts` and the subpath to `package.json` `exports`.
3. In `src/tool-specs/<group>.ts`, add the provider to the `providers` list of each tool option it supports. The tools test proves each listed option changes the provider request or the output format.
4. Add request and result tests, and a block in `tests/live/providers.live.ts`.
5. Add the provider to the capability table and the keys table in the README and the MCP README; to `PROVIDERS`, the factory map and the key list in the usage text in `packages/fieldwork-mcp/src/config.ts`; to `KEY_NAMES` in `src/gateway/environment.ts`; and update the provider count in `tests/server.test.ts`.

## Agent skills

### Issue tracker

Linear, workspace `material-instruments`, team `MG`. See `~/Sites/home/docs/agents/issue-tracker.md`.

### Triage labels

Default triage labels. See `~/Sites/home/docs/agents/triage-labels.md`.

### Domain docs

Single-context. See `~/Sites/home/docs/agents/domain.md`.
