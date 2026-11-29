// SPDX-License-Identifier: Apache-2.0
// Writes LIDO 1.1 for the works of one release, from the chain and IPFS alone, with the built package.
//
//   pnpm build
//   node examples/export-lido.mjs                 # release 1 of the Sepolia Museum registry, to lido.xml
//   node examples/export-lido.mjs museum.xml      # to another file
//
// It reads every version in the release and checks it against the registry (read-release.mjs lists
// the settings), then writes one lido:lido record per work. GATEWAY sets the prefix of file links
// (default https://media.6529.io/ipfs/) and KINDS the entity kinds exported, comma-separated
// (default work). It exits 1 when a version does not match.
import { Buffer } from "node:buffer";
import { writeFileSync } from "node:fs";
import { toLido } from "../dist/lido.js";
import { readRelease } from "./read-release.mjs";

const out = process.argv[2] ?? "lido.xml";
const r = await readRelease();
console.log(`registry ${r.registry} at block ${r.blockNumber}, release ${r.release.id}`);
console.log(`versions: ${r.records.length} of ${r.versions} match their digest, canonical form and CID`);
for (const i of r.issues) console.log(`  issue: ${i}`);

const lido = toLido(r.records, {
  registry: r.caip10,
  gateway: process.env.GATEWAY ?? "https://media.6529.io/ipfs/",
  kinds: process.env.KINDS ? process.env.KINDS.split(",") : undefined,
});
writeFileSync(out, lido.xml);
console.log(`LIDO: ${lido.subjects.length} records, ${Buffer.byteLength(lido.xml)} bytes, written to ${out}`);
for (const o of lido.omitted) console.log(`  omitted: ${o.subjectId}/${o.version}: ${o.reason}`);
for (const p of lido.unresolvedPins) console.log(`  unresolved pin: ${p.pin}: ${p.reason}`);
if (r.issues.length > 0) process.exitCode = 1;
