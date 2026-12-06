// SPDX-License-Identifier: Apache-2.0
// A registry on a chain the package does not list: FORK=1 pnpm test:fork
// A fresh Anvil chain with chain ID 424242, not a fork, which has no Multicall3. A registry of build
// v1.0.0-beta.3 is deployed there from test/fixtures by an Anvil dev account, which publishes one
// record with a label over beta.1's 128-byte limit. The package reads it with makeClient's chain ID
// and RPC URL alone, first at the finalized block and then at the latest. The owner then deletes the
// version and publishes another of a new record type. Nothing reaches a public network.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bytesToHex,
  createWalletClient,
  defineChain,
  http,
  keccak256,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { provenanceRegistryAbi as abi } from "../../src/abi/provenanceRegistry.js";
import { encodeAction, literalId, type Action } from "../../src/actions.js";
import { rawCidV1 } from "../../src/cid.js";
import { makeClient, readBlockNumber } from "../../src/client.js";
import { readCurrentVersion } from "../../src/current.js";
import { checkRegistry, iterateAllVersions, readOverview, readReleases } from "../../src/registry.js";
import { PROFILE_CANONICALIZATIONS } from "../../src/verify.js";
import { startLocalChain } from "../fork-helpers.js";

const run = process.env["FORK"] === "1" ? describe : describe.skip;
const CHAIN_ID = 424242;
const KEY: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // Anvil dev account 1, unlocked
const Z = `0x${"00".repeat(32)}` as Hex;
// 200 bytes: over the 128 that beta.1 takes, within beta.3's 256.
const LABEL = `Version 1 ${"x".repeat(190)}`;
const fixture = JSON.parse(
  readFileSync(join(__dirname, "..", "fixtures", "ProvenanceRegistry.v1.0.0-beta.3.creation.json"), "utf8"),
) as { creationCode: Hex; runtimeCodeHash: Hex };

run("a registry on a chain the package does not list", () => {
  let node: { url: string; stop(): Promise<void> };
  let finalized: PublicClient;
  let latest: PublicClient;
  let registry: Address;
  const chain = () =>
    defineChain({
      id: CHAIN_ID,
      name: "Local test chain",
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: { default: { http: [node.url] } },
    });
  const wallet = () => createWalletClient({ chain: chain(), transport: http(node.url), account: KEY });
  const send = async (action: Action) => {
    const hash = await wallet().sendTransaction({ to: registry, data: encodeAction(action), chain: chain() });
    expect((await latest.waitForTransactionReceipt({ hash })).status).toBe("success");
  };
  const mine = (blocks: number) =>
    fetch(node.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "anvil_mine",
        params: [`0x${blocks.toString(16)}`],
      }),
    });
  const S = keccak256(new TextEncoder().encode("any-chain:1"));
  const record = new TextEncoder().encode('{"v":1}');

  beforeAll(async () => {
    node = await startLocalChain(CHAIN_ID);
    finalized = makeClient(CHAIN_ID, node.url);
    latest = makeClient(CHAIN_ID, node.url, { blockTag: "latest" });
  }, 60_000);
  afterAll(async () => {
    await node?.stop();
  });

  it("builds a client for the chain ID, with no Multicall3", () => {
    expect(finalized.chain?.id).toBe(CHAIN_ID);
    expect(finalized.chain?.contracts?.multicall3).toBeUndefined();
    const withMulticall = makeClient(CHAIN_ID, node.url, {
      multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
    });
    expect(withMulticall.chain?.contracts?.multicall3?.address).toBe(
      "0xcA11bde05977b3631167028862bE2a173976CA11",
    );
  });

  it("deploys and publishes a record", async () => {
    const hash = await wallet().deployContract({
      abi,
      bytecode: fixture.creationCode,
      args: [KEY],
      chain: chain(),
    });
    registry = (await latest.waitForTransactionReceipt({ hash })).contractAddress!;
    const jcs = PROFILE_CANONICALIZATIONS["RFC8785_JCS"]!;
    await send({ kind: "registerCanonicalization", literal: "RFC8785_JCS", specCid: jcs.specCid });
    await send({ kind: "registerRecordType", literal: "ANY_DOCUMENT" });
    const schemaDoc = new TextEncoder().encode("{}");
    const jcsId = literalId("RFC8785_JCS");
    await send({
      kind: "registerSchema",
      literal: "ANY_DOCUMENT_V1",
      documentHash: { algorithm: 1, digest: keccak256(schemaDoc), canonicalizationId: jcsId },
      cid: bytesToHex(rawCidV1(schemaDoc)),
      document: "0x",
    });
    await send({
      kind: "openRelease",
      header: {
        manifestCid: bytesToHex(rawCidV1(schemaDoc)),
        manifestHash: { algorithm: 1, digest: keccak256(schemaDoc), canonicalizationId: jcsId },
        rootCid: "0x",
        arweaveId: Z,
        sourceCommit: `0x${"00".repeat(20)}`,
        label: "Release 1",
      },
    });
    await send({
      kind: "publish",
      releaseId: 1,
      records: [
        {
          subjectId: S,
          recordType: literalId("ANY_DOCUMENT"),
          schemaId: literalId("ANY_DOCUMENT_V1"),
          contentHash: { algorithm: 1, digest: keccak256(record), canonicalizationId: jcsId },
          effectiveAt: 1795353444n,
          cid: bytesToHex(rawCidV1(record)),
          arweaveId: Z,
          label: LABEL,
          expectedVersion: 0,
        },
      ],
    });
    await send({ kind: "sealRelease", releaseId: 1, expectedRecordCount: 1 });
  }, 120_000);

  it("reads the finalized block by default, where the registry is not yet", async () => {
    // Anvil finalizes the block 64 below its latest.
    expect(await readBlockNumber(finalized)).toBe(0n);
    expect(await readBlockNumber(latest)).toBeGreaterThan(0n);
    expect((await checkRegistry(finalized, registry, { chainId: CHAIN_ID })).hasCode).toBe(false);
    expect((await checkRegistry(latest, registry, { chainId: CHAIN_ID })).build?.name).toBe("v1.0.0-beta.3");
  }, 60_000);

  it("reads the registry at the finalized block once its blocks are final", async () => {
    await mine(70);
    const block = await readBlockNumber(finalized);
    expect(block).toBeGreaterThan(0n);
    const check = await checkRegistry(finalized, registry, { chainId: CHAIN_ID });
    expect(check.build?.name).toBe("v1.0.0-beta.3");
    const overview = await readOverview(finalized, registry, { chainId: CHAIN_ID });
    expect(overview).toMatchObject({
      owner: KEY,
      subjectCount: 1,
      releaseCount: 1,
      canonicalizationCount: 1,
    });
    const [release] = await readReleases(finalized, registry, 1);
    expect(release).toMatchObject({ isSealed: true, recordCount: 1, label: "Release 1" });
    const versions = [];
    for await (const chunk of iterateAllVersions(finalized, registry, overview.subjectCount))
      versions.push(...chunk);
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ subjectId: S, version: 1, label: LABEL });
    const current = await readCurrentVersion(finalized, registry, S);
    expect(current).toMatchObject({ method: "findCurrent", status: "found", block });
  }, 60_000);

  it("shows a new version at the latest block before it is final", async () => {
    await send({ kind: "deleteVersion", subjectId: S, version: 1, reasonDigest: keccak256(record) });
    expect(await readCurrentVersion(latest, registry, S)).toMatchObject({
      status: "none",
      reason: "NoCurrentVersion",
    });
    expect(await readCurrentVersion(finalized, registry, S)).toMatchObject({ status: "found" });
  }, 60_000);

  it("keeps a version's record type apart from the type the owner set later", async () => {
    // No version of S is live, so the owner may publish one of another type (rule PUB-6).
    await send({ kind: "registerRecordType", literal: "OTHER_DOCUMENT" });
    const jcsId = literalId("RFC8785_JCS");
    const header = new TextEncoder().encode("{}");
    await send({
      kind: "openRelease",
      header: {
        manifestCid: bytesToHex(rawCidV1(header)),
        manifestHash: { algorithm: 1, digest: keccak256(header), canonicalizationId: jcsId },
        rootCid: "0x",
        arweaveId: Z,
        sourceCommit: `0x${"00".repeat(20)}`,
        label: "Release 2",
      },
    });
    const second = new TextEncoder().encode('{"v":2}');
    await send({
      kind: "publish",
      releaseId: 2,
      records: [
        {
          subjectId: S,
          recordType: literalId("OTHER_DOCUMENT"),
          schemaId: literalId("ANY_DOCUMENT_V1"),
          contentHash: { algorithm: 1, digest: keccak256(second), canonicalizationId: jcsId },
          effectiveAt: 1795353445n,
          cid: bytesToHex(rawCidV1(second)),
          arweaveId: Z,
          label: "Version 2",
          expectedVersion: 1,
        },
      ],
    });
    const versions = [];
    for await (const chunk of iterateAllVersions(latest, registry, 1)) versions.push(...chunk);
    expect(versions.map((v) => [v.version, v.deleted, v.recordType, v.subjectRecordType])).toEqual([
      [1, true, undefined, literalId("OTHER_DOCUMENT")],
      [2, false, literalId("OTHER_DOCUMENT"), literalId("OTHER_DOCUMENT")],
    ]);
    // Version 1's RecordPublished event still carries the type it was published under.
    const [first] = await latest.getContractEvents({
      address: registry,
      abi,
      eventName: "RecordPublished",
      args: { subjectId: S },
      fromBlock: 0n,
      toBlock: "latest",
    });
    expect(first?.args.recordType).toBe(literalId("ANY_DOCUMENT"));
  }, 120_000);
});
