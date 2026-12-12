// SPDX-License-Identifier: Apache-2.0
// Writes PREMIS 3 for a registry's current catalog, or for one release, from the chain and IPFS
// alone, with the built package.
//
//   pnpm build
//   node examples/export-premis.mjs               # the Museum's mainnet catalog, to premis.xml
//   node examples/export-premis.mjs museum.xml    # to another file
//   RELEASE=1 node examples/export-premis.mjs     # only the versions release 1 published
//
// It reads each subject's current version, or with RELEASE the release's versions, checks each
// against the registry, and fetches the file index of the release read, or for the catalog of the
// newest sealed release that names one (read-records.mjs lists the settings). Then it writes one
// PREMIS document: an object per version and per indexed file, an event per publication and for the
// seal, the publishers, the sealer and the owner at each event's time as agents, and the rights
// statements. It describes indexed files only when the index verified against rootCid. It exits 1
// when a version does not match or the index does not verify.
import { Buffer } from "node:buffer";
import { writeFileSync } from "node:fs";
import { toPremis } from "../dist/premis.js";
import { readRecords } from "./read-records.mjs";

const out = process.argv[2] ?? "premis.xml";
const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const r = await readRecords();
console.log(`registry ${r.registry} on chain ${r.chainId} through ${r.host} at block ${r.blockNumber}, ${r.scope}`);
console.log(
  `versions: ${r.records.length} of ${r.versions} match their digest, canonical form and CID` +
    (r.deleted === 0 ? "" : `; ${r.deleted} deleted, not fetched`),
);
console.log(`file index: ${r.fileIndex === undefined ? "none" : `${Object.keys(r.fileIndex.files).length} files`}`);
for (const i of r.issues) console.log(`  issue: ${i}`);

const premis = toPremis(r.records, {
  registry: r.caip10,
  owners: r.owners,
  fileIndex: r.fileIndex,
  release: r.release,
});
writeFileSync(out, premis.xml);
console.log(
  `PREMIS: ${count(premis.objects, "object")}, ${count(premis.events, "event")}, ` +
    `${count(premis.agents, "agent")}, ${count(premis.rightsStatements, "rights statement")}, ` +
    `${Buffer.byteLength(premis.xml)} bytes, written to ${out}`,
);
for (const o of premis.omitted) console.log(`  omitted: ${o.subjectId}/${o.version}: ${o.reason}`);
for (const p of premis.unresolvedPins) console.log(`  unresolved pin: ${p.pin}: ${p.reason}`);
if (r.issues.length > 0) process.exitCode = 1;
