// SPDX-License-Identifier: Apache-2.0
// Writes IIIF Presentation 3.0 Manifests and Collections for a registry's current catalog, or for one
// release, from the chain and IPFS alone, with the built package.
//
//   pnpm build
//   node examples/export-iiif.mjs                      # the Museum's mainnet catalog
//   RELEASE=1 node examples/export-iiif.mjs            # only the versions release 1 published
//   node examples/export-iiif.mjs --out ./iiif         # write somewhere else (default ./iiif-out)
//   node examples/export-iiif.mjs --provider-id https://example.org/   # name the provider Agent
//
// Settings, all optional: IIIF_BASE_URI, where the files will be served (default
// http://localhost:8080/, so `npx http-server ./iiif-out -p 8080 --cors` serves them as written),
// IPFS_GATEWAYS (a comma-separated list of gateway URLs to fetch records and images from, such as
// http://127.0.0.1:8080 for your own IPFS node, in place of the package's default gateways),
// GATEWAY (the prefix of image links in the manifests; default the first IPFS_GATEWAYS entry
// followed by /ipfs/, or https://media.6529.io/ipfs/ without IPFS_GATEWAYS),
// CHAIN_ID, RPC_URL and REGISTRY (default: the 6529 Network Museum's registry on Ethereum mainnet;
// network.mjs gives the rules), RELEASE (default: the current catalog), BLOCK (default: the
// finalized block) and IIIF_PROVIDER_ID, an http(s) URI that identifies the institution, which
// --provider-id overrides.
// Without one the files carry no `provider`: the registry names the institution but gives no such
// URI.
//
// By default it reads the current catalog: each subject's current version, the newest one not
// deleted, whatever release published it (catalogVersions), so a work corrected in a later release
// is read with the artists and other records it names. Every record is checked against its digest,
// canonical form and CID before it is mapped. A payload that lacks the types the export reads
// (payloadShapeProblem) is a problem, and goes to the build as its subject's newest version, which
// the build skips. Every image is checked against the SHA-256 and size its record gives before it
// is measured. Each file is written only at a path of the form the build gives, under the output
// folder. It exits 1 if any check fails.
import { createHash } from "node:crypto";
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
  hex,
  legacyRegistries,
  makeClient,
  parseCidV1,
  parseIpfsGateways,
  parseProfileJson,
  payloadShapeProblem,
  publicRpc,
  readAllVersions,
  readBlockNumber,
  readOverview,
  readRegistrations,
  registryPins,
  verifyBytes,
} from "../dist/index.js";
import { buildIiif, iiifImageNeeds, imageSize } from "../dist/iiif.js";
import { networkSettingsOrExit } from "./network.mjs";

const {
  chainId: CHAIN_ID,
  rpc,
  host,
  registry,
} = networkSettingsOrExit(process.env, { registryPins, legacyRegistries, publicRpc });
const releaseId = process.env.RELEASE ? Number(process.env.RELEASE) : undefined;
const ipfsGateways = parseIpfsGateways(process.env.IPFS_GATEWAYS);
const baseUri = process.env.IIIF_BASE_URI ?? "http://localhost:8080/";
// Image links use the first gateway the images are fetched from, unless GATEWAY names a prefix.
const gateway = process.env.GATEWAY ?? `${(ipfsGateways ?? DEFAULT_IPFS_GATEWAYS)[0]}/ipfs/`;
const flag = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const outDir = flag("--out", "iiif-out");
const providerId = flag("--provider-id", process.env.IIIF_PROVIDER_ID || undefined);
if (!outDir || outDir.startsWith("--") || (process.argv.includes("--provider-id") && (!providerId || providerId.startsWith("--")))) {
  console.error("usage: node examples/export-iiif.mjs [--out <folder>] [--provider-id <http(s) URI>]");
  process.exit(2);
}
// buildIiif refuses a bad base URI, gateway or provider id; find out before reading the chain.
try {
  buildIiif([], { baseUri, registry: "", imageSizes: new Map(), gateway, providerId });
} catch (e) {
  console.error(e.message);
  process.exit(2);
}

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

const problems = [];
const records = [];
await eachLimited(versions, 8, async (v) => {
  try {
    const canon = regs.canonicalizations.find((c) => c.id === v.contentHash.canonicalizationId);
    if (!canon) throw new Error("canonicalization not registered");
    const expected = { algorithm: v.contentHash.algorithm, digest: v.contentHash.digest, cid: v.cid };
    const kind = canonicalizationKindFor(canon, aliases);
    // A body whose digest does not match is refused on its hash, before anything parses it.
    const { bytes } = await fetchContent(
      { cid: v.cid, arweaveId: v.arweaveId },
      { accept: acceptVerified(expected, { kind }), ipfsGateways },
    );
    const check = verifyBytes(bytes, expected, { kind });
    if (check.verdict !== "match" || check.cid.status !== "match")
      throw new Error(`${check.verdict}, CID ${check.cid.status}`);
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
      problems.push(`sequence ${v.sequence}: the payload is not profile JSON: ${e.message}`);
    }
    const shape = parsed ? payloadShapeProblem(payload) : undefined;
    if (shape) problems.push(`sequence ${v.sequence}: ${shape}`);
    records.push({
      payload,
      subjectId: v.subjectId,
      version: v.version,
      cid: cidToString(v.cid),
      digest: v.contentHash.digest,
      digestAlgorithm: v.contentHash.algorithm,
    });
  } catch (e) {
    problems.push(`sequence ${v.sequence}: ${e.message}`);
  }
});
console.log(
  `registry ${registry} on chain ${CHAIN_ID} through ${host} at block ${blockNumber}, ${releaseId === undefined ? "the current catalog" : `release ${releaseId}`}`,
);
console.log(`image links: ${gateway}${process.env.GATEWAY === undefined ? " (set GATEWAY for another prefix)" : ""}`);
console.log(`records: ${records.length} of ${versions.length} match their digest, canonical form and CID`);

const needs = iiifImageNeeds(records);
const sizes = new Map();
await eachLimited(needs, 8, async (n) => {
  try {
    const { bytes } = await fetchContent(
      { cid: hex(parseCidV1(n.cid)) },
      { maxBytes: 174 * 1024 * 1024, ipfsGateways },
    );
    const sha = "0x" + createHash("sha256").update(bytes).digest("hex");
    if (sha !== n.sha256.toLowerCase()) throw new Error(`SHA-256 ${sha}, the record says ${n.sha256}`);
    if (bytes.length !== n.bytes) throw new Error(`${bytes.length} bytes, the record says ${n.bytes}`);
    const size = imageSize(bytes);
    if (!size) throw new Error(`cannot read the size of this ${n.mediaType}`);
    sizes.set(n.cid, size);
  } catch (e) {
    problems.push(`${n.localId} ${n.cid}: ${e.message}`);
  }
});
console.log(`images: ${sizes.size} of ${needs.length} match their SHA-256 and size, and were measured`);

const built = buildIiif(records, {
  baseUri,
  registry: `eip155:${CHAIN_ID}:${registry.toLowerCase()}`,
  imageSizes: sizes,
  gateway,
  providerId,
});
// The build names each file by a subject ID from the chain. A path of any other form is not
// written, so no text can place a file outside the output folder.
const write = (path, json) => {
  if (!/^(manifest|collection)\/(0x[0-9a-f]{64}|index)\.json$/.test(path)) {
    problems.push(`${path.slice(0, 120)}: not a path the build gives; not written`);
    return;
  }
  const file = join(outDir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
};
for (const f of [...built.manifests, ...built.collections]) write(f.path, f.json);
write(built.index.path, built.index.json);
console.log(providerId ? `provider ${providerId}` : "no provider: set IIIF_PROVIDER_ID or --provider-id to name one");
const canvases = built.manifests.reduce((n, m) => n + m.json.items.length, 0);
console.log(
  `wrote ${built.manifests.length} manifests (${canvases} canvases), ${built.collections.length} collections ` +
    `and ${built.index.path} to ${outDir}`,
);
for (const s of built.skipped) console.log(`  skipped ${s.localId}${s.cid ? ` ${s.cid}` : ""}: ${s.reason}`);
for (const p of problems.sort()) console.log(`  problem: ${p}`);
console.log(problems.length === 0 ? "OK" : "NOT OK");
if (problems.length > 0) process.exitCode = 1;
