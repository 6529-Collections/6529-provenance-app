// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { provenanceRegistryAbi } from "../src/abi/provenanceRegistry.js";
import { base32Decode, base32Encode, cidProblem, cidV0ToV1, decodeCidBytes, parseCid } from "../src/cid.js";
import { legacyRegistries } from "../src/config/registries.js";
import {
  buildGovernanceSafeTxs,
  checkBeforeSigning,
  decodeGovernanceSafeTx,
  GovernanceCheckError,
  proposeToTxService,
  safeVersionAtLeast130,
  signCheckedSafeTx,
} from "../src/governance.js";
import { canonicalizeValue } from "../src/jcs.js";
import type { PublishPlan } from "../src/publish.js";
import { eip1193Sender, ReceiptError, STANDARD_SENDER } from "../src/senders.js";
import { ChainMismatchError, checkRegistry, readOverview } from "../src/registry.js";
import { decodeMultiSendTransactions, safeTxHash } from "../src/safe.js";

const pin = legacyRegistries[1]!;
const SIGNER: Address = "0x56ec02E81f5Cd36E49cA5382A5f55a00A4906F94";

describe("CID parsing", () => {
  it("refuses a non-minimal varint", () => {
    expect(() => decodeCidBytes(`0x8100551220${"ab".repeat(32)}`)).toThrow(/minimally/);
  });

  it("refuses a sha2-256 or keccak-256 digest that is not 32 bytes", () => {
    expect(() => decodeCidBytes(`0x01551210${"ab".repeat(16)}`)).toThrow(/32 bytes, not 16/);
    expect(() => decodeCidBytes(`0x01551b10${"ab".repeat(16)}`)).toThrow(/32 bytes, not 16/);
  });

  it("refuses base32 text with leftover bits", () => {
    expect(() => base32Decode("ab")).toThrow(/byte boundary/);
    expect(() => base32Decode("a")).toThrow(/byte boundary/);
    expect(Array.from(base32Decode(base32Encode(Uint8Array.from([1, 2, 3]))))).toEqual([1, 2, 3]);
  });

  it("refuses hex with an odd number of digits", () => {
    expect(() => parseCid("0x123")).toThrow(/odd number/);
  });

  it("mirrors the registry's rule CID-1", () => {
    expect(cidProblem("0x")).toBeUndefined();
    expect(cidProblem(`0x01${"ab".repeat(33)}`)).toBeUndefined();
    expect(cidProblem(`0x01${"ab".repeat(63)}`)).toBeUndefined();
    expect(cidProblem(`0x01${"ab".repeat(32)}`)).toMatch(/33 bytes/);
    expect(cidProblem(`0x01${"ab".repeat(64)}`)).toMatch(/65 bytes/);
    expect(cidProblem(`0x1220${"ab".repeat(32)}`)).toMatch(/0x12/);
  });

  it("converts a CIDv0 to its dag-pb CIDv1", () => {
    const v1 = cidV0ToV1(parseCid("QmUNLLsPACCz1vLxQVkXqqLX5R1X345qqfHbsf67hvA3Nn"));
    expect(decodeCidBytes(v1)).toMatchObject({ version: 1, codecName: "dag-pb", hashName: "sha2-256" });
    expect(cidProblem(v1)).toBeUndefined();
  });
});

describe("edges", () => {
  it("names a truncated MultiSend header", () => {
    expect(() => decodeMultiSendTransactions("0x00ff")).toThrow(/too few for an 85-byte/);
  });

  it("refuses to canonicalize a lone surrogate", () => {
    expect(() => canonicalizeValue("\ud800")).toThrow(/lone surrogate/);
    expect(() => canonicalizeValue({ "\udc00": 1 })).toThrow(/lone surrogate/);
  });

  it("accepts Safe versions from 1.3.0", () => {
    expect(safeVersionAtLeast130("1.4.1")).toBe(true);
    expect(safeVersionAtLeast130("1.3.0")).toBe(true);
    expect(safeVersionAtLeast130("1.2.0")).toBe(false);
    expect(safeVersionAtLeast130(undefined)).toBe(false);
  });
});

const revert = () =>
  new ContractFunctionExecutionError(
    new ContractFunctionRevertedError({ abi: provenanceRegistryAbi, functionName: "x" }),
    {
      abi: provenanceRegistryAbi,
      functionName: "x",
    },
  );

describe("chain and registry checks", () => {
  it("throws ChainMismatchError when the client is on another chain", async () => {
    const client = { getChainId: async () => 1 } as unknown as PublicClient;
    await expect(readOverview(client, pin.registry, { chainId: 11155111 })).rejects.toThrow(
      ChainMismatchError,
    );
    await expect(checkRegistry(client, pin.registry, { chainId: 11155111 })).rejects.toThrow(
      /chain 1, not chain 11155111/,
    );
  });

  it("treats a revert as unsupported but throws a transport error", async () => {
    const base = { getCode: async () => "0x6000", getBlock: async () => ({ number: 5n }) };
    const reverting = {
      ...base,
      readContract: async () => Promise.reject(revert()),
    } as unknown as PublicClient;
    expect((await checkRegistry(reverting, pin.registry)).erc165).toBeUndefined();
    const dropped = {
      ...base,
      readContract: async () => Promise.reject(new Error("fetch failed")),
    } as unknown as PublicClient;
    await expect(checkRegistry(dropped, pin.registry)).rejects.toThrow(/fetch failed/);
  });
});

/**
 * Answers checkBeforeSigning's reads. Its registry code is two bytes, which match no known build:
 * the fork test covers a real build.
 */
function signingClient(o: { chainId?: number; version?: string | Error } = {}) {
  return {
    getChainId: async () => o.chainId ?? pin.chainId,
    getBlockNumber: async () => 1n,
    getCode: async () => "0x6001",
    readContract: async ({ functionName }: { functionName: string }) => {
      switch (functionName) {
        case "owner":
          return pin.safe;
        case "pendingOwner":
          return "0x0000000000000000000000000000000000000000";
        case "getOwners":
          return [SIGNER];
        case "nonce":
          return 19n;
        case "VERSION":
          if (o.version instanceof Error) throw o.version;
          return o.version ?? "1.4.1";
        default:
          throw new Error(functionName);
      }
    },
  } as unknown as PublicClient;
}

describe("checkBeforeSigning", () => {
  const [g] = buildGovernanceSafeTxs(pin, [{ kind: "registerRecordType", literal: "A" }], 19n);

  it("throws before any other read when the client is on another chain", async () => {
    await expect(checkBeforeSigning(signingClient({ chainId: 1 }), pin, SIGNER, g!)).rejects.toThrow(
      ChainMismatchError,
    );
  });

  it("lists unknown registry code, an old or unreadable Safe and a wrong SafeTx hash", async () => {
    const check = await checkBeforeSigning(signingClient({ version: "1.2.0" }), pin, SIGNER, {
      ...g!,
      hash: `0x${"00".repeat(32)}` as Hex,
    });
    expect(check.knownBuild).toBe(false);
    expect(check.problems.join("\n")).toMatch(/matches no known ProvenanceRegistry build/);
    expect(check.problems.join("\n")).toMatch(/version is "1.2.0"/);
    expect(check.problems.join("\n")).toMatch(/is not the hash of this SafeTx/);
    const unreadable = await checkBeforeSigning(signingClient({ version: revert() }), pin, SIGNER, g!);
    expect(unreadable.problems.join("\n")).toMatch(/version is unreadable/);
  });

  it("decides from the calldata signed, not from the actions listed with it", async () => {
    // acceptOwnership checks the pending owner. A SafeTx that grants a key, listed as if it
    // accepted ownership and as normal risk, must be judged by its calldata.
    const [grant] = buildGovernanceSafeTxs(
      pin,
      [{ kind: "setPublisher", publisher: SIGNER, authorized: true }],
      19n,
    );
    const forged = { ...grant!, actions: [{ kind: "acceptOwnership" as const }], risk: "normal" as const };
    const check = await checkBeforeSigning(signingClient(), pin, SIGNER, forged);
    expect(check.decoded.map((c) => c.action.kind)).toEqual(["setPublisher"]);
    expect(check.risk).toBe("high");
    expect(check.problems.join("\n")).toMatch(/not the calls its calldata makes/);
    expect(check.problems.join("\n")).toMatch(/marked normal risk; its calls are high risk/);
    // The owner, not the pending owner, is what a key grant needs, and here it is the Safe.
    expect(check.problems.join("\n")).not.toMatch(/pending owner/);
  });

  it("signs only after the checks pass, and only the SafeTx checked", async () => {
    const signed: unknown[] = [];
    const wallet = {
      request: async ({ params }: { method: string; params?: unknown }) => {
        signed.push(params);
        return "0x99";
      },
    };
    // The stub registry's code matches no known build, so the checks fail and nothing is signed.
    await expect(signCheckedSafeTx(signingClient(), wallet, pin, SIGNER, g!)).rejects.toThrow(
      GovernanceCheckError,
    );
    expect(signed).toHaveLength(0);
  });
});

describe("governance SafeTx shape", () => {
  it("refuses nonces past 2^53 - 1, for the first SafeTx and the last", () => {
    const calls = [
      {
        kind: "deleteSubject" as const,
        subjectId: `0x${"11".repeat(32)}` as Hex,
        reasonDigest: `0x${"22".repeat(32)}` as Hex,
      },
      { kind: "freeze" as const },
    ];
    expect(() => buildGovernanceSafeTxs(pin, calls, -1n)).toThrow(/outside 0 to 2\^53 - 1/);
    expect(() => buildGovernanceSafeTxs(pin, calls, 2n ** 53n - 1n)).toThrow(/pass the largest nonce/);
    expect(buildGovernanceSafeTxs(pin, calls, 2n ** 53n - 2n)).toHaveLength(2);
  });

  it("refuses multiSend calldata that is not in canonical ABI encoding", () => {
    const [batch] = buildGovernanceSafeTxs(
      pin,
      [
        { kind: "registerRecordType", literal: "A" },
        { kind: "registerRecordType", literal: "B" },
      ],
      19n,
    );
    expect(decodeGovernanceSafeTx(pin, batch!.tx)).toHaveLength(2);
    // Trailing bytes after the ABI-encoded argument decode to the same packed calls.
    const padded = { ...batch!.tx, data: `${batch!.tx.data}${"00".repeat(32)}` as Hex };
    expect(() => decodeGovernanceSafeTx(pin, padded)).toThrow(
      /multiSend calldata is not in canonical ABI encoding/,
    );
    expect(safeTxHash(pin.chainId, pin.safe, padded)).not.toBe(batch!.hash);
  });
});

describe("proposeToTxService", () => {
  it("refuses a SafeTx whose hash is not its own", async () => {
    const [g] = buildGovernanceSafeTxs(pin, [{ kind: "registerRecordType", literal: "A" }], 19n);
    await expect(
      proposeToTxService({
        serviceUrl: "https://svc.example",
        pin,
        g: { ...g!, hash: `0x${"00".repeat(32)}` as Hex },
        sender: SIGNER,
        signature: "0x01",
        fetchImpl: (async () => new Response("", { status: 201 })) as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/is not the SafeTx's hash/);
  });
});

describe("eip1193Sender", () => {
  const plan: PublishPlan = {
    chainId: 11155111,
    registry: pin.registry,
    from: SIGNER,
    releaseId: 1,
    block: 1n,
    gasLimit: 30_000_000n,
    capability: STANDARD_SENDER,
    txs: [
      {
        index: 0,
        to: pin.registry,
        data: "0x",
        value: 0n,
        action: { kind: "sealRelease", releaseId: 1, expectedRecordCount: 0 },
        description: "seal",
        records: 0,
        simulatedGasUsed: 1n,
      },
    ],
  };
  const provider = {
    request: async ({ method }: { method: string }) => {
      if (method === "eth_chainId") return "0xaa36a7";
      if (method === "eth_estimateGas") return "0x5208";
      if (method === "eth_sendTransaction") return `0x${"ab".repeat(32)}`;
      if (method === "eth_getTransactionReceipt") return null;
      throw new Error(method);
    },
  };

  it("throws with the hash when no receipt comes in time", async () => {
    const sender = eip1193Sender(provider, STANDARD_SENDER, { pollMs: 1, timeoutMs: 20 });
    await expect(sender.send(plan.txs[0]!, plan)).rejects.toThrow(/No receipt for transaction 1 \(0xabab/);
  });

  it("keeps the deadline while a receipt request hangs, and reports the hash first", async () => {
    const hanging = {
      request: async ({ method }: { method: string }) => {
        if (method === "eth_getTransactionReceipt") return new Promise(() => {});
        return provider.request({ method });
      },
    };
    const submitted: Hex[] = [];
    const sender = eip1193Sender(hanging, STANDARD_SENDER, {
      pollMs: 1,
      timeoutMs: 30,
      onSubmitted: (hash) => submitted.push(hash),
    });
    await expect(sender.send(plan.txs[0]!, plan)).rejects.toThrow(/No receipt for transaction 1 \(0xabab/);
    expect(submitted).toEqual([`0x${"ab".repeat(32)}`]);
  });

  it("carries the hash when the provider rejects the receipt request", async () => {
    const failing = {
      request: async ({ method }: { method: string }) => {
        if (method === "eth_getTransactionReceipt") throw new Error("socket hang up");
        return provider.request({ method });
      },
    };
    const err = (await eip1193Sender(failing, STANDARD_SENDER, { pollMs: 1 })
      .send(plan.txs[0]!, plan)
      .catch((e: unknown) => e)) as ReceiptError;
    expect(err).toBeInstanceOf(ReceiptError);
    expect(err.hash).toBe(`0x${"ab".repeat(32)}`);
    expect(err.message).toMatch(/reading its receipt failed: socket hang up/);
  });

  it("stops when the signal aborts", async () => {
    const controller = new AbortController();
    controller.abort();
    const sender = eip1193Sender(provider, STANDARD_SENDER, { pollMs: 1, signal: controller.signal });
    await expect(sender.send(plan.txs[0]!, plan)).rejects.toThrow(/Stopped waiting/);
  });
});
