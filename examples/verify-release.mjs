// SPDX-License-Identifier: Apache-2.0
// Checks a registry's releases end to end, from the chain and IPFS alone, with the built package.
//
//   pnpm build
//   node examples/verify-release.mjs                  # every sealed release of the Museum's mainnet registry
//   RELEASE=1 node examples/verify-release.mjs        # release 1 only
//   node examples/verify-release.mjs --files          # and every file each release's rootCid index lists
//   CHAIN_ID=11155111 node examples/verify-release.mjs  # the Sepolia Museum registry
//
// Settings, all optional: CHAIN_ID, RPC_URL and REGISTRY (default: the 6529 Network Museum's
// registry on Ethereum mainnet, through PublicNode's public endpoint; network.mjs gives the rules),
// RELEASE (default: every release) and BLOCK (default: the finalized block; a past block needs an
// endpoint that serves its state). Every read uses one block. IPFS_GATEWAYS, a comma-separated list
// of gateway URLs such as http://127.0.0.1:8080 for your own IPFS node, replaces the package's
// default gateways, in the order given.
//
// Its first line names the registry, the chain ID, the RPC endpoint's host, the block and the build.
// Then it prints how many releases the registry has. A registry whose code matches no build
// the package knows ends NOT OK, since the reads assume a known build. For each release it checks, it
// prints the release, the manifest reconciliation, and whether the bytes of every version in the
// release, fetched by the version's own CID, match the digest, the canonical form and the CID. A
// version with no CID is fetched by its Arweave ID and matches on its digest and canonical form, as
// verifyBytes reads it, and so does a manifest whose release header has no manifest CID. A deleted
// version is counted as deleted and not fetched: a deletion clears its CID and Arweave ID and keeps
// its digest, and reconcileRelease accepts its manifest row. It counts the versions whose hash
// algorithm is the one their canonicalization page names, and says the same of the manifest; a pair
// the page does not name is reported, not failed. With --files it fetches the file index each release
// names in rootCid and checks its bytes against that CID and its format (fetchFileIndex), then checks
// each listed file's size, SHA-256 and CID, fetching a file that several releases list once; a release
// with an empty rootCid names no index and is not failed for it. A registry of test build 1 or 2,
// whose releases have no sealedBy, is read with that build's ABI (iterateReleases). Without
// RELEASE, a release that is still open is listed and not checked. The last line gives OK or NOT OK
// and the releases checked, out of all the registry's releases. It exits 1 on an unknown build, any
// mismatch, failed fetch, index it could not verify, or open release that RELEASE names. A failed
// fetch is listed with the reason each location gave.
import { createHash } from "node:crypto";
import {
  canonicalizationAliasesFor,
  canonicalizationKindFor,
  checkRegistry,
  cidToString,
  fetchContent,
  fetchFileIndex,
  hex,
  iterateReleases,
  legacyRegistries,
  makeClient,
  parseCidV1,
  parseIpfsGateways,
  publicRpc,
  readAllVersions,
  readBlockNumber,
  readOverview,
  readRegistrations,
  reconcileRelease,
  registryPins,
  unixfsFileCidV1,
  verifyBytes,
} from "../dist/index.js";
import { networkSettingsOrExit } from "./network.mjs";

const {
  chainId: CHAIN_ID,
  rpc,
  host,
  registry,
} = networkSettingsOrExit(process.env, { registryPins, legacyRegistries, publicRpc });
const only = process.env.RELEASE ? Number(process.env.RELEASE) : undefined;
if (only !== undefined && !(Number.isSafeInteger(only) && only >= 1)) {
  console.error(`RELEASE=${process.env.RELEASE}: a release number is a whole number from 1`);
  process.exit(2);
}
const withFiles = process.argv.includes("--files");
const ipfsGateways = parseIpfsGateways(process.env.IPFS_GATEWAYS);

const client = makeClient(CHAIN_ID, rpc);
const blockNumber = process.env.BLOCK ? BigInt(process.env.BLOCK) : await readBlockNumber(client);
const at = { chainId: CHAIN_ID, blockNumber };

// An error's message, with the reason each location gave when every fetch failed (fetchContent puts
// them on the error as `attempts`).
const why = (e) =>
  e.attempts?.length
    ? `${e.message} (${e.attempts.map((a) => `${a.url}: ${a.error ?? `HTTP ${a.status}`}`).join("; ")})`
    : e.message;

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
console.log(
  `registry ${registry} on chain ${CHAIN_ID} through ${host} at block ${blockNumber}: build ${build.build?.name ?? "unknown"}`,
);
const knownBuild = build.build !== undefined;
const buildIssue = knownBuild
  ? undefined
  : build.hasCode
    ? `the registry's code, hash ${build.codeHash}, matches no ProvenanceRegistry build this package knows`
    : "the registry address holds no code";
// An unknown build may not answer the reads a known one does: say why, and end NOT OK.
const readOrStop = async (read) => {
  try {
    return await read();
  } catch (e) {
    if (knownBuild) throw e;
    console.log(`  issue: ${buildIssue}`);
    console.log(`  issue: the registry could not be read: ${why(e)}`);
    console.log("NOT OK: no release checked");
    process.exit(1);
  }
};
const overview = await readOrStop(() => readOverview(client, registry, at));
const releaseCount = overview.releaseCount;
if (only !== undefined && only > releaseCount) {
  console.error(`RELEASE=${only}: the registry has ${releaseCount} releases`);
  process.exit(2);
}
console.log(
  `releases: ${releaseCount}; checking ${only === undefined ? "every release that is sealed" : `release ${only} only`}`,
);
const regs = await readOrStop(() => readRegistrations(client, registry, overview, blockNumber));
const aliases = canonicalizationAliasesFor(CHAIN_ID, registry);
const allVersions = await readOrStop(() =>
  readAllVersions(client, registry, overview.subjectCount, undefined, blockNumber),
);
const issues = [];
if (buildIssue !== undefined) issues.push(buildIssue);
// Each file a release's index lists, fetched once by CID however many releases list it: its size,
// SHA-256 and whether its bytes give the CID. Only these facts are kept, never the bytes.
const files = new Map();
const fileFacts = (cidText) => {
  if (!files.has(cidText))
    files.set(
      cidText,
      (async () => {
        const cid = hex(parseCidV1(cidText));
        // fetchContent's own size limit is the guard; 174 MiB is the largest file a single UnixFS
        // root addresses, and the bytes are checked against the index's size after the fetch.
        const { bytes } = await fetchContent({ cid }, { maxBytes: 174 * 1024 * 1024, ipfsGateways });
        return {
          size: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          givesCid: hex(unixfsFileCidV1(bytes)) === cid,
        };
      })(),
    );
  return files.get(cidText);
};

// A CID as text, or "none" for the empty bytes of a field that names no CID.
const cidOrNone = (cid) => (!cid || cid === "0x" ? "none" : cidToString(cid));

// One release header. iterateReleases reads it with the ABI of the registry's build, so a release of
// test build 1 or 2, which has no sealedBy, decodes too.
async function readHeader(releaseId) {
  const one = iterateReleases(client, registry, 1, { from: releaseId, blockNumber });
  for await (const [header] of one) return header;
  throw new Error(`release ${releaseId} was not read`);
}

/** Checks one release and prints what it found; returns "open", "good" or "bad". */
async function checkRelease(releaseId) {
  const header = await readHeader(releaseId);
  console.log(
    `release ${releaseId}: ${header.recordCount} records, sealed ${header.isSealed}, manifest ${cidOrNone(header.manifestCid)}`,
  );
  if (!header.isSealed && only === undefined) {
    console.log("  open: not checked");
    return "open";
  }
  const before = issues.length;

  const manifest = await fetchContent({ cid: header.manifestCid, arweaveId: header.arweaveId }, { ipfsGateways });
  const release = await reconcileRelease(client, registry, releaseId, manifest.bytes, { blockNumber });
  const members = release.rows.filter((r) => r.member).length;
  const located = release.rows.filter((r) => r.locator === "match").length;
  console.log(
    `manifest: committed ${release.manifestCommitted}, header CID ${release.headerCid}, reconciled ${release.reconciled}, ` +
      `${members} member rows, ${located} matching locators, ${release.problems.length} problems`,
  );
  for (const p of release.problems) console.log(`  problem: ${p}`);

  const versions = allVersions.filter((v) => v.releaseId === releaseId);
  // A deleted version has no CID or Arweave ID left to fetch by, and nothing to check its bytes with.
  const live = versions.filter((v) => !v.deleted);
  const deleted = versions.length - live.length;
  let matches = 0;
  let withoutCid = 0;
  let paired = 0;
  await eachLimited(live, 8, async (v) => {
    const canon = regs.canonicalizations.find((c) => c.id === v.contentHash.canonicalizationId);
    try {
      if (!canon) throw new Error(`canonicalization ${v.contentHash.canonicalizationId} is not registered`);
      const { bytes } = await fetchContent({ cid: v.cid, arweaveId: v.arweaveId }, { ipfsGateways });
      const result = verifyBytes(
        bytes,
        { algorithm: v.contentHash.algorithm, digest: v.contentHash.digest, cid: v.cid },
        { kind: canonicalizationKindFor(canon, aliases) },
      );
      // verified: the digest and the canonical form match, and the CID matches or there is none.
      if (result.verified) {
        matches++;
        if (result.cid.status === "absent") withoutCid++;
      } else issues.push(`sequence ${v.sequence}: ${result.verdict}, CID ${result.cid.status}`);
      // A pair the canonicalization's page does not name is counted, not failed.
      if (result.pairing === "named") paired++;
    } catch (e) {
      issues.push(`sequence ${v.sequence}: ${why(e)}`);
    }
  });
  console.log(
    `versions: ${matches} of ${live.length} match their digest, canonical form and CID` +
      (withoutCid === 0 ? "" : `, ${withoutCid} of them with no CID, fetched by Arweave ID`) +
      (deleted === 0 ? "" : `; ${deleted} deleted, not fetched`),
  );
  console.log(
    `pairs: ${paired} of ${live.length} use the hash algorithm their canonicalization page names; ` +
      `manifest ${release.manifest.pairing}`,
  );

  // With --files, the index is untrusted input: nothing in it is used until its bytes give the
  // header's rootCid and it follows the file index format.
  let index;
  const namesIndex = Boolean(header.rootCid) && header.rootCid !== "0x";
  if (withFiles && !namesIndex) console.log("files: the release names no file index");
  if (withFiles && namesIndex) {
    try {
      index = await fetchFileIndex(header.rootCid, { ipfsGateways });
      const root =
        index.layout === "unixfs" ? "dag-pb CIDv1, raw leaves, 1 MiB chunks" : `${index.codec ?? "unknown"} CIDv1`;
      const size = index.size === undefined ? "" : `, ${index.size} bytes`;
      console.log(`index: ${index.status} (${root}${size}${index.status === "verified" ? ", RFC 8785" : ""})`);
      for (const p of index.problems) issues.push(`release ${releaseId} file index ${index.status}: ${p}`);
    } catch (e) {
      issues.push(`release ${releaseId} file index: ${why(e)}`);
    }
    if (index?.status !== "verified") console.log("files: not checked, because the file index did not verify");
  }
  const indexVerified = index?.status === "verified";
  if (indexVerified) {
    const entries = Object.entries(index.index.files);
    let ok = 0;
    let total = 0;
    await eachLimited(entries, 8, async ([path, entry]) => {
      try {
        const facts = await fileFacts(entry.cid);
        if (facts.size !== entry.bytes) throw new Error(`${facts.size} bytes, the index says ${entry.bytes}`);
        if (facts.sha256 !== entry.sha256) throw new Error(`SHA-256 ${facts.sha256}, the index says ${entry.sha256}`);
        if (!facts.givesCid) throw new Error("the bytes do not give the index's CID");
        ok++;
        total += facts.size;
      } catch (e) {
        issues.push(`release ${releaseId} ${path}: ${why(e)}`);
      }
    });
    console.log(`files: ${ok} of ${entries.length} match their size, SHA-256 and CID (${total} bytes)`);
  }

  const good =
    header.isSealed &&
    release.reconciled &&
    (release.headerCid === "match" || release.headerCid === "absent") &&
    matches === live.length &&
    versions.length === header.recordCount &&
    (!withFiles || !namesIndex || indexVerified) &&
    issues.length === before;
  return good ? "good" : "bad";
}

const results = [];
for (const id of only === undefined ? Array.from({ length: releaseCount }, (_, i) => i + 1) : [only])
  try {
    results.push({ id, result: await checkRelease(id) });
  } catch (e) {
    // A release whose header, manifest or reconciliation cannot be read counts as bad; the others
    // are still checked, and the summary line still prints.
    issues.push(`release ${id}: ${why(e)}`);
    results.push({ id, result: "bad" });
  }

// Sorted, so two runs over the same state print the same lines whatever order the fetches finished in.
for (const i of issues.sort()) console.log(`  issue: ${i}`);
const checked = results.filter((r) => r.result !== "open");
const open = results.filter((r) => r.result === "open").map((r) => r.id);
const good = knownBuild && checked.length > 0 && checked.every((r) => r.result === "good");
const scope =
  only !== undefined
    ? `release ${only} checked, of the registry's ${releaseCount}`
    : `${checked.length} of the registry's ${releaseCount} releases checked` +
      (open.length === 0 ? "" : `; open, not checked: ${open.map((id) => `release ${id}`).join(", ")}`);
console.log(`${good ? "OK" : "NOT OK"}: ${scope}`);
if (!good) process.exitCode = 1;
