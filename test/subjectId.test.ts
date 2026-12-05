// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { keccak256, toBytes } from "viem";
import * as core from "../src/index.js";
import {
  profileSubjectId,
  profileSubjectPreimage,
  profileSubjectProblem,
  subjectDerives,
} from "../src/subjectId.js";

describe("subject IDs from the main entry point", () => {
  it("exports profileSubjectId and the helpers a publisher uses with it", () => {
    for (const name of [
      "profileSubjectId",
      "profileSubjectPreimage",
      "profileSubjectProblem",
      "subjectDerives",
    ])
      expect(typeof (core as Record<string, unknown>)[name], name).toBe("function");
    // The README's Museum record.
    expect(core.profileSubjectId("6529networkmuseum", "PRV_ENTITY", "6529NM-W-0029")).toBe(
      "0x31319b05e3ca5dfcb48fcf40eb1ccfd8bdb74de165cb83869021e9e93ad71290",
    );
  });

  it("builds the preimages profile/docs/subject-ids.md lists", () => {
    expect(profileSubjectPreimage("6529networkmuseum", "PRV_ENTITY", "6529NM-W-0001")).toBe(
      "6529networkmuseum.subject.prv_entity.v1:6529NM-W-0001",
    );
    expect(profileSubjectPreimage("example.org", "PRV_RIGHTS", "EX-W-0001/image_reproduction")).toBe(
      "example.org.subject.prv_rights.v1:EX-W-0001/image_reproduction",
    );
    expect(profileSubjectPreimage("example.org", "PRV_REGISTRY", "declaration")).toBe(
      "example.org.subject.prv_registry.v1:declaration",
    );
    const id = profileSubjectId("example.org", "PRV_DOCUMENT", "EX-DOC-0013/fr");
    expect(id).toBe(keccak256(toBytes("example.org.subject.prv_document.v1:EX-DOC-0013/fr")));
  });

  it("lowercases the record type in ASCII only, as the checker does", () => {
    // JavaScript's toLowerCase maps the Kelvin sign, U+212A, to "k", which would make
    // "PRV_\u212A" and "PRV_K" one subject.
    expect(profileSubjectPreimage("example.org", "PRV_\u212A", "1")).toBe(
      "example.org.subject.prv_\u212A.v1:1",
    );
    expect(profileSubjectId("example.org", "PRV_\u212A", "1")).not.toBe(
      profileSubjectId("example.org", "PRV_K", "1"),
    );
  });

  it("names the rule a namespace, record type or local ID breaks", () => {
    expect(profileSubjectProblem("6529networkmuseum", "PRV_ENTITY", "6529NM-W-0029")).toBeUndefined();
    expect(profileSubjectProblem("subject.example.org", "PRV_ENTITY", "1")).toBeUndefined();
    expect(profileSubjectProblem("a.subject.x", "PRV_ENTITY", "1")).toContain(
      'label "subject" after its first',
    );
    expect(profileSubjectProblem("Example.org", "PRV_ENTITY", "1")).toContain("namespace");
    expect(profileSubjectProblem("x".repeat(65), "PRV_ENTITY", "1")).toContain("namespace");
    expect(profileSubjectProblem("example.org", "PRV_Entity", "1")).toContain("record type");
    expect(profileSubjectProblem("example.org", "PRV_\u212A", "1")).toContain("record type");
    expect(profileSubjectProblem("example.org", "PRV_ENTITY", "EX 1")).toContain("local ID");
    expect(profileSubjectProblem("example.org", "PRV_ENTITY", "")).toContain("local ID");
    expect(profileSubjectProblem("example.org", "PRV_ENTITY", "x".repeat(201))).toContain("local ID");
  });

  it("checks that a payload's subject derives to its subject ID", () => {
    const subject = { ns: "6529networkmuseum", local_id: "6529NM-W-0029" };
    const id = "0x31319b05e3ca5dfcb48fcf40eb1ccfd8bdb74de165cb83869021e9e93ad71290";
    expect(subjectDerives(subject, "PRV_ENTITY", id)).toBe(true);
    expect(subjectDerives(subject, "PRV_ENTITY", id.toUpperCase().replace("0X", "0x"))).toBe(true);
    expect(subjectDerives(subject, "PRV_EVENT", id)).toBe(false);
    expect(subjectDerives({ ns: 1, local_id: "x" }, "PRV_ENTITY", id)).toBe(false);
  });
});
