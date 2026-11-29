#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Runs Vitest with environment variables set, in any shell, the Windows command prompt included,
// which does not run POSIX `NAME=value command` syntax. The leading NAME=value arguments become
// environment variables; every argument after them goes to Vitest unchanged:
//
//   node scripts/vitest-env.mjs FORK=1 run test/fork
//
// It exits with Vitest's exit code.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const args = process.argv.slice(2);
const env = { ...process.env };
while (args.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(args[0])) {
  const arg = args.shift();
  const eq = arg.indexOf("=");
  env[arg.slice(0, eq)] = arg.slice(eq + 1);
}

// Vitest's own entry script, run with this Node, so no shell resolves the command.
const require = createRequire(import.meta.url);
const pkgPath = require.resolve("vitest/package.json");
const { bin } = require(pkgPath);
const script = typeof bin === "string" ? bin : bin?.vitest;
if (typeof script !== "string")
  throw new Error(`vitest's package.json at ${pkgPath} names no "vitest" bin; update scripts/vitest-env.mjs`);
const entry = join(dirname(pkgPath), script);

const run = spawnSync(process.execPath, [entry, ...args], { stdio: "inherit", env });
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
