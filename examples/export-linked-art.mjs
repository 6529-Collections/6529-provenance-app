// SPDX-License-Identifier: Apache-2.0
// Exports a registry's current catalog, or one release, as Linked Art JSON-LD, from the chain and
// IPFS alone.
//
//   pnpm build
//   node examples/export-linked-art.mjs              # the Sepolia Museum registry's catalog
//   RELEASE=2 node examples/export-linked-art.mjs    # only the versions release 2 published
//
// Settings, all optional: RPC_URL or SEPOLIA_RPC_URL (default: PublicNode's public Sepolia
// endpoint), CHAIN_ID (default 11155111), REGISTRY (default: the package's registry pin), RELEASE
// (default: the current catalog), BLOCK (default: the finalized block), BASE_URI (the URI the
// documents will be published under; default https://example.org/linked-art/), IPFS_GATEWAYS (a
// comma-separated list of gateway URLs to fetch records from, such as http://127.0.0.1:8080 for
// your own IPFS node, in place of the package's default gateways), GATEWAY (the prefix file links
// use; default the first IPFS_GATEWAYS entry followed by /ipfs/, or https://media.6529.io/ipfs/
// without IPFS_GATEWAYS) and OUT (the folder to write; default linked-art-out).
//
// By default it reads the current catalog: each subject's current version, the newest one not
// deleted, whatever release published it (catalogVersions), so a record corrected in a later
// release is mapped with the records it refers to. It fetches each version by its own CID and keeps
// only bytes that match the registry's digest, canonical form and CID. A payload that lacks the
// types the export reads (payloadShapeProblem) is an issue, and goes to the export as its subject's
// newest version, which the export skips. It maps the records with exportLinkedArt and writes one
// JSON-LD file per document under OUT, at a path made from the parts of its id the export builds:
// the class's segment, the subject ID and, for a file, its CID read with parseCidV1. A document whose
// id has another form is not written. OUT/report.json lists what was skipped and what was not
// carried. It exits 1 if any version fails to verify or any document is not written.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  acceptVerified,
  catalogVersions,
  canonicalizationAliasesFor,
  canonicalizationKindFor,
  cidToString,
  DEFAULT_IPFS_GATEWAYS,
  fetchContent,
  makeClient,
  parseCidV1,
  parseIpfsGateways,
  parseProfileJson,
  payloadShapeProblem,
  readAllVersions,
  readBlockNumber,
  readOverview,
  readRegistrations,
  registryPins,
  verifyBytes,
} from "../dist/index.js";
import { exportLinkedArt } from "../dist/linkedArt/index.js";

const CHAIN_ID = Number(process.env.CHAIN_ID ?? 11155111);
const rpc = process.env.RPC_URL ?? process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const registry = process.env.REGISTRY ?? registryPins[0].registry;
const releaseId = process.env.RELEASE ? Number(process.env.RELEASE) : undefined;
const ipfsGateways = parseIpfsGateways(process.env.IPFS_GATEWAYS);
const baseUri = process.env.BASE_URI ?? "https://example.org/linked-art/";
// File links use the first gateway the records are fetched from, unless GATEWAY names a prefix.
const gateway = process.env.GATEWAY ?? `${(ipfsGateways ?? DEFAULT_IPFS_GATEWAYS)[0]}/ipfs/`;
const out = process.env.OUT ?? "linked-art-out";

const client = makeClient(CHAIN_ID, rpc);
const blockNumber = process.env.BLOCK ? BigInt(process.env.BLOCK) : await readBlockNumber(client);
const overview = await readOverview(client, registry, { chainId: CHAIN_ID, blockNumber });
const regs = await readRegistrations(client, registry, overview, blockNumber);
const aliases = canonicalizationAliasesFor(CHAIN_ID, registry);
const versions = catalogVersions(
  await readAllVersions(client, registry, overview.subjectCount, undefined, blockNumber),
  { releaseId },
);

// Runs `work` on each item, `width` at a time.
async function eachLimited(items, width, work) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

const caip10 = `eip155:${CHAIN_ID}:${registry.toLowerCase()}`;
const records = [];
const issues = [];
await eachLimited(versions, 8, async (v) => {
  try {
    if (v.deleted) throw new Error("deleted");
    const canon = regs.canonicalizations.find((c) => c.id === v.contentHash.canonicalizationId);
    if (!canon) throw new Error(`canonicalization ${v.contentHash.canonicalizationId} is not registered`);
    const expected = { algorithm: v.contentHash.algorithm, digest: v.contentHash.digest, cid: v.cid };
    const kind = canonicalizationKindFor(canon, aliases);
    // A body whose digest does not match is refused on its hash, before anything parses it.
    const { bytes } = await fetchContent(
      { cid: v.cid, arweaveId: v.arweaveId },
      { accept: acceptVerified(expected, { kind }), ipfsGateways },
    );
    const result = verifyBytes(bytes, expected, { kind });
    if (result.verdict !== "match" || result.cid.status !== "match")
      throw new Error(`${result.verdict}, CID ${result.cid.status}`);
    // A payload the strict parser refuses, or one that lacks the types the export reads, still goes
    // to the export as its subject's newest version, so an older version never stands in for it. The
    // export leaves it out and says why, and the run lists it as an issue. A payload that parses,
    // JSON null included, goes through the type check.
    let payload = null;
    let parsed = false;
    try {
      payload = parseProfileJson(new TextDecoder().decode(bytes));
      parsed = true;
    } catch (e) {
      issues.push(`sequence ${v.sequence}: the payload is not profile JSON: ${e.message}`);
    }
    const shape = parsed ? payloadShapeProblem(payload) : undefined;
    if (shape) issues.push(`sequence ${v.sequence}: ${shape}`);
    records.push({
      registry: caip10,
      subjectId: v.subjectId,
      version: v.version,
      cid: cidToString(v.cid),
      publisher: v.publisher,
      publishedAt: Number(v.publishedAt),
      digest: v.contentHash.digest,
      digestAlgorithm: v.contentHash.algorithm,
      payload,
    });
  } catch (e) {
    issues.push(`sequence ${v.sequence}: ${e.message}`);
  }
});

// The path of a document's file, from the parts of its id the export builds, or undefined for an id
// of any other form. A file's CID is read with parseCidV1 and must read back as the same text, so
// no text from a payload ever names a path. SEGMENTS lists the path segments of SEGMENT in
// src/linkedArt/index.ts; a document of a class missing here is reported and not written.
const SEGMENTS = new Set(["object", "digital", "visual", "text", "work", "person", "group", "place", "set", "event"]);
function fileOf(id) {
  if (typeof id !== "string" || !id.startsWith(baseUri)) return undefined;
  const parts = id.slice(baseUri.length).split("/");
  const [segment, subject, cid] = parts;
  if (parts.length > 3 || !SEGMENTS.has(segment) || !/^0x[0-9a-f]{64}$/.test(subject ?? "")) return undefined;
  if (parts.length === 2) return join(out, segment, `${subject}.json`);
  let text;
  try {
    text = cidToString(parseCidV1(cid));
  } catch {
    return undefined;
  }
  return text === cid ? join(out, segment, subject, `${text}.json`) : undefined;
}

const result = exportLinkedArt(records, { baseUri, contentUrl: (cid) => `${gateway}${cid}` });
for (const doc of result.documents) {
  const file = fileOf(doc.id);
  if (file === undefined) {
    issues.push(`document ${String(doc.id).slice(0, 120)}: not an id the export builds; not written`);
    continue;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "report.json"), `${JSON.stringify({ skipped: result.skipped, notes: result.notes }, null, 2)}\n`);

const byType = {};
for (const d of result.documents) byType[d.type] = (byType[d.type] ?? 0) + 1;
console.log(`registry ${registry} at block ${blockNumber}, ${releaseId === undefined ? "the current catalog" : `release ${releaseId}`}: ${versions.length} versions`);
console.log(`versions that match: ${records.length} of ${versions.length}`);
console.log(`file links: ${gateway}${process.env.GATEWAY === undefined ? " (set GATEWAY for another prefix)" : ""}`);
console.log(
  `documents: ${result.documents.length} (${Object.entries(byType)
    .sort()
    .map(([t, n]) => `${n} ${t}`)
    .join(", ")})`,
);
console.log(`skipped: ${result.skipped.length}, notes: ${result.notes.length}, written to ${out}/`);
for (const i of issues.sort()) console.log(`  issue: ${i}`);
if (issues.length) process.exitCode = 1;
