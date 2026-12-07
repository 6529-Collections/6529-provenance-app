// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { keccak256, toBytes } from "viem";
import * as core from "../src/index.js";
import {
  profileSubjectId,
  profileSubjectPreimage,
  profileSubjectProblem,
  subjectDerives,
  subjectHashMatches,
} from "../src/subjectId.js";

describe("subject IDs from the main entry point", () => {
  it("exports profileSubjectId and the helpers a publisher uses with it", () => {
    for (const name of [
      "profileSubjectId",
      "profileSubjectPreimage",
      "profileSubjectProblem",
      "subjectDerives",
      "subjectHashMatches",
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

  it("matches a subject's hash alone with subjectHashMatches, whatever the rules say of it", () => {
    const id = profileSubjectId("Example.org", "PRV_ENTITY", "W 1");
    expect(subjectHashMatches({ ns: "Example.org", local_id: "W 1" }, "PRV_ENTITY", id)).toBe(true);
    expect(subjectHashMatches({ ns: "Example.org", local_id: "W 1" }, "PRV_Entity", id)).toBe(true);
    expect(
      subjectHashMatches(
        { ns: "Example.org", local_id: "W 1" },
        "PRV_ENTITY",
        id.toUpperCase().replace("0X", "0x"),
      ),
    ).toBe(true);
    expect(subjectDerives({ ns: "Example.org", local_id: "W 1" }, "PRV_ENTITY", id)).toBe(false);
    expect(subjectHashMatches({ ns: "example.org", local_id: "W 1" }, "PRV_ENTITY", id)).toBe(false);
    expect(subjectHashMatches({ ns: 1, local_id: "W 1" }, "PRV_ENTITY", id)).toBe(false);
    expect(subjectHashMatches(null, "PRV_ENTITY", id)).toBe(false);
    expect(subjectHashMatches({ ns: "Example.org", local_id: "W 1" }, 7, id)).toBe(false);
  });

  it("derives nothing from a subject that breaks the rules, though its preimage hashes to the ID", () => {
    const subject = { ns: "6529networkmuseum", local_id: "6529NM-W-0029" };
    const id = profileSubjectId(subject.ns, "PRV_ENTITY", subject.local_id);
    // ASCII lowercase makes both record types the same preimage; only the upper-case one is the profile's.
    expect(profileSubjectId(subject.ns, "PRV_Entity", subject.local_id)).toBe(id);
    expect(subjectDerives(subject, "PRV_Entity", id)).toBe(false);
    // ns "a.subject.x" with Y and ns "a" with X.SUBJECT.Y build one preimage; both break a rule.
    const shared = profileSubjectId("a.subject.x", "Y", "1");
    expect(profileSubjectId("a", "X.SUBJECT.Y", "1")).toBe(shared);
    expect(subjectDerives({ ns: "a.subject.x", local_id: "1" }, "Y", shared)).toBe(false);
    expect(subjectDerives({ ns: "a", local_id: "1" }, "X.SUBJECT.Y", shared)).toBe(false);
    expect(
      subjectDerives(
        { ns: "Example.org", local_id: "1" },
        "PRV_ENTITY",
        profileSubjectId("Example.org", "PRV_ENTITY", "1"),
      ),
    ).toBe(false);
  });
});
