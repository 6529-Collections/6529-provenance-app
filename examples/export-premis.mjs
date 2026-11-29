// SPDX-License-Identifier: Apache-2.0
// Writes PREMIS 3 for one release, from the chain and IPFS alone, with the built package.
//
//   pnpm build
//   node examples/export-premis.mjs               # release 1 of the Sepolia Museum registry, to premis.xml
//   node examples/export-premis.mjs museum.xml    # to another file
//
// It reads every version in the release, checks it against the registry, and fetches the file index
// the release names in rootCid (read-release.mjs lists the settings). Then it writes one PREMIS
// document: an object per version and per indexed file, an event per publication and for the seal,
// the publishers, the sealer and the owner at each event's time as agents, and the rights statements.
// It describes indexed files only when the index verified against rootCid. It exits 1 when a version
// does not match or the index does not verify.
import { Buffer } from "node:buffer";
import { writeFileSync } from "node:fs";
import { toPremis } from "../dist/premis.js";
import { readRelease } from "./read-release.mjs";

const out = process.argv[2] ?? "premis.xml";
const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const r = await readRelease();
console.log(`registry ${r.registry} at block ${r.blockNumber}, release ${r.release.id}`);
console.log(`versions: ${r.records.length} of ${r.versions} match their digest, canonical form and CID`);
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
