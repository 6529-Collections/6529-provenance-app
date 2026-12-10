// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { decodeFunctionData, getAddress, zeroAddress, type Address, type Hex } from "viem";
import { decodeAction, encodeAction, toCall } from "../src/actions.js";
import { defaultTxServices } from "../src/config/chains.js";
import {
  approvedHashSignatures,
  builderBatch,
  builderChecksum,
  decodeMultiSendTransactions,
  encodeMultiSendTransactions,
  multiSendAbi,
  MULTISEND_CALL_ONLY_141,
  proposalBody,
  proposalUrl,
  safeTxFor,
  safeTxHash,
} from "../src/safe.js";
import vector from "./fixtures/sepolia-safe-tx.json" with { type: "json" };

const REGISTRY: Address = "0xee91c45A1893fbb45ce8EeA170eF05d8d85bb850";

describe("a Safe transaction executed on Sepolia", () => {
  // The test Safe registered LF_NORMALIZED, PUBLIC_DOCUMENT and PUBLIC_DOCUMENT_V1 in one
  // MultiSendCallOnly batch. Its ExecutionSuccess event carries the safeTxHash the owners signed.
  const { args } = decodeFunctionData({ abi: multiSendAbi, data: vector.data as Hex });
  const inner = decodeMultiSendTransactions(args[0]);

  it("decodes into three registry calls, all CALL operations", () => {
    expect(inner).toHaveLength(3);
    expect(inner.every((c) => c.operation === 0 && getAddress(c.to) === REGISTRY && c.value === 0n)).toBe(
      true,
    );
    expect(inner.map((c) => decodeAction(c.data).kind)).toEqual([
      "registerCanonicalization",
      "registerRecordType",
      "registerSchema",
    ]);
  });

  it("re-encodes each action to the same calldata and the batch to the same bytes", () => {
    const actions = inner.map((c) => decodeAction(c.data));
    expect(actions.map(encodeAction)).toEqual(inner.map((c) => c.data));
    expect(encodeMultiSendTransactions(actions.map((a) => toCall(REGISTRY, a)))).toBe(args[0].toLowerCase());
  });

  it("reproduces the safeTxHash in the ExecutionSuccess event", () => {
    const actions = inner.map((c) => decodeAction(c.data));
    const tx = safeTxFor(
      actions.map((a) => toCall(REGISTRY, a)),
      BigInt(vector.nonce),
    );
    expect(tx.to).toBe(MULTISEND_CALL_ONLY_141);
    expect(tx.operation).toBe(1);
    expect(tx.data).toBe((vector.data as string).toLowerCase());
    expect(safeTxHash(vector.chainId, vector.safe as Address, tx)).toBe(vector.safeTxHash);
  });
});

describe("safeTxFor", () => {
  it("sends one call directly with safeTxGas and gasPrice 0", () => {
    const tx = safeTxFor([toCall(REGISTRY, { kind: "freeze" })], 7n);
    expect(tx).toMatchObject({
      to: REGISTRY,
      operation: 0,
      safeTxGas: 0n,
      gasPrice: 0n,
      baseGas: 0n,
      nonce: 7n,
    });
    expect(tx.gasToken).toBe(zeroAddress);
  });
  it("refuses an empty batch", () => {
    expect(() => safeTxFor([], 0n)).toThrow(/at least one call/);
  });
});

describe("approved-hash signatures", () => {
  it("sorts owners and encodes r = owner, s = 0, v = 1", () => {
    const a: Address = "0xe98BA252eA2f4cF9a4F16De84930b9E7Ec205553";
    const b: Address = "0x56ec02E81f5Cd36E49cA5382A5f55a00A4906F94";
    const sig = approvedHashSignatures([a, b]);
    expect(sig.length).toBe(2 + 65 * 2 * 2);
    expect(sig.slice(2 + 24, 2 + 64).toLowerCase()).toBe(b.slice(2).toLowerCase());
    expect(sig.slice(2 + 128, 2 + 130)).toBe("01");
  });
});

describe("Transaction Builder batch file", () => {
  it("lists the calls and carries a checksum that ignores the name", () => {
    const calls = [toCall(REGISTRY, { kind: "freeze" })];
    const a = builderBatch(11155111, vector.safe as Address, calls, "one", "d", 1);
    const b = builderBatch(11155111, vector.safe as Address, calls, "two", "d", 1);
    expect(a.transactions).toEqual([
      { to: REGISTRY, value: "0", data: calls[0]!.data, contractMethod: null, contractInputsValues: null },
    ]);
    expect(a.meta.checksum).toBe(b.meta.checksum);
    expect(builderChecksum(a)).toBe(a.meta.checksum);
    const c = builderBatch(11155111, vector.safe as Address, calls, "one", "other description", 1);
    expect(c.meta.checksum).not.toBe(a.meta.checksum);
  });
});

describe("Transaction Service proposal", () => {
  it("writes numbers as strings and uses the v1 endpoint", () => {
    const tx = safeTxFor([toCall(REGISTRY, { kind: "freeze" })], 3n);
    const body = proposalBody(tx, "0x01", REGISTRY, "0x02", "6529 Provenance");
    expect(body).toMatchObject({ nonce: "3", safeTxGas: "0", gasPrice: "0", operation: 0, value: "0" });
    expect(proposalUrl("https://api.safe.global/tx-service/sep/", REGISTRY)).toBe(
      `https://api.safe.global/tx-service/sep/api/v1/safes/${REGISTRY}/multisig-transactions/`,
    );
  });

  it("writes every address in EIP-55 checksum form, as an EIP-1193 wallet may give it in lower case", () => {
    // The Sepolia service answered HTTP 422 to the first form in a URL on 10 December 2026, and
    // HTTP 200 to the second.
    const lower = "0x87bd1be4fbdef9251c318b4870542217aa2adb68" as Address;
    const checksummed = "0x87BD1Be4FbDEf9251C318b4870542217AA2AdB68";
    const tx = {
      ...safeTxFor([toCall(REGISTRY, { kind: "freeze" })], 3n),
      to: lower,
      gasToken: lower,
      refundReceiver: lower,
    };
    const body = proposalBody(tx, "0x01", lower, "0x02", "6529 Provenance");
    expect([body.to, body.gasToken, body.refundReceiver, body.sender]).toEqual(Array(4).fill(checksummed));
    expect(proposalUrl("https://svc.example", lower)).toBe(
      `https://svc.example/api/v1/safes/${checksummed}/multisig-transactions/`,
    );
    expect(() => proposalUrl("https://svc.example", "0x1234" as Address)).toThrow(
      /Address "0x1234" is invalid/,
    );
  });

  it("names the service hosts that answer without a redirect", () => {
    // safe-transaction-sepolia.safe.global and safe-transaction-mainnet.safe.global answered
    // HTTP 308 to these on 10 December 2026, and a redirect across origins drops the API key.
    expect(defaultTxServices).toEqual({
      1: "https://api.safe.global/tx-service/eth",
      11155111: "https://api.safe.global/tx-service/sep",
    });
  });
});
