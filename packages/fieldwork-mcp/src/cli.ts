#!/usr/bin/env node
// The `fieldwork-mcp` executable: reads the flags, builds a Fieldwork instance and
// serves its tools over stdio. Provider keys come from the environment only.

import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";

import { USAGE, clientsFor, parseArgs } from "./config.js";
import { createFieldworkServer } from "./server.js";
import { VERSION } from "./version.js";

// While serving, stdout carries the protocol. Help and version are the only
// output meant for a person, so they alone go to stdout; errors go to stderr.
try {
  const config = parseArgs(process.argv.slice(2));

  if (config.help) {
    process.stdout.write(`${USAGE}\n`);
  } else if (config.version) {
    process.stdout.write(`${VERSION}\n`);
  } else {
    const { clients, defaults } = clientsFor(config);

    const server = createFieldworkServer(clients, {
      allow: config.allow,
      defaults,
      maxCharacters: config.maxCharacters,
    });

    await server.connect(new StdioServerTransport());
  }
} catch (error) {
  process.stderr.write(
    `fieldwork-mcp: ${error instanceof Error ? error.message : String(error)}\n`
  );
  process.exitCode = 1;
}
