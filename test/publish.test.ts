// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics, size, type Address, type Hex } from "viem";
import { provenanceRegistryAbi } from "../src/abi/provenanceRegistry.js";
import { encodeAction, type RecordInput } from "../src/actions.js";
import { maxRecordsWithin, planRelease, type Measure } from "../src/pack.js";
import { PublishError, sendPlan, validatePublishPlan, type PublishPlan } from "../src/publish.js";
import {
  collectingSender,
  DESKTOP_FORWARDED_SENDER,
  eip1193Sender,
  exportForScript,
  readSenderCapability,
  ReceiptError,
  STANDARD_SENDER,
  type PublishSender,
} from "../src/senders.js";

const Z = `0x${"00".repeat(32)}` as Hex;
const FROM: Address = "0x56ec02E81f5Cd36E49cA5382A5f55a00A4906F94";
const REG: Address = "0xee91c45A1893fbb45ce8EeA170eF05d8d85bb850";

// Shaped like a Museum record: a 36-byte raw CID and a label of about 40 bytes.
const records = (n: number): RecordInput[] =>
  Array.from({ length: n }, (_, i) => ({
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
    label: `A document title of about forty bytes ${i}`,
    expectedVersion: 0,
  }));

const cheap: Measure = async (_p, c) => ({ ok: true, gasUsed: BigInt(c.actions.length) * 100_000n });

describe("calldata limits", () => {
  it("fits about 15 Museum-shaped records in 10 KiB, the Desktop forwarding cap", () => {
    const recs = records(100);
    const n = maxRecordsWithin(1, recs, 0, DESKTOP_FORWARDED_SENDER);
    expect(n).toBeGreaterThanOrEqual(13);
    expect(n).toBeLessThanOrEqual(18);
    expect(
      size(encodeAction({ kind: "publish", releaseId: 1, records: recs.slice(0, n) })),
    ).toBeLessThanOrEqual(10 * 1024);
    expect(
      size(encodeAction({ kind: "publish", releaseId: 1, records: recs.slice(0, n + 1) })),
    ).toBeGreaterThan(10 * 1024);
  });

  it("caps a standard sender at 100 records per call", () => {
    expect(maxRecordsWithin(1, records(150), 0, STANDARD_SENDER)).toBe(100);
  });

  it("splits a 45-record release into calls the forwarded wallet can carry", async () => {
    const txs = await planRelease(
      {
        target: { kind: "existing", releaseId: 3, recordsSoFar: 0 },
        records: records(45),
        seal: true,
        budget: 50_000_000n,
        sender: "key",
        limits: DESKTOP_FORWARDED_SENDER,
      },
      cheap,
    );
    const publishes = txs.filter((t) => t.actions[0]!.kind === "publish");
    expect(publishes.length).toBeGreaterThanOrEqual(3);
    expect(publishes.length).toBeLessThanOrEqual(4);
    for (const t of publishes) expect(size(encodeAction(t.actions[0]!))).toBeLessThanOrEqual(10 * 1024);
    expect(txs.at(-1)!.actions[0]).toEqual({ kind: "sealRelease", releaseId: 3, expectedRecordCount: 45 });
  });
});

const publishOne = { kind: "publish" as const, releaseId: 3, records: records(1) };
const sealOne = { kind: "sealRelease" as const, releaseId: 3, expectedRecordCount: 1 };
const plan = (capability = STANDARD_SENDER): PublishPlan => ({
  chainId: 11155111,
  registry: REG,
  from: FROM,
  releaseId: 3,
  block: 1n,
  gasLimit: 30_000_000n,
  capability,
  txs: [publishOne, sealOne].map((action, index) => ({
    index,
    to: REG,
    data: encodeAction(action),
    value: 0n,
    action,
    description: "anything",
    records: 0,
    simulatedGasUsed: 45_000n,
  })),
});

const header = {
  manifestCid: `0x01551220${"11".repeat(32)}` as Hex,
  manifestHash: {
    algorithm: 1,
    digest: `0x${"22".repeat(32)}` as Hex,
    canonicalizationId: `0x${"33".repeat(32)}` as Hex,
  },
  rootCid: "0x" as Hex,
  arweaveId: `0x${"00".repeat(32)}` as Hex,
  sourceCommit: `0x${"00".repeat(20)}` as Hex,
  label: "x".repeat(16),
};
const opening = (): PublishPlan => {
  const p = plan();
  const open = { kind: "openRelease" as const, header };
  p.txs = [open, publishOne, sealOne].map((action, index) => ({
    ...p.txs[0]!,
    index,
    action,
    data: encodeAction(action),
  }));
  return p;
};

// A ReleaseOpened log, as the registry at `address` emits it for release `id`.
function releaseOpenedLog(id: number, address: Address = REG) {
  const event = provenanceRegistryAbi.find((x) => x.type === "event" && x.name === "ReleaseOpened")!;
  const topics = encodeEventTopics({
    abi: provenanceRegistryAbi,
    eventName: "ReleaseOpened",
    args: { releaseId: id, openedBy: FROM },
  });
  const data = encodeAbiParameters(
    (event as unknown as { inputs: readonly { indexed?: boolean }[] }).inputs.filter(
      (i) => !i.indexed,
    ) as never,
    [1, header, 1n] as never,
  );
  return {
    address,
    topics,
    data,
    blockHash: null,
    blockNumber: null,
    logIndex: null,
    transactionHash: null,
    transactionIndex: null,
    removed: false,
  };
}

function mockProvider(
  opts: {
    chainId?: number;
    revert?: boolean;
    logs?: unknown[];
    receiptFails?: boolean;
    hash?: unknown;
    receipt?: Record<string, unknown>;
  } = {},
) {
  const calls: { method: string; params?: unknown }[] = [];
  let polls = 0;
  return {
    calls,
    provider: {
      request: async (a: { method: string; params?: readonly unknown[] | object }) => {
        calls.push(a);
        switch (a.method) {
          case "eth_chainId":
            return `0x${(opts.chainId ?? 11155111).toString(16)}`;
          case "eth_estimateGas":
            return "0x2faf080";
          case "eth_sendTransaction":
            return "hash" in opts ? opts.hash : `0x${"ab".repeat(32)}`;
          case "eth_getTransactionReceipt":
            if (opts.receiptFails) throw new Error("connection reset");
            return polls++ % 2 === 0
              ? null
              : {
                  transactionHash: (a.params as unknown[])[0],
                  to: REG.toLowerCase(),
                  status: opts.revert ? "0x0" : "0x1",
                  logs: opts.logs ?? [],
                  ...opts.receipt,
                };
          default:
            throw new Error(a.method);
        }
      },
    },
  };
}

describe("senders", () => {
  it("estimates gas before each send for a wallet that takes gas fields, uncapped", async () => {
    const m = mockProvider();
    const { hashes } = await sendPlan(plan(), eip1193Sender(m.provider, STANDARD_SENDER, 1));
    expect(hashes).toHaveLength(2);
    const sends = m.calls.filter((c) => c.method === "eth_sendTransaction");
    expect(sends).toHaveLength(2);
    expect((sends[0]!.params as { gas: string }[])[0]!.gas).toBe("0x2faf080");
    expect(m.calls.map((c) => c.method).indexOf("eth_estimateGas")).toBeLessThan(
      m.calls.map((c) => c.method).indexOf("eth_sendTransaction"),
    );
  });

  it("sends no gas field through Desktop forwarding", async () => {
    const m = mockProvider();
    await sendPlan(plan(DESKTOP_FORWARDED_SENDER), eip1193Sender(m.provider, DESKTOP_FORWARDED_SENDER, 1));
    expect(m.calls.some((c) => c.method === "eth_estimateGas")).toBe(false);
    const sent = (m.calls.find((c) => c.method === "eth_sendTransaction")!.params as object[])[0];
    expect(sent).not.toHaveProperty("gas");
    expect(sent).toMatchObject({ from: FROM, to: REG, value: "0x0" });
  });

  it("stops at a reverted transaction and on the wrong chain", async () => {
    await expect(
      sendPlan(plan(), eip1193Sender(mockProvider({ revert: true }).provider, STANDARD_SENDER, 1)),
    ).rejects.toThrow(/reverted/);
    await expect(
      sendPlan(plan(), eip1193Sender(mockProvider({ chainId: 1 }).provider, STANDARD_SENDER, 1)),
    ).rejects.toThrow(/chain 1/);
  });

  it("checks each transaction's own calldata against the sender's limits", async () => {
    // A plan made for any sender is sent when every transaction fits this sender.
    await expect(
      sendPlan(plan(STANDARD_SENDER), collectingSender(DESKTOP_FORWARDED_SENDER)),
    ).resolves.toMatchObject({ hashes: [undefined, undefined] });
    const big = opening();
    const open = { kind: "openRelease" as const, header: { ...header, label: "x".repeat(128) } };
    big.txs[0] = { ...big.txs[0]!, action: open, data: encodeAction(open) };
    const tiny = { ...DESKTOP_FORWARDED_SENDER, maxOpenReleaseBytes: 100 };
    await expect(sendPlan(big, collectingSender(tiny))).rejects.toThrow(
      /openRelease is \d+ bytes.*Plan again/,
    );
  });

  it("refuses a label over the plan's limit, or 128 bytes without one, before any send", async () => {
    const long = { ...publishOne, records: [{ ...publishOne.records[0]!, label: "x".repeat(200) }] };
    const p = plan();
    p.txs[0] = { ...p.txs[0]!, action: long, data: encodeAction(long) };
    const s = collectingSender();
    await expect(sendPlan(p, s)).rejects.toThrow(
      /^Transaction 1, record 1: The label is 200 bytes of UTF-8, over the 128/,
    );
    expect(s.collected).toHaveLength(0);
    await expect(sendPlan({ ...p, maxLabelBytes: 256 }, s)).resolves.toMatchObject({ steps: [{}, {}] });
    const open = { kind: "openRelease" as const, header: { ...header, label: "x".repeat(129) } };
    const o = opening();
    o.txs[0] = { ...o.txs[0]!, action: open, data: encodeAction(open) };
    expect(() => validatePublishPlan({ ...o, maxLabelBytes: 128 })).toThrow(
      /^Transaction 1, The label is 129 bytes/,
    );
    expect(() => validatePublishPlan({ ...p, maxLabelBytes: -1 })).toThrow(
      /label limit -1 is not a number of bytes/,
    );
  });

  it("refuses a transaction whose calldata is not its action's encoding", async () => {
    const p = plan();
    p.txs[1] = { ...p.txs[1]!, data: "0xdeadbeef" };
    const s = collectingSender();
    await expect(sendPlan(p, s)).rejects.toThrow(/not the encoding of its action/);
    expect(s.collected).toHaveLength(0);
  });

  it("refuses a receipt for another transaction, or to another address, and keeps the hash", async () => {
    for (const [receipt, message] of [
      [{ transactionHash: `0x${"cd".repeat(32)}` }, /receipt is for transaction 0xcdcd.*, not 0xabab/],
      [{ transactionHash: undefined }, /receipt is for transaction undefined, not 0xabab/],
      [{ to: `0x${"22".repeat(20)}` }, /is for a transaction to 0x2222.*, not to the registry/],
      [{ to: null }, /is for a transaction to null, not to the registry/],
    ] as const) {
      const sender = eip1193Sender(mockProvider({ receipt }).provider, STANDARD_SENDER, 1);
      const err = (await sender.send(plan().txs[0]!, plan()).catch((e: unknown) => e)) as ReceiptError;
      expect(err).toBeInstanceOf(ReceiptError);
      expect(err.message).toMatch(message);
      expect(err.hash).toBe(`0x${"ab".repeat(32)}`);
    }
  });

  it("refuses an answer to eth_sendTransaction that is not a transaction hash", async () => {
    for (const hash of ["0x1234", `0x${"ab".repeat(31)}zz`, 5, null, { hash: "0xab" }]) {
      const m = mockProvider({ hash });
      await expect(sendPlan(plan(), eip1193Sender(m.provider, STANDARD_SENDER, 1))).rejects.toThrow(
        /answered eth_sendTransaction with .*, which is not a transaction hash/,
      );
      // Nothing waits for a receipt of a hash that is not one.
      expect(m.calls.some((c) => c.method === "eth_getTransactionReceipt")).toBe(false);
    }
  });

  it("keeps the hash when the wallet's removeListener throws after the send", async () => {
    const m = mockProvider();
    const provider = {
      ...m.provider,
      on: () => undefined,
      removeListener: () => {
        throw new Error("listener bookkeeping failed");
      },
    };
    const { hashes } = await sendPlan(plan(), eip1193Sender(provider, STANDARD_SENDER, 1));
    expect(hashes).toEqual([`0x${"ab".repeat(32)}`, `0x${"ab".repeat(32)}`]);
  });

  it("exports only a plan that validates", () => {
    const p = plan();
    p.txs[1] = { ...p.txs[1]!, data: "0xdeadbeef" };
    expect(() => exportForScript(p)).toThrow(/not the encoding of its action/);
    const q = plan();
    q.txs[0] = { ...q.txs[0]!, to: `0x${"22".repeat(20)}` as Address };
    expect(() => exportForScript(q)).toThrow(/not the plan's registry/);
  });

  it("exports calldata and gas per transaction for a script", async () => {
    const s = collectingSender();
    await sendPlan(plan(), s);
    expect(s.collected).toHaveLength(2);
    const out = exportForScript(plan());
    expect(out.transactions[1]).toMatchObject({ index: 1, to: REG, value: "0", simulatedGasUsed: "45000" });
    expect(JSON.parse(JSON.stringify(out)).gasLimit).toBe("30000000");
  });
});

describe("validatePublishPlan", () => {
  it("refuses a transaction to another address, before any send", async () => {
    const p = plan();
    p.txs[1] = { ...p.txs[1]!, to: "0x000000000000000000000000000000000000dEaD" };
    const s = collectingSender();
    await expect(sendPlan(p, s)).rejects.toThrow(/not the plan's registry/);
    expect(s.collected).toHaveLength(0);
  });

  it("refuses a governance call in a publish plan", () => {
    const p = plan();
    const grant = { kind: "setPublisher" as const, publisher: FROM, authorized: true };
    p.txs[0] = { ...p.txs[0]!, action: grant as never, data: encodeAction(grant) };
    expect(() => validatePublishPlan(p)).toThrow(/openRelease, publish and sealRelease only/);
  });

  it("refuses a release out of order or for another release", () => {
    const swapped = plan();
    swapped.txs = [swapped.txs[1]!, swapped.txs[0]!].map((t, index) => ({ ...t, index }));
    expect(() => validatePublishPlan(swapped)).toThrow(/only the last transaction may/);
    const other = plan();
    const elsewhere = { ...publishOne, releaseId: 4 };
    other.txs[0] = { ...other.txs[0]!, action: elsewhere, data: encodeAction(elsewhere) };
    expect(() => validatePublishPlan(other)).toThrow(/for release 4; the plan is for release 3/);
  });

  it("derives what a screen shows from the actions", () => {
    const v = validatePublishPlan(plan());
    expect(v.txs.map((t) => [t.description, t.records])).toEqual([
      ["Publish 1 record to release 3", 1],
      ["Seal release 3 with 1 records", 0],
    ]);
    expect(Object.isFrozen(v.txs[0]!.action)).toBe(true);
  });

  it("sends the validated copy, whatever the caller changes while sending", async () => {
    const p = plan();
    const original = p.txs[1]!.data;
    const sent: Hex[] = [];
    const sender: PublishSender = {
      capability: STANDARD_SENDER,
      sendsNothing: true,
      async send(tx) {
        sent.push(tx.data);
        p.txs[1] = { ...p.txs[1]!, data: "0xdeadbeef", to: FROM };
        return undefined;
      },
    };
    await sendPlan(p, sender);
    expect(sent[1]).toBe(original);
  });
});

describe("sendPlan when it opens a release", () => {
  it("reads the opened release's ID from the receipt", async () => {
    const m = mockProvider({ logs: [releaseOpenedLog(3)] });
    const r = await sendPlan(opening(), eip1193Sender(m.provider, STANDARD_SENDER, 1));
    expect(r.releaseId).toBe(3);
    expect(r.steps).toHaveLength(3);
  });

  it("stops before any publish when the registry opened another release", async () => {
    const m = mockProvider({ logs: [releaseOpenedLog(9)] });
    const err = (await sendPlan(opening(), eip1193Sender(m.provider, STANDARD_SENDER, 1)).catch(
      (e: unknown) => e,
    )) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err.releaseId).toBe(9);
    expect(err.steps).toHaveLength(1);
    expect(err.message).toMatch(/opened release 9, not 3/);
    expect(m.calls.filter((c) => c.method === "eth_sendTransaction")).toHaveLength(1);
  });

  it("ignores a ReleaseOpened event from another contract", async () => {
    const m = mockProvider({ logs: [releaseOpenedLog(3, FROM)] });
    await expect(sendPlan(opening(), eip1193Sender(m.provider, STANDARD_SENDER, 1))).rejects.toThrow(
      /no ReleaseOpened event from/,
    );
  });

  it("needs a way to read the opener's receipt before it sends anything", async () => {
    const sender: PublishSender = {
      capability: STANDARD_SENDER,
      send: async () => `0x${"ab".repeat(32)}`,
    };
    await expect(sendPlan(opening(), sender)).rejects.toThrow(/pass `client`/);
  });

  it("reads the opener's receipt through `client` for a sender without logs, and keeps the hash when that fails", async () => {
    const hash = `0x${"ab".repeat(32)}` as Hex;
    const sender: PublishSender = { capability: STANDARD_SENDER, send: async () => hash };
    const good = { getTransactionReceipt: async () => ({ logs: [releaseOpenedLog(3)] }) } as never;
    await expect(sendPlan(opening(), sender, { client: good })).resolves.toMatchObject({ releaseId: 3 });
    const failing = {
      getTransactionReceipt: async () => {
        throw new Error("rate limited");
      },
    } as never;
    const err = (await sendPlan(opening(), sender, { client: failing }).catch(
      (e: unknown) => e,
    )) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ hash, failedIndex: 0, releaseId: 3 });
    expect(err.steps).toHaveLength(1);
    expect(err.message).toMatch(/reading its receipt failed: rate limited/);
  });

  it("keeps the hash and the mined steps when a receipt cannot be read", async () => {
    const m = mockProvider({ receiptFails: true });
    const err = (await sendPlan(plan(), eip1193Sender(m.provider, STANDARD_SENDER, 1)).catch(
      (e: unknown) => e,
    )) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err.hash).toBe(`0x${"ab".repeat(32)}`);
    expect(err.failedIndex).toBe(0);
    expect(err.message).toMatch(/reading its receipt failed: connection reset/);
  });
});

describe("sendPlan when an observer throws", () => {
  it("keeps the hash when onSubmitted throws, waits for the receipt and stops after that transaction", async () => {
    const m = mockProvider();
    const sender = eip1193Sender(m.provider, STANDARD_SENDER, {
      pollMs: 1,
      onSubmitted: () => {
        throw new Error("storage full");
      },
    });
    const err = (await sendPlan(plan(), sender).catch((e: unknown) => e)) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err.message).toMatch(/is mined as 0xabab.*onSubmitted callback threw: storage full/);
    expect(err.steps).toEqual([
      { index: 0, description: "Publish 1 record to release 3", hash: `0x${"ab".repeat(32)}` },
    ]);
    expect(err).toMatchObject({ failedIndex: 1, releaseId: 3 });
    expect(m.calls.filter((c) => c.method === "eth_sendTransaction")).toHaveLength(1);
    expect(m.calls.some((c) => c.method === "eth_getTransactionReceipt")).toBe(true);
  });

  it("reads the opened release's ID before onSent runs, and carries it when onSent throws", async () => {
    const m = mockProvider({ logs: [releaseOpenedLog(3)] });
    const err = (await sendPlan(opening(), eip1193Sender(m.provider, STANDARD_SENDER, 1), {
      onSent: () => {
        throw new Error("UI gone");
      },
    }).catch((e: unknown) => e)) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ failedIndex: 1, releaseId: 3, hash: undefined });
    expect(err.steps.map((s) => s.hash)).toEqual([`0x${"ab".repeat(32)}`]);
    expect(err.message).toMatch(/onSent callback threw: UI gone/);
  });

  // JavaScript lets code throw undefined; that still counts as a throw.
  it("stops when onSubmitted throws undefined", async () => {
    const m = mockProvider();
    const sender = eip1193Sender(m.provider, STANDARD_SENDER, {
      pollMs: 1,
      onSubmitted: () => {
        throw undefined;
      },
    });
    let onSentCalls = 0;
    const err = (await sendPlan(plan(), sender, {
      onSent: () => {
        onSentCalls++;
      },
    }).catch((e: unknown) => e)) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err.message).toMatch(/is mined as 0xabab.*onSubmitted callback threw: undefined/);
    expect(err).toMatchObject({ failedIndex: 1, releaseId: 3 });
    expect(err.steps.map((s) => s.hash)).toEqual([`0x${"ab".repeat(32)}`]);
    expect(onSentCalls).toBe(0);
    expect(m.calls.filter((c) => c.method === "eth_sendTransaction")).toHaveLength(1);
  });

  it("returns observerFailed from the sender when onSubmitted throws undefined", async () => {
    const m = mockProvider();
    const sender = eip1193Sender(m.provider, STANDARD_SENDER, {
      pollMs: 1,
      onSubmitted: () => {
        throw undefined;
      },
    });
    const p = plan();
    const sent = await sender.send(p.txs[0]!, p);
    expect(sent).toMatchObject({
      hash: `0x${"ab".repeat(32)}`,
      observerFailed: true,
      observerError: undefined,
    });
  });

  it("stops when onSent throws undefined", async () => {
    const m = mockProvider({ logs: [releaseOpenedLog(3)] });
    const err = (await sendPlan(opening(), eip1193Sender(m.provider, STANDARD_SENDER, 1), {
      onSent: () => {
        throw undefined;
      },
    }).catch((e: unknown) => e)) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ failedIndex: 1, releaseId: 3, hash: undefined });
    expect(err.steps.map((s) => s.hash)).toEqual([`0x${"ab".repeat(32)}`]);
    expect(err.message).toMatch(/onSent callback threw: undefined/);
    expect(m.calls.filter((c) => c.method === "eth_sendTransaction")).toHaveLength(1);
  });
});

describe("eip1193Sender and the wallet's chain", () => {
  // A wallet that answers eth_chainId from `chains` in turn and can emit chainChanged.
  function wallet(chains: number[], emitDuringEstimate?: number, emitDuringSend?: number) {
    const m = mockProvider();
    const listeners: ((id: unknown) => void)[] = [];
    let k = 0;
    const provider = {
      on: (event: string, l: (id: unknown) => void) => {
        if (event === "chainChanged") listeners.push(l);
      },
      removeListener: (_: string, l: (id: unknown) => void) => {
        listeners.splice(listeners.indexOf(l), 1);
      },
      request: async (a: { method: string; params?: readonly unknown[] | object }) => {
        if (a.method === "eth_chainId") {
          m.calls.push(a);
          return `0x${chains[Math.min(k++, chains.length - 1)]!.toString(16)}`;
        }
        if (a.method === "eth_estimateGas" && emitDuringEstimate !== undefined)
          for (const l of [...listeners]) l(`0x${emitDuringEstimate.toString(16)}`);
        if (a.method === "eth_sendTransaction" && emitDuringSend !== undefined)
          for (const l of [...listeners]) l(`0x${emitDuringSend.toString(16)}`);
        return m.provider.request(a);
      },
    };
    return { calls: m.calls, provider, listeners };
  }

  it("names the plan's chain in each transaction, except through Desktop forwarding", async () => {
    const w = wallet([11155111]);
    await sendPlan(plan(), eip1193Sender(w.provider, STANDARD_SENDER, 1));
    const sent = (w.calls.find((c) => c.method === "eth_sendTransaction")!.params as object[])[0];
    expect(sent).toMatchObject({ chainId: "0xaa36a7" });
    expect(w.listeners).toHaveLength(0);
    const d = wallet([11155111]);
    await sendPlan(plan(DESKTOP_FORWARDED_SENDER), eip1193Sender(d.provider, DESKTOP_FORWARDED_SENDER, 1));
    expect(
      (d.calls.find((c) => c.method === "eth_sendTransaction")!.params as object[])[0],
    ).not.toHaveProperty("chainId");
  });

  it("sends nothing when the wallet is on another chain after gas estimation", async () => {
    const w = wallet([11155111, 1]);
    await expect(sendPlan(plan(), eip1193Sender(w.provider, STANDARD_SENDER, 1))).rejects.toThrow(
      /on chain 1 after gas estimation/,
    );
    expect(w.calls.some((c) => c.method === "eth_sendTransaction")).toBe(false);
  });

  it("sends nothing when the wallet announces a chain change during estimation", async () => {
    // The wallet reports the plan's chain both times, but announced a change in between.
    const w = wallet([11155111], 1);
    await expect(sendPlan(plan(), eip1193Sender(w.provider, STANDARD_SENDER, 1))).rejects.toThrow(
      /changed chain to 0x1 after gas estimation; nothing was sent/,
    );
    expect(w.calls.some((c) => c.method === "eth_sendTransaction")).toBe(false);
    expect(w.listeners).toHaveLength(0);
  });

  it("records no step when the wallet changes chain during the prompt of a send that names no chain", async () => {
    // Through Desktop forwarding the transaction carries no chainId, so the wallet could have sent
    // it on the chain it moved to; the receipt it answers with comes from that chain.
    const w = wallet([11155111], undefined, 1);
    const err = (await sendPlan(
      plan(DESKTOP_FORWARDED_SENDER),
      eip1193Sender(w.provider, DESKTOP_FORWARDED_SENDER, 1),
    ).catch((e: unknown) => e)) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ hash: `0x${"ab".repeat(32)}`, failedIndex: 0 });
    expect(err.steps).toHaveLength(0);
    expect(err.message).toMatch(/changed chain to 0x1 while transaction 1 \(0x(ab){32}\) was pending/);
    expect(w.calls.filter((c) => c.method === "eth_sendTransaction")).toHaveLength(1);
    expect(w.listeners).toHaveLength(0);
  });

  it("records no step when the wallet is on another chain once the receipt arrives", async () => {
    // Checked before the estimate, after it, and after the receipt.
    const w = wallet([11155111, 11155111, 1]);
    const err = (await sendPlan(plan(), eip1193Sender(w.provider, STANDARD_SENDER, 1)).catch(
      (e: unknown) => e,
    )) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ hash: `0x${"ab".repeat(32)}`, failedIndex: 0 });
    expect(err.steps).toHaveLength(0);
    expect(err.message).toMatch(/is on chain 1 while transaction 1 .* was pending/);
  });

  it("stops the receipt wait at the poll where the wallet changes chain", async () => {
    // The wallet moves while the transaction is pending; polling on would ask the wrong chain until
    // the timeout.
    const m = mockProvider();
    const listeners: ((id: unknown) => void)[] = [];
    let receipts = 0;
    const provider = {
      on: (event: string, l: (id: unknown) => void) => {
        if (event === "chainChanged") listeners.push(l);
      },
      removeListener: (_: string, l: (id: unknown) => void) => {
        listeners.splice(listeners.indexOf(l), 1);
      },
      request: async (a: { method: string; params?: readonly unknown[] | object }) => {
        if (a.method === "eth_getTransactionReceipt") {
          receipts++;
          for (const l of [...listeners]) l("0x1");
          return null;
        }
        return m.provider.request(a);
      },
    };
    const err = (await sendPlan(
      plan(),
      eip1193Sender(provider, STANDARD_SENDER, { pollMs: 1, timeoutMs: 60_000 }),
    ).catch((e: unknown) => e)) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ hash: `0x${"ab".repeat(32)}`, failedIndex: 0 });
    expect(err.steps).toHaveLength(0);
    expect(err.message).toMatch(/changed chain to 0x1 while transaction 1 \(0x(ab){32}\) was pending/);
    expect(receipts).toBe(1);
    expect(listeners).toHaveLength(0);
  });

  it("goes on when the wallet's chainChanged names the plan's chain", async () => {
    // A provider can send the event again when its session refreshes, naming the chain it is on.
    const m = mockProvider();
    const listeners: ((id: unknown) => void)[] = [];
    const provider = {
      on: (event: string, l: (id: unknown) => void) => {
        if (event === "chainChanged") listeners.push(l);
      },
      removeListener: (_: string, l: (id: unknown) => void) => {
        listeners.splice(listeners.indexOf(l), 1);
      },
      request: async (a: { method: string; params?: readonly unknown[] | object }) => {
        if (a.method === "eth_getTransactionReceipt" || a.method === "eth_sendTransaction")
          for (const l of [...listeners]) l("0xaa36a7");
        return m.provider.request(a);
      },
    };
    const { hashes } = await sendPlan(plan(), eip1193Sender(provider, STANDARD_SENDER, 1));
    expect(hashes).toHaveLength(2);
    expect(listeners).toHaveLength(0);
  });

  // A wallet that sends `ids` as chainChanged events at its first receipt poll.
  function emitting(ids: unknown[]) {
    const m = mockProvider();
    const listeners: ((id: unknown) => void)[] = [];
    let sent = false;
    const provider = {
      on: (event: string, l: (id: unknown) => void) => {
        if (event === "chainChanged") listeners.push(l);
      },
      removeListener: (_: string, l: (id: unknown) => void) => {
        listeners.splice(listeners.indexOf(l), 1);
      },
      request: async (a: { method: string; params?: readonly unknown[] | object }) => {
        if (a.method === "eth_getTransactionReceipt" && !sent) {
          sent = true;
          for (const id of ids) for (const l of [...listeners]) l(id);
        }
        return m.provider.request(a);
      },
    };
    return provider;
  }

  it("fails a send whose wallet moves away and back while the receipt is pending", async () => {
    const err = (await sendPlan(
      plan(),
      eip1193Sender(emitting(["0x1", "0xaa36a7"]), STANDARD_SENDER, 1),
    ).catch((e: unknown) => e)) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err.steps).toHaveLength(0);
    expect(err.message).toMatch(/changed chain to 0x1 while transaction 1 .* was pending/);
  });

  it("reads a chain ID given as a number or as decimal text, and counts any other value as a move", async () => {
    for (const same of [11155111, "11155111", "0xAA36A7"]) {
      const { hashes } = await sendPlan(plan(), eip1193Sender(emitting([same]), STANDARD_SENDER, 1));
      expect(hashes, String(same)).toHaveLength(2);
    }
    for (const junk of ["sepolia", "", null, { chainId: "0xaa36a7" }]) {
      const err = (await sendPlan(plan(), eip1193Sender(emitting([junk]), STANDARD_SENDER, 1)).catch(
        (e: unknown) => e,
      )) as PublishError;
      expect(err, String(junk)).toBeInstanceOf(PublishError);
      expect(err.steps).toHaveLength(0);
    }
  });

  it("throws with the hash when the wallet answers the receipt and then not its chain", async () => {
    // The third chain read is the one after the receipt. It never settles, and the signal stops it.
    const m = mockProvider();
    const stop = new AbortController();
    let chainReads = 0;
    const provider = {
      request: async (a: { method: string; params?: readonly unknown[] | object }) => {
        if (a.method === "eth_chainId" && ++chainReads === 3) {
          setTimeout(() => stop.abort(), 5);
          return new Promise(() => undefined);
        }
        return m.provider.request(a);
      },
    };
    const err = (await sendPlan(
      plan(),
      eip1193Sender(provider, STANDARD_SENDER, { pollMs: 1, signal: stop.signal }),
    ).catch((e: unknown) => e)) as PublishError;
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ hash: `0x${"ab".repeat(32)}`, failedIndex: 0 });
    expect(err.steps).toHaveLength(0);
    expect(err.message).toMatch(
      /Transaction 1 \(0x(ab){32}\) has a receipt, but the wait was stopped before its chain was read/,
    );
  });
});

describe("readSenderCapability", () => {
  const wallet = (answer: unknown) => ({
    request: async ({ method }: { method: string }) => {
      if (method !== "wallet_getCapabilities") throw new Error(method);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  });

  it("reads Desktop forwarding's calldata cap", async () => {
    const cap = await readSenderCapability(
      wallet({ "0xaa36a7": { desktopForwarding: { maxTransactionDataBytes: 8192 } } }),
      11155111,
    );
    expect(cap).toMatchObject({ maxCalldataBytes: 8192, maxRecordsPerCall: 20, setsGas: false });
  });

  it("treats any other wallet as a standard sender", async () => {
    expect(await readSenderCapability(wallet({}), 11155111)).toEqual(STANDARD_SENDER);
    expect(
      await readSenderCapability(
        wallet({ "0x1": { desktopForwarding: { maxTransactionDataBytes: 10240 } } }),
        11155111,
      ),
    ).toEqual(STANDARD_SENDER);
    expect(await readSenderCapability(wallet(new Error("unsupported")), 11155111)).toEqual(STANDARD_SENDER);
  });

  it("caps a forwarded publish call at 20 records when a larger cap is reported", async () => {
    const cap = await readSenderCapability(
      wallet({ "0xaa36a7": { desktopForwarding: { maxTransactionDataBytes: 64 * 1024 } } }),
      11155111,
    );
    expect(cap.maxCalldataBytes).toBe(64 * 1024);
    expect(maxRecordsWithin(1, records(30), 0, cap)).toBe(20);
  });
});
