// SPDX-License-Identifier: Apache-2.0
// checkBeforeSigning reads the address declareSuccessor and transferOwnership point to. The stub
// client answers by address; code 0x6001 counts as the newest known build here, and any other code
// matches none.
import { describe, expect, it, vi } from "vitest";
import {
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  decodeFunctionResult,
  type BaseError,
  isAddressEqual,
  parseAbi,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { provenanceRegistryAbi } from "../src/abi/provenanceRegistry.js";
import type { Action } from "../src/actions.js";
import { knownBuilds } from "../src/config/builds.js";
import { legacyRegistries } from "../src/config/registries.js";
import {
  buildGovernanceSafeTxs,
  checkBeforeSigning,
  GovernanceCheckError,
  signCheckedSafeTx,
} from "../src/governance.js";

vi.mock("../src/config/builds.js", async (original) => {
  const m = await original<typeof import("../src/config/builds.js")>();
  const { keccak256 } = await import("viem");
  const known = keccak256("0x6001");
  return { ...m, buildForCodeHash: (h: Hex | undefined) => (h === known ? m.knownBuilds.at(-1) : undefined) };
});

const pin = legacyRegistries[1]!;
const SIGNER: Address = "0x56ec02E81f5Cd36E49cA5382A5f55a00A4906F94";
const TARGET: Address = "0x1111111111111111111111111111111111111111";
const TARGET_OWNER: Address = "0x2222222222222222222222222222222222222222";
const KNOWN: Hex = "0x6001";
const NEWEST = knownBuilds.at(-1)!.name;

const reverted = () =>
  new ContractFunctionExecutionError(
    new ContractFunctionRevertedError({ abi: provenanceRegistryAbi, functionName: "x" }),
    { abi: provenanceRegistryAbi, functionName: "x" },
  );
const noData = () =>
  new ContractFunctionExecutionError(new ContractFunctionZeroDataError({ functionName: "x" }), {
    abi: provenanceRegistryAbi,
    functionName: "x",
  });

/** A read whose return data does not decode, as viem's readContract reports it. */
const undecodable = (functionName: "owner" | "frozen" | "VERSION", data: Hex) => {
  const abi = parseAbi([
    "function owner() view returns (address)",
    "function frozen() view returns (bool)",
    "function VERSION() view returns (string)",
  ]);
  try {
    decodeFunctionResult({ abi, functionName, data });
  } catch (e) {
    return new ContractFunctionExecutionError(e as BaseError, {
      abi,
      functionName,
    });
  }
  throw new Error("the data decoded");
};

/** What TARGET answers. A missing read reverts; an Error is thrown as it is. */
interface Target {
  code?: Hex;
  owner?: Address | Error;
  frozen?: boolean | Error;
  VERSION?: string | Error;
}

type Read = { address: Address; blockNumber: bigint | undefined };

/** The registry and the Safe pass every check, so the problems listed are TARGET's. */
function client(target: Target, reads: Read[] = []) {
  return {
    getChainId: async () => pin.chainId,
    getBlockNumber: async () => 7n,
    getCode: async ({ address, blockNumber }: { address: Address; blockNumber?: bigint }) => {
      reads.push({ address, blockNumber });
      if (isAddressEqual(address, pin.registry)) return KNOWN;
      return isAddressEqual(address, TARGET) ? target.code : undefined;
    },
    readContract: async ({
      address,
      functionName,
      blockNumber,
    }: {
      address: Address;
      functionName: string;
      blockNumber?: bigint;
    }) => {
      reads.push({ address, blockNumber });
      if (isAddressEqual(address, pin.registry)) {
        if (functionName === "owner") return pin.safe;
        if (functionName === "pendingOwner") return zeroAddress;
      }
      if (isAddressEqual(address, pin.safe)) {
        if (functionName === "getOwners") return [SIGNER];
        if (functionName === "nonce") return 19n;
        if (functionName === "VERSION") return "1.4.1";
      }
      if (!isAddressEqual(address, TARGET)) throw new Error(`unexpected read ${functionName}`);
      if (!target.code) throw noData();
      const v = target[functionName as keyof Target];
      if (v instanceof Error) throw v;
      if (v === undefined) throw reverted();
      return v;
    },
  } as unknown as PublicClient;
}

const check = (a: Action, target: Target, reads?: Read[]) => {
  const [g] = buildGovernanceSafeTxs(pin, [a], 19n);
  return checkBeforeSigning(client(target, reads), pin, SIGNER, g!);
};
const successor: Action = { kind: "declareSuccessor", successor: TARGET };
const transfer: Action = { kind: "transferOwnership", newOwner: TARGET };
const registry: Target = { code: KNOWN, owner: pin.safe, frozen: false };
const safe: Target = { code: "0x6080", VERSION: "1.4.1" };

describe("checkBeforeSigning reads the successor", () => {
  it("passes a known build the pinned Safe owns, and names the build and owner in the description", async () => {
    const reads: Read[] = [];
    const c = await check(successor, registry, reads);
    expect(c.problems).toEqual([]);
    expect(c.successor).toEqual({
      address: TARGET,
      hasCode: true,
      build: NEWEST,
      owner: pin.safe,
      frozen: false,
    });
    expect(c.decoded[0]!.description).toBe(
      `Declare successor ${TARGET} and freeze; the successor runs ${NEWEST}, and its owner is ${pin.safe}`,
    );
    expect(c.newOwner).toBeUndefined();
    // Every read of the successor is made at the check's block.
    const own = reads.filter((r) => isAddressEqual(r.address, TARGET));
    expect(own).toHaveLength(3);
    expect(own.every((r) => r.blockNumber === 7n)).toBe(true);
  });

  it("lists a successor with no code, and nothing else about it", async () => {
    const c = await check(successor, {});
    expect(c.successor).toMatchObject({ hasCode: false, build: undefined, owner: undefined });
    expect(c.problems).toEqual([`The successor ${TARGET} has no code.`]);
    expect(c.decoded[0]!.description).toMatch(/; the successor has no code$/);
  });

  it("lists code that matches no known build", async () => {
    const c = await check(successor, { ...registry, code: "0x6002" });
    expect(c.successor!.build).toBeUndefined();
    expect(c.problems).toEqual(["The successor's code matches no known ProvenanceRegistry build."]);
  });

  it("lists a frozen successor", async () => {
    const c = await check(successor, { ...registry, frozen: true });
    expect(c.problems).toEqual(["The successor registry is frozen, so it cannot publish."]);
  });

  it("lists an owner() or frozen() that cannot be read", async () => {
    const noOwner = await check(successor, { code: KNOWN, frozen: false });
    expect(noOwner.successor!.owner).toBeUndefined();
    expect(noOwner.problems).toEqual(["The successor's owner() cannot be read."]);
    expect(noOwner.decoded[0]!.description).toMatch(/its owner is unreadable$/);
    const noFrozen = await check(successor, { code: KNOWN, owner: pin.safe });
    expect(noFrozen.problems).toEqual(["The successor's frozen() cannot be read."]);
  });

  it("lists a successor whose owner is not the pinned Safe", async () => {
    // Anyone can deploy a known build that is not frozen and own it.
    const c = await check(successor, { ...registry, owner: TARGET_OWNER });
    expect(c.problems).toEqual([
      `The successor's owner is ${TARGET_OWNER}, not the pinned Safe ${pin.safe}.`,
    ]);
    expect(c.decoded[0]!.description).toMatch(new RegExp(`its owner is ${TARGET_OWNER}$`));
  });

  it("lists a frozen() whose return data does not decode, as unreadable", async () => {
    // A word that is neither 0 nor 1 is not a bool.
    const c = await check(successor, {
      ...registry,
      frozen: undecodable("frozen", `0x${"00".repeat(31)}05`),
    });
    expect(c.successor!.frozen).toBeUndefined();
    expect(c.problems).toEqual(["The successor's frozen() cannot be read."]);
  });

  it("lists an owner() whose return data does not decode, as unreadable", async () => {
    const c = await check(successor, { code: KNOWN, owner: undecodable("owner", "0x1234"), frozen: false });
    expect(c.successor!.owner).toBeUndefined();
    expect(c.problems).toEqual(["The successor's owner() cannot be read."]);
  });

  it("throws when a read of the successor fails for another reason than a revert", async () => {
    await expect(check(successor, { ...registry, owner: new Error("fetch failed") })).rejects.toThrow(
      /fetch failed/,
    );
  });

  it("signs nothing for a successor with no code", async () => {
    const signed: unknown[] = [];
    const wallet = { request: async (a: unknown) => (signed.push(a), "0x99") };
    const [g] = buildGovernanceSafeTxs(pin, [successor], 19n);
    const err = await signCheckedSafeTx(client({}), wallet, pin, SIGNER, g!).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GovernanceCheckError);
    expect((err as GovernanceCheckError).message).toMatch(/has no code/);
    expect(signed).toHaveLength(0);
  });
});

describe("checkBeforeSigning reads the new owner", () => {
  it.each(["1.4.1", "1.3.0"])("passes a Safe of version %s", async (version) => {
    const c = await check(transfer, { ...safe, VERSION: version });
    expect(c.problems).toEqual([]);
    expect(c.newOwner).toEqual({ address: TARGET, hasCode: true, delegated: false, safeVersion: version });
    expect(c.successor).toBeUndefined();
  });

  it("lists a new owner with no code, and nothing else about it", async () => {
    const c = await check(transfer, {});
    expect(c.newOwner).toMatchObject({ hasCode: false, safeVersion: undefined });
    expect(c.problems).toEqual([`The new owner ${TARGET} has no code, so it is not a Safe.`]);
  });

  it("lists an account with an EIP-7702 delegation, whatever version its code returns", async () => {
    const c = await check(transfer, { code: `0xef0100${"ab".repeat(20)}`, VERSION: "1.4.1" });
    expect(c.newOwner!.delegated).toBe(true);
    expect(c.problems).toEqual([
      `The new owner ${TARGET} has an EIP-7702 delegation, so a private key controls it.`,
    ]);
  });

  it("lists a version below 1.3.0 or a VERSION() that cannot be read", async () => {
    const old = await check(transfer, { ...safe, VERSION: "1.2.0" });
    expect(old.problems).toEqual([
      `The new owner's version is "1.2.0"; it must be a Safe of 1.3.0 or later.`,
    ]);
    const unreadable = await check(transfer, { code: "0x6080" });
    expect(unreadable.newOwner!.safeVersion).toBeUndefined();
    expect(unreadable.problems).toEqual([
      "The new owner's version is unreadable; it must be a Safe of 1.3.0 or later.",
    ]);
  });

  it("lists a VERSION() whose return data does not decode, as unreadable", async () => {
    // A bytes32 where a string is expected: the call succeeds and the data does not decode.
    const c = await check(transfer, {
      code: "0x6080",
      VERSION: undecodable("VERSION", `0x${"31".repeat(32)}`),
    });
    expect(c.newOwner!.safeVersion).toBeUndefined();
    expect(c.problems).toEqual([
      "The new owner's version is unreadable; it must be a Safe of 1.3.0 or later.",
    ]);
  });

  it("throws when a read of the new owner fails for another reason than a revert", async () => {
    await expect(check(transfer, { ...safe, VERSION: new Error("fetch failed") })).rejects.toThrow(
      /fetch failed/,
    );
  });

  it("reads the new owner at the check's block", async () => {
    const reads: Read[] = [];
    await check(transfer, safe, reads);
    const own = reads.filter((r) => isAddressEqual(r.address, TARGET));
    expect(own).toHaveLength(2);
    expect(own.every((r) => r.blockNumber === 7n)).toBe(true);
  });

  it("quotes a version string in the problem and cuts it to 32 characters", async () => {
    const c = await check(transfer, { ...safe, VERSION: `<b>${"x".repeat(60)}` });
    expect(c.problems).toEqual([
      `The new owner's version is ${JSON.stringify(`<b>${"x".repeat(29)}`)}…; it must be a Safe of 1.3.0 or later.`,
    ]);
  });

  it("escapes bidirectional controls in a quoted version", async () => {
    const c = await check(transfer, { ...safe, VERSION: "1.2\u202e0\u200f\u061c" });
    expect(c.problems).toEqual([
      `The new owner's version is "1.2\\u202e0\\u200f\\u061c"; it must be a Safe of 1.3.0 or later.`,
    ]);
  });

  it("lists a new owner that is already the registry's owner", async () => {
    const c = await check({ kind: "transferOwnership", newOwner: pin.safe }, {});
    expect(c.problems).toEqual(["The new owner is already the registry's owner."]);
  });

  it("reads nothing for a cancel, a transfer to the zero address", async () => {
    const reads: Read[] = [];
    const c = await check({ kind: "transferOwnership", newOwner: zeroAddress }, {}, reads);
    expect(c.problems).toEqual([]);
    expect(c.newOwner).toBeUndefined();
    expect(reads.some((r) => isAddressEqual(r.address, zeroAddress))).toBe(false);
  });
});
