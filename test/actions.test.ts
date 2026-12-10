// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { decodeFunctionData, keccak256, toHex, type Hex } from "viem";
import { provenanceRegistryAbi as abi } from "../src/abi/provenanceRegistry.js";
import {
  countRecords,
  decodeAction,
  describeAction,
  encodeAction,
  literalId,
  literalProblem,
  MAX_EFFECTIVE_AT,
  recordProblem,
  releaseHeaderProblem,
  requiresOwner,
  type Action,
  type RecordInput,
} from "../src/actions.js";
import vectors from "./fixtures/museum-vectors.json" with { type: "json" };

const Z = `0x${"00".repeat(32)}` as Hex;
const v = vectors.records[0]!;

export const sampleRecord: RecordInput = {
  subjectId: v.subjectId as Hex,
  recordType: v.recordTypeId as Hex,
  schemaId: v.schemaId as Hex,
  contentHash: {
    algorithm: 1,
    digest: v.keccak256 as Hex,
    canonicalizationId: vectors.canonicalization.id as Hex,
  },
  effectiveAt: BigInt(v.effectiveAt),
  cid: v.cid as Hex,
  arweaveId: Z,
  label: v.label,
  expectedVersion: 0,
};

const every: Action[] = [
  { kind: "registerCanonicalization", literal: "RFC8785_JCS", specCid: "0x" },
  { kind: "registerRecordType", literal: "PUBLIC_ENTITY" },
  {
    kind: "registerSchema",
    literal: "PUBLIC_ENTITY_V1",
    documentHash: { algorithm: 1, digest: keccak256("0x7b7d"), canonicalizationId: literalId("RFC8785_JCS") },
    cid: v.cid as Hex,
    document: "0x7b7d",
  },
  {
    kind: "openRelease",
    header: {
      manifestCid: v.cid as Hex,
      manifestHash: sampleRecord.contentHash,
      rootCid: "0x",
      arweaveId: Z,
      sourceCommit: "0x92966f2836ebf2af06edfe0fe2cff25041307c92",
      label: "r",
    },
  },
  { kind: "publish", releaseId: 3, records: [sampleRecord] },
  { kind: "sealRelease", releaseId: 3, expectedRecordCount: 1 },
  { kind: "deleteVersion", subjectId: v.subjectId as Hex, version: 1, reasonDigest: keccak256("0x01") },
  {
    kind: "deleteVersions",
    subjectId: v.subjectId as Hex,
    fromVersion: 1,
    toVersion: 2,
    reasonDigest: keccak256("0x01"),
  },
  { kind: "deleteSubject", subjectId: v.subjectId as Hex, reasonDigest: keccak256("0x01") },
  { kind: "setPublisher", publisher: "0x56ec02E81f5Cd36E49cA5382A5f55a00A4906F94", authorized: true },
  { kind: "transferOwnership", newOwner: "0x56ec02E81f5Cd36E49cA5382A5f55a00A4906F94" },
  { kind: "acceptOwnership" },
  { kind: "freeze" },
  { kind: "declareSuccessor", successor: "0x56ec02E81f5Cd36E49cA5382A5f55a00A4906F94" },
];

describe("actions", () => {
  it.each(every.map((a) => [a.kind, a] as const))(
    "%s encodes to the registry function and decodes back",
    (kind, a) => {
      const data = encodeAction(a);
      expect(decodeFunctionData({ abi, data }).functionName).toBe(kind);
      expect(encodeAction(decodeAction(data))).toBe(data);
      expect(describeAction(a).length).toBeGreaterThan(5);
    },
  );

  it("names the whole subject ID in every deletion", () => {
    const deletions = every.filter((a) => a.kind.startsWith("delete"));
    expect(deletions).toHaveLength(3);
    for (const a of deletions)
      expect(describeAction(a), a.kind).toContain((a as { subjectId: Hex }).subjectId);
  });

  it("uses the publish selector given in docs/publishing.md", () => {
    expect(encodeAction(every[4]!).slice(0, 10)).toBe("0x19f8e2c2");
  });

  it("knows which calls a publisher key may make", () => {
    expect(every.filter((a) => !requiresOwner(a)).map((a) => a.kind)).toEqual([
      "openRelease",
      "publish",
      "sealRelease",
      "acceptOwnership",
    ]);
  });

  it("derives literal IDs as the contract does", () => {
    expect(literalId("RFC8785_JCS")).toBe(vectors.canonicalization.id);
    expect(literalId(v.recordTypeLiteral)).toBe(v.recordTypeId);
    expect(literalId(v.schemaLiteral)).toBe(v.schemaId);
    expect(keccak256(toHex(v.subjectPreimage))).toBe(v.subjectId);
  });

  it("checks literals against rule REG-2", () => {
    expect(literalProblem("PUBLIC_ENTITY_V1")).toBeUndefined();
    expect(literalProblem("")).toMatch(/at least 1/);
    expect(literalProblem("HAS SPACE")).toMatch(/printable ASCII/);
    expect(literalProblem("A".repeat(128))).toBeUndefined();
    expect(literalProblem("A".repeat(129))).toMatch(/at most 128/);
  });

  it("counts a release's records across publish calls", () => {
    const list: Action[] = [
      { kind: "publish", releaseId: 3, records: [sampleRecord, sampleRecord] },
      { kind: "publish", releaseId: 4, records: [sampleRecord] },
      { kind: "publish", releaseId: 3, records: [sampleRecord] },
    ];
    expect(countRecords(list, 3)).toBe(3);
  });
});

describe("labels against the build's limit", () => {
  const record: RecordInput = {
    subjectId: `0x${"01".repeat(32)}`,
    recordType: `0x${"11".repeat(32)}`,
    schemaId: `0x${"22".repeat(32)}`,
    contentHash: { algorithm: 2, digest: `0x${"33".repeat(32)}`, canonicalizationId: `0x${"44".repeat(32)}` },
    effectiveAt: 1n,
    cid: `0x01551220${"55".repeat(32)}`,
    arweaveId: `0x${"00".repeat(32)}`,
    label: "",
    expectedVersion: 0,
  };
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
    label: "",
  };

  it("counts UTF-8 bytes, against 128 by default", () => {
    expect(recordProblem({ ...record, label: "x".repeat(128) })).toBeUndefined();
    expect(recordProblem({ ...record, label: "x".repeat(129) })).toBe(
      "The label is 129 bytes of UTF-8, over the 128 the registry's build takes; the call would revert with LabelTooLong.",
    );
    // 65 characters of two bytes each: 130 bytes.
    expect(recordProblem({ ...record, label: "\u00e9".repeat(65) })).toMatch(
      /130 bytes of UTF-8, over the 128/,
    );
    expect(releaseHeaderProblem({ ...header, label: "x".repeat(129) })).toMatch(
      /129 bytes of UTF-8, over the 128/,
    );
  });

  it("takes the limit a build gives", () => {
    expect(recordProblem({ ...record, label: "x".repeat(200) }, { maxLabelBytes: 256 })).toBeUndefined();
    expect(recordProblem({ ...record, label: "x".repeat(257) }, { maxLabelBytes: 256 })).toMatch(
      /over the 256/,
    );
    expect(
      releaseHeaderProblem({ ...header, label: "x".repeat(256) }, { maxLabelBytes: 256 }),
    ).toBeUndefined();
    expect(releaseHeaderProblem({ ...header, label: "x".repeat(65) }, { maxLabelBytes: 64 })).toMatch(
      /over the 64/,
    );
    expect(() => recordProblem(record, { maxLabelBytes: -1 })).toThrow(RangeError);
  });

  it("refuses a label that is not well-formed text, which UTF-8 would change", () => {
    const lone = /The label holds a lone surrogate/;
    expect(recordProblem({ ...record, label: "a\ud800" })).toMatch(lone);
    expect(recordProblem({ ...record, label: "\udc00b" })).toMatch(lone);
    expect(releaseHeaderProblem({ ...header, label: "x\ud83d" })).toMatch(lone);
    // A surrogate pair is one character, and well formed.
    expect(recordProblem({ ...record, label: "😀" })).toBeUndefined();
  });
});

describe("recordProblem's effectiveAt", () => {
  const record: RecordInput = {
    subjectId: `0x${"01".repeat(32)}`,
    recordType: `0x${"11".repeat(32)}`,
    schemaId: `0x${"22".repeat(32)}`,
    contentHash: { algorithm: 2, digest: `0x${"33".repeat(32)}`, canonicalizationId: `0x${"44".repeat(32)}` },
    effectiveAt: 1n,
    cid: `0x01551220${"55".repeat(32)}`,
    arweaveId: `0x${"00".repeat(32)}`,
    label: "",
    expectedVersion: 0,
  };

  it("takes 1 to 2^40 - 1 Unix seconds, the bound from v1.0.0-beta.2", () => {
    expect(MAX_EFFECTIVE_AT).toBe(1_099_511_627_775n);
    for (const effectiveAt of [1n, MAX_EFFECTIVE_AT])
      expect(recordProblem({ ...record, effectiveAt })).toBeUndefined();
    for (const effectiveAt of [0n, -1n])
      expect(recordProblem({ ...record, effectiveAt })).toBe(
        `effectiveAt is ${effectiveAt}; the registry takes Unix seconds from 1, so 0 and times before 1970 cannot be published.`,
      );
    // 2^40 milliseconds is 2004-11-03T19:53:47.776Z, so a later time in milliseconds is above the
    // bound; 2^64 is one encodeAction cannot encode as a uint64.
    for (const effectiveAt of [MAX_EFFECTIVE_AT + 1n, 1_764_000_000_000n, 2n ** 64n])
      expect(recordProblem({ ...record, effectiveAt })).toBe(
        `effectiveAt is ${effectiveAt}, above 2^40 - 1 Unix seconds (MAX_EFFECTIVE_AT), the latest the package publishes; a time in milliseconds from November 2004 on is this large.`,
      );
    // An earlier time in milliseconds, 2001-09-09T01:46:40Z, is under the bound and reads as seconds.
    expect(recordProblem({ ...record, effectiveAt: 1_000_000_000_000n })).toBeUndefined();
  });
});
