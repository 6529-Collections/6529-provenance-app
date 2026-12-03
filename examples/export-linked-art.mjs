// SPDX-License-Identifier: Apache-2.0
// Exports one release of a registry as Linked Art JSON-LD, from the chain and IPFS alone.
//
//   pnpm build
//   node examples/export-linked-art.mjs              # release 1 of the Sepolia Museum registry
//
// Settings, all optional: RPC_URL or SEPOLIA_RPC_URL (default: PublicNode's public Sepolia
// endpoint), CHAIN_ID (default 11155111), REGISTRY (default: the package's registry pin), RELEASE
// (default 1), BLOCK (default: the finalized block),
// BASE_URI (the URI the documents will be published under; default https://example.org/linked-art/),
// GATEWAY (the IPFS gateway file links use; default https://media.6529.io/ipfs/) and OUT (the folder
// to write; default linked-art-out).
//
// It fetches every version of the release by its own CID and keeps only bytes that match the
// registry's digest, canonical form and CID. It maps those records with exportLinkedArt and writes
// one JSON-LD file per document under OUT, named after its id, and OUT/report.json with what was
// skipped and what was not carried. It exits 1 if any version fails to verify.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  canonicalizationAliasesFor,
  canonicalizationKindFor,
  cidToString,
  fetchContent,
  makeClient,
  parseProfileJson,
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
const releaseId = Number(process.env.RELEASE ?? 1);
const baseUri = process.env.BASE_URI ?? "https://example.org/linked-art/";
const gateway = process.env.GATEWAY ?? "https://media.6529.io/ipfs/";
const out = process.env.OUT ?? "linked-art-out";

const client = makeClient(CHAIN_ID, rpc);
const blockNumber = process.env.BLOCK ? BigInt(process.env.BLOCK) : await readBlockNumber(client);
const overview = await readOverview(client, registry, { chainId: CHAIN_ID, blockNumber });
const regs = await readRegistrations(client, registry, overview, blockNumber);
const aliases = canonicalizationAliasesFor(CHAIN_ID, registry);
const versions = (await readAllVersions(client, registry, overview.subjectCount, undefined, blockNumber)).filter(
  (v) => v.releaseId === releaseId,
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
    const { bytes } = await fetchContent({ cid: v.cid, arweaveId: v.arweaveId });
    const result = verifyBytes(
      bytes,
      { algorithm: v.contentHash.algorithm, digest: v.contentHash.digest, cid: v.cid },
      { kind: canonicalizationKindFor(canon, aliases) },
    );
    if (result.verdict !== "match" || result.cid.status !== "match")
      throw new Error(`${result.verdict}, CID ${result.cid.status}`);
    records.push({
      registry: caip10,
      subjectId: v.subjectId,
      version: v.version,
      cid: cidToString(v.cid),
      publisher: v.publisher,
      publishedAt: Number(v.publishedAt),
      digest: v.contentHash.digest,
      digestAlgorithm: v.contentHash.algorithm,
      payload: parseProfileJson(new TextDecoder().decode(bytes)),
    });
  } catch (e) {
    issues.push(`sequence ${v.sequence}: ${e.message}`);
  }
});

const result = exportLinkedArt(records, { baseUri, contentUrl: (cid) => `${gateway}${cid}` });
for (const doc of result.documents) {
  const file = join(out, `${doc.id.slice(baseUri.length)}.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "report.json"), `${JSON.stringify({ skipped: result.skipped, notes: result.notes }, null, 2)}\n`);

const byType = {};
for (const d of result.documents) byType[d.type] = (byType[d.type] ?? 0) + 1;
console.log(`registry ${registry} at block ${blockNumber}, release ${releaseId}: ${versions.length} versions`);
console.log(`versions that match: ${records.length} of ${versions.length}`);
console.log(
  `documents: ${result.documents.length} (${Object.entries(byType)
    .sort()
    .map(([t, n]) => `${n} ${t}`)
    .join(", ")})`,
);
console.log(`skipped: ${result.skipped.length}, notes: ${result.notes.length}, written to ${out}/`);
for (const i of issues.sort()) console.log(`  issue: ${i}`);
if (issues.length) process.exitCode = 1;
