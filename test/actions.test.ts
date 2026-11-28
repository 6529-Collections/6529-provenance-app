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
