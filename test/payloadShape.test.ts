// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseProfileJson } from "../src/jcs.js";
import { mayBePublic, mayBeStated, payloadShapeProblem } from "../src/payloadShape.js";

const VALID = join(__dirname, "..", "profile", "examples", "valid");

const work = (body: Record<string, unknown>, top: Record<string, unknown> = {}): unknown => ({
  profile: "PRV_PROFILE_V1.2",
  record_type: "PRV_ENTITY",
  kind: "work",
  subject: { ns: "example", local_id: "W-1" },
  effective_at: "2026-01-01T00:00:00Z",
  status: "active",
  visibility: "public",
  lang: "en",
  ...top,
  body: { label: { en: "A work" }, ...body },
});

describe("payloadShapeProblem", () => {
  it("passes every valid example of the profile, read with the strict parser", () => {
    const files = readdirSync(VALID).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThan(30);
    for (const f of files) {
      const example = parseProfileJson(readFileSync(join(VALID, f), "utf8")) as { payload: unknown };
      expect(payloadShapeProblem(example.payload), f).toBeUndefined();
    }
  });

  it("passes a sealed stub, which has no body", () => {
    const stub = work({});
    delete (stub as { body?: unknown }).body;
    expect(payloadShapeProblem({ ...(stub as object), visibility: "sealed" })).toBeUndefined();
  });

  it.each([
    ["a payload that is not an object", null, "the payload is not an object"],
    ["a subject that is a string", { ...(work({}) as object), subject: "W-1" }, "subject is not an object"],
    [
      "an object where label text belongs",
      work({ label: { en: { "@context": "https://example.org/" } } }),
      "body.label.en is not a string",
    ],
    [
      "an XML element where label text belongs",
      work({ label: { en: { name: "lido:x", attrs: [], children: [] } } }),
      "body.label.en is not a string",
    ],
    [
      "a language map key that is not a tag",
      work({ label: { constructor: "x" } }),
      'body.label key "constructor" is not a language tag',
    ],
    ["lang that is not a tag", work({}, { lang: "__proto__" }), "lang is not a language tag"],
    [
      "an identifier value that is a number",
      work({ identifiers: [{ scheme: "accession_number", value: 5 }] }),
      "body.identifiers[0].value is not a string",
    ],
    [
      "a file CID with a path",
      work({
        media: [
          {
            role: "component",
            content: {
              cid: "../../x",
              sha256: "0x00",
              bytes: 1,
              media_type: "image/png",
              canonicalization: "RAW_BYTES",
            },
          },
        ],
      }),
      "body.media[0].content.cid is not b and lowercase letters and digits",
    ],
    [
      "a file size that is text",
      work({
        media: [
          {
            role: "component",
            content: {
              cid: "bafkx",
              sha256: "0x00",
              bytes: "1",
              media_type: "image/png",
              canonicalization: "RAW_BYTES",
            },
          },
        ],
      }),
      "body.media[0].content.bytes is not a whole number from 0",
    ],
    [
      "a reference with both kinds of fields",
      work({
        created_by: [{ agent: { record_type: "PRV_ENTITY", local_id: "A", registry: "x" }, role: "artist" }],
      }),
      "body.created_by[0].agent is not a record reference with only ns, record_type and local_id",
    ],
    [
      "a pinned version that is text",
      work({ members: [{ registry: "eip155:1:0x00", subject: "0x00", version: "2", digest: "x" }] }),
      "body.members[0].version is not a whole number from 1",
    ],
    [
      "a vocabulary term that is an object",
      work({ classified_as: [{ id: "x" }] }),
      "body.classified_as[0] is not a string",
    ],
    [
      "a licence without a name",
      work({ licence: { uri: "https://example.org/" } }),
      "body.licence.name is not a string",
    ],
    [
      "about that is an object",
      { ...(work({}) as object), about: { role: "primary" } },
      "about is not an array",
    ],
  ])("refuses %s", (_name, payload, message) => {
    expect(payloadShapeProblem(payload)).toBe(`the payload does not have the profile's shape: ${message}`);
  });
});

// What a rule that needs every record of a kind reads from a payload the shape check refuses.
describe("mayBeStated and mayBePublic", () => {
  const profiles = new Set(["PRV_PROFILE_V1.1", "PRV_PROFILE_V1.2"]);

  it.each([
    ["active", {}, true],
    ["a status that is not text", { status: 1 }, true],
    ["no status", { status: undefined }, true],
    ["an assertion that is not an object", { assertion: "disputed" }, true],
    ["status withdrawn", { status: "withdrawn" }, false],
    ["status superseded", { status: "superseded" }, false],
    ["assertion mode disputed", { assertion: { mode: "disputed" } }, false],
  ])("mayBeStated: %s", (_name, top, expected) => {
    expect(mayBeStated(work({}, top))).toBe(expected);
  });

  it.each([
    ["a public V1.2 record", {}, true],
    ["a profile that is not text", { profile: ["PRV_PROFILE_V1.2"] }, true],
    ["a visibility that is not text", { visibility: 1 }, true],
    ["profile V1.0", { profile: "PRV_PROFILE_V1.0" }, false],
    ["visibility sealed", { visibility: "sealed" }, false],
  ])("mayBePublic: %s", (_name, top, expected) => {
    expect(mayBePublic(work({}, top), profiles)).toBe(expected);
  });

  it("reads no payload that is not an object, and no body that is not one", () => {
    expect(mayBeStated(null)).toBe(false);
    expect(mayBePublic(["x"], profiles)).toBe(false);
    expect(mayBePublic({ ...(work({}) as object), body: "text" }, profiles)).toBe(false);
  });

  it("reads objects without a prototype, as the strict parser makes them", () => {
    const parsed = parseProfileJson(JSON.stringify(work({}, { assertion: { mode: "disputed" } })));
    expect(mayBeStated(parsed)).toBe(false);
    expect(mayBePublic(parsed, profiles)).toBe(true);
  });
});
