// SPDX-License-Identifier: Apache-2.0
// signCheckedSafeTx with checks that pass: the stub registry's code counts as a known build here, so
// the wallet is asked to sign and its answer is checked.
import { describe, expect, it, vi } from "vitest";
import {
  hashTypedData,
  hexToNumber,
  recoverAddress,
  slice,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { legacyRegistries } from "../src/config/registries.js";
import { buildGovernanceSafeTxs, SafeTxSignatureError, signCheckedSafeTx } from "../src/governance.js";
import { safeTxHash, type SafeTx } from "../src/safe.js";

vi.mock("../src/config/builds.js", async (original) => {
  const m = await original<typeof import("../src/config/builds.js")>();
  return { ...m, buildForCodeHash: () => m.knownBuilds.at(-1) };
});

const pin = legacyRegistries[1]!;
const owner = privateKeyToAccount(generatePrivateKey());

// The EIP-712 request a wallet receives, as viem's signTypedData and hashTypedData take it: every
// uint256 in the JSON is a decimal string or a number.
type TypedJson = {
  types: Record<string, { name: string; type: string }[]>;
  primaryType: string;
  domain: { chainId: number; verifyingContract: Address };
  message: Record<string, string | number>;
};
function typedFromRequest(json: string) {
  const t = JSON.parse(json) as TypedJson;
  const uints = new Set(t.types["SafeTx"]!.filter((f) => f.type === "uint256").map((f) => f.name));
  const message = Object.fromEntries(
    Object.entries(t.message).map(([k, v]) => [k, uints.has(k) ? BigInt(v) : v]),
  );
  const { EIP712Domain: _domain, ...types } = t.types;
  return { domain: t.domain, types, primaryType: "SafeTx" as const, message } as never;
}

function client(signer: Address, during?: () => void): PublicClient {
  return {
    getChainId: async () => pin.chainId,
    getBlockNumber: async () => {
      during?.();
      return 1n;
    },
    getCode: async () => "0x6001",
    readContract: async ({ functionName }: { functionName: string }) => {
      switch (functionName) {
        case "owner":
          return pin.safe;
        case "pendingOwner":
          return "0x0000000000000000000000000000000000000000";
        case "getOwners":
          return [signer];
        case "nonce":
          return 19n;
        case "VERSION":
          return "1.4.1";
        default:
          throw new Error(functionName);
      }
    },
  } as unknown as PublicClient;
}

describe("signCheckedSafeTx", () => {
  const [g] = buildGovernanceSafeTxs(pin, [{ kind: "registerRecordType", literal: "A" }], 19n);
  // A wallet that signs the request it receives with `key`, whatever account it is asked for, and
  // keeps the request.
  const requests: string[] = [];
  const wallet = (
    key: ReturnType<typeof privateKeyToAccount>,
    v?: (sig: `0x${string}`) => `0x${string}`,
  ) => ({
    request: async ({ params }: { method: string; params?: unknown }) => {
      const json = (params as [string, string])[1];
      requests.push(json);
      const sig = await key.signTypedData(typedFromRequest(json));
      return v ? v(sig) : sig;
    },
  });

  it("returns the owner's signature once it recovers to the owner", async () => {
    const { signature, check } = await signCheckedSafeTx(
      client(owner.address),
      wallet(owner),
      pin,
      owner.address,
      g!,
    );
    expect(check.problems).toEqual([]);
    expect([27, 28]).toContain(hexToNumber(slice(signature, 64, 65)));
  });

  it("signs the wallet's request, whose digest is the checked SafeTx hash", async () => {
    requests.length = 0;
    const { signature, check } = await signCheckedSafeTx(
      client(owner.address),
      wallet(owner),
      pin,
      owner.address,
      g!,
    );
    expect(requests).toHaveLength(1);
    const digest = hashTypedData(typedFromRequest(requests[0]!));
    expect(digest).toBe(check.checked.safeTxHash);
    expect(digest).toBe(g!.hash);
    expect(await recoverAddress({ hash: digest, signature })).toBe(owner.address);
  });

  it("signs the SafeTx it checked, whatever the caller changes while the checks run", async () => {
    const original: SafeTx = { ...g!.tx };
    const mine = { ...g!, tx: { ...g!.tx }, actions: [...g!.actions] };
    const myPin = { ...pin };
    const [other] = buildGovernanceSafeTxs(pin, [{ kind: "registerRecordType", literal: "B" }], 19n);
    requests.length = 0;
    const { signature, check } = await signCheckedSafeTx(
      client(owner.address, () => {
        // A screen that edits its pending objects mid-check.
        mine.tx.data = other!.tx.data;
        mine.tx.nonce = 42n;
        mine.hash = other!.hash;
        mine.actions.length = 0;
        myPin.safe = "0x000000000000000000000000000000000000dEaD";
      }),
      wallet(owner),
      myPin,
      owner.address,
      mine,
    );
    const want = safeTxHash(pin.chainId, pin.safe, original);
    expect(check.checked.safeTxHash).toBe(want);
    expect(check.checked.safeTx.tx.data).toBe(original.data);
    expect(check.checked.safeTx.actions).toHaveLength(1);
    expect(check.problems).toEqual([]);
    expect(hashTypedData(typedFromRequest(requests[0]!))).toBe(want);
    expect(await recoverAddress({ hash: want, signature: signature as Hex })).toBe(owner.address);
    // The copy is frozen, so the caller cannot change it after the fact either.
    expect(Object.isFrozen(check.checked.safeTx.tx)).toBe(true);
  });

  it("refuses a signature the wallet made with another account", async () => {
    const other = privateKeyToAccount(generatePrivateKey());
    const err = await signCheckedSafeTx(client(owner.address), wallet(other), pin, owner.address, g!).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(SafeTxSignatureError);
    expect((err as SafeTxSignatureError).recovered).toBe(other.address);
  });

  it("refuses an answer that is not a signature", async () => {
    await expect(
      signCheckedSafeTx(
        client(owner.address),
        wallet(owner, () => "0x1234"),
        pin,
        owner.address,
        g!,
      ),
    ).rejects.toThrow(/not a 65-byte signature/);
  });
});
