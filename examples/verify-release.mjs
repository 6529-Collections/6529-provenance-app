// SPDX-License-Identifier: Apache-2.0
// Checks one release of a registry end to end, from the chain and IPFS alone, with the built package.
//
//   pnpm build
//   node examples/verify-release.mjs                  # release 1 of the Sepolia Museum registry
//   node examples/verify-release.mjs --files          # and every file its rootCid index lists
//
// Settings, all optional: RPC_URL or SEPOLIA_RPC_URL (default: PublicNode's public Sepolia
// endpoint), CHAIN_ID (default 11155111, Sepolia), REGISTRY (default: the package's registry pin),
// RELEASE (default 1) and BLOCK (default: the finalized block; a past block needs an endpoint that
// serves its state). Every read uses one block. For a registry on another EVM chain, set CHAIN_ID,
// RPC_URL and REGISTRY. IPFS_GATEWAYS, a comma-separated list of gateway URLs such as
// http://127.0.0.1:8080 for your own IPFS node, replaces the package's default gateways, in the
// order given.
//
// It prints the registry's build, the release, the manifest reconciliation, and for every version
// in the release whether the bytes fetched by its own CID match the digest, the canonical form and
// the CID. It counts the versions whose hash algorithm is the one their canonicalization page
// names, and says the same of the manifest; a pair the page does not name is reported, not failed.
// With --files it fetches the file index the release names in rootCid and checks its bytes
// against that CID and its format (fetchFileIndex), then checks each listed file's size, SHA-256
// and CID. It exits 1 on any mismatch, failed fetch, or index it could not verify.
import { createHash } from "node:crypto";
import {
  canonicalizationAliasesFor,
  canonicalizationKindFor,
  checkRegistry,
  cidToString,
  fetchContent,
  fetchFileIndex,
  hex,
  makeClient,
  parseCidV1,
  parseIpfsGateways,
  provenanceRegistryAbi,
  readAllVersions,
  readBlockNumber,
  readOverview,
  readRegistrations,
  reconcileRelease,
  registryPins,
  unixfsFileCidV1,
  verifyBytes,
} from "../dist/index.js";

const CHAIN_ID = Number(process.env.CHAIN_ID ?? 11155111);
const rpc = process.env.RPC_URL ?? process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const registry = process.env.REGISTRY ?? registryPins[0].registry;
const releaseId = Number(process.env.RELEASE ?? 1);
const withFiles = process.argv.includes("--files");
const ipfsGateways = parseIpfsGateways(process.env.IPFS_GATEWAYS);

const client = makeClient(CHAIN_ID, rpc);
const blockNumber = process.env.BLOCK ? BigInt(process.env.BLOCK) : await readBlockNumber(client);
const at = { chainId: CHAIN_ID, blockNumber };

// Runs `work` on each item, `width` at a time.
async function eachLimited(items, width, work) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

const build = await checkRegistry(client, registry, at);
console.log(`registry ${registry} at block ${blockNumber}: build ${build.build?.name ?? "unknown"}`);
const overview = await readOverview(client, registry, at);
const regs = await readRegistrations(client, registry, overview, blockNumber);
const aliases = canonicalizationAliasesFor(CHAIN_ID, registry);
const header = await client.readContract({
  address: registry,
  abi: provenanceRegistryAbi,
  functionName: "getRelease",
  args: [releaseId],
  blockNumber,
});
console.log(
  `release ${releaseId}: ${header.recordCount} records, sealed ${header.isSealed}, manifest ${cidToString(header.manifestCid)}`,
);

const manifest = await fetchContent({ cid: header.manifestCid, arweaveId: header.arweaveId }, { ipfsGateways });
const release = await reconcileRelease(client, registry, releaseId, manifest.bytes, { blockNumber });
const members = release.rows.filter((r) => r.member).length;
const located = release.rows.filter((r) => r.locator === "match").length;
console.log(
  `manifest: committed ${release.manifestCommitted}, header CID ${release.headerCid}, reconciled ${release.reconciled}, ` +
    `${members} member rows, ${located} matching locators, ${release.problems.length} problems`,
);
for (const p of release.problems) console.log(`  problem: ${p}`);

const versions = (await readAllVersions(client, registry, overview.subjectCount, undefined, blockNumber)).filter(
  (v) => v.releaseId === releaseId,
);
const issues = [];
let matches = 0;
let paired = 0;
await eachLimited(versions, 8, async (v) => {
  const canon = regs.canonicalizations.find((c) => c.id === v.contentHash.canonicalizationId);
  try {
    if (!canon) throw new Error(`canonicalization ${v.contentHash.canonicalizationId} is not registered`);
    const { bytes } = await fetchContent({ cid: v.cid, arweaveId: v.arweaveId }, { ipfsGateways });
    const result = verifyBytes(
      bytes,
      { algorithm: v.contentHash.algorithm, digest: v.contentHash.digest, cid: v.cid },
      { kind: canonicalizationKindFor(canon, aliases) },
    );
    if (result.verdict === "match" && result.cid.status === "match") matches++;
    else issues.push(`sequence ${v.sequence}: ${result.verdict}, CID ${result.cid.status}`);
    // A pair the canonicalization's page does not name is counted, not failed.
    if (result.pairing === "named") paired++;
  } catch (e) {
    issues.push(`sequence ${v.sequence}: ${e.message}`);
  }
});
console.log(`versions: ${matches} of ${versions.length} match their digest, canonical form and CID`);
console.log(
  `pairs: ${paired} of ${versions.length} use the hash algorithm their canonicalization page names; ` +
    `manifest ${release.manifest.pairing}`,
);

// With --files, the index is untrusted input: nothing in it is used until its bytes give the
// header's rootCid and it follows the file index format.
let index;
if (withFiles) {
  try {
    index = await fetchFileIndex(header.rootCid, { ipfsGateways });
    const root =
      index.layout === "unixfs" ? "dag-pb CIDv1, raw leaves, 1 MiB chunks" : `${index.codec ?? "unknown"} CIDv1`;
    const size = index.size === undefined ? "" : `, ${index.size} bytes`;
    console.log(`index: ${index.status} (${root}${size}${index.status === "verified" ? ", RFC 8785" : ""})`);
    for (const p of index.problems) issues.push(`file index ${index.status}: ${p}`);
  } catch (e) {
    issues.push(`file index: ${e.message}`);
  }
  if (index?.status !== "verified") console.log("files: not checked, because the file index did not verify");
}
const indexVerified = index?.status === "verified";
if (indexVerified) {
  const files = Object.entries(index.index.files);
  let ok = 0;
  let total = 0;
  await eachLimited(files, 8, async ([path, entry]) => {
    try {
      const cid = hex(parseCidV1(entry.cid));
      // fetchContent's own size limit is the guard; 174 MiB is the largest file a single UnixFS
      // root addresses, and the bytes are checked against the index's size after the fetch.
      const { bytes } = await fetchContent({ cid }, { maxBytes: 174 * 1024 * 1024, ipfsGateways });
      const sha = createHash("sha256").update(bytes).digest("hex");
      if (bytes.length !== entry.bytes) throw new Error(`${bytes.length} bytes, the index says ${entry.bytes}`);
      if (sha !== entry.sha256) throw new Error(`SHA-256 ${sha}, the index says ${entry.sha256}`);
      if (hex(unixfsFileCidV1(bytes)) !== cid) throw new Error("the bytes do not give the index's CID");
      ok++;
      total += bytes.length;
    } catch (e) {
      issues.push(`${path}: ${e.message}`);
    }
  });
  console.log(`files: ${ok} of ${files.length} match their size, SHA-256 and CID (${total} bytes)`);
}

// Sorted, so two runs over the same state print the same lines whatever order the fetches finished in.
for (const i of issues.sort()) console.log(`  issue: ${i}`);
const good =
  header.isSealed &&
  release.reconciled &&
  release.headerCid === "match" &&
  matches === header.recordCount &&
  versions.length === header.recordCount &&
  (!withFiles || indexVerified) &&
  issues.length === 0;
console.log(good ? "OK" : "NOT OK");
if (!good) process.exitCode = 1;
