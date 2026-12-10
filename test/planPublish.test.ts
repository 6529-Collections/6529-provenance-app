// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { type Address, type Hex, type PublicClient } from "viem";
import { decodeAction, type Action, type RecordInput } from "../src/actions.js";
import { compactPrefix, dryRun } from "../src/dryrun.js";
import { PlanError } from "../src/pack.js";
import { planPublish } from "../src/publish.js";
import { STANDARD_SENDER } from "../src/senders.js";
import { simulateSequence, type SimCall } from "../src/simulate.js";

const FROM: Address = "0x56ec02E81f5Cd36E49cA5382A5f55a00A4906F94";
const REG: Address = "0xee91c45A1893fbb45ce8EeA170eF05d8d85bb850";
const Z = `0x${"00".repeat(32)}` as Hex;

const record = (i: number): RecordInput => ({
  subjectId: `0x${(i + 1).toString(16).padStart(64, "0")}` as Hex,
  recordType: `0x${"11".repeat(32)}` as Hex,
  schemaId: `0x${"22".repeat(32)}` as Hex,
  contentHash: {
    algorithm: 2,
    digest: `0x${"33".repeat(32)}` as Hex,
    canonicalizationId: `0x${"44".repeat(32)}` as Hex,
  },
  effectiveAt: 1795353444n,
  cid: `0x01551220${"55".repeat(32)}` as Hex,
  arweaveId: Z,
  label: `record ${i}`,
  expectedVersion: 0,
});

/**
 * A client that answers the planner's reads for release 4, which holds 5 records on-chain, and
 * records the calldata of every eth_simulateV1 call. Every simulated call succeeds.
 */
function stubClient(chainId = 11155111) {
  const simulated: Action[][] = [];
  const client = {
    getChainId: async () => chainId,
    getBlockNumber: async () => 100n,
    // No code: an unknown build, read with the pinned ABI.
    getCode: async () => "0x",
    readContract: async ({ functionName }: { functionName: string }) => {
      switch (functionName) {
        case "isPublisher":
          return true;
        case "owner":
          return FROM;
        case "getRelease":
          return { firstSequence: 11, isSealed: false };
        case "sequenceCount":
          return 15;
        default:
          throw new Error(functionName);
      }
    },
    request: async ({ method, params }: { method: string; params: unknown[] }) => {
      if (method !== "eth_simulateV1") throw new Error(method);
      const blocks = (params[0] as { blockStateCalls: { calls: { data: Hex }[] }[] }).blockStateCalls;
      simulated.push(blocks.map((b) => decodeAction(b.calls[0]!.data)));
      return blocks.map(() => ({
        calls: [{ status: "0x1", gasUsed: "0x186a0", returnData: "0x", logs: [] }],
      }));
    },
  };
  return { client: client as unknown as PublicClient, simulated };
}

const input = (client: PublicClient, over: Partial<Parameters<typeof planPublish>[0]> = {}) => ({
  client,
  chainId: 11155111,
  registry: REG,
  from: FROM,
  target: { kind: "existing" as const, releaseId: 4 },
  records: [record(0)],
  seal: true,
  gasLimit: 30_000_000n,
  capability: STANDARD_SENDER,
  ...over,
});

describe("simulateSequence", () => {
  const calls: SimCall[] = [0, 1, 2].map(() => ({ from: FROM, to: REG, data: "0x01" as Hex }));
  const answering = (blocks: unknown) =>
    ({
      getBlockNumber: async () => 100n,
      request: async () => blocks,
    }) as unknown as PublicClient;
  const ok = { calls: [{ status: "0x1", gasUsed: "0x5208", returnData: "0x", logs: [] }] };

  it("takes one answered block per call", async () => {
    const r = await simulateSequence(answering([ok, ok, ok]), calls);
    expect(r.results.map((x) => x.ok)).toEqual([true, true, true]);
  });

  it.each([
    ["fewer blocks than calls", [ok, ok]],
    ["more blocks than calls", [ok, ok, ok, ok]],
    ["no array", { calls: [] }],
    ["a block with no call", [ok, { calls: [] }, ok]],
    ["a block with two calls", [ok, { calls: [...ok.calls, ...ok.calls] }, ok]],
  ])("refuses an answer with %s", async (_name, blocks) => {
    await expect(simulateSequence(answering(blocks), calls)).rejects.toThrow(
      /eth_simulateV1 answered .*; the package sent 3 blocks of one call each/,
    );
  });
});

describe("planPublish on a partly filled release", () => {
  it("simulates the seal with the records the release already holds", async () => {
    const { client, simulated } = stubClient();
    const plan = await planPublish(input(client));
    expect(plan.txs.at(-1)!.action).toEqual({ kind: "sealRelease", releaseId: 4, expectedRecordCount: 6 });
    // The compact run of the seal keeps no publish of this plan, so the release holds its 5
    // on-chain records there. Before the base count was passed in, this run sealed with 0 and
    // reverted with RecordCountMismatch.
    const seals = simulated.flat().filter((a) => a.kind === "sealRelease");
    expect(seals).toEqual([{ kind: "sealRelease", releaseId: 4, expectedRecordCount: 5 }]);
  });

  it("closes a release with the records it holds: no records and seal gives one sealRelease", async () => {
    const { client } = stubClient();
    const plan = await planPublish(input(client, { records: [] }));
    expect(plan.txs.map((t) => t.action)).toEqual([
      { kind: "sealRelease", releaseId: 4, expectedRecordCount: 5 },
    ]);
  });

  it("refuses a client on another chain", async () => {
    const { client } = stubClient(1);
    await expect(planPublish(input(client))).rejects.toThrow(/client is on chain 1/);
  });

  it("refuses a gas limit over mainnet's 2^24 transaction cap", async () => {
    const { client } = stubClient(1);
    await expect(planPublish(input(client, { chainId: 1 }))).rejects.toThrow(/more than 16777216 gas/);
  });

  it("refuses a record the registry would refuse, before simulating", async () => {
    const { client, simulated } = stubClient();
    const bad = { ...record(0), cid: `0x1220${"55".repeat(32)}` as Hex };
    await expect(planPublish(input(client, { records: [bad] }))).rejects.toThrow(PlanError);
    await expect(planPublish(input(client, { records: [bad] }))).rejects.toThrow(/Record 1: .*0x12/);
    expect(simulated).toHaveLength(0);
    const zero = { ...record(0), subjectId: Z };
    await expect(planPublish(input(client, { records: [zero] }))).rejects.toThrow(/subject ID is zero/);
  });

  it("refuses a label over the build's limit before simulating, and records the limit in the plan", async () => {
    const { client, simulated } = stubClient();
    const long = { ...record(1), label: "\u00e9".repeat(65) };
    await expect(planPublish(input(client, { records: [record(0), long] }))).rejects.toThrow(
      /^Record 2: The label is 130 bytes of UTF-8, over the 128 the registry's build takes/,
    );
    const header = {
      manifestCid: `0x01551220${"11".repeat(32)}` as Hex,
      manifestHash: { algorithm: 1, digest: `0x${"22".repeat(32)}` as Hex, canonicalizationId: Z },
      rootCid: "0x" as Hex,
      arweaveId: Z,
      sourceCommit: `0x${"00".repeat(20)}` as Hex,
      label: "x".repeat(129),
    };
    await expect(planPublish(input(client, { target: { kind: "open", header } }))).rejects.toThrow(
      /^Release header: The label is 129 bytes/,
    );
    expect(simulated).toHaveLength(0);
    expect((await planPublish(input(client))).maxLabelBytes).toBe(128);
  });
});

describe("planPublish with a form edited while it plans", () => {
  it("returns the calldata and target it simulated, byte for byte", async () => {
    const { client } = stubClient();
    // Every simulation waits for the test to release it, so the form can change mid-plan.
    const candidates: { from: Address; to: Address; data: Hex }[] = [];
    const request = client.request.bind(client);
    let released!: () => void;
    const gate = new Promise<void>((r) => (released = r));
    client.request = (async (args: { method: string; params: unknown[] }) => {
      await gate;
      const blocks = (
        args.params[0] as { blockStateCalls: { calls: { from: Address; to: Address; data: Hex }[] }[] }
      ).blockStateCalls;
      candidates.push(blocks.at(-1)!.calls[0]!);
      return request(args as never);
    }) as typeof client.request;
    const records = [record(0), record(1)];
    const form = input(client, { records });
    const planning = planPublish(form);
    // Change everything the plan is made of while the first simulation is pending.
    const other: Address = "0x000000000000000000000000000000000000dEaD";
    form.registry = other;
    form.from = other;
    records[0]!.label = "changed after planning began";
    records.push(record(2));
    (form.target as { releaseId: number }).releaseId = 9;
    form.seal = false;
    released();
    const plan = await planning;
    expect(plan.registry).toBe(REG);
    expect(plan.from).toBe(FROM);
    expect(plan.releaseId).toBe(4);
    expect(plan.txs.map((t) => t.action.kind)).toEqual(["publish", "sealRelease"]);
    for (const tx of plan.txs) expect(tx.to).toBe(REG);
    // The returned publish calldata is the candidate the chain measured, byte for byte, from the
    // plan's sender to the plan's registry.
    const publishTx = plan.txs[0]!;
    const measured = candidates.find((c) => c.data === publishTx.data);
    expect(measured).toMatchObject({ from: FROM, to: REG, data: publishTx.data });
    // The simulated seal carries the compact run's count (dryrun.ts, compactPrefix), so it is
    // compared by release and sender.
    const seals = candidates.filter((c) => decodeAction(c.data).kind === "sealRelease");
    expect(seals.map((c) => [c.from, c.to, decodeAction(c.data)])).toStrictEqual([
      [FROM, REG, { kind: "sealRelease", releaseId: 4, expectedRecordCount: 5 }],
    ]);
    expect(plan.txs[1]!.action).toEqual({ kind: "sealRelease", releaseId: 4, expectedRecordCount: 7 });
    const published = plan.txs[0]!.action;
    expect(published.kind === "publish" && published.records.map((r) => r.label)).toEqual([
      "record 0",
      "record 1",
    ]);
    // Changing the returned action afterwards does not change the calldata already returned.
    const data = plan.txs[0]!.data;
    if (published.kind === "publish") published.records[0]!.label = "edited";
    expect(plan.txs[0]!.data).toBe(data);
  });
});

describe("compactPrefix", () => {
  it("keeps each prefix transaction's boundary, so a key plan over one subject in two batches runs", async () => {
    // A new release: open it, publish version 1 of a subject, then version 2 of the same subject
    // in a later transaction, then seal.
    const header = {
      manifestCid: `0x01551220${"66".repeat(32)}` as Hex,
      manifestHash: {
        algorithm: 1,
        digest: `0x${"77".repeat(32)}` as Hex,
        canonicalizationId: `0x${"44".repeat(32)}` as Hex,
      },
      rootCid: "0x" as Hex,
      arweaveId: Z,
      sourceCommit: `0x${"00".repeat(20)}` as Hex,
      label: "r",
    };
    const v1 = record(0);
    const v2 = { ...record(0), label: "record 0, corrected", expectedVersion: 1 };
    const plan = [
      { actions: [{ kind: "openRelease", header } as Action] },
      { actions: [{ kind: "publish", releaseId: 5, records: [v1] } as Action] },
      { actions: [{ kind: "publish", releaseId: 5, records: [v2] } as Action] },
      { actions: [{ kind: "sealRelease", releaseId: 5, expectedRecordCount: 2 } as Action] },
    ];
    const c = compactPrefix(plan.slice(0, 2), plan[2]!);
    // Two transactions of one action each, never one merged transaction of two.
    expect(c.prefix.map((t) => t.actions.length)).toEqual([1, 1]);
    const { client, simulated } = stubClient();
    // Every simulation of the dry run uses the same base block.
    const blocks: unknown[] = [];
    const request = client.request.bind(client);
    client.request = (async (args: { method: string; params: unknown[] }) => {
      blocks.push(args.params[1]);
      return request(args as never);
    }) as typeof client.request;
    const run = await dryRun(client, REG, { kind: "key", account: FROM }, plan, 30_000_000n);
    expect(run.txs.every((t) => t.ok)).toBe(true);
    expect(run.block).toBe(100n);
    expect(new Set(blocks)).toEqual(new Set(["0x64"]));
    // Every simulated block carries one action, as the key will send it.
    expect(simulated.every((sim) => sim.length >= 1)).toBe(true);
  });

  it("keeps the earlier publish calls of a subject that a kept deletion names", () => {
    // Without version 1 of subject a, the simulated deleteVersion reverts with UnknownSubject and
    // the dry run fails the candidate, though the plan runs in sequence.
    const a = record(0);
    const open: Action = {
      kind: "openRelease",
      header: {
        manifestCid: `0x01551220${"66".repeat(32)}` as Hex,
        manifestHash: { algorithm: 1, digest: `0x${"77".repeat(32)}` as Hex, canonicalizationId: Z },
        rootCid: "0x" as Hex,
        arweaveId: Z,
        sourceCommit: `0x${"00".repeat(20)}` as Hex,
        label: "r",
      },
    };
    const remove: Action = { kind: "deleteVersion", subjectId: a.subjectId, version: 1, reasonDigest: Z };
    const plan = [
      { actions: [open, { kind: "publish", releaseId: 5, records: [a, record(2)] } as Action] },
      { actions: [remove] },
      {
        actions: [
          { kind: "publish", releaseId: 5, records: [record(1)] } as Action,
          { kind: "sealRelease", releaseId: 5, expectedRecordCount: 3 } as Action,
        ],
      },
    ];
    const c = compactPrefix(plan.slice(0, 2), plan[2]!);
    // Record 2 names a subject that neither the candidate nor a deletion touches, so it drops.
    expect(c.prefix).toEqual([
      { actions: [open, { kind: "publish", releaseId: 5, records: [a] }] },
      { actions: [remove] },
    ]);
    expect(c.candidate.actions[1]).toEqual({ kind: "sealRelease", releaseId: 5, expectedRecordCount: 2 });
  });

  it("counts the records a release already holds in the simulated seal", () => {
    const publish: Action = { kind: "publish", releaseId: 4, records: [record(0), record(1)] };
    const seal: Action = { kind: "sealRelease", releaseId: 4, expectedRecordCount: 7 };
    const c = compactPrefix([{ actions: [publish] }], { actions: [seal] }, new Map([[4, 5]]));
    expect(c.candidate.actions[0]).toEqual({ kind: "sealRelease", releaseId: 4, expectedRecordCount: 5 });
    const s = compactPrefix([], { actions: [publish, seal] }, new Map([[4, 5]]));
    expect(s.candidate.actions[1]).toEqual({ kind: "sealRelease", releaseId: 4, expectedRecordCount: 7 });
  });

  it("fails every Safe transaction of a dry run whose nonce the Safe has used", async () => {
    const SAFE: Address = "0x00000000000000000000000000000000000005af";
    const reads: unknown[] = [];
    const client = {
      getBlockNumber: async () => 100n,
      readContract: async ({ functionName, blockNumber }: { functionName: string; blockNumber?: bigint }) => {
        if (functionName !== "nonce") throw new Error(functionName);
        reads.push(blockNumber);
        return 8n;
      },
      // Every execTransaction succeeds: the approved-hash signature passes whatever the nonce.
      request: async ({ method, params }: { method: string; params: unknown[] }) => {
        if (method !== "eth_simulateV1") throw new Error(method);
        const blocks = (params[0] as { blockStateCalls: unknown[] }).blockStateCalls;
        return blocks.map(() => ({
          calls: [{ status: "0x1", gasUsed: "0x186a0", returnData: "0x", logs: [] }],
        }));
      },
    } as unknown as PublicClient;
    const actor = { kind: "safe" as const, safe: SAFE, owners: [FROM], nonce: 7n, chainId: 11155111 };
    const plan = [
      { actions: [{ kind: "publish", releaseId: 4, records: [record(0)] } as Action] },
      { actions: [{ kind: "sealRelease", releaseId: 4, expectedRecordCount: 6 } as Action] },
    ];
    const stale = await dryRun(client, REG, actor, plan, 30_000_000n, new Map([[4, 5]]));
    expect(stale.txs.map((t) => t.ok)).toEqual([false, false]);
    expect(stale.txs[0]!.error).toMatch(/nonce at block 100 is 8, and this plan's SafeTxs start at nonce 7/);
    expect(stale.txs.map((t) => t.safeTx?.nonce)).toEqual([7n, 8n]);
    const fresh = await dryRun(client, REG, { ...actor, nonce: 8n }, plan, 30_000_000n, new Map([[4, 5]]));
    expect(fresh.txs.map((t) => t.ok)).toEqual([true, true]);
    expect(reads).toEqual([100n, 100n]);
  });

  it("dryRun passes the counts through", async () => {
    const { client, simulated } = stubClient();
    const plan = [
      { actions: [{ kind: "publish", releaseId: 4, records: [record(0)] } as Action] },
      { actions: [{ kind: "sealRelease", releaseId: 4, expectedRecordCount: 6 } as Action] },
    ];
    const run = await dryRun(
      client,
      REG,
      { kind: "key", account: FROM },
      plan,
      30_000_000n,
      new Map([[4, 5]]),
    );
    expect(run.sealProblems).toEqual([]);
    // The compact run of the seal keeps no publish, so it expects the 5 records already on-chain.
    expect(simulated[1]!.at(-1)).toEqual({ kind: "sealRelease", releaseId: 4, expectedRecordCount: 5 });
    // The in-sequence run carries the plan's own count.
    expect(simulated[2]!.at(-1)).toEqual({ kind: "sealRelease", releaseId: 4, expectedRecordCount: 6 });
  });
});
