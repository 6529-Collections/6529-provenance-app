// SPDX-License-Identifier: Apache-2.0
// End-to-end flows on an Anvil fork of Sepolia, using only the core: FORK=1 pnpm test:fork
// Governance SafeTxs execute through the real test Safe with impersonated owners approving the
// hash; the publisher key is one of Anvil's unlocked dev accounts. Nothing reaches Sepolia.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bytesToHex, keccak256, toHex, type Address, type Hex, type PublicClient } from "viem";
import { legacyGetReleaseAbi } from "../../src/abi/legacy.js";
import { provenanceRegistryAbi as abi } from "../../src/abi/provenanceRegistry.js";
import { literalId, type Action, type RecordInput } from "../../src/actions.js";
import { rawCidV1 } from "../../src/cid.js";
import { makeClient } from "../../src/client.js";
import { legacyRegistries, registryPins } from "../../src/config/registries.js";
import { buildGovernanceSafeTxs, checkBeforeSigning } from "../../src/governance.js";
import { planPublish, sendPlan } from "../../src/publish.js";
import { DESKTOP_FORWARDED_SENDER, eip1193Sender } from "../../src/senders.js";
import { safeAbi } from "../../src/safe.js";
import { sha256 } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { executeOnFork, startFork, type Fork } from "../fork-helpers.js";

const run = process.env["FORK"] === "1" ? describe : describe.skip;
const pin = legacyRegistries[1]!; // Sepolia Museum catalog registry
const KEY: Address = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"; // Anvil dev account 0, unlocked
const Z = `0x${"00".repeat(32)}` as Hex;

let fork: Fork;

const provider = {
  async request({ method, params }: { method: string; params?: readonly unknown[] | object }) {
    const res = await fetch(fork.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: params ?? [] }),
    });
    const json = (await res.json()) as { result?: unknown; error?: { message: string } };
    if (json.error) throw new Error(json.error.message);
    return json.result;
  },
};

run("governance by the Safe, publishing by a key, on a fork", () => {
  let client: PublicClient;
  const forkPin = { ...pin, chainId: 31337 };

  beforeAll(async () => {
    fork = await startFork();
    // The tests read what they have just sent, so they read the latest block.
    client = makeClient(31337, fork.url, { blockTag: "latest" });
  }, 120_000);
  afterAll(async () => {
    await fork?.stop();
  });

  const nonce = async () =>
    (await client.readContract({ address: pin.safe, abi: safeAbi, functionName: "nonce" })) as bigint;
  const owners = async () =>
    (await client.readContract({ address: pin.safe, abi: safeAbi, functionName: "getOwners" })) as Address[];

  it("grants a publisher key with a single high-impact SafeTx", async () => {
    const [g] = buildGovernanceSafeTxs(
      forkPin,
      [{ kind: "setPublisher", publisher: KEY, authorized: true }],
      await nonce(),
    );
    expect(g!.risk).toBe("high");
    expect(g!.tx.operation).toBe(0);
    const check = await checkBeforeSigning(client, forkPin, (await owners())[0]!, g!);
    expect(check.problems).toEqual([]);
    expect(check.nonce).toBe("current");
    const receipt = await executeOnFork(fork, pin.safe, g!.tx, g!.hash);
    expect(receipt.status).toBe("success");
    expect(
      await client.readContract({ address: pin.registry, abi, functionName: "isPublisher", args: [KEY] }),
    ).toBe(true);
  }, 120_000);

  it("reads the successor and the new owner a SafeTx names, and sends nothing", async () => {
    const signer = (await owners())[0]!;
    const n = await nonce();
    const check = async (a: Action) => {
      const [g] = buildGovernanceSafeTxs(forkPin, [a], n);
      return checkBeforeSigning(client, forkPin, signer, g!);
    };
    const nobody = privateKeyToAccount(generatePrivateKey()).address;
    // The Sepolia Museum registry runs v1.0.0, deployed from tag v1.0.0-beta.3, and the test Safe owns it.
    const sepoliaMuseum = registryPins.find((p) => p.chainId === 11155111)!;
    const next = await check({ kind: "declareSuccessor", successor: sepoliaMuseum.registry });
    expect(next.successor).toMatchObject({ hasCode: true, build: "v1.0.0", owner: pin.safe });
    expect(next.problems).toEqual(
      next.successor!.frozen ? ["The successor registry is frozen, so it cannot publish."] : [],
    );
    expect((await check({ kind: "declareSuccessor", successor: nobody })).problems).toEqual([
      `The successor ${nobody} has no code.`,
    ]);
    // The Safe v1.4.1 singleton on Sepolia has code and reports 1.4.1, and owns nothing here.
    const safeSingleton: Address = "0x41675C099F32341bf84BFc5382aF534df5C7461a";
    const toSafe = await check({ kind: "transferOwnership", newOwner: safeSingleton });
    expect(toSafe.newOwner).toMatchObject({ hasCode: true, delegated: false, safeVersion: "1.4.1" });
    expect(toSafe.problems).toEqual([]);
    expect((await check({ kind: "transferOwnership", newOwner: pin.safe })).problems).toEqual([
      "The new owner is already the registry's owner.",
    ]);
    expect((await check({ kind: "transferOwnership", newOwner: nobody })).problems).toEqual([
      `The new owner ${nobody} has no code, so it is not a Safe.`,
    ]);
    expect(await nonce()).toBe(n);
  }, 120_000);

  it("batches registrations through MultiSendCallOnly", async () => {
    const out = buildGovernanceSafeTxs(
      forkPin,
      [
        { kind: "registerCanonicalization", literal: "RAW_BYTES_LF_FORK", specCid: "0x" },
        { kind: "registerRecordType", literal: "FORK_DOCUMENT" },
        {
          kind: "registerSchema",
          literal: "FORK_DOCUMENT_V1",
          documentHash: {
            algorithm: 1,
            digest: keccak256(toHex("{}")),
            canonicalizationId: literalId("RFC8785_JCS"),
          },
          cid: bytesToHex(rawCidV1(new TextEncoder().encode("{}"))),
          document: "0x",
        },
      ],
      await nonce(),
    );
    expect(out).toHaveLength(1);
    expect(out[0]!.tx.operation).toBe(1);
    const receipt = await executeOnFork(fork, pin.safe, out[0]!.tx, out[0]!.hash);
    expect(receipt.status).toBe("success");
    const t = await client.readContract({
      address: pin.registry,
      abi,
      functionName: "recordType",
      args: [literalId("FORK_DOCUMENT")],
    });
    expect((t as { literal: string }).literal).toBe("FORK_DOCUMENT");
  }, 120_000);

  it("publishes a release from the key in calls a Desktop-forwarded wallet can carry", async () => {
    const records: RecordInput[] = Array.from({ length: 40 }, (_, i) => {
      const bytes = new TextEncoder().encode(`# Fork document ${i}\n\nPublished by a key on a fork.\n`);
      return {
        subjectId: keccak256(toHex(`fork:${i}`)),
        recordType: literalId("FORK_DOCUMENT"),
        schemaId: literalId("FORK_DOCUMENT_V1"),
        contentHash: {
          algorithm: 2,
          digest: sha256(bytes),
          canonicalizationId: literalId("RAW_BYTES_LF_FORK"),
        },
        effectiveAt: 1795353444n,
        cid: bytesToHex(rawCidV1(bytes)),
        arweaveId: Z,
        label: `Fork document ${i}, a title of some forty bytes`,
        expectedVersion: 0,
      };
    });
    const manifest = new TextEncoder().encode("{}");
    const plan = await planPublish({
      client,
      chainId: 31337,
      registry: pin.registry,
      from: KEY,
      target: {
        kind: "open",
        header: {
          manifestCid: bytesToHex(rawCidV1(manifest)),
          manifestHash: {
            algorithm: 1,
            digest: keccak256(manifest),
            canonicalizationId: literalId("RFC8785_JCS"),
          },
          rootCid: "0x",
          arweaveId: Z,
          sourceCommit: `0x${"00".repeat(20)}`,
          label: "Fork release",
        },
      },
      records,
      seal: true,
      gasLimit: 30_000_000n,
      capability: DESKTOP_FORWARDED_SENDER,
    });
    const publishes = plan.txs.filter((t) => t.action.kind === "publish");
    expect(plan.txs[0]!.action.kind).toBe("openRelease");
    expect(plan.txs.at(-1)!.action.kind).toBe("sealRelease");
    expect(publishes.length).toBeGreaterThanOrEqual(3);
    for (const t of publishes) expect((t.data.length - 2) / 2).toBeLessThanOrEqual(10 * 1024);

    const sent = await sendPlan(plan, eip1193Sender(provider, DESKTOP_FORWARDED_SENDER, 200));
    expect(sent.hashes.every(Boolean)).toBe(true);
    const releaseId = (await client.readContract({
      address: pin.registry,
      abi,
      functionName: "releaseCount",
    })) as number;
    // The release ID sendPlan read from the opener's ReleaseOpened event is the one on chain.
    expect(sent.releaseId).toBe(releaseId);
    const release = (await client.readContract({
      address: pin.registry,
      // The catalog registry runs test build 1, whose getRelease has no sealedBy.
      abi: legacyGetReleaseAbi,
      functionName: "getRelease",
      args: [releaseId],
    })) as {
      isSealed: boolean;
      recordCount: number;
      openedBy: Address;
    };
    expect(release).toMatchObject({ isSealed: true, recordCount: 40, openedBy: KEY });
  }, 300_000);

  it("resumes a partly filled release and seals it with the full count", async () => {
    const doc = (i: number): RecordInput => {
      const bytes = new TextEncoder().encode(`# Resumed document ${i}\n`);
      return {
        subjectId: keccak256(toHex(`fork-resume:${i}`)),
        recordType: literalId("FORK_DOCUMENT"),
        schemaId: literalId("FORK_DOCUMENT_V1"),
        contentHash: {
          algorithm: 2,
          digest: sha256(bytes),
          canonicalizationId: literalId("RAW_BYTES_LF_FORK"),
        },
        effectiveAt: 1795353444n,
        cid: bytesToHex(rawCidV1(bytes)),
        arweaveId: Z,
        label: `Resumed document ${i}`,
        expectedVersion: 0,
      };
    };
    const manifest = new TextEncoder().encode("{}");
    const base = {
      client,
      chainId: 31337,
      registry: pin.registry,
      from: KEY,
      gasLimit: 30_000_000n,
      capability: DESKTOP_FORWARDED_SENDER,
    };
    const first = await planPublish({
      ...base,
      target: {
        kind: "open",
        header: {
          manifestCid: bytesToHex(rawCidV1(manifest)),
          manifestHash: {
            algorithm: 1,
            digest: keccak256(manifest),
            canonicalizationId: literalId("RFC8785_JCS"),
          },
          rootCid: "0x",
          arweaveId: Z,
          sourceCommit: `0x${"00".repeat(20)}`,
          label: "Fork release, resumed",
        },
      },
      records: [0, 1, 2].map(doc),
      seal: false,
    });
    await sendPlan(first, eip1193Sender(provider, DESKTOP_FORWARDED_SENDER, 200));
    const releaseId = (await client.readContract({
      address: pin.registry,
      abi,
      functionName: "releaseCount",
    })) as number;

    const rest = await planPublish({
      ...base,
      target: { kind: "existing", releaseId },
      records: [3, 4].map(doc),
      seal: true,
    });
    expect(rest.txs.at(-1)!.action).toEqual({ kind: "sealRelease", releaseId, expectedRecordCount: 5 });
    await sendPlan(rest, eip1193Sender(provider, DESKTOP_FORWARDED_SENDER, 200));
    const release = (await client.readContract({
      address: pin.registry,
      // The catalog registry runs test build 1, whose getRelease has no sealedBy.
      abi: legacyGetReleaseAbi,
      functionName: "getRelease",
      args: [releaseId],
    })) as { isSealed: boolean; recordCount: number };
    expect(release).toMatchObject({ isSealed: true, recordCount: 5 });
  }, 300_000);

  it("deletes a version with a single high-impact SafeTx", async () => {
    const subjectId = keccak256(toHex("fork:0"));
    const [g] = buildGovernanceSafeTxs(
      forkPin,
      [{ kind: "deleteVersion", subjectId, version: 1, reasonDigest: keccak256(toHex("reason")) }],
      await nonce(),
    );
    const receipt = await executeOnFork(fork, pin.safe, g!.tx, g!.hash);
    expect(receipt.status).toBe("success");
    const v = (await client.readContract({
      address: pin.registry,
      abi,
      functionName: "getVersion",
      args: [subjectId, 1],
    })) as { deleted: boolean; cid: Hex };
    expect(v).toMatchObject({ deleted: true, cid: "0x" });
  }, 120_000);
});
