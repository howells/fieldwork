import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";

import * as z from "zod/mini";

const manifestPath = process.argv.at(2);

if (manifestPath === undefined) {
  throw new TypeError("Pass the package.json path to verify");
}

const manifest = z
  .object({ name: z.string(), version: z.string() })
  .safeParse(JSON.parse(await readFile(manifestPath, "utf-8")));

if (!manifest.success) {
  throw new TypeError("Package name and version are required", {
    cause: manifest.error,
  });
}

const { name, version } = manifest.data;
const spec = `${name}@${version}`;

// npm ingests a publish asynchronously and says so: "Your package is being
// processed and may take a few minutes to become available." Measured, the
// window runs past five minutes, during which the registry answers 404 for a
// version it has already accepted. Size does not predict it: a 130 kB package
// waited as long as a 6.9 MB one. Checking once turns that window into a failed
// release that actually shipped, so poll it out.
const TIMEOUT_MS = 15 * 60 * 1000;
const INTERVAL_MS = 15 * 1000;

// Both phases share a single deadline.
const deadline = Date.now() + TIMEOUT_MS;
const url = `https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`;

// Fetch sends no npm credentials: success proves anonymous access to this exact release.
const fetchPublished = async () => {
  const response = await fetch(url, { cache: "no-store" });

  if (response.ok) {
    return await response.json();
  }

  if (response.status !== 404) {
    throw new Error(`Registry returned ${response.status} for ${spec}`);
  }

  if (Date.now() >= deadline) {
    throw new Error(
      `${spec} was still 404 after ${TIMEOUT_MS / 60_000} minutes`
    );
  }

  console.log(`Waiting for ${spec} to become available...`);
  await wait(INTERVAL_MS);

  return await fetchPublished();
};

// The npm resolver can still report ETARGET after the version appears in the registry.
const verifyInstall = async (directory) => {
  try {
    execFileSync(
      "npm",
      [
        "install",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--no-package-lock",
        spec,
      ],
      { cwd: directory, stdio: "pipe" }
    );
  } catch (error) {
    const output = `${error?.stdout ?? ""}${error?.stderr ?? ""}`;

    if (!output.includes("ETARGET") && !output.includes("notarget")) {
      throw error;
    }

    if (Date.now() >= deadline) {
      throw new Error(`${spec} never became installable`, { cause: error });
    }

    console.log(`Waiting for ${spec} to become installable...`);
    await wait(INTERVAL_MS);

    await verifyInstall(directory);
  }
};

const published = await fetchPublished();

if (published.name !== name || published.version !== version) {
  throw new Error(`Registry metadata does not match ${spec}`);
}

const consumerRoot = await mkdtemp(
  path.join(tmpdir(), "fieldwork-published-consumer-")
);

try {
  await writeFile(
    path.join(consumerRoot, "package.json"),
    JSON.stringify({ private: true })
  );

  await verifyInstall(consumerRoot);
} finally {
  await rm(consumerRoot, { force: true, recursive: true });
}

console.log(`Verified public npm release ${spec}`);
