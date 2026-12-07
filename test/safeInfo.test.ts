// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import { RpcRequestError, type Address, type PublicClient } from "viem";
import { readSafe } from "../src/safeInfo.js";

const SAFE = "0x5afe5afe5afe5afe5afe5afe5afe5afe5afe5afe" as Address;
const OWNER = "0x00000000000000000000000000000000000000a1" as Address;
const lagging = () =>
  new RpcRequestError({
    url: "https://rpc.example",
    body: { id: 1 },
    error: { code: -32000, message: "header not found" },
  });

// A client whose reads record the block they asked for. `failFirst` names reads that fail once
// with a lagging server's answer before they succeed.
function client(failFirst: string[] = []) {
  const blocks: { read: string; block: unknown }[] = [];
  const failed = new Set<string>();
  const fail = (read: string) => {
    if (failFirst.includes(read) && !failed.has(read)) {
      failed.add(read);
      throw lagging();
    }
  };
  const c = {
    getBlockNumber: async () => {
      fail("getBlockNumber");
      return 100n;
    },
    getCode: async ({ blockNumber }: { blockNumber?: bigint }) => {
      blocks.push({ read: "getCode", block: blockNumber });
      fail("getCode");
      return "0x6080";
    },
    readContract: async ({ functionName, blockNumber }: { functionName: string; blockNumber?: bigint }) => {
      blocks.push({ read: functionName, block: blockNumber });
      fail(functionName);
      return { getOwners: [OWNER], getThreshold: 1n, nonce: 7n, VERSION: "1.4.1" }[functionName];
    },
  };
  return { client: c as unknown as PublicClient, blocks };
}

describe("readSafe", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the code, owners, threshold, nonce and version at one block", async () => {
    const c = client();
    expect(await readSafe(c.client, SAFE)).toEqual({
      address: SAFE,
      version: "1.4.1",
      owners: [OWNER],
      threshold: 1,
      nonce: 7n,
    });
    expect(c.blocks.map((b) => b.read).sort()).toEqual([
      "VERSION",
      "getCode",
      "getOwners",
      "getThreshold",
      "nonce",
    ]);
    expect(new Set(c.blocks.map((b) => b.block))).toEqual(new Set([100n]));
  });

  it("reads at the block it is given", async () => {
    const c = client();
    await readSafe(c.client, SAFE, 42n);
    expect(new Set(c.blocks.map((b) => b.block))).toEqual(new Set([42n]));
  });

  it("retries a read that reaches a lagging server, at the same block", async () => {
    vi.useFakeTimers();
    const c = client(["getBlockNumber", "getCode", "nonce", "VERSION"]);
    const read = readSafe(c.client, SAFE);
    await vi.runAllTimersAsync();
    expect(await read).toMatchObject({ nonce: 7n, version: "1.4.1" });
    expect(c.blocks.filter((b) => b.read === "getCode")).toHaveLength(2);
    expect(c.blocks.filter((b) => b.read === "nonce")).toHaveLength(2);
    expect(new Set(c.blocks.map((b) => b.block))).toEqual(new Set([100n]));
  });

  it("gives undefined for an address with no code", async () => {
    const c = client();
    c.client.getCode = (async () => "0x") as unknown as PublicClient["getCode"];
    expect(await readSafe(c.client, SAFE)).toBeUndefined();
  });
});
