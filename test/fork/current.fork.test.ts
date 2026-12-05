// SPDX-License-Identifier: Apache-2.0
// readCurrentVersion on an Anvil fork of Sepolia: FORK=1 pnpm test:fork
// A registry of build v1.0.0-beta.1 is deployed on the fork from test/fixtures, owned by one of
// Anvil's unlocked dev accounts, which publishes and deletes there. The earlier Sepolia catalog
// registry, of test build 1, covers the fallback to current. Nothing reaches Sepolia.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bytesToHex,
  concat,
  createWalletClient,
  encodeFunctionData,
  slice,
  http,
  keccak256,
  sha256,
  toHex,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { provenanceRegistryAbi as abi } from "../../src/abi/provenanceRegistry.js";
import { encodeAction, literalId, type Action, type RecordInput } from "../../src/actions.js";
import { rawCidV1 } from "../../src/cid.js";
import { makeClient } from "../../src/client.js";
import { anvil } from "../../src/config/chains.js";
import { legacyRegistries } from "../../src/config/registries.js";
import { readCurrentVersion } from "../../src/current.js";
import { readReleaseLabel, readVersionLabel } from "../../src/labels.js";
import { readBuild } from "../../src/registry.js";
import museum from "../fixtures/museum-vectors.json" with { type: "json" };
import { startFork, type Fork } from "../fork-helpers.js";

const run = process.env["FORK"] === "1" ? describe : describe.skip;
const KEY: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // Anvil dev account 1, unlocked
const Z = `0x${"00".repeat(32)}` as Hex;
const fixture = JSON.parse(
  readFileSync(join(__dirname, "..", "fixtures", "ProvenanceRegistry.v1.0.0-beta.1.creation.json"), "utf8"),
) as { creationCode: Hex; runtimeCodeHash: Hex };

let fork: Fork;

run("current version on a fork", () => {
  let client: PublicClient;
  let registry: Address;
  const wallet = () => createWalletClient({ chain: anvil, transport: http(fork.url), account: KEY });
  const send = async (action: Action) => {
    const hash = await wallet().sendTransaction({ to: registry, data: encodeAction(action), chain: anvil });
    const receipt = await client.waitForTransactionReceipt({ hash });
    expect(receipt.status).toBe("success");
  };
  const S = keccak256(toHex("fork-current:1"));

  beforeAll(async () => {
    fork = await startFork();
    // The tests read what they have just sent, so they read the latest block.
    client = makeClient(31337, fork.url, { blockTag: "latest" });
  }, 120_000);
  afterAll(async () => {
    await fork?.stop();
  });

  it("deploys build v1.0.0-beta.1 from the fixture, and knows its code", async () => {
    const hash = await wallet().deployContract({
      abi,
      bytecode: fixture.creationCode,
      args: [KEY],
      chain: anvil,
    });
    const receipt = await client.waitForTransactionReceipt({ hash });
    registry = receipt.contractAddress!;
    const code = await client.getCode({ address: registry });
    expect(keccak256(code!)).toBe(fixture.runtimeCodeHash);
    expect((await readBuild(client, registry))?.name).toBe("v1.0.0-beta.1");
  }, 120_000);

  it("pages findCurrent past deleted versions at one block, and agrees with current", async () => {
    const jcs = literalId("RFC8785_JCS");
    await send({ kind: "registerCanonicalization", literal: "RFC8785_JCS", specCid: "0x" });
    await send({ kind: "registerRecordType", literal: "FORK_DOCUMENT" });
    const schemaDoc = new TextEncoder().encode("{}");
    await send({
      kind: "registerSchema",
      literal: "FORK_DOCUMENT_V1",
      documentHash: { algorithm: 1, digest: keccak256(schemaDoc), canonicalizationId: jcs },
      cid: bytesToHex(rawCidV1(schemaDoc)),
      document: "0x",
    });
    const manifest = new TextEncoder().encode("{}");
    const header = {
      manifestCid: bytesToHex(rawCidV1(manifest)),
      manifestHash: { algorithm: 1, digest: keccak256(manifest), canonicalizationId: jcs },
      rootCid: "0x" as Hex,
      arweaveId: Z,
      sourceCommit: `0x${"00".repeat(20)}` as Hex,
    };
    // The release label is the bytes "A", 0xff, "B", which are not UTF-8. They are encoded with
    // `label` typed as bytes, which ABI-encodes as a string does, behind the selector of the real
    // openRelease. The contract stores the bytes as given.
    const openAbi = JSON.parse(
      JSON.stringify(abi.filter((x) => x.type === "function" && x.name === "openRelease")).replace(
        '{"internalType":"string","name":"label","type":"string"}',
        '{"internalType":"bytes","name":"label","type":"bytes"}',
      ),
    ) as Abi;
    const selector = slice(encodeAction({ kind: "openRelease", header: { ...header, label: "" } }), 0, 4);
    const args = encodeFunctionData({
      abi: openAbi,
      functionName: "openRelease",
      args: [{ ...header, label: "0x41ff42" }],
    });
    const openData = concat([selector, slice(args, 4)]);
    const opened = await wallet().sendTransaction({ to: registry, data: openData, chain: anvil });
    expect((await client.waitForTransactionReceipt({ hash: opened })).status).toBe("success");
    const records: RecordInput[] = Array.from({ length: 6 }, (_, i) => {
      const bytes = new TextEncoder().encode(`{"v":${i + 1}}`);
      return {
        subjectId: S,
        recordType: literalId("FORK_DOCUMENT"),
        schemaId: literalId("FORK_DOCUMENT_V1"),
        contentHash: { algorithm: 2, digest: sha256(bytes), canonicalizationId: jcs },
        effectiveAt: 1795353444n,
        cid: bytesToHex(rawCidV1(bytes)),
        arweaveId: Z,
        label: `Version ${i + 1}`,
        expectedVersion: i,
      };
    });
    await send({ kind: "publish", releaseId: 1, records });
    await send({ kind: "sealRelease", releaseId: 1, expectedRecordCount: 6 });
    await send({
      kind: "deleteVersions",
      subjectId: S,
      fromVersion: 2,
      toVersion: 6,
      reasonDigest: keccak256(toHex("reason")),
    });

    const block = await client.getBlockNumber({ cacheTime: 0 });
    const r = await readCurrentVersion(client, registry, S, { window: 2, blockNumber: block });
    expect(r).toMatchObject({ method: "findCurrent", status: "found", calls: 4, block });
    expect(r.status === "found" && r.version.version).toBe(1);
    const current = await client.readContract({ address: registry, abi, functionName: "current", args: [S] });
    expect(current.version).toBe(1);

    const first = await readCurrentVersion(client, registry, S, {
      window: 2,
      maxCalls: 1,
      blockNumber: block,
    });
    expect(first).toMatchObject({ status: "incomplete", resumeAt: 4 });
    const rest = await readCurrentVersion(client, registry, S, {
      window: 2,
      fromVersion: 4,
      blockNumber: block,
    });
    expect(rest.status === "found" && rest.version.version).toBe(1);

    expect(await readVersionLabel(client, registry, S, 1)).toMatchObject({
      text: "Version 1",
      validUtf8: true,
    });
    // A deleted version's label is cleared from state.
    expect(await readVersionLabel(client, registry, S, 2)).toMatchObject({ bytes: "0x", text: "" });
    expect(await readReleaseLabel(client, registry, 1)).toEqual({
      bytes: "0x41ff42",
      text: "A�B",
      validUtf8: false,
    });
    // viem's own decoding of the same release shows the replacement character and nothing more.
    const release = await client.readContract({
      address: registry,
      abi,
      functionName: "getRelease",
      args: [1],
    });
    expect(release.label).toBe("A�B");
  }, 300_000);

  it("reports no current version with the registry's reason", async () => {
    await send({ kind: "deleteVersion", subjectId: S, version: 1, reasonDigest: keccak256(toHex("reason")) });
    expect(await readCurrentVersion(client, registry, S)).toMatchObject({
      status: "none",
      reason: "NoCurrentVersion",
    });
    expect(await readCurrentVersion(client, registry, keccak256(toHex("never published")))).toMatchObject({
      status: "none",
      reason: "UnknownSubject",
    });
  }, 120_000);

  it("calls current on a registry of test build 1", async () => {
    const pin = legacyRegistries[1]!; // Sepolia Museum catalog registry
    const subjectId = museum.records[0]!.subjectId as Hex;
    const r = await readCurrentVersion(client, pin.registry, subjectId);
    expect(r).toMatchObject({ method: "current", status: "found", calls: 1 });
    const current = await client.readContract({
      address: pin.registry,
      abi,
      functionName: "current",
      args: [subjectId],
      blockNumber: r.block,
    });
    expect(r.status === "found" && r.version).toEqual(current);
  }, 120_000);
});
