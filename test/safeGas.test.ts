// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  BaseError,
  bytesToHex,
  decodeFunctionData,
  encodeErrorResult,
  encodeFunctionResult,
  hexToBigInt,
  HttpRequestError,
  isAddressEqual,
  keccak256,
  RpcRequestError,
  TimeoutError,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { literalId, type Action } from "../src/actions.js";
import { rawCidV1 } from "../src/cid.js";
import { buildGovernanceSafeTxs } from "../src/governance.js";
import { safeAbi } from "../src/safe.js";
import {
  SAFE_GAS_MARGIN_PERCENT,
  SAFE_SIGNATURE_GAS,
  safeExecutionGas,
  SafeGasError,
} from "../src/safeGas.js";
import { withRetry } from "../src/simulate.js";

// The shape of a batch a community tester's 1-of-1 Safe sent on Sepolia on 4 December 2026: the
// registry was deployed in block 12,267,843 and the batch was estimated against block 12,267,842,
// before the registry had code. The numbers below are the ones the chain gave for that batch.
const SAFE: Address = "0xc255958a848DF9d919eCC80B3E9c9178c5b35501";
const REGISTRY: Address = "0x7F7A3BdF9447D1b84919DeF01Ae869840E5c0BaA";
const OWNER: Address = "0x714889Ec05D6Eb4d0E80faefb707e54B46251979";
const KEY: Address = "0x16f30A758655495b43E7b3d1CdC190e08B9F74e6";
const DEPLOYED = 12_267_843n;
const BEFORE_DEPLOYMENT_ESTIMATE = 169_083n; // plus 30% is 219,807, the limit that reverted
const ESTIMATE = 2_819_259n;
const NEEDS = 2_823_088n;

const schemaDoc = new TextEncoder().encode("{}");
const batch: Action[] = [
  {
    kind: "registerCanonicalization",
    literal: "RFC8785_JCS",
    specCid: bytesToHex(rawCidV1(new TextEncoder().encode("spec"))),
  },
  { kind: "registerRecordType", literal: "PRV_ENTITY" },
  {
    kind: "registerSchema",
    literal: "PRV_ENTITY_V1.2",
    documentHash: {
      algorithm: 1,
      digest: keccak256(schemaDoc),
      canonicalizationId: literalId("RFC8785_JCS"),
    },
    cid: bytesToHex(rawCidV1(schemaDoc)),
    document: "0x",
  },
  { kind: "setPublisher", publisher: KEY, authorized: true },
];
const [g] = buildGovernanceSafeTxs(
  { chainId: 11155111, registry: REGISTRY, safe: SAFE, name: "a 1-of-1 Safe's registry" },
  batch,
  1n,
);
const tx = g!.tx;

const revert = (reason: string) =>
  Object.assign(new Error("execution reverted"), {
    data: encodeErrorResult({
      abi: [{ type: "error", name: "Error", inputs: [{ type: "string", name: "message" }] }],
      errorName: "Error",
      args: [reason],
    }),
  });

/**
 * A model of Sepolia around the registry's deployment: before block 12,267,843 the registry has no
 * code, so execTransaction estimates at 169,083 gas; from that block it needs 2,823,088. It records
 * the block of every read and the gas of every eth_call.
 */
function chain(o: { latest?: bigint; threshold?: bigint; needs?: bigint; chainId?: number } = {}) {
  const blocks: bigint[] = [];
  const calls: bigint[] = [];
  const deployed = (b: bigint) => b >= DEPLOYED;
  const client = {
    getChainId: async () => o.chainId ?? 11155111,
    getBlockNumber: async () => o.latest ?? DEPLOYED,
    getCode: async ({ address, blockNumber }: { address: Address; blockNumber: bigint }) => {
      blocks.push(blockNumber);
      if (isAddressEqual(address, REGISTRY)) return deployed(blockNumber) ? "0x6080" : undefined;
      return "0x6080";
    },
    readContract: async ({ functionName, blockNumber }: { functionName: string; blockNumber: bigint }) => {
      blocks.push(blockNumber);
      if (functionName === "getOwners") return [OWNER];
      if (functionName === "getThreshold") return o.threshold ?? 1n;
      throw new Error(functionName);
    },
    request: async ({ method, params }: { method: string; params: unknown[] }) => {
      const [call, at, overrides] = params as [{ from: Address; data: Hex; gas?: Hex }, Hex, unknown];
      const b = hexToBigInt(at);
      blocks.push(b);
      // The estimate and the check run the real execTransaction with the threshold set to 1.
      expect(overrides).toEqual({
        [SAFE]: { stateDiff: { [`0x${"00".repeat(31)}04`]: `0x${"00".repeat(31)}01` } },
      });
      expect(decodeFunctionData({ abi: safeAbi, data: call.data }).functionName).toBe("execTransaction");
      const needs = deployed(b) ? (o.needs ?? NEEDS) : 125_000n;
      if (method === "eth_estimateGas") return toHex(deployed(b) ? ESTIMATE : BEFORE_DEPLOYMENT_ESTIMATE);
      if (method === "eth_call") {
        const gas = hexToBigInt(call.gas!);
        calls.push(gas);
        if (gas < needs) throw revert("GS013");
        return encodeFunctionResult({ abi: safeAbi, functionName: "execTransaction", result: true });
      }
      throw new Error(method);
    },
  };
  return { client: client as unknown as PublicClient, blocks, calls };
}

describe("safeExecutionGas", () => {
  it("refuses to estimate while a call's target has no code, as before the registry's deployment", async () => {
    const { client } = chain({ latest: DEPLOYED - 1n });
    const e = await safeExecutionGas(client, SAFE, tx).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(SafeGasError);
    expect((e as SafeGasError).problem).toBe("no-code");
    expect((e as SafeGasError).block).toBe(DEPLOYED - 1n);
    expect((e as Error).message).toContain(`Call 1's target ${REGISTRY} has no code at block 12267842`);
  });

  it("refuses an endpoint whose latest block is before the block the SafeTx depends on", async () => {
    const { client } = chain({ latest: DEPLOYED - 1n });
    const e = await safeExecutionGas(client, SAFE, tx, { minBlock: DEPLOYED }).catch((x: unknown) => x);
    expect((e as SafeGasError).problem).toBe("behind");
    expect((e as Error).message).toContain("block 12267842 is before block 12267843");
  });

  it("gives a limit the batch executes at once the registry exists, read at one block", async () => {
    const { client, blocks, calls } = chain();
    const r = await safeExecutionGas(client, SAFE, tx);
    expect(SAFE_GAS_MARGIN_PERCENT).toBe(30);
    expect(r.block).toBe(DEPLOYED);
    expect(r.estimate).toBe(ESTIMATE);
    expect(r.threshold).toBe(1n);
    expect(r.signatureGas).toBe(SAFE_SIGNATURE_GAS);
    expect(r.gasLimit).toBe(((ESTIMATE + SAFE_SIGNATURE_GAS) * 130n) / 100n);
    expect(r.gasLimit).toBeGreaterThan(NEEDS);
    expect(calls).toEqual([r.gasLimit]);
    expect(new Set(blocks)).toEqual(new Set([DEPLOYED]));
  });

  it("adds gas for each signature of the threshold", async () => {
    const r = await safeExecutionGas(chain({ threshold: 3n }).client, SAFE, tx, { marginPercent: 0 });
    expect(r.signatureGas).toBe(3n * SAFE_SIGNATURE_GAS);
    expect(r.gasLimit).toBe(ESTIMATE + 3n * SAFE_SIGNATURE_GAS);
  });

  it("doubles a limit that fails its check, and names the revert when none passes", async () => {
    const { client, calls } = chain({ needs: 5_000_000n });
    const r = await safeExecutionGas(client, SAFE, tx);
    expect(calls).toHaveLength(2);
    expect(r.gasLimit).toBe(calls[1]);
    expect(calls[1]).toBe(calls[0]! * 2n);

    const never = chain({ needs: 10n ** 12n });
    const e = await safeExecutionGas(never.client, SAFE, tx).catch((x: unknown) => x);
    expect((e as SafeGasError).problem).toBe("reverts");
    expect((e as Error).message).toContain("GS013: a call in the Safe transaction reverted");
    expect(never.calls).toHaveLength(4);
  });

  it("stops at the chain's cap", async () => {
    // Mainnet takes at most 2^24 gas per transaction.
    const { client, calls } = chain({ chainId: 1, needs: 2n ** 24n + 1n });
    const e = await safeExecutionGas(client, SAFE, tx).catch((x: unknown) => x);
    expect((e as SafeGasError).problem).toBe("reverts");
    expect(calls.at(-1)).toBe(2n ** 24n);
  });

  it("refuses a margin that is not a whole percent", async () => {
    await expect(safeExecutionGas(chain().client, SAFE, tx, { marginPercent: 1.5 })).rejects.toThrow(
      RangeError,
    );
  });
});

describe("withRetry", () => {
  const calls = async (error: unknown): Promise<number> => {
    let n = 0;
    await withRetry(
      async () => {
        n++;
        throw error;
      },
      4,
      0,
    ).catch(() => undefined);
    return n;
  };
  const url = "https://rpc.example";

  it("retries an endpoint that is busy, lagging, slow or unreachable", async () => {
    expect(await calls(new HttpRequestError({ url, status: 429, body: { id: 1 } }))).toBe(4);
    expect(await calls(new TimeoutError({ url, body: { id: 1 } }))).toBe(4);
    expect(
      await calls(
        new RpcRequestError({ url, body: { id: 1 }, error: { code: -32000, message: "header not found" } }),
      ),
    ).toBe(4);
    expect(await calls(new Error("fetch failed", { cause: new Error("read ECONNRESET") }))).toBe(4);
  });

  it("throws a revert at once, though the calldata in its message holds 429 and 502", async () => {
    // viem's message lists the call's arguments, calldata included.
    const revert = new BaseError("Execution reverted for an unknown reason.", {
      metaMessages: ["Raw Call Arguments:", "  data: 0x6a76120200000000004290000502"],
      details: "execution reverted",
    });
    expect(revert.message).toMatch(/4290000502/);
    expect(await calls(revert)).toBe(1);
  });
});
