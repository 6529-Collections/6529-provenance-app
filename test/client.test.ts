// SPDX-License-Identifier: Apache-2.0
import { createPublicClient, http, type Address, type PublicClient } from "viem";
import { describe, expect, it } from "vitest";
import { makeClient, readBlockNumber, readBlockTag, readBlockTagOf } from "../src/client.js";
import { readOverview } from "../src/registry.js";

const REG = "0x00000000000000000000000000000000000000aa" as Address;

describe("makeClient", () => {
  it("turns CCIP-Read off, so a revert cannot make the reader fetch a URL", () => {
    const client = makeClient(11155111, "http://127.0.0.1:8545");
    expect(client.ccipRead).toBe(false);
    expect(client.chain?.id).toBe(11155111);
  });

  it("reads the finalized block unless told to read the latest", () => {
    expect(readBlockTagOf(makeClient(11155111, "http://127.0.0.1:8545"))).toBe("finalized");
    expect(readBlockTagOf(makeClient(1, "http://127.0.0.1:8545", { blockTag: "latest" }))).toBe("latest");
    const own = createPublicClient({ transport: http("http://127.0.0.1:8545") });
    expect(readBlockTagOf(own as PublicClient)).toBe("finalized");
    expect(readBlockTagOf(own.extend(readBlockTag("latest")) as unknown as PublicClient)).toBe("latest");
    expect(() => readBlockTag("safe" as never)).toThrow(/"finalized" or "latest", not "safe"/);
  });

  it("builds a client for a chain it does not list, with Multicall3 only when given", () => {
    const base = makeClient(8453, "https://rpc.example.org");
    expect(base.chain?.id).toBe(8453);
    expect(base.chain?.rpcUrls.default.http).toEqual(["https://rpc.example.org"]);
    expect(base.chain?.contracts?.multicall3).toBeUndefined();
    const other = makeClient(424242, "https://rpc.example.org", {
      multicall3: "0x00000000000000000000000000000000000000cc",
    });
    expect(other.chain?.contracts?.multicall3?.address).toBe("0x00000000000000000000000000000000000000cc");
    // A listed chain keeps viem's definition and its Multicall3.
    expect(makeClient(1, "https://rpc.example.org").chain?.contracts?.multicall3?.address).toBe(
      "0xca11bde05977b3631167028862be2a173976ca11",
    );
    expect(() => makeClient(0, "https://rpc.example.org")).toThrow(RangeError);
    expect(() => makeClient(1.5, "https://rpc.example.org")).toThrow(RangeError);
  });
});

describe("readBlockNumber", () => {
  const stub = (tag?: "latest") =>
    ({
      ...(tag ? { provenanceReadBlockTag: tag } : {}),
      getBlockNumber: async () => 200n,
      getBlock: async ({ blockTag }: { blockTag: string }) => {
        expect(blockTag).toBe("finalized");
        return { number: 136n };
      },
    }) as unknown as PublicClient;

  it("gives the finalized block, or the latest for a client set to read it", async () => {
    expect(await readBlockNumber(stub())).toBe(136n);
    expect(await readBlockNumber(stub("latest"))).toBe(200n);
  });

  it("says what to do when the endpoint has no finalized block", async () => {
    const none = {
      getBlock: async () => Promise.reject(new Error("unknown block tag finalized")),
    } as unknown as PublicClient;
    await expect(readBlockNumber(none)).rejects.toThrow(
      /no finalized block: unknown block tag finalized\. Read at a block number, or with the block tag "latest"/,
    );
  });
});

describe("reads without Multicall3", () => {
  it("reads every field with its own eth_call, all at the finalized block", async () => {
    const blocks = new Set<bigint | undefined>();
    let calls = 0;
    const client = {
      getBlock: async () => ({ number: 136n }),
      multicall: async () => Promise.reject(new Error("no Multicall3 on this chain")),
      readContract: async ({ functionName, blockNumber }: { functionName: string; blockNumber?: bigint }) => {
        calls++;
        blocks.add(blockNumber);
        if (functionName === "owner" || functionName === "pendingOwner" || functionName === "successor")
          return REG;
        if (functionName === "frozen") return false;
        return 3n;
      },
    } as unknown as PublicClient;
    const o = await readOverview(client, REG);
    expect(o).toMatchObject({ owner: REG, frozen: false, subjectCount: 3, releaseCount: 3 });
    expect(calls).toBe(15);
    expect([...blocks]).toEqual([136n]);
  });
});
