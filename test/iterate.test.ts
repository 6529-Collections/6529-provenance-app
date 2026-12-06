// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import type { Address, Hex, PublicClient } from "viem";
import { iterateAllVersions, iterateReleases, readAllVersions } from "../src/registry.js";

const REG = "0x00000000000000000000000000000000000000aa" as Address;
const id = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;

// Three subjects with 120, 3 and 7 versions. Sequences count up across subjects in that order.
const COUNTS = [120, 3, 7];
const IDS = COUNTS.map((_, i) => id(i + 1));
const firstSequence = (k: number) => COUNTS.slice(0, k).reduce((a, b) => a + b, 0) + 1;

function stub() {
  const limits: number[] = [];
  const client = {
    chain: { contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } },
    getBlock: async () => ({ number: 7n }),
    readContract: async ({ functionName, args }: { functionName: string; args: bigint[] }) => {
      expect(functionName).toBe("subjects");
      const [off, n] = args as [bigint, bigint];
      return IDS.slice(Number(off), Number(off + n));
    },
    multicall: async ({
      contracts,
    }: {
      contracts: { functionName: string; args: [Hex, number, number] }[];
    }) =>
      contracts.map(({ functionName, args }) => {
        const k = IDS.indexOf(args[0]);
        if (functionName === "subject") return { versionCount: COUNTS[k]!, recordType: id(99) };
        expect(functionName).toBe("getVersions");
        const [, from, limit] = args;
        limits.push(limit);
        const to = Math.min(from + limit - 1, COUNTS[k]!);
        return Array.from({ length: to - from + 1 }, (_, j) => ({
          version: from + j,
          sequence: firstSequence(k) + from - 1 + j,
        }));
      }),
  } as unknown as PublicClient;
  return { client, limits };
}

// A client that fails the test on any read: the size checks come before the first one.
const noReads = new Proxy(
  {},
  {
    get: () => () => {
      throw new Error("read");
    },
  },
) as PublicClient;

describe("iterateAllVersions", () => {
  it("yields every version in chunks of at most maxVersionsPerYield, a long subject across several", async () => {
    const { client, limits } = stub();
    const progress: [number, number][] = [];
    const chunks: number[][] = [];
    for await (const chunk of iterateAllVersions(client, REG, 3, {
      subjectsPerPage: 2,
      maxVersionsPerYield: 25,
      onProgress: (done, total) => progress.push([done, total]),
    }))
      chunks.push(chunk.map((v) => v.sequence));
    expect(chunks.every((c) => c.length >= 1 && c.length <= 25)).toBe(true);
    expect(chunks.flat()).toEqual(Array.from({ length: 130 }, (_, i) => i + 1));
    expect(chunks.slice(0, 4).map((c) => c.length)).toEqual([25, 25, 25, 25]);
    expect(Math.max(...limits)).toBeLessThanOrEqual(25);
    expect(progress).toEqual([
      [2, 3],
      [3, 3],
    ]);
  });

  it("reads at most 50 versions a call with the default chunk", async () => {
    const { client, limits } = stub();
    const chunks: number[] = [];
    for await (const chunk of iterateAllVersions(client, REG, 3)) chunks.push(chunk.length);
    expect(chunks).toEqual([130]);
    expect(limits).toEqual([50, 50, 20, 3, 7]);
  });

  it("refuses a size below 1 or a count below 0 before any read", async () => {
    for (const o of [{ subjectsPerPage: 0 }, { maxVersionsPerYield: 0 }, { subjectsPerPage: 1.5 }]) {
      await expect(iterateAllVersions(noReads, REG, 3, o).next()).rejects.toThrow(RangeError);
    }
    await expect(iterateAllVersions(noReads, REG, -1).next()).rejects.toThrow(RangeError);
  });

  it("gives readAllVersions every version in sequence order, with progress by subject", async () => {
    const { client } = stub();
    const progress: number[] = [];
    const all = await readAllVersions(client, REG, 3, (done) => progress.push(done));
    expect(all.map((v) => v.sequence)).toEqual(Array.from({ length: 130 }, (_, i) => i + 1));
    expect(progress).toEqual([3]);
  });
});

// One eth_call carries every getVersions call Multicall3 batches into it, so the versions they read
// add up to its gas: 100 calls of 50 long-labelled versions would pass a 50M gas cap.
describe("iterateAllVersions and readAllVersions per eth_call", () => {
  const SUBJECTS = 60;
  const PER = 50;
  function wide() {
    const ids = Array.from({ length: SUBJECTS }, (_, k) => id(k + 1));
    const perCall: number[] = [];
    const limits: number[] = [];
    const client = {
      chain: { contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } },
      getBlock: async () => ({ number: 7n }),
      readContract: async ({ args: [off, n] }: { args: [bigint, bigint] }) =>
        ids.slice(Number(off), Number(off + n)),
      multicall: async ({
        contracts,
      }: {
        contracts: { functionName: string; args: [Hex, number, number] }[];
      }) => {
        let versions = 0;
        const out = contracts.map(({ functionName, args }) => {
          const k = ids.indexOf(args[0]);
          if (functionName === "subject") return { versionCount: PER, recordType: id(99) };
          const [, from, limit] = args;
          limits.push(limit);
          const to = Math.min(from + limit - 1, PER);
          versions += to - from + 1;
          return Array.from({ length: to - from + 1 }, (_, j) => ({
            version: from + j,
            sequence: k * PER + from + j,
            deleted: false,
          }));
        });
        if (versions > 0) perCall.push(versions);
        return out;
      },
    } as unknown as PublicClient;
    return { client, perCall, limits };
  }
  const every = Array.from({ length: SUBJECTS * PER }, (_, i) => i + 1);

  it("read at most 500 versions in one eth_call by default", async () => {
    const { client, perCall } = wide();
    const all = await readAllVersions(client, REG, SUBJECTS);
    expect(all.map((v) => v.sequence)).toEqual(every);
    expect(Math.max(...perCall)).toBeLessThanOrEqual(500);
  });

  it("take a lower maxVersionsPerCall, below one getVersions page too", async () => {
    for (const max of [120, 10]) {
      const { client, perCall, limits } = wide();
      const all = await readAllVersions(client, REG, SUBJECTS, undefined, undefined, {
        maxVersionsPerCall: max,
      });
      expect(all.map((v) => v.sequence)).toEqual(every);
      expect(Math.max(...perCall)).toBeLessThanOrEqual(max);
      expect(Math.max(...limits)).toBe(Math.min(50, max));
      const chunks: number[] = [];
      for await (const chunk of iterateAllVersions(client, REG, SUBJECTS, { maxVersionsPerCall: max }))
        chunks.push(chunk.length);
      expect(chunks.reduce((a, b) => a + b, 0)).toBe(SUBJECTS * PER);
    }
  });

  it("refuses a maxVersionsPerCall below 1 before any read", async () => {
    await expect(iterateAllVersions(noReads, REG, 3, { maxVersionsPerCall: 0 }).next()).rejects.toThrow(
      RangeError,
    );
    await expect(
      readAllVersions(noReads, REG, 3, undefined, 1n, { maxVersionsPerCall: 0.5 }),
    ).rejects.toThrow(RangeError);
  });
});

// The owner can publish a version of another type while no version of the subject is live
// (v1.0.0-beta.2 on). State then holds only the new type, so a version from before is not given it.
describe("iterateAllVersions after the owner sets a new record type", () => {
  const A = id(0xa);
  const B = id(0xb);
  // Subject 1: version 1 published as A and deleted, then the owner published version 2 as B, and
  // version 3 as B, since deleted. Subject 2: every version deleted. Subject 3: none deleted.
  const SUBJECTS: { versions: boolean[]; recordType: Hex }[] = [
    { versions: [true, false, true], recordType: B },
    { versions: [true, true], recordType: B },
    { versions: [false, false], recordType: A },
  ];
  const ids = SUBJECTS.map((_, i) => id(i + 1));
  const client = {
    chain: { contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } },
    getBlock: async () => ({ number: 7n }),
    readContract: async ({ args: [off, n] }: { args: [bigint, bigint] }) =>
      ids.slice(Number(off), Number(off + n)),
    multicall: async ({
      contracts,
    }: {
      contracts: { functionName: string; args: [Hex, number, number] }[];
    }) =>
      contracts.map(({ functionName, args }) => {
        const k = ids.indexOf(args[0]);
        const s = SUBJECTS[k]!;
        if (functionName === "subject")
          return { versionCount: s.versions.length, recordType: s.recordType, liveVersionCount: 0 };
        const [, from, limit] = args;
        return s.versions
          .slice(from - 1, from - 1 + limit)
          .map((deleted, j) => ({ version: from + j, sequence: k * 10 + from + j, deleted }));
      }),
  } as unknown as PublicClient;

  it.each([1, 2, 5000])(
    "gives a version the subject's type only from its oldest live version on (%i a yield)",
    async (maxVersionsPerYield) => {
      const rows: [Hex, number, Hex | undefined, Hex][] = [];
      for await (const chunk of iterateAllVersions(client, REG, 3, { maxVersionsPerYield }))
        for (const v of chunk) rows.push([v.subjectId, v.version, v.recordType, v.subjectRecordType]);
      expect(rows).toEqual([
        [ids[0], 1, undefined, B],
        [ids[0], 2, B, B],
        [ids[0], 3, B, B],
        [ids[1], 1, undefined, B],
        [ids[1], 2, undefined, B],
        [ids[2], 1, A, A],
        [ids[2], 2, A, A],
      ]);
    },
  );

  it("gives readAllVersions the same types", async () => {
    const all = await readAllVersions(client, REG, 3);
    expect(all.map((v) => v.recordType)).toEqual([undefined, B, B, undefined, undefined, A, A]);
    expect(all.map((v) => v.subjectRecordType)).toEqual([B, B, B, B, B, A, A]);
  });
});

describe("iterateReleases", () => {
  it("refuses a page size or first release below 1 before any read", async () => {
    for (const o of [{ pageSize: 0 }, { pageSize: -5 }, { from: 0 }, { pageSize: Number.NaN }]) {
      await expect(iterateReleases(noReads, REG, 3, o).next()).rejects.toThrow(RangeError);
    }
  });
});
