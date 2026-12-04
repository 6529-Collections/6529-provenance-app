// SPDX-License-Identifier: Apache-2.0
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import {
  concat,
  createTestClient,
  createWalletClient,
  http,
  pad,
  parseAbi,
  publicActions,
  type Address,
  type Hex,
} from "viem";
import { anvil } from "../src/config/chains.js";
import { encodeExecTransaction, safeAbi, type SafeTx } from "../src/safe.js";

async function rpc(url: string, method: string, params: unknown[] = []): Promise<unknown> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return ((await res.json()) as { result?: unknown }).result;
  } catch {
    return undefined;
  }
}

// For a node someone else runs: any transport, HTTP or JSON-RPC error throws, so a failed revert
// cannot pass for a clean one.
export async function strictRpc(url: string, method: string, params: unknown[] = []): Promise<unknown> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`${method} on ${url}: HTTP ${res.status}`);
  const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (body.error) throw new Error(`${method} on ${url}: ${body.error.message ?? JSON.stringify(body.error)}`);
  return body.result;
}

// A port no process listens on now: the OS picks it, and it is released before Anvil binds it.
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

export interface Fork {
  url: string;
  testClient: ReturnType<typeof makeTestClient>;
  /** Undoes everything the suite did: stops the Anvil it started, or reverts a shared node's snapshot. */
  stop(): Promise<void>;
}

function makeTestClient(url: string) {
  return createTestClient({ chain: anvil, mode: "anvil", transport: http(url) }).extend(publicActions);
}

/**
 * A fork of the latest Sepolia block with chain ID 31337, on a port of its own. Some servers
 * behind the public endpoint prune old state, so a pinned block fails on them; the latest block
 * does not. SEPOLIA_RPC_URL replaces the endpoint. Anvil runs Foundry's Osaka rules, not
 * Glamsterdam.
 *
 * The suite starts its own Anvil and talks only to it: it checks with anvil_nodeInfo that the node
 * on its port forks the block it asked for, and stop() kills only that process. A node someone else
 * runs is used only when FORK_SHARED_URL names it: the suite then takes an evm_snapshot first and
 * stop() reverts to it. stop() throws unless the node answers the evm_revert of that snapshot with
 * true, so a suite that leaves its transactions on a shared node fails.
 */
export async function startFork(): Promise<Fork> {
  const shared = process.env["FORK_SHARED_URL"];
  if (shared) {
    if ((await strictRpc(shared, "eth_chainId")) !== "0x7a69")
      throw new Error(`FORK_SHARED_URL ${shared} does not answer with chain ID 31337.`);
    const snapshot = await strictRpc(shared, "evm_snapshot");
    if (typeof snapshot !== "string" || !/^0x[0-9a-fA-F]+$/.test(snapshot))
      throw new Error(`FORK_SHARED_URL ${shared} did not take an evm_snapshot: ${JSON.stringify(snapshot)}.`);
    let reverted = false;
    return {
      url: shared,
      testClient: makeTestClient(shared),
      async stop() {
        if (reverted) return;
        const result = await strictRpc(shared, "evm_revert", [snapshot]);
        if (result !== true)
          throw new Error(
            `FORK_SHARED_URL ${shared} answered evm_revert of snapshot ${snapshot} with ${JSON.stringify(result)}, not true: the suite's transactions may still be on the node.`,
          );
        reverted = true;
      },
    };
  }
  const upstream = process.env["SEPOLIA_RPC_URL"] || "https://ethereum-sepolia-rpc.publicnode.com";
  for (let attempt = 0; attempt < 8; attempt++) {
    const block = Number(await rpc(upstream, "eth_blockNumber")) - 2;
    if (!Number.isSafeInteger(block) || block <= 0) continue;
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const child: ChildProcess = spawn(
      "anvil",
      [
        "--fork-url",
        upstream,
        "--fork-block-number",
        String(block),
        "--chain-id",
        "31337",
        "--port",
        String(port),
        "--silent",
        "--no-storage-caching",
      ],
      { stdio: "ignore" },
    );
    let exited = false;
    child.on("exit", () => (exited = true));
    const stop = async () => {
      if (!exited) child.kill();
    };
    for (let i = 0; i < 120 && !exited; i++) {
      if ((await rpc(url, "eth_chainId")) === "0x7a69") {
        const info = (await rpc(url, "anvil_nodeInfo")) as
          { forkConfig?: { forkBlockNumber?: number | string } } | undefined;
        if (Number(info?.forkConfig?.forkBlockNumber) !== block) {
          await stop();
          throw new Error(`The node on port ${port} is not the fork of block ${block} this suite started.`);
        }
        return { url, testClient: makeTestClient(url), stop };
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    await stop();
  }
  throw new Error("Anvil did not start a fork of Sepolia; set SEPOLIA_RPC_URL.");
}

/**
 * A fresh Anvil chain, not a fork, with the given chain ID, on a port of its own. It has no
 * Multicall3 and no other contract; Anvil's dev accounts are unlocked and funded. stop() kills only
 * the process it started.
 */
export async function startLocalChain(chainId: number): Promise<{ url: string; stop(): Promise<void> }> {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const child: ChildProcess = spawn(
    "anvil",
    ["--chain-id", String(chainId), "--port", String(port), "--silent"],
    { stdio: "ignore" },
  );
  let exited = false;
  child.on("exit", () => (exited = true));
  const stop = async () => {
    if (!exited) child.kill();
  };
  for (let i = 0; i < 60 && !exited; i++) {
    if ((await rpc(url, "eth_chainId")) === `0x${chainId.toString(16)}`) return { url, stop };
    await new Promise((r) => setTimeout(r, 500));
  }
  await stop();
  throw new Error(`Anvil did not start a chain with ID ${chainId} on port ${port}.`);
}

/**
 * Executes a SafeTx through a Safe on the fork, as its signers would: owners approve the
 * safeTxHash on-chain (approveHash), then one executes with approved-hash signatures. The Safe's
 * threshold is unchanged; the owners are impersonated on the fork only, and impersonation stops
 * in `finally`, whatever happens.
 */
export async function executeOnFork(fork: Fork, safe: Address, tx: SafeTx, hash: Hex) {
  const { testClient, url } = fork;
  const owners = (await testClient.readContract({
    address: safe,
    abi: safeAbi,
    functionName: "getOwners",
  })) as Address[];
  const threshold = Number(
    await testClient.readContract({ address: safe, abi: safeAbi, functionName: "getThreshold" }),
  );
  const signers = owners.slice(0, threshold);
  const approveAbi = parseAbi(["function approveHash(bytes32 hashToApprove)"]);
  const impersonated: Address[] = [];
  try {
    for (const owner of signers) {
      await testClient.impersonateAccount({ address: owner });
      impersonated.push(owner);
      await testClient.setBalance({ address: owner, value: 10n ** 19n });
      const wallet = createWalletClient({ chain: anvil, transport: http(url), account: owner });
      const h = await wallet.writeContract({
        address: safe,
        abi: approveAbi,
        functionName: "approveHash",
        args: [hash],
        chain: anvil,
      });
      await testClient.waitForTransactionReceipt({ hash: h });
    }
    const sorted = [...signers].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
    const signatures = concat(
      sorted.map((o) => concat([pad(o, { size: 32 }), pad("0x00", { size: 32 }), "0x01"])),
    );
    const wallet = createWalletClient({ chain: anvil, transport: http(url), account: signers[0]! });
    const h = await wallet.sendTransaction({
      to: safe,
      data: encodeExecTransaction(tx, signatures),
      gas: 30_000_000n,
      chain: anvil,
    });
    return await testClient.waitForTransactionReceipt({ hash: h });
  } finally {
    for (const owner of impersonated) await testClient.stopImpersonatingAccount({ address: owner });
  }
}
