// SPDX-License-Identifier: Apache-2.0
// Writes LIDO 1.1 for the works of a registry's current catalog, or of one release, from the chain
// and IPFS alone, with the built package.
//
//   pnpm build
//   node examples/export-lido.mjs                 # the Museum's mainnet catalog, to lido.xml
//   node examples/export-lido.mjs museum.xml      # to another file
//   RELEASE=1 node examples/export-lido.mjs       # only the versions release 1 published
//
// It reads each subject's current version, or with RELEASE the release's versions, and checks each
// against the registry (read-records.mjs lists the settings), then writes one lido:lido record per
// work. GATEWAY sets the prefix of file links (default the first IPFS_GATEWAYS entry followed by
// /ipfs/, or https://media.6529.io/ipfs/ without IPFS_GATEWAYS) and KINDS the entity kinds
// exported, comma-separated (default work). It exits 1 when a version does not match.
import { Buffer } from "node:buffer";
import { writeFileSync } from "node:fs";
import { DEFAULT_IPFS_GATEWAYS, parseIpfsGateways } from "../dist/index.js";
import { toLido } from "../dist/lido.js";
import { readRecords } from "./read-records.mjs";

const out = process.argv[2] ?? "lido.xml";
// File links use the first gateway the records are fetched from, unless GATEWAY names a prefix.
const gateway =
  process.env.GATEWAY ?? `${(parseIpfsGateways(process.env.IPFS_GATEWAYS) ?? DEFAULT_IPFS_GATEWAYS)[0]}/ipfs/`;
const r = await readRecords();
console.log(`registry ${r.registry} on chain ${r.chainId} through ${r.host} at block ${r.blockNumber}, ${r.scope}`);
console.log(
  `versions: ${r.records.length} of ${r.versions} match their digest, canonical form and CID` +
    (r.deleted === 0 ? "" : `; ${r.deleted} deleted, not fetched`),
);
for (const i of r.issues) console.log(`  issue: ${i}`);
console.log(`file links: ${gateway}${process.env.GATEWAY === undefined ? " (set GATEWAY for another prefix)" : ""}`);

const lido = toLido(r.records, {
  registry: r.caip10,
  gateway,
  kinds: process.env.KINDS ? process.env.KINDS.split(",") : undefined,
});
writeFileSync(out, lido.xml);
console.log(`LIDO: ${lido.subjects.length} records, ${Buffer.byteLength(lido.xml)} bytes, written to ${out}`);
for (const o of lido.omitted) console.log(`  omitted: ${o.subjectId}/${o.version}: ${o.reason}`);
for (const p of lido.unresolvedPins) console.log(`  unresolved pin: ${p.pin}: ${p.reason}`);
if (r.issues.length > 0) process.exitCode = 1;
