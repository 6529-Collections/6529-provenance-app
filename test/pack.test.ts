// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import type { Hex } from "viem";
import type { Action, RecordInput } from "../src/actions.js";
import { planActions, planRelease, PlanError, type Measure } from "../src/pack.js";
import type { PlannedTx } from "../src/simulate.js";

const Z = `0x${"00".repeat(32)}` as Hex;
const header = {
  manifestCid: "0x01551220" as Hex,
  manifestHash: { algorithm: 1, digest: `0x${"11".repeat(32)}` as Hex, canonicalizationId: Z },
  rootCid: "0x" as Hex,
  arweaveId: Z,
  sourceCommit: `0x${"22".repeat(20)}` as Hex,
  label: "test",
};

function records(n: number, seed = 1): RecordInput[] {
  // Labels of varying length make gas per record vary, as on the chain.
  let x = seed;
  return Array.from({ length: n }, (_, i) => {
    x = (x * 1103515245 + 12345) % 2 ** 31;
    return {
      subjectId: `0x${(i + 1).toString(16).padStart(64, "0")}` as Hex,
      recordType: Z,
      schemaId: Z,
      contentHash: { algorithm: 1, digest: Z, canonicalizationId: Z },
      effectiveAt: 1n,
      cid: "0x" as Hex,
      arweaveId: Z,
      label: "x".repeat(x % 128),
      expectedVersion: 0,
    };
  });
}

// A gas model shaped like the Glamsterdam figures in the contract's docs/gas.md: about 680,000
// gas per record plus 2,600 per label byte, 930,000 for openRelease, 60,000 per transaction for
// the Safe and calldata. It also checks the order the chain enforces.
function model(opts: { failSubject?: Hex } = {}) {
  let calls = 0;
  const gasOf = (a: Action): bigint => {
    switch (a.kind) {
      case "openRelease":
        return 931_187n;
      case "publish":
        return a.records.reduce((g, r) => g + 680_000n + BigInt(r.label.length) * 2_600n, 30_000n);
      case "sealRelease":
        return 45_000n;
      default:
        return 250_000n;
    }
  };
  const measure: Measure = async (prefix: readonly PlannedTx[], candidate: PlannedTx) => {
    calls++;
    const opened = [...prefix, candidate]
      .flatMap((t) => t.actions)
      .findIndex((a) => a.kind === "openRelease");
    const firstPublish = [...prefix, candidate]
      .flatMap((t) => t.actions)
      .findIndex((a) => a.kind === "publish");
    if (firstPublish !== -1 && opened > firstPublish)
      return { ok: false, gasUsed: 0n, error: "ReleaseNotOpen(1, 0)" };
    for (const a of candidate.actions) {
      if (a.kind === "publish" && a.records.some((r) => r.subjectId === opts.failSubject)) {
        return { ok: false, gasUsed: 0n, error: `UnknownSchema(${Z})` };
      }
    }
    return { ok: true, gasUsed: candidate.actions.reduce((g, a) => g + gasOf(a), 60_000n) };
  };
  return { measure, gasOf, calls: () => calls };
}

const flat = (txs: { actions: Action[] }[]) => txs.flatMap((t) => t.actions);
const published = (txs: { actions: Action[] }[]) =>
  flat(txs).flatMap((a) => (a.kind === "publish" ? a.records : []));

describe("planRelease for a Safe", () => {
  it.each([1, 7, 44, 402])(
    "packs %i records under the budget, in order, opened first and sealed last",
    async (n) => {
      const recs = records(n);
      const m = model();
      const budget = 36_000_000n;
      const txs = await planRelease(
        { target: { kind: "open", releaseId: 3, header }, records: recs, seal: true, budget, sender: "safe" },
        m.measure,
      );
      expect(txs.every((t) => t.gasUsed <= budget)).toBe(true);
      expect(published(txs)).toEqual(recs);
      const all = flat(txs);
      expect(all[0]!.kind).toBe("openRelease");
      expect(all.at(-1)).toEqual({ kind: "sealRelease", releaseId: 3, expectedRecordCount: n });
      expect(all.filter((a) => a.kind === "sealRelease")).toHaveLength(1);
      // Each transaction but the last is at least 90% full, or could not take the next record.
      txs.slice(0, -1).forEach((t, i) => {
        const next = txs[i + 1]!.actions.find((a) => a.kind === "publish");
        const nextRecord = next && next.kind === "publish" ? next.records[0]! : undefined;
        const nextGas = nextRecord ? 680_000n + BigInt(nextRecord.label.length) * 2_600n : 0n;
        expect(t.gasUsed * 10n >= budget * 9n || t.gasUsed + nextGas > budget).toBe(true);
      });
    },
  );

  it("matches the transaction count of a greedy packer that knows the exact gas", async () => {
    const recs = records(402, 7);
    const m = model();
    const budget = 36_000_000n;
    const txs = await planRelease(
      { target: { kind: "open", releaseId: 1, header }, records: recs, seal: true, budget, sender: "safe" },
      m.measure,
    );
    let count = 1;
    let gas = 60_000n + 931_187n + 30_000n;
    for (const r of recs) {
      const g = 680_000n + BigInt(r.label.length) * 2_600n;
      if (gas + g > budget) {
        count++;
        gas = 60_000n + 30_000n;
      }
      gas += g;
    }
    expect(txs.length).toBeLessThanOrEqual(count + 1);
    expect(m.calls()).toBeLessThan(txs.length * 9);
  });

  it("puts registrations in the first transaction after openRelease", async () => {
    const pre: Action[] = [{ kind: "registerRecordType", literal: "PUBLIC_DOCUMENT" }];
    const txs = await planRelease(
      {
        target: { kind: "open", releaseId: 2, header },
        preActions: pre,
        records: records(3),
        seal: true,
        budget: 30_000_000n,
        sender: "safe",
      },
      model().measure,
    );
    expect(txs[0]!.actions.map((a) => a.kind)).toEqual([
      "openRelease",
      "registerRecordType",
      "publish",
      "sealRelease",
    ]);
  });

  it("continues an open release and seals with the running total", async () => {
    const txs = await planRelease(
      {
        target: { kind: "existing", releaseId: 5, recordsSoFar: 40 },
        records: records(10),
        seal: true,
        budget: 30_000_000n,
        sender: "safe",
      },
      model().measure,
    );
    expect(flat(txs).at(-1)).toEqual({ kind: "sealRelease", releaseId: 5, expectedRecordCount: 50 });
    expect(flat(txs).some((a) => a.kind === "openRelease")).toBe(false);
  });

  it("leaves the release open when asked", async () => {
    const txs = await planRelease(
      {
        target: { kind: "open", releaseId: 1, header },
        records: records(3),
        seal: false,
        budget: 30_000_000n,
        sender: "safe",
      },
      model().measure,
    );
    expect(flat(txs).some((a) => a.kind === "sealRelease")).toBe(false);
  });

  it("names the record that fails in simulation", async () => {
    const recs = records(20);
    await expect(
      planRelease(
        {
          target: { kind: "open", releaseId: 1, header },
          records: recs,
          seal: true,
          budget: 30_000_000n,
          sender: "safe",
        },
        model({ failSubject: recs[12]!.subjectId }).measure,
      ),
    ).rejects.toThrow(/Record 13 fails in simulation: UnknownSchema/);
  });

  it("reports the revert when the search runs out of tries before it measures one record", async () => {
    // Every batch of two records or more reverts; eight halvings from 400 never reach one record.
    const measure: Measure = async (_prefix, candidate) => {
      const publish = candidate.actions.find((a) => a.kind === "publish");
      return publish && publish.records.length >= 2
        ? { ok: false, gasUsed: 0n, error: "SubjectTypeMismatch" }
        : { ok: true, gasUsed: 100_000n };
    };
    await expect(
      planRelease(
        {
          target: { kind: "existing", releaseId: 1, recordsSoFar: 0 },
          records: records(400),
          seal: false,
          budget: 1_000_000_000n,
          perRecordGuess: 1n,
          sender: "key",
        },
        measure,
      ),
    ).rejects.toThrow(
      /No transaction from record 1 fit in 1000000000 gas in 8 measurements; the smallest measured, \d+ records, failed: SubjectTypeMismatch\./,
    );
  });

  it("refuses a budget one record cannot fit in", async () => {
    await expect(
      planRelease(
        {
          target: { kind: "open", releaseId: 1, header },
          records: records(2),
          seal: true,
          budget: 500_000n,
          sender: "safe",
        },
        model().measure,
      ),
    ).rejects.toBeInstanceOf(PlanError);
  });
});

describe("planRelease for a publisher key", () => {
  it("sends open, each publish batch and seal as separate transactions", async () => {
    const txs = await planRelease(
      {
        target: { kind: "open", releaseId: 1, header },
        records: records(100),
        seal: true,
        budget: 20_000_000n,
        sender: "key",
      },
      model().measure,
    );
    expect(txs.every((t) => t.actions.length === 1)).toBe(true);
    expect(txs[0]!.actions[0]!.kind).toBe("openRelease");
    expect(txs.at(-1)!.actions[0]!.kind).toBe("sealRelease");
    expect(published(txs)).toHaveLength(100);
  });
});

describe("planActions", () => {
  it("splits owner calls in order when they pass the budget", async () => {
    const actions: Action[] = Array.from({ length: 10 }, (_, i) => ({
      kind: "registerRecordType",
      literal: `T${i}`,
    }));
    const txs = await planActions(actions, 1_000_000n, model().measure);
    expect(txs.map((t) => t.actions.length)).toEqual([3, 3, 3, 1]);
    expect(flat(txs)).toEqual(actions);
  });
});

describe("planRelease with input changed during measurement", () => {
  it("returns the candidates it measured, not ones rebuilt from the caller's records", async () => {
    const recs = records(30);
    const original = structuredClone(recs);
    const m = model();
    const measured: string[] = [];
    // A measurement that waits, during which the caller's records change.
    const measure: Measure = async (prefix, candidate) => {
      measured.push(
        JSON.stringify(candidate.actions, (_k, v: unknown) => (typeof v === "bigint" ? `${v}n` : v)),
      );
      await new Promise((r) => setTimeout(r, 0));
      recs.forEach((r) => (r.label = "changed while measuring"));
      recs.push(...records(3, 7));
      return m.measure(prefix, candidate);
    };
    const txs = await planRelease(
      {
        target: { kind: "existing", releaseId: 4, recordsSoFar: 0 },
        records: recs,
        seal: true,
        budget: 6_000_000n,
        sender: "key",
      },
      measure,
    );
    expect(published(txs)).toEqual(original);
    for (const t of txs)
      expect(measured).toContain(
        JSON.stringify(t.actions, (_k, v: unknown) => (typeof v === "bigint" ? `${v}n` : v)),
      );
    expect(Object.isFrozen(txs[0]!.actions[0])).toBe(true);
  });
});
