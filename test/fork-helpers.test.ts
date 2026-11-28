// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import { startFork } from "./fork-helpers.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// A shared node that answers evm_revert with `revert`, a JSON-RPC body.
function sharedNode(revert: object) {
  const methods: string[] = [];
  vi.stubEnv("FORK_SHARED_URL", "http://127.0.0.1:1");
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const { method } = JSON.parse(init.body) as { method: string };
    methods.push(method);
    const answer =
      method === "eth_chainId"
        ? { result: "0x7a69" }
        : method === "evm_snapshot"
          ? { result: "0x1" }
          : revert;
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, ...answer }));
  });
  return methods;
}

describe("startFork on a shared node", () => {
  it("reverts to its snapshot when the node answers true", async () => {
    const methods = sharedNode({ result: true });
    const fork = await startFork();
    await fork.stop();
    expect(methods).toEqual(["eth_chainId", "evm_snapshot", "evm_revert"]);
  });

  it("fails when the node answers the revert with false", async () => {
    sharedNode({ result: false });
    const fork = await startFork();
    await expect(fork.stop()).rejects.toThrow(/evm_revert of snapshot 0x1 with false, not true/);
  });

  it("fails when the revert is a JSON-RPC error", async () => {
    sharedNode({ error: { code: -32000, message: "unknown snapshot" } });
    const fork = await startFork();
    await expect(fork.stop()).rejects.toThrow(/evm_revert on .*: unknown snapshot/);
  });
});
