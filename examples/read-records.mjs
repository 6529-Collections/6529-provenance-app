// SPDX-License-Identifier: Apache-2.0
// Reads a registry's records for the export examples (export-lido.mjs, export-premis.mjs). By default
// it reads the current catalog: each subject's current version, the newest one not deleted, whatever
// release published it (catalogVersions). RELEASE=n reads the versions one release published
// instead. Every version is fetched by its own CID and checked against the registry's digest,
// canonical form and CID, with the chain facts the exports take. A body whose digest does not match
// is refused on its hash before anything parses it. A version that does not match is left out and
// listed in `issues`, so no unchecked bytes reach an export. A version whose payload the strict
// parser refuses, or that lacks the types the exports read (payloadShapeProblem), is listed in
// `issues` and still passed on, with `payload` null when it does not parse: an export leaves it out,
// lists it in `omitted`, and no older version stands in for it. With RELEASE, a deleted version of the
// release is counted in `deleted` and not fetched, since its deletion cleared its CID and Arweave ID.
// A version with no CID, only an Arweave ID, gets no `cid`. RELEASE names a release the registry has.
// A registry of test build 1 or 2, whose releases have no sealedBy, is read with that build's ABI
// (iterateReleases, and that build's ReleaseSealed for the seal transaction), and its exports name
// no sealer.
//
// The file index comes from the release read, or for the catalog from the newest sealed release
// that names one in rootCid.
//
// Settings, all optional: CHAIN_ID, RPC_URL and REGISTRY (default: the 6529 Network Museum's
// registry on Ethereum mainnet, through PublicNode's public endpoint; CHAIN_ID=11155111 reads the
// Sepolia Museum registry; network.mjs gives the rules), RELEASE (default: the current catalog),
// BLOCK (default: the finalized block), IPFS_GATEWAYS (a comma-separated list of gateway URLs, such
// as http://127.0.0.1:8080 for your own IPFS node, in place of the package's default gateways) and
// FROM_BLOCK, the first block searched for publish and seal events, which give the transaction
// hashes. When REGISTRY is not set, FROM_BLOCK defaults to the block that deployed the network's
// default registry: 26609074 on mainnet, 12271232 on Sepolia. Otherwise transaction hashes are left
// out unless FROM_BLOCK is set.
import {
  acceptVerified,
  catalogVersions,
  canonicalizationAliasesFor,
  canonicalizationKindFor,
  cidToString,
  fetchContent,
  fetchFileIndex,
  iterateReleases,
  legacyRegistries,
  makeClient,
  parseIpfsGateways,
  parseProfileJson,
  payloadShapeProblem,
  provenanceRegistryAbi,
  publicRpc,
  readAllVersions,
  readBlockNumber,
  readBuild,
  readOverview,
  readRegistrations,
  readReleases,
  registryPins,
  releaseHasSealedBy,
  verifyBytes,
} from "../dist/index.js";
import { networkSettingsOrExit } from "./network.mjs";

// ReleaseSealed as test builds 1 and 2 emit it, with no sealedBy, so under another topic.
const LEGACY_RELEASE_SEALED = [
  {
    type: "event",
    name: "ReleaseSealed",
    inputs: [
      { indexed: true, name: "releaseId", type: "uint32" },
      { indexed: false, name: "recordCount", type: "uint32" },
      { indexed: false, name: "sealedAt", type: "uint40" },
    ],
  },
];

const {
  chainId: CHAIN_ID,
  rpc,
  host,
  registry,
  deployBlock,
} = networkSettingsOrExit(process.env, { registryPins, legacyRegistries, publicRpc });

/** Runs `work` on each item, `width` at a time. */
async function eachLimited(items, width, work) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

export async function readRecords() {
  const releaseId = process.env.RELEASE ? Number(process.env.RELEASE) : undefined;
  const ipfsGateways = parseIpfsGateways(process.env.IPFS_GATEWAYS);
  const fromBlock = process.env.FROM_BLOCK ? BigInt(process.env.FROM_BLOCK) : deployBlock;
  const client = makeClient(CHAIN_ID, rpc);
  const blockNumber = process.env.BLOCK ? BigInt(process.env.BLOCK) : await readBlockNumber(client);
  const read = (functionName, args = []) =>
    client.readContract({ address: registry, abi: provenanceRegistryAbi, functionName, args, blockNumber });

  const overview = await readOverview(client, registry, { chainId: CHAIN_ID, blockNumber });
  const n = overview.releaseCount;
  if (releaseId !== undefined && !(Number.isSafeInteger(releaseId) && releaseId >= 1 && releaseId <= n))
    throw new Error(`RELEASE=${process.env.RELEASE}: a release number from 1; the registry has ${n} releases`);
  const regs = await readRegistrations(client, registry, overview, blockNumber);
  const aliases = canonicalizationAliasesFor(CHAIN_ID, registry);
  // Every owner the registry has had, with the time each became owner: the authorizer of an event is
  // the owner at its time, not the owner at the block read.
  const ownerCount = Number(await read("ownerCount"));
  const owners = [];
  for (let i = 0; i < ownerCount; i++) {
    const o = await read("ownerAt", [BigInt(i)]);
    owners.push({ owner: o.owner, since: Number(o.since) });
  }
  const chosen = catalogVersions(
    await readAllVersions(client, registry, overview.subjectCount, undefined, blockNumber),
    { releaseId },
  );
  // catalogVersions keeps a release's deleted versions; they have nothing left to fetch.
  const versions = chosen.filter((v) => !v.deleted);
  // The release whose file index and seal the exports describe: the one read, or for the catalog
  // the newest sealed release that names a file index. iterateReleases and readReleases read each
  // build's form of a release header.
  let indexed = releaseId;
  let header;
  if (releaseId !== undefined) {
    const one = iterateReleases(client, registry, 1, { from: releaseId, blockNumber });
    for await (const [h] of one) header = h;
  } else
    for (const h of (await readReleases(client, registry, overview.releaseCount, blockNumber)).reverse())
      if (h.isSealed && h.rootCid && h.rootCid !== "0x") {
        indexed = h.releaseId;
        header = h;
        break;
      }

  // Transaction hashes, from the publish and seal events.
  const txOf = new Map();
  let sealTx;
  if (fromBlock !== undefined) {
    const logs = await client.getContractEvents({
      address: registry,
      abi: provenanceRegistryAbi,
      eventName: "RecordPublished",
      ...(releaseId === undefined ? {} : { args: { releaseId } }),
      fromBlock,
      toBlock: blockNumber,
    });
    for (const l of logs) txOf.set(`${l.args.subjectId}/${l.args.record.version}`, l.transactionHash);
    if (indexed !== undefined) {
      const withSealedBy = releaseHasSealedBy(await readBuild(client, registry, blockNumber));
      const sealed = await client.getContractEvents({
        address: registry,
        abi: withSealedBy ? provenanceRegistryAbi : LEGACY_RELEASE_SEALED,
        eventName: "ReleaseSealed",
        args: { releaseId: indexed },
        fromBlock,
        toBlock: blockNumber,
      });
      sealTx = sealed.at(-1)?.transactionHash;
    }
  }

  const records = [];
  const issues = [];
  await eachLimited(versions, 8, async (v) => {
    try {
      const canon = regs.canonicalizations.find((c) => c.id === v.contentHash.canonicalizationId);
      if (!canon) throw new Error(`canonicalization ${v.contentHash.canonicalizationId} is not registered`);
      const expected = { algorithm: v.contentHash.algorithm, digest: v.contentHash.digest, cid: v.cid };
      const kind = canonicalizationKindFor(canon, aliases);
      const { bytes } = await fetchContent(
        { cid: v.cid, arweaveId: v.arweaveId },
        { accept: acceptVerified(expected, { kind }), ipfsGateways },
      );
      const result = verifyBytes(bytes, expected, { kind });
      if (!result.verified) throw new Error(`${result.verdict}, CID ${result.cid.status}`);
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
        subjectId: v.subjectId,
        version: v.version,
        payload,
        contentHash: { algorithm: v.contentHash.algorithm, digest: v.contentHash.digest },
        cid: v.cid === "0x" ? undefined : cidToString(v.cid),
        size: bytes.length,
        publisher: v.publisher,
        publishedAt: Number(v.publishedAt),
        transactionHash: txOf.get(`${v.subjectId}/${v.version}`),
        deleted: v.deleted,
      });
    } catch (e) {
      issues.push(`sequence ${v.sequence}: ${e.message}`);
    }
  });
  // Sequence order, so two runs give the same document whatever order the fetches finished in.
  const sequence = new Map(versions.map((v) => [`${v.subjectId}/${v.version}`, v.sequence]));
  records.sort((a, b) => sequence.get(`${a.subjectId}/${a.version}`) - sequence.get(`${b.subjectId}/${b.version}`));

  // The file index the release names in rootCid. An export takes file fixity from it only when
  // fetchFileIndex verified its bytes against the CID and its format; otherwise fileIndex stays
  // undefined and the reason is an issue.
  let fileIndex;
  if (header?.rootCid && header.rootCid !== "0x") {
    try {
      const index = await fetchFileIndex(header.rootCid, { ipfsGateways });
      if (index.status === "verified") fileIndex = index.index;
      else for (const p of index.problems) issues.push(`file index ${index.status}: ${p}`);
    } catch (e) {
      issues.push(`file index: ${e.message}`);
    }
  }

  return {
    registry,
    chainId: CHAIN_ID,
    host,
    caip10: `eip155:${CHAIN_ID}:${registry.toLowerCase()}`,
    blockNumber,
    owners,
    scope: releaseId === undefined ? "the current catalog" : `release ${releaseId}`,
    release:
      header === undefined
        ? undefined
        : {
            id: indexed,
            recordCount: header.recordCount,
            sealedAt: header.isSealed ? Number(header.sealedAt) : undefined,
            // Test builds 1 and 2 record no sealer; iterateReleases gives the zero address there.
            sealedBy: header.isSealed && !/^0x0{40}$/.test(header.sealedBy) ? header.sealedBy : undefined,
            rootCid: fileIndex === undefined ? undefined : cidToString(header.rootCid),
            transactionHash: sealTx,
          },
    versions: versions.length,
    deleted: chosen.length - versions.length,
    records,
    fileIndex,
    issues: issues.sort(),
  };
}
