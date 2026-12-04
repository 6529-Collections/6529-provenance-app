// SPDX-License-Identifier: Apache-2.0
// Writes LIDO 1.1 for the works of a registry's current catalog, or of one release, from the chain
// and IPFS alone, with the built package.
//
//   pnpm build
//   node examples/export-lido.mjs                 # the Sepolia Museum registry's catalog, to lido.xml
//   node examples/export-lido.mjs museum.xml      # to another file
//   RELEASE=2 node examples/export-lido.mjs       # only the versions release 2 published
//
// It reads each subject's current version, or with RELEASE the release's versions, and checks each
// against the registry (read-records.mjs lists the settings), then writes one lido:lido record per
// work. GATEWAY sets the prefix of file links
// (default https://media.6529.io/ipfs/) and KINDS the entity kinds exported, comma-separated
// (default work). It exits 1 when a version does not match.
import { Buffer } from "node:buffer";
import { writeFileSync } from "node:fs";
import { toLido } from "../dist/lido.js";
import { readRecords } from "./read-records.mjs";

const out = process.argv[2] ?? "lido.xml";
const r = await readRecords();
console.log(`registry ${r.registry} at block ${r.blockNumber}, ${r.scope}`);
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
