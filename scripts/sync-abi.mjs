#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copies the ABI and code snapshot from the contract repository at a tag, then regenerates
// src/abi/provenanceRegistry.ts and src/abi/pin.json.
//
//   node scripts/sync-abi.mjs --repo ../6529-provenance --tag v1.0.0-beta.1
//   node scripts/sync-abi.mjs --github 6529-Collections/6529-provenance --tag v1.0.0-beta.1
//
// --repo reads a local clone with `git show`; --github reads through the `gh` CLI, which needs
// read access to the repository.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { abiJsonPath, codeJsonPath, abiTsPath, pinPath, renderAbiTs, sha256 } from "./abi-lib.mjs";

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const tag = arg("--tag");
const repo = arg("--repo");
const github = arg("--github");
if (!tag || (!repo && !github)) {
  console.error("usage: sync-abi.mjs (--repo PATH | --github OWNER/NAME) --tag TAG");
  process.exit(2);
}

const files = ["ProvenanceRegistry.abi.json", "ProvenanceRegistry.code.json"];
let commit;
const contents = {};
if (repo) {
  commit = execFileSync("git", ["-C", repo, "rev-parse", `${tag}^{commit}`], { encoding: "utf8" }).trim();
  for (const f of files) {
    contents[f] = execFileSync("git", ["-C", repo, "show", `${tag}:test/snapshots/${f}`]);
  }
} else {
  const ref = JSON.parse(
    execFileSync("gh", ["api", `repos/${github}/commits/${tag}`, "--jq", "{sha: .sha}"], {
      encoding: "utf8",
    }),
  );
  commit = ref.sha;
  for (const f of files) {
    contents[f] = execFileSync("gh", [
      "api",
      `repos/${github}/contents/test/snapshots/${f}?ref=${tag}`,
      "-H",
      "Accept: application/vnd.github.raw",
    ]);
  }
}

writeFileSync(abiJsonPath, contents[files[0]]);
writeFileSync(codeJsonPath, contents[files[1]]);
const pin = {
  repository: "6529-Collections/6529-provenance",
  tag,
  commit,
  sha256: {
    [files[0]]: sha256(contents[files[0]]),
    [files[1]]: sha256(contents[files[1]]),
  },
};
writeFileSync(pinPath, `${JSON.stringify(pin, null, 2)}\n`);
writeFileSync(abiTsPath, renderAbiTs(JSON.parse(contents[files[0]].toString("utf8")), pin));
console.log(`synced ${tag} (${commit})`);
