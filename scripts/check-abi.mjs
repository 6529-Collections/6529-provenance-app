#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Fails when the vendored ABI differs from the pinned contract snapshot:
//  1. the SHA-256 of each snapshot file equals pin.json;
//  2. src/abi/provenanceRegistry.ts is exactly what sync-abi.mjs renders from the snapshot;
//  3. every "id" in the snapshot equals the selector computed from the entry;
//  4. the XOR of the function selectors equals the interface ID in the code snapshot;
//  5. src/config/builds.ts lists the pinned code hash and interface ID, and a build named after the
//     pinned tag, if there is one, has that code hash.
// Checks 1 to 4 read only this repository, and a selector leaves out parameter names: an ABI whose
// tuple members trade names, such as subjectId and arweaveId of RecordInput, passes them once
// pin.json carries its hash. With CONTRACT_REPO set to a clone of the contract repository, it also
// compares both files byte for byte with `git show TAG:test/snapshots/...` at the pinned tag, which
// catches any change. --with-contract makes that comparison required, as CI runs it.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  abiJsonPath,
  abiTsPath,
  codeJsonPath,
  interfaceId,
  readPin,
  renderAbiTs,
  root,
  selectorOf,
  sha256,
} from "./abi-lib.mjs";

const failures = [];
const fail = (msg) => failures.push(msg);
const withContract = process.argv.includes("--with-contract");
if (withContract && !process.env.CONTRACT_REPO) {
  console.error(
    "abi:check: --with-contract needs CONTRACT_REPO, a clone of 6529-Collections/6529-provenance",
  );
  process.exit(1);
}

const pin = readPin();
const abiBytes = readFileSync(abiJsonPath);
const codeBytes = readFileSync(codeJsonPath);
if (sha256(abiBytes) !== pin.sha256["ProvenanceRegistry.abi.json"])
  fail("ABI snapshot SHA-256 differs from pin.json");
if (sha256(codeBytes) !== pin.sha256["ProvenanceRegistry.code.json"])
  fail("code snapshot SHA-256 differs from pin.json");

const abi = JSON.parse(abiBytes.toString("utf8"));
const code = JSON.parse(codeBytes.toString("utf8"));
if (readFileSync(abiTsPath, "utf8").replace(/\r\n/g, "\n") !== renderAbiTs(abi, pin)) {
  fail("src/abi/provenanceRegistry.ts differs from the snapshot; run pnpm abi:sync");
}

for (const entry of abi) {
  if (!entry.id) continue;
  const computed = selectorOf(entry);
  if (computed !== entry.id)
    fail(`${entry.type} ${entry.name}: snapshot id ${entry.id}, computed ${computed}`);
}

const computedId = interfaceId(abi);
if (computedId !== code.interfaceIds.IProvenanceRegistry) {
  fail(`interface ID: computed ${computedId}, snapshot ${code.interfaceIds.IProvenanceRegistry}`);
}

const builds = readFileSync(join(root, "src", "config", "builds.ts"), "utf8");
if (!builds.includes(code.runtimeCodeHash))
  fail(`src/config/builds.ts lacks code hash ${code.runtimeCodeHash}`);
if (!builds.includes(code.interfaceIds.IProvenanceRegistry))
  fail("src/config/builds.ts lacks the interface ID");
// A build is identified by its code hash; its name is a label. If a build carries the pinned tag's
// name, it must be the pinned build.
for (const [, name, hash] of builds.matchAll(
  /\{[^{}]*?\bname:\s*"([^"]*)"[^{}]*?\bruntimeCodeHash:\s*"(0x[0-9a-fA-F]{64})"/g,
)) {
  if (name === pin.tag && hash.toLowerCase() !== code.runtimeCodeHash.toLowerCase())
    fail(`src/config/builds.ts names ${pin.tag} for code hash ${hash}`);
}

if (process.env.CONTRACT_REPO) {
  const repo = process.env.CONTRACT_REPO;
  const commit = execFileSync("git", ["-C", repo, "rev-parse", `${pin.tag}^{commit}`], {
    encoding: "utf8",
  }).trim();
  if (commit !== pin.commit) fail(`tag ${pin.tag} is ${commit} in ${repo}, pinned ${pin.commit}`);
  for (const [file, bytes] of [
    ["ProvenanceRegistry.abi.json", abiBytes],
    ["ProvenanceRegistry.code.json", codeBytes],
  ]) {
    const upstream = execFileSync("git", ["-C", repo, "show", `${pin.tag}:test/snapshots/${file}`]);
    if (!upstream.equals(bytes)) fail(`${file} differs from ${pin.tag} in ${repo}`);
  }
}

if (failures.length) {
  for (const f of failures) console.error(`abi:check: ${f}`);
  process.exit(1);
}
console.log(
  `abi:check: ok, ${pin.tag} (${pin.commit.slice(0, 7)}), interface ${computedId}, code hash ${code.runtimeCodeHash}` +
    (process.env.CONTRACT_REPO ? ", compared with CONTRACT_REPO" : ""),
);
