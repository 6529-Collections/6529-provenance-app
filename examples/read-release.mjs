// SPDX-License-Identifier: Apache-2.0
// Reads one release of a registry for the export examples (export-lido.mjs, export-premis.mjs): every
// version in it, fetched by its own CID and checked against the registry's digest, canonical form and
// CID, with the chain facts the exports take. A body whose digest does not match is refused on its
// hash before anything parses it. A version that does not match is left out and listed in `issues`,
// so no unchecked bytes reach an export. A version whose payload the strict parser refuses, or that
// lacks the types the exports read (payloadShapeProblem), is listed in `issues` and still passed on,
// with `payload` null when it does not parse: an export leaves it out, lists it in `omitted`, and no
// older version stands in for it.
//
// Settings, all optional: RPC_URL or SEPOLIA_RPC_URL (default: PublicNode's public Sepolia
// endpoint), CHAIN_ID (default 11155111), REGISTRY (default: the package's registry pin), RELEASE
// (default 1), BLOCK (default: the finalized block) and FROM_BLOCK, the first block searched for
// publish and seal events, which give the transaction hashes. FROM_BLOCK defaults to 12229904, the
// block that deployed the pinned registry, when REGISTRY is not set; otherwise transaction hashes
// are left out unless FROM_BLOCK is set.
import {
  acceptVerified,
  canonicalizationAliasesFor,
  canonicalizationKindFor,
  cidToString,
  fetchContent,
  fetchFileIndex,
  makeClient,
  parseProfileJson,
  payloadShapeProblem,
  provenanceRegistryAbi,
  readAllVersions,
  readBlockNumber,
  readOverview,
  readRegistrations,
  registryPins,
  verifyBytes,
} from "../dist/index.js";

const CHAIN_ID = Number(process.env.CHAIN_ID ?? 11155111);

/** Runs `work` on each item, `width` at a time. */
async function eachLimited(items, width, work) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

export async function readRelease() {
  const rpc = process.env.RPC_URL ?? process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
  const registry = process.env.REGISTRY ?? registryPins[0].registry;
  const releaseId = Number(process.env.RELEASE ?? 1);
  const fromBlock = process.env.FROM_BLOCK
    ? BigInt(process.env.FROM_BLOCK)
    : process.env.REGISTRY
      ? undefined
      : 12229904n;
  const client = makeClient(CHAIN_ID, rpc);
  const blockNumber = process.env.BLOCK ? BigInt(process.env.BLOCK) : await readBlockNumber(client);
  const read = (functionName, args = []) =>
    client.readContract({ address: registry, abi: provenanceRegistryAbi, functionName, args, blockNumber });

  const overview = await readOverview(client, registry, { chainId: CHAIN_ID, blockNumber });
  const regs = await readRegistrations(client, registry, overview, blockNumber);
  const aliases = canonicalizationAliasesFor(CHAIN_ID, registry);
  const header = await read("getRelease", [releaseId]);
  // Every owner the registry has had, with the time each became owner: the authorizer of an event is
  // the owner at its time, not the owner at the block read.
  const ownerCount = Number(await read("ownerCount"));
  const owners = [];
  for (let i = 0; i < ownerCount; i++) {
    const o = await read("ownerAt", [BigInt(i)]);
    owners.push({ owner: o.owner, since: Number(o.since) });
  }
  const versions = (await readAllVersions(client, registry, overview.subjectCount, undefined, blockNumber)).filter(
    (v) => v.releaseId === releaseId,
  );

  // Transaction hashes, from the publish and seal events.
  const txOf = new Map();
  let sealTx;
  if (fromBlock !== undefined) {
    const logs = await client.getContractEvents({
      address: registry,
      abi: provenanceRegistryAbi,
      eventName: "RecordPublished",
      args: { releaseId },
      fromBlock,
      toBlock: blockNumber,
    });
    for (const l of logs) txOf.set(`${l.args.subjectId}/${l.args.record.version}`, l.transactionHash);
    const sealed = await client.getContractEvents({
      address: registry,
      abi: provenanceRegistryAbi,
      eventName: "ReleaseSealed",
      args: { releaseId },
      fromBlock,
      toBlock: blockNumber,
    });
    sealTx = sealed.at(-1)?.transactionHash;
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
        { accept: acceptVerified(expected, { kind }) },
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
        cid: cidToString(v.cid),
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
  // Release order, so two runs give the same document whatever order the fetches finished in.
  const sequence = new Map(versions.map((v) => [`${v.subjectId}/${v.version}`, v.sequence]));
  records.sort((a, b) => sequence.get(`${a.subjectId}/${a.version}`) - sequence.get(`${b.subjectId}/${b.version}`));

  // The file index the release names in rootCid. An export takes file fixity from it only when
  // fetchFileIndex verified its bytes against the CID and its format; otherwise fileIndex stays
  // undefined and the reason is an issue.
  let fileIndex;
  if (header.rootCid && header.rootCid !== "0x") {
    try {
      const index = await fetchFileIndex(header.rootCid);
      if (index.status === "verified") fileIndex = index.index;
      else for (const p of index.problems) issues.push(`file index ${index.status}: ${p}`);
    } catch (e) {
      issues.push(`file index: ${e.message}`);
    }
  }

  return {
    registry,
    caip10: `eip155:${CHAIN_ID}:${registry.toLowerCase()}`,
    blockNumber,
    owners,
    release: {
      id: releaseId,
      recordCount: header.recordCount,
      sealedAt: header.isSealed ? Number(header.sealedAt) : undefined,
      sealedBy: header.isSealed ? header.sealedBy : undefined,
      rootCid: fileIndex === undefined ? undefined : cidToString(header.rootCid),
      transactionHash: sealTx,
    },
    versions: versions.length,
    records,
    fileIndex,
    issues: issues.sort(),
  };
}
