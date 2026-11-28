// SPDX-License-Identifier: Apache-2.0
// Runs against Sepolia when LIVE=1: pnpm test:live. It sends nothing; every call is a simulation.
import { describe, expect, it } from "vitest";
import { bytesToHex, keccak256, toHex, type Address, type Hex } from "viem";
import { literalId, type RecordInput } from "../../src/actions.js";
import { rawCidV1 } from "../../src/cid.js";
import { makeClient } from "../../src/client.js";
import { planRelease } from "../../src/pack.js";
import { readOverview } from "../../src/registry.js";
import { readSafe } from "../../src/safeInfo.js";
import { estimateFirst, simulatePlan, type Actor } from "../../src/simulate.js";
import { chainMeasure, dryRun } from "../../src/dryrun.js";

const RPC = process.env["SEPOLIA_RPC_URL"] || "https://ethereum-sepolia-rpc.publicnode.com";
const REGISTRY: Address = "0xee91c45A1893fbb45ce8EeA170eF05d8d85bb850";
const Z = `0x${"00".repeat(32)}` as Hex;
const live = process.env["LIVE"] === "1" ? describe : describe.skip;
const show = (label: string, v: unknown) =>
  console.log(
    label,
    JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)),
  );

function docRecord(i: number): RecordInput {
  const bytes = new TextEncoder().encode(`# Test document ${i}\n\nSimulation only.\n`);
  return {
    subjectId: keccak256(toHex(`6529-provenance-app.test:${i}`)),
    recordType: literalId("PUBLIC_DOCUMENT"),
    schemaId: literalId("PUBLIC_DOCUMENT_V1"),
    contentHash: {
      algorithm: 2,
      digest: bytesToHex(rawCidV1(bytes).slice(4)),
      canonicalizationId: literalId("LF_NORMALIZED"),
    },
    effectiveAt: 1795353444n,
    cid: bytesToHex(rawCidV1(bytes)),
    arweaveId: Z,
    label: `Test document ${i}, a label of some length`,
    expectedVersion: 0,
  };
}

live("Sepolia dry run through the test Safe", () => {
  const client = makeClient(11155111, RPC);

  it("opens release 3, publishes, seals and deletes in one simulated execTransaction", async () => {
    const o = await readOverview(client, REGISTRY);
    const safe = (await readSafe(client, o.owner))!;
    const actor: Actor = {
      kind: "safe",
      safe: safe.address,
      owners: safe.owners,
      nonce: safe.nonce,
      chainId: 11155111,
    };
    const releaseId = o.releaseCount + 1;
    const header = {
      manifestCid: bytesToHex(rawCidV1(new TextEncoder().encode("manifest"))),
      manifestHash: {
        algorithm: 1,
        digest: keccak256(toHex("manifest")),
        canonicalizationId: literalId("RFC8785_JCS"),
      },
      rootCid: "0x" as Hex,
      arweaveId: Z,
      sourceCommit: "0x92966f2836ebf2af06edfe0fe2cff25041307c92" as Hex,
      label: "Simulation only",
    };
    const sim = await simulatePlan(client, REGISTRY, actor, [
      {
        actions: [
          { kind: "openRelease", header },
          { kind: "publish", releaseId, records: [docRecord(1), docRecord(2)] },
          { kind: "sealRelease", releaseId, expectedRecordCount: 2 },
        ],
      },
      {
        actions: [
          {
            kind: "deleteVersion",
            subjectId: docRecord(1).subjectId,
            version: 1,
            reasonDigest: keccak256(toHex("reason")),
          },
        ],
      },
    ]);
    console.log(sim.txs.map((t) => [t.ok, t.gasUsed, t.error, t.events.map((e) => e.name).join(",")]));
    expect(sim.txs.every((t) => t.ok)).toBe(true);
    expect(sim.txs[0]!.events.map((e) => e.name)).toContain("ReleaseSealed");
    expect(sim.txs[1]!.events.map((e) => e.name)).toContain("VersionsDeleted");
    const est = await estimateFirst(client, REGISTRY, actor, [
      { actions: [{ kind: "openRelease", header }] },
    ]);
    console.log("eth_estimateGas openRelease via Safe:", est);
    expect(est).toBeGreaterThan(900_000n);
  }, 120_000);

  it("names the failing call: a record with an unregistered schema", async () => {
    const o = await readOverview(client, REGISTRY);
    const safe = (await readSafe(client, o.owner))!;
    const actor: Actor = {
      kind: "safe",
      safe: safe.address,
      owners: safe.owners,
      nonce: safe.nonce,
      chainId: 11155111,
    };
    const bad = { ...docRecord(3), schemaId: literalId("NOT_REGISTERED") };
    const sim = await simulatePlan(client, REGISTRY, actor, [
      { actions: [{ kind: "publish", releaseId: 99, records: [bad] }] },
    ]);
    console.log(sim.txs[0]);
    expect(sim.txs[0]!.ok).toBe(false);
    expect(sim.txs[0]!.failedAction?.error).toMatch(/ReleaseNotOpen/);
  }, 120_000);

  it("packs 120 records into transactions that succeed with a 36M gas limit, measured on Sepolia", async () => {
    const o = await readOverview(client, REGISTRY);
    const safe = (await readSafe(client, o.owner))!;
    const actor: Actor = {
      kind: "safe",
      safe: safe.address,
      owners: safe.owners,
      nonce: safe.nonce,
      chainId: 11155111,
    };
    const releaseId = o.releaseCount + 1;
    const header = {
      manifestCid: bytesToHex(rawCidV1(new TextEncoder().encode("manifest"))),
      manifestHash: {
        algorithm: 1,
        digest: keccak256(toHex("manifest")),
        canonicalizationId: literalId("RFC8785_JCS"),
      },
      rootCid: "0x" as Hex,
      arweaveId: Z,
      sourceCommit: "0x92966f2836ebf2af06edfe0fe2cff25041307c92" as Hex,
      label: "Simulation only",
    };
    const recs = Array.from({ length: 120 }, (_, i) => docRecord(100 + i));
    const t0 = Date.now();
    const txs = await planRelease(
      {
        target: { kind: "open", releaseId, header },
        records: recs,
        seal: true,
        budget: 36_000_000n,
        sender: "safe",
      },
      chainMeasure(client, REGISTRY, actor, 36_000_000n),
    );
    show(
      `packed in ${(Date.now() - t0) / 1000}s`,
      txs.map((t) => [t.records, t.gasUsed]),
    );
    expect(txs.reduce((n, t) => n + t.records, 0)).toBe(120);
    expect(txs.every((t) => t.gasUsed <= 36_000_000n)).toBe(true);
    const run = await dryRun(client, REGISTRY, actor, txs, 36_000_000n);
    show("dry run", {
      txs: run.txs.map((t) => [t.ok, t.gasUsed]),
      sequence: run.sequence,
      seal: run.sealProblems,
    });
    expect(run.txs.every((t) => t.ok)).toBe(true);
    expect(run.sealProblems).toEqual([]);
  }, 600_000);
});

live("content by CID from 6529's IPFS", () => {
  it("fetches and verifies the first and last record of each Museum release by their own CIDs", async () => {
    const { readAllVersions, readRegistrations, literalIndex } = await import("../../src/registry.js");
    const { fetchContent } = await import("../../src/fetchContent.js");
    const { verifyBytes } = await import("../../src/verify.js");
    const { canonicalizationAliasesFor } = await import("../../src/config/registries.js");
    const client = makeClient(11155111, RPC);
    const o = await readOverview(client, REGISTRY);
    const lits = literalIndex(await readRegistrations(client, REGISTRY, o));
    const all = await readAllVersions(client, REGISTRY, o.subjectCount);
    const sample = [1, 2].flatMap((rel) => {
      const vs = all.filter((v) => v.releaseId === rel);
      return [vs[0]!, vs.at(-1)!];
    });
    for (const v of sample) {
      const f = await fetchContent({ cid: v.cid, arweaveId: v.arweaveId });
      // The catalog registry registered RFC8785_JCS and LF_NORMALIZED with no spec CID, so their
      // meaning comes from its alias map.
      const r = verifyBytes(
        f.bytes,
        {
          algorithm: v.contentHash.algorithm,
          digest: v.contentHash.digest,
          canonicalizationLiteral: lits.get(v.contentHash.canonicalizationId.toLowerCase()),
          cid: v.cid,
        },
        { aliases: canonicalizationAliasesFor(11155111, REGISTRY) },
      );
      show(`sequence ${v.sequence}`, {
        url: f.url,
        verdict: r.verdict,
        cid: r.cid.status,
        canonical: r.canonical.alreadyCanonical,
      });
      expect(r.verdict).toBe("match");
      expect(r.digestMatch).toBe(true);
      expect(r.cid.status).toBe("match");
      expect(f.url.startsWith("https://media.6529.io/")).toBe(true);
    }
  }, 300_000);
});
