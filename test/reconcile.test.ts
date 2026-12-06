// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  ContractFunctionRevertedError,
  encodeErrorResult,
  keccak256,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { provenanceRegistryAbi } from "../src/abi/provenanceRegistry.js";
import { literalId } from "../src/actions.js";
import { cidToString, rawCidV1 } from "../src/cid.js";
import { jcsOfValue } from "../src/jcs.js";
import { RELEASE_MANIFEST_KIND, reconcileRelease } from "../src/reconcile.js";
import { PROFILE_CANONICALIZATIONS } from "../src/verify.js";

const REG: Address = "0xFF4d580292E85A9532E7653fadFD53F97cdA6B5e";
const S1 = `0x${"01".repeat(32)}` as Hex;
const S2 = `0x${"02".repeat(32)}` as Hex;
const D1 = `0x${"a1".repeat(32)}` as Hex;
const D2 = `0x${"a2".repeat(32)}` as Hex;
const JCS = literalId("RFC8785_JCS");
// The profile registry registered RFC8785_JCS with the profile's spec CID.
const JCS_REGISTRATION = {
  literal: "RFC8785_JCS",
  specCid: PROFILE_CANONICALIZATIONS["RFC8785_JCS"]!.specCid,
};

/**
 * Release 3 holds sequences 10 and 11: S1 version 1 and S2 version 2 (deleted). Each live version's
 * CID is a raw CIDv1 whose digest is the subject ID, or a dag-pb CIDv1 with `dagPb`.
 */
function chain(manifest: Uint8Array, manifestCid?: Hex, dagPb = false) {
  const version = (subject: Hex, v: number, sequence: number, digest: Hex, deleted = false) => ({
    version: v,
    sequence,
    releaseId: 3,
    contentHash: { algorithm: 1, digest, canonicalizationId: JCS },
    deleted,
    cid: deleted ? "0x" : `0x01${dagPb ? "70" : "55"}1220${subject.slice(2)}`,
  });
  const versions: Record<string, unknown[]> = {
    [S1]: [version(S1, 1, 10, D1)],
    [S2]: [version(S2, 1, 4, `0x${"99".repeat(32)}`), version(S2, 2, 11, D2, true)],
  };
  return {
    getChainId: async () => 11155111,
    chain: { contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } },
    getBlock: async () => ({ number: 7n }),
    getCode: async () => "0x",
    readContract: async ({ functionName }: { functionName: string }) => {
      if (functionName === "getRelease")
        return {
          isSealed: true,
          firstSequence: 10,
          recordCount: 2,
          manifestCid: manifestCid ?? `0x${Buffer.from(rawCidV1(manifest)).toString("hex")}`,
          manifestHash: { algorithm: 1, digest: keccak256(manifest), canonicalizationId: JCS },
        };
      if (functionName === "canonicalization") return JCS_REGISTRATION;
      throw new Error(functionName);
    },
    multicall: async ({
      contracts,
      allowFailure,
    }: {
      contracts: { functionName: string; args: unknown[] }[];
      allowFailure: boolean;
    }) =>
      contracts.map((c) => {
        const id = c.args[0] as Hex;
        if (c.functionName === "subject") {
          subjectReads.push(id);
          // The registry reverts UnknownSubject for a subject with no versions.
          if (!versions[id]) return unknownSubject(id, allowFailure);
          return allowFailure
            ? { status: "success", result: { versionCount: versions[id].length } }
            : { versionCount: versions[id].length };
        }
        if (c.functionName === "getVersions") return versions[id] ?? [];
        throw new Error(c.functionName);
      }),
  } as unknown as PublicClient;
}

const subjectReads: Hex[] = [];

function unknownSubject(id: Hex, allowFailure: boolean) {
  const error = new ContractFunctionRevertedError({
    abi: provenanceRegistryAbi,
    functionName: "subject",
    data: encodeErrorResult({ abi: provenanceRegistryAbi, errorName: "UnknownSubject", args: [id] }),
  });
  if (!allowFailure) throw error;
  return { status: "failure", error };
}

const manifestOf = (rows: object[]) => jcsOfValue({ kind: RELEASE_MANIFEST_KIND, records: rows as never });

describe("reconcileRelease", () => {
  it("reconciles a sealed release with its manifest, deleted versions included", async () => {
    const m = manifestOf([
      { subject_id: S1, digest: D1, version: 1 },
      { subject_id: S2, digest: D2 },
    ]);
    const r = await reconcileRelease(chain(m), REG, 3, m);
    expect(r.manifest.verified).toBe(true);
    expect(r.sealed).toBe(true);
    expect(r.reconciled).toBe(true);
    expect(r.rows.map((x) => [x.sequence, x.version, x.deleted, x.ok])).toEqual([
      [10, 1, false, true],
      [11, 2, true, true],
    ]);
  });

  it("does not reconcile a sealed release that holds other records than its manifest lists", async () => {
    // The manifest the header commits to lists D2 in the second row, but the chain holds D1 there.
    const listed = manifestOf([
      { subject_id: S1, digest: D1 },
      { subject_id: S1, digest: D2 },
    ]);
    const r = await reconcileRelease(chain(listed), REG, 3, listed);
    expect(r.manifest.verified).toBe(true);
    expect(r.sealed).toBe(true);
    expect(r.reconciled).toBe(false);
    expect(r.rows[1]!.problem).toMatch(/no version at sequence 11/);
  });

  it("does not reconcile a manifest whose bytes the header does not name", async () => {
    const committed = manifestOf([
      { subject_id: S1, digest: D1 },
      { subject_id: S2, digest: D2 },
    ]);
    const other = manifestOf([
      { subject_id: S1, digest: D1 },
      { subject_id: S2, digest: D2, version: 2 },
    ]);
    subjectReads.length = 0;
    const r = await reconcileRelease(chain(committed), REG, 3, other);
    expect(r.manifest.verified).toBe(false);
    expect(r.manifestCommitted).toBe(false);
    expect(r.reconciled).toBe(false);
    expect(r.problems[0]).toMatch(/not the bytes the release header commits to/);
    // Rows of bytes the release never committed to are not compared, and no subject is read.
    expect(r.rows).toEqual([]);
    expect(subjectReads).toEqual([]);
    // As a diagnosis, a bounded number of rows can be compared anyway.
    const d = await reconcileRelease(chain(committed), REG, 3, other, { diagnosticRows: 1 });
    expect(d.diagnostic).toBe(true);
    expect(d.reconciled).toBe(false);
    expect(d.rows).toHaveLength(1);
    expect(d.rows[0]!.member).toBe(true);
  });

  it("checks every present row field's type and syntax", async () => {
    const m = manifestOf([
      { subject_id: S1, digest: D1, cid: 42 },
      { subject_id: S2, digest: D2, version: 0 },
    ]);
    const r = await reconcileRelease(chain(m), REG, 3, m);
    expect(r.reconciled).toBe(false);
    expect(r.rows[0]).toMatchObject({ member: false, ok: false });
    expect(r.rows[0]!.problem).toMatch(/cid 42 is not text/);
    expect(r.rows[1]!.problem).toMatch(/version 0 is not a version number/);
  });

  it("keeps membership apart from the row's locator", async () => {
    const otherCid = `0x01551220${"ee".repeat(32)}`;
    const m = manifestOf([
      { subject_id: S1, digest: D1, cid: otherCid },
      { subject_id: S2, digest: D2, cid: `0x01551220${S2.slice(2)}` },
    ]);
    const r = await reconcileRelease(chain(m), REG, 3, m);
    // Row 1 names the right record but another location; row 2's version is deleted, so its
    // original CID is not in state to compare.
    expect(r.rows.map((x) => [x.member, x.locator, x.ok])).toEqual([
      [true, "mismatch", false],
      [true, "unavailable", true],
    ]);
    expect(r.reconciled).toBe(false);
    const good = manifestOf([
      { subject_id: S1, digest: D1, cid: `0x01551220${S1.slice(2)}` },
      { subject_id: S2, digest: D2, cid: `0x01551220${S2.slice(2)}` },
    ]);
    const g = await reconcileRelease(chain(good), REG, 3, good);
    expect(g.rows.map((x) => x.locator)).toEqual(["match", "unavailable"]);
    expect(g.reconciled).toBe(true);
  });

  it("fails a row whose CID is not a CID, even when its version is deleted", async () => {
    // 36 bytes starting 0x01, so the registry's length rule would take it, but its multihash
    // claims a 33-byte SHA-256 digest: it is not a CID.
    const notACid = `0x01551221${S2.slice(2)}`;
    for (const cid of ["", notACid, "bafkqaaa", ` 0x01551220${S2.slice(2)}`]) {
      const m = manifestOf([
        { subject_id: S1, digest: D1 },
        { subject_id: S2, digest: D2, cid },
      ]);
      const r = await reconcileRelease(chain(m), REG, 3, m);
      expect(r.rows[1]).toMatchObject({ member: false, ok: false, locator: "not-checked" });
      expect(r.rows[1]!.problem).toMatch(/not a CID the registry could hold/);
      expect(r.reconciled).toBe(false);
    }
  });

  it("compares a CIDv0 row with the CIDv1 the registry holds", async () => {
    // S1's version is held as the dag-pb CIDv1 0x0170 1220 ‖ S1; its CIDv0 is 0x1220 ‖ S1.
    const v0 = cidToString(`0x1220${S1.slice(2)}`);
    expect(v0.startsWith("Qm")).toBe(true);
    const m = manifestOf([
      { subject_id: S1, digest: D1, cid: v0 },
      { subject_id: S2, digest: D2 },
    ]);
    const r = await reconcileRelease(chain(m, undefined, true), REG, 3, m);
    expect(r.rows.map((x) => x.locator)).toEqual(["match", "absent"]);
    expect(r.reconciled).toBe(true);
  });

  it("reports the header's manifest CID apart from what the release holds", async () => {
    const m = manifestOf([
      { subject_id: S1, digest: D1 },
      { subject_id: S2, digest: D2 },
    ]);
    const r = await reconcileRelease(chain(m, `0x01551220${"ee".repeat(32)}`), REG, 3, m);
    expect(r.headerCid).toBe("mismatch");
    expect(r.manifestCommitted).toBe(true);
    expect(r.reconciled).toBe(true);
    expect(r.problems.join("\n")).toMatch(/manifest CID does not address these bytes/);
  });

  it("finds a long-history subject's version by binary search, reading little", async () => {
    // S3 has 1,000 versions; version k has sequence k, and release 3 holds sequences 600 and 601.
    const S3 = `0x${"03".repeat(32)}` as Hex;
    const D = (k: number) => `0x${k.toString(16).padStart(64, "0")}` as Hex;
    const ver = (k: number) => ({
      version: k,
      sequence: k,
      releaseId: k === 600 || k === 601 ? 3 : 1,
      contentHash: { algorithm: 1, digest: D(k), canonicalizationId: JCS },
      deleted: false,
      cid: "0x",
    });
    const m = manifestOf([
      { subject_id: S3, digest: D(600) },
      { subject_id: S3, digest: D(601), version: 601 },
    ]);
    let reads = 0;
    const client = {
      getChainId: async () => 11155111,
      chain: { contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } },
      getBlock: async () => ({ number: 7n }),
      getCode: async () => "0x",
      readContract: async ({ functionName, args }: { functionName: string; args: number[] }) => {
        reads++;
        if (functionName === "getRelease")
          return {
            isSealed: true,
            firstSequence: 600,
            recordCount: 2,
            manifestCid: "0x",
            manifestHash: { algorithm: 1, digest: keccak256(m), canonicalizationId: JCS },
          };
        if (functionName === "canonicalization") return JCS_REGISTRATION;
        if (functionName === "getVersion") return ver(args[1]!);
        if (functionName === "getVersions") {
          const from = args[1]!;
          return Array.from({ length: Math.max(0, Math.min(50, 1000 - from + 1)) }, (_, i) => ver(from + i));
        }
        throw new Error(functionName);
      },
      multicall: async ({ contracts }: { contracts: { functionName: string }[] }) =>
        contracts.map((c) => {
          if (c.functionName === "subject") return { status: "success", result: { versionCount: 1000 } };
          throw new Error(c.functionName);
        }),
    } as unknown as PublicClient;
    const r = await reconcileRelease(client, REG, 3, m);
    expect(r.reconciled).toBe(true);
    expect(r.rows.map((x) => x.version)).toEqual([600, 601]);
    // A binary search over 1,000 versions plus one page, not twenty pages.
    expect(reads).toBeLessThan(20);
  });

  it("counts rows against the release's record count", async () => {
    const m = manifestOf([{ subject_id: S1, digest: D1 }]);
    const r = await reconcileRelease(chain(m), REG, 3, m);
    expect(r.reconciled).toBe(false);
    expect(r.problems.join("\n")).toMatch(/lists 1 records; the release holds 2/);
  });

  it("reports a row naming a subject the registry does not hold, and does not throw", async () => {
    const forged = `0x${"0f".repeat(32)}` as Hex;
    const m = manifestOf([
      { subject_id: S1, digest: D1 },
      { subject_id: forged, digest: D2 },
    ]);
    const r = await reconcileRelease(chain(m), REG, 3, m);
    expect(r.manifest.verified).toBe(true);
    expect(r.reconciled).toBe(false);
    expect(r.rows[0]!.ok).toBe(true);
    expect(r.rows[1]).toMatchObject({ ok: false, subjectId: forged, sequence: 11 });
    expect(r.rows[1]!.problem).toMatch(/holds no version of this subject/);
    expect(r.problems.join("\n")).toMatch(/1 of 2 rows do not match the chain/);
  });

  it("reports hostile rows as row problems and reads nothing for rows past the release", async () => {
    const extra = Array.from({ length: 50 }, (_, k) => ({
      subject_id: `0x${(k + 0x10).toString(16).padStart(64, "0")}`,
      digest: D1,
    }));
    const m = manifestOf([
      { subject_id: S1, digest: D1, version: { not: "a number" } },
      { subject_id: S2, digest: D2, version: [2] },
      ...extra,
    ]);
    subjectReads.length = 0;
    const r = await reconcileRelease(chain(m), REG, 3, m);
    expect(r.reconciled).toBe(false);
    expect(r.rows[0]!.problem).toMatch(/version \{"not":"a number"\} is not a version number/);
    expect(r.rows[1]!.problem).toMatch(/version \[2\] is not a version number/);
    expect(r.rows[2]!.problem).toMatch(/holds 2 records; this row is past them/);
    expect(r.rows).toHaveLength(52);
    expect([...new Set(subjectReads)].sort()).toEqual([S1, S2]);
  });

  it("throws a failed subject read that is not UnknownSubject", async () => {
    const m = manifestOf([
      { subject_id: S1, digest: D1 },
      { subject_id: S2, digest: D2 },
    ]);
    const base = chain(m);
    const broken = {
      ...base,
      multicall: async () => [{ status: "failure", error: new Error("out of gas") }],
    } as unknown as PublicClient;
    await expect(reconcileRelease(broken, REG, 3, m)).rejects.toThrow(/out of gas/);
  });
});

// One eth_call carries every getVersions call Multicall3 batches into it, so the versions they read
// add up to its gas.
describe("reconcileRelease per eth_call", () => {
  // Release 3 holds the 50th version of each of 60 subjects of 50 versions, at sequences 10,000 on.
  const SUBJECTS = 60;
  const PER = 50;
  const FIRST = 10_000;
  const subjectOf = (k: number) => `0x${(k + 1).toString(16).padStart(64, "0")}` as Hex;
  const digestOf = (k: number) => `0x${(k + 1).toString(16).padStart(64, "d")}` as Hex;
  const versionOf = (k: number, v: number) => ({
    version: v,
    sequence: v === PER ? FIRST + k : k * PER + v,
    releaseId: v === PER ? 3 : 1,
    contentHash: {
      algorithm: 1,
      digest: v === PER ? digestOf(k) : keccak256(subjectOf(k)),
      canonicalizationId: JCS,
    },
    deleted: false,
    cid: `0x01551220${digestOf(k).slice(2)}`,
  });
  const page = (id: Hex, from: number, limit: number) => {
    const k = Number(BigInt(id)) - 1;
    const to = Math.min(from + limit - 1, PER);
    return Array.from({ length: Math.max(0, to - from + 1) }, (_, j) => versionOf(k, from + j));
  };
  const manifest = manifestOf(
    Array.from({ length: SUBJECTS }, (_, k) => ({ subject_id: subjectOf(k), digest: digestOf(k) })),
  );

  function wide() {
    const perCall: number[] = [];
    const reads: number[] = [];
    const client = {
      getChainId: async () => 11155111,
      chain: { contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } },
      getBlock: async () => ({ number: 7n }),
      getCode: async () => "0x",
      readContract: async ({ functionName, args }: { functionName: string; args: [Hex, number, number] }) => {
        if (functionName === "getRelease")
          return {
            isSealed: true,
            firstSequence: FIRST,
            recordCount: SUBJECTS,
            manifestCid: `0x${Buffer.from(rawCidV1(manifest)).toString("hex")}`,
            manifestHash: { algorithm: 1, digest: keccak256(manifest), canonicalizationId: JCS },
          };
        if (functionName === "canonicalization") return JCS_REGISTRATION;
        if (functionName === "getVersion") return page(args[0], args[1], 1)[0];
        if (functionName === "getVersions") {
          reads.push(args[2]);
          return page(args[0], args[1], args[2]);
        }
        throw new Error(functionName);
      },
      multicall: async ({
        contracts,
        allowFailure,
      }: {
        contracts: { functionName: string; args: [Hex, number, number] }[];
        allowFailure: boolean;
      }) => {
        let versions = 0;
        const out = contracts.map((c) => {
          if (c.functionName === "subject")
            return allowFailure
              ? { status: "success", result: { versionCount: PER } }
              : { versionCount: PER };
          const got = page(c.args[0], c.args[1], c.args[2]);
          versions += got.length;
          return got;
        });
        if (versions > 0) perCall.push(versions);
        return out;
      },
    } as unknown as PublicClient;
    return { client, perCall, reads };
  }

  it("reads at most 500 versions in one eth_call by default", async () => {
    const { client, perCall } = wide();
    const r = await reconcileRelease(client, REG, 3, manifest);
    expect(r.reconciled).toBe(true);
    expect(r.rows.every((row) => row.ok && row.version === PER)).toBe(true);
    expect(perCall.reduce((a, b) => a + b, 0)).toBe(SUBJECTS * PER);
    expect(Math.max(...perCall)).toBeLessThanOrEqual(500);
  });

  it("takes a lower maxVersionsPerCall, and pages a subject with more versions than that", async () => {
    const { client, perCall, reads } = wide();
    const r = await reconcileRelease(client, REG, 3, manifest, { maxVersionsPerCall: 20 });
    expect(r.reconciled).toBe(true);
    expect(perCall).toEqual([]);
    expect(reads.length).toBeGreaterThan(0);
    expect(Math.max(...reads)).toBe(20);
    const { client: c2, perCall: p2 } = wide();
    expect((await reconcileRelease(c2, REG, 3, manifest, { maxVersionsPerCall: 120 })).reconciled).toBe(true);
    expect(Math.max(...p2)).toBeLessThanOrEqual(120);
  });

  it("refuses a maxVersionsPerCall below 1 before any read", async () => {
    await expect(
      reconcileRelease(wide().client, REG, 3, manifest, { maxVersionsPerCall: 0 }),
    ).rejects.toThrow(RangeError);
  });
});
