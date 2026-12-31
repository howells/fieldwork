// Flag parsing and provider construction for the stdio server. The gateway reuses
// `PROVIDERS` and `adapterFor` to build its clients from the environment.

import {
  CAPABILITIES,
  fieldwork,
  FieldworkError,
  runtimeRouter,
} from "@howells/fieldwork-sdk";
import type {
  AnyAdapter,
  Capability,
  Fieldwork,
  Routes,
} from "@howells/fieldwork-sdk";
import { brave } from "@howells/fieldwork-sdk/brave";
import { browserbase } from "@howells/fieldwork-sdk/browserbase";
import { dataforseo } from "@howells/fieldwork-sdk/dataforseo";
import { exa } from "@howells/fieldwork-sdk/exa";
import { firecrawl } from "@howells/fieldwork-sdk/firecrawl";
import { kernel } from "@howells/fieldwork-sdk/kernel";
import { kitesurf } from "@howells/fieldwork-sdk/kitesurf";
import { llamaparse } from "@howells/fieldwork-sdk/llamaparse";
import { parallel } from "@howells/fieldwork-sdk/parallel";
import { perplexity } from "@howells/fieldwork-sdk/perplexity";
import { reducto } from "@howells/fieldwork-sdk/reducto";
import { serpapi } from "@howells/fieldwork-sdk/serpapi";
import { tavily } from "@howells/fieldwork-sdk/tavily";
import { zyte } from "@howells/fieldwork-sdk/zyte";

/**
 * The capabilities a flag can route: every one with a tool. `download`
 * returns file bytes, which no tool result can usefully carry, so it has none.
 */
const ROUTABLE = CAPABILITIES.filter((capability) => capability !== "download");

/** Every provider the server can serve, by the name its flags use. */
export const PROVIDERS = [
  "exa",
  "firecrawl",
  "tavily",
  "parallel",
  "perplexity",
  "brave",
  "serpapi",
  "dataforseo",
  "browserbase",
  "kernel",
  "kitesurf",
  "llamaparse",
  "reducto",
  "zyte",
] as const;

/** The name of a provider the server can serve. */
export type Provider = (typeof PROVIDERS)[number];

/** API keys given directly; a provider without one reads its key from the environment. */
export type ApiKeys = Partial<Record<Provider, string>>;

/** The server's settings, as `parseArgs` reads them from the command line. */
export interface ServerConfig {
  /** Capabilities left out by default that the flags ask for. */
  allow: Capability[];
  help: boolean;
  /** Long text one result may return; the tools default to 20,000. */
  maxCharacters?: number;
  /** The Browserbase project new sessions belong to. */
  browserbaseProject?: string;
  /** Providers enabled for every capability they offer, in preference order (first is default). */
  providers: Provider[];
  /** Providers per capability, in preference order (first is default). */
  routes: Partial<Record<Capability, Provider[]>>;
  version: boolean;
}

/** The `--help` text. Every flag error appends it. */
export const USAGE = `Usage: fieldwork-mcp [options]

Serves Fieldwork's tools over MCP on stdin and stdout.

Choose providers with one of:
  --provider <name>            Every capability the provider offers. Repeat or
                               separate with commas to expose multiple providers
                               (first listed is the default).
  --<capability> <name>        One or more providers per capability, for example
                               --search exa,brave --read firecrawl
                               --monitor firecrawl --browser browserbase.
                               Repeat or separate with commas; first is default.
                               Capabilities: ${ROUTABLE.join(", ")}.

Providers: ${PROVIDERS.join(", ")}.
Keys come from EXA_API_KEY, FIRECRAWL_API_KEY, TAVILY_API_KEY,
PARALLEL_API_KEY, PERPLEXITY_API_KEY, BRAVE_API_KEY, SERPAPI_API_KEY,
DATAFORSEO_API_KEY, BROWSERBASE_API_KEY, KERNEL_API_KEY, KITESURF_API_KEY,
LLAMA_CLOUD_API_KEY, REDUCTO_API_KEY and ZYTE_API_KEY.
KITESURF_API_KEY is the Cloudflare account ID and Browser Run token joined by a colon.

Tools that start remote browsers or create lasting, billed resources are off
unless you ask for them:
  --allow-act                  Offer run_browser_script, which runs code in a
                               remote browser.
  --allow-browser              Offer open_browser and close_browser, which
                               keep a remote browser open until it is closed or
                               expires.
  --allow-monitor              Offer create_monitor, get_monitor,
                               list_monitors, delete_monitor and
                               list_monitor_events. A monitor keeps running and
                               billing until it is deleted.

Other options:
  --max-characters <n>         Long text one result may return. Default 20000.
  --browserbase-project <id>   The Browserbase project new sessions belong to.
                               Without it, Browserbase uses the key's project.
  --help                       Show this text.
  --version                    Show the version.`;

const ALLOW_FLAGS = new Map<string, Capability>([
  ["--allow-act", "act"],
  ["--allow-browser", "browser"],
  ["--allow-monitor", "monitor"],
]);

const invalid = (message: string) =>
  new FieldworkError("InvalidRequest", `${message}\n\n${USAGE}`);

const providerFrom = (value: string | undefined, flag: string): Provider => {
  const found = PROVIDERS.find((name) => name === value);

  if (found === undefined) {
    throw invalid(`${flag} needs one of ${PROVIDERS.join(", ")}`);
  }

  return found;
};

/** Parses one provider name or a comma-separated list of provider names. */
const providersFrom = (value: string | undefined, flag: string): Provider[] => {
  if (value === undefined || value === "") {
    throw invalid(`${flag} needs one of ${PROVIDERS.join(", ")}`);
  }

  return value.split(",").map((part) => providerFrom(part, flag));
};

const appendUnique = (
  existing: readonly Provider[] | undefined,
  added: readonly Provider[]
): Provider[] => [...new Set([...(existing ?? []), ...added])];

/** Applies one flag to the configuration, taking its value from `args` when it has one. */
const readFlag = (config: ServerConfig, flag: string, args: string[]) => {
  const allowed = ALLOW_FLAGS.get(flag);
  const capability = ROUTABLE.find((name) => `--${name}` === flag);

  if (flag === "--help" || flag === "-h") {
    config.help = true;
  } else if (flag === "--version") {
    config.version = true;
  } else if (allowed !== undefined) {
    config.allow = [...new Set([...config.allow, allowed])];
  } else if (flag === "--provider") {
    config.providers = appendUnique(
      config.providers,
      providersFrom(args.shift(), flag)
    );
  } else if (flag === "--browserbase-project") {
    const value = args.shift();

    if (value === undefined || value === "" || value.startsWith("--")) {
      throw invalid("--browserbase-project needs a project id");
    }

    config.browserbaseProject = value;
  } else if (flag === "--max-characters") {
    const value = Number(args.shift());

    if (!Number.isInteger(value) || value < 1) {
      throw invalid("--max-characters needs a whole number above 0");
    }

    config.maxCharacters = value;
  } else if (capability === undefined) {
    throw invalid(`Unknown option ${flag}`);
  } else {
    config.routes[capability] = appendUnique(
      config.routes[capability],
      providersFrom(args.shift(), flag)
    );
  }
};

/**
 * Reads the command line. Configuration is flags only; the environment holds keys.
 *
 * A flag's value is the next argument; `--flag=value` is not understood. The
 * whole line is read before anything acts on `help` or `version`, so a bad
 * flag throws `InvalidRequest` (with the usage text) even beside `--help`.
 */
export const parseArgs = (argv: readonly string[]): ServerConfig => {
  const config: ServerConfig = {
    allow: [],
    help: false,
    providers: [],
    routes: {},
    version: false,
  };

  const args = [...argv];

  while (args.length > 0) {
    readFlag(config, args.shift() ?? "", args);
  }

  return config;
};

/** Settings one provider's adapter takes from the flags. */
export interface AdapterSettings {
  browserbaseProject?: string;
}

const FACTORIES = {
  brave: (apiKey: string | undefined) => brave({ apiKey }),
  browserbase: (apiKey: string | undefined, settings: AdapterSettings) =>
    browserbase({ apiKey, projectId: settings.browserbaseProject }),
  dataforseo: (apiKey: string | undefined) => dataforseo({ apiKey }),
  exa: (apiKey: string | undefined) => exa({ apiKey }),
  firecrawl: (apiKey: string | undefined) => firecrawl({ apiKey }),
  kernel: (apiKey: string | undefined) => kernel({ apiKey }),
  kitesurf: (apiKey: string | undefined) => kitesurf({ apiKey }),
  llamaparse: (apiKey: string | undefined) => llamaparse({ apiKey }),
  parallel: (apiKey: string | undefined) => parallel({ apiKey }),
  perplexity: (apiKey: string | undefined) => perplexity({ apiKey }),
  reducto: (apiKey: string | undefined) => reducto({ apiKey }),
  serpapi: (apiKey: string | undefined) => serpapi({ apiKey }),
  tavily: (apiKey: string | undefined) => tavily({ apiKey }),
  zyte: (apiKey: string | undefined) => zyte({ apiKey }),
} satisfies Record<
  Provider,
  (apiKey: string | undefined, settings: AdapterSettings) => AnyAdapter
>;

/** One provider's adapter; without `apiKey` it reads the key from the environment. */
export const adapterFor = (
  name: Provider,
  apiKey?: string,
  settings: AdapterSettings = {}
): AnyAdapter => FACTORIES[name](apiKey, settings);

/** The Fieldwork clients and ordered default preference lists built from a `ServerConfig`. */
export interface ServerClients {
  clients: Fieldwork<AnyAdapter>[];
  defaults: Partial<Record<Capability, Provider[]>>;
}

/** Providers whose `read` returns raw HTML for `find_images`. */
const HTML_READERS = new Set<Provider>(["browserbase", "kernel", "kitesurf"]);

/** Providers whose `act` runs the `find_images` Playwright render script. */
const RENDERERS = new Set<Provider>(["kernel"]);

const clientsForProviders = (
  config: ServerConfig,
  keys: ApiKeys
): ServerClients => {
  const clients = config.providers.map((name) =>
    fieldwork({ adapter: adapterFor(name, keys[name], config) })
  );

  const defaults: Partial<Record<Capability, Provider[]>> = {};

  for (const capability of CAPABILITIES) {
    const supporting = config.providers.filter(
      (_, index) => clients[index]?.supports(capability) === true
    );

    if (supporting.length > 0) {
      defaults[capability] = supporting;
    }
  }

  return { clients, defaults };
};

/**
 * Pairs a cross-provider `find_images` HTML reader with a renderer when the
 * renderer is not itself routed for `read` (e.g. `--read browserbase --act kernel`),
 * moving `act` onto the reader's router so `run_browser_script` is never duplicated.
 */
const pairCrossProviderRenderer = (
  config: ServerConfig,
  byProvider: Map<Provider, Routes>,
  getAdapter: (name: Provider) => AnyAdapter
): void => {
  const crossReader = (config.routes.read ?? []).find(
    (name) => HTML_READERS.has(name) && byProvider.get(name)?.act === undefined
  );

  const crossRenderer = (config.routes.act ?? []).find(
    (name) => RENDERERS.has(name) && byProvider.get(name)?.read === undefined
  );

  if (crossReader === undefined || crossRenderer === undefined) {
    return;
  }

  const readerRoutes = byProvider.get(crossReader);
  const rendererRoutes = byProvider.get(crossRenderer);

  if (readerRoutes === undefined || rendererRoutes === undefined) {
    return;
  }

  readerRoutes.act = getAdapter(crossRenderer);
  delete rendererRoutes.act;

  if (Object.keys(rendererRoutes).length === 0) {
    byProvider.delete(crossRenderer);
  }
};

/**
 * Builds the Fieldwork clients and capability defaults the configuration names.
 * A route to a provider that lacks the capability throws `Unsupported`.
 *
 * `keys` gives a provider's key directly; the stdio server passes none, so
 * each adapter reads its own from the environment and throws `Unauthorized`
 * at startup when it is missing. Only the providers the configuration names
 * are built. Throws `InvalidRequest` for `--provider` together with
 * per-capability routes, or for neither.
 */
export const clientsFor = (
  config: ServerConfig,
  keys: ApiKeys = {}
): ServerClients => {
  const routed = CAPABILITIES.filter(
    (capability) => (config.routes[capability]?.length ?? 0) > 0
  );

  if (config.providers.length > 0 && routed.length > 0) {
    throw invalid("Use --provider or per-capability options, not both");
  }

  if (config.providers.length > 0) {
    return clientsForProviders(config, keys);
  }

  if (routed.length === 0) {
    throw invalid("Choose a provider");
  }

  const adapters = new Map<Provider, AnyAdapter>();

  const getAdapter = (name: Provider) => {
    const existing = adapters.get(name);

    if (existing !== undefined) {
      return existing;
    }

    const created = adapterFor(name, keys[name], config);
    adapters.set(name, created);

    return created;
  };

  const defaults: Partial<Record<Capability, Provider[]>> = {};
  const byProvider = new Map<Provider, Routes>();

  for (const capability of routed) {
    const list = config.routes[capability] ?? [];
    defaults[capability] = [...list];

    for (const name of list) {
      const routes = byProvider.get(name) ?? {};
      routes[capability] = getAdapter(name);
      byProvider.set(name, routes);
    }
  }

  pairCrossProviderRenderer(config, byProvider, getAdapter);

  const clients = [...byProvider.values()].map((routes) =>
    fieldwork({ adapter: runtimeRouter(routes) })
  );

  return { clients, defaults };
};
