// SPDX-License-Identifier: Apache-2.0
// The golden IIIF, Linked Art, LIDO and PREMIS exports against the official schemas: the IIIF
// presentation validator's Presentation 3 schema, the Linked Art class schemas, JSON-LD expansion
// with the official Linked Art context, and the LIDO 1.1 and PREMIS 3.0 XML Schemas.
// scripts/standards-schemas.mjs pins each file by its address and SHA-256; the first run fetches
// them from their publishers. test/lido.test.ts and test/premis.test.ts check every other document
// their tests write against the XML Schemas.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadStandardsChecks, type StandardsChecks } from "../scripts/standards-schemas.mjs";

const FIXTURES = join(import.meta.dirname, "fixtures");

interface IiifGolden {
  manifests: { path: string; json: unknown }[];
  collections: { path: string; json: unknown }[];
  index?: { path: string; json: unknown };
}
const iiif = JSON.parse(readFileSync(join(FIXTURES, "iiif", "expected.json"), "utf8")) as IiifGolden;
const iiifResources = [...iiif.manifests, ...iiif.collections, ...(iiif.index ? [iiif.index] : [])];

interface LinkedArtGolden {
  documents: Record<string, unknown>[];
}
const linkedArt = JSON.parse(
  readFileSync(join(FIXTURES, "linked-art", "expected.json"), "utf8"),
) as LinkedArtGolden;

let checks: StandardsChecks;
beforeAll(async () => {
  checks = await loadStandardsChecks();
}, 60_000);

describe("IIIF Presentation 3 schema", () => {
  it("has Manifests and Collections to check", () => {
    expect(iiif.manifests.length).toBeGreaterThan(0);
    expect(iiif.collections.length).toBeGreaterThan(0);
  });

  it.each(iiifResources.map((r) => [r.path, r.json] as const))("%s passes", (_path, json) => {
    expect(checks.checkIiif(json)).toEqual([]);
  });
});

describe("Linked Art class schemas and JSON-LD expansion", () => {
  it("covers every class the exporter emits", () => {
    const schemas = new Set(linkedArt.documents.map((d) => checks.linkedArtSchemaFor(d)));
    // The provenance schema is reached by an invented transfer in test/linkedArt.test.ts.
    for (const s of ["digital", "event", "group", "image", "person", "set", "text"])
      expect(schemas).toContain(s);
  });

  it.each(linkedArt.documents.map((d) => [`${String(d["type"])} ${String(d["_label"])}`, d] as const))(
    "%s passes its class schema",
    (_name, doc) => {
      expect(checks.checkLinkedArt(doc)).toEqual([]);
    },
  );

  it.each(linkedArt.documents.map((d) => [`${String(d["type"])} ${String(d["_label"])}`, d] as const))(
    "%s expands with the official context",
    async (_name, doc) => {
      expect(await checks.expandLinkedArt(doc)).toEqual([]);
    },
  );

  it("checks identifiers and times in full, and selects schemas by own types only", () => {
    const doc = linkedArt.documents.find((d) => d["type"] === "Person")!;
    expect(checks.checkLinkedArt({ ...doc, id: "https://example.org/%ZZ" })).not.toEqual([]);
    expect(checks.checkLinkedArt({ ...doc, id: "https://example.org/a b" })).not.toEqual([]);
    expect(checks.checkLinkedArt({ ...doc, id: "https://example.org/a%20b?c=d#e" })).toEqual([]);
    const activity = linkedArt.documents.find((d) => d["type"] === "Activity")!;
    const span = (at: string) => ({ ...activity, timespan: { type: "TimeSpan", begin_of_the_begin: at } });
    expect(checks.checkLinkedArt(span("2026-02-29T00:00:00Z"))).not.toEqual([]);
    expect(checks.checkLinkedArt(span("2026-99-99T99:99:99Z"))).not.toEqual([]);
    expect(checks.checkLinkedArt(span("2024-02-29T23:59:60+01:00"))).toEqual([]);
    expect(checks.linkedArtSchemaFor({ type: "constructor" })).toBeUndefined();
    expect(checks.checkLinkedArt({ type: "toString" })).toEqual([
      'no Linked Art class schema for type "toString"',
    ]);
    // A malformed classification reaches the event schema, which reports it.
    expect(checks.linkedArtSchemaFor({ ...activity, classified_as: {} })).toBe("event");
    expect(checks.checkLinkedArt({ ...activity, classified_as: {} })).not.toEqual([]);
  });

  it("fails a document the schema forbids and one the context cannot expand", async () => {
    const doc = linkedArt.documents.find((d) => d["type"] === "Person");
    expect(doc).toBeDefined();
    expect(checks.checkLinkedArt({ ...doc, not_a_linked_art_term: true })).not.toEqual([]);
    expect(await checks.expandLinkedArt({ ...doc, not_a_linked_art_term: true })).not.toEqual([]);
  });
});

describe("LIDO 1.1 and PREMIS 3.0 XML Schemas", () => {
  const lido = readFileSync(join(FIXTURES, "standards", "lido.xml"), "utf8");
  const premis = readFileSync(join(FIXTURES, "standards", "premis.xml"), "utf8");

  // The first check of each loads the pinned schemas, which the first run fetches.
  it("pass the golden LIDO export", async () => {
    expect(await checks.checkLido(lido)).toEqual([]);
  }, 60_000);

  it("pass the golden PREMIS export", async () => {
    expect(await checks.checkPremis(premis)).toEqual([]);
  }, 60_000);

  it("fail a LIDO record with an element the schema does not define", async () => {
    const problems = await checks.checkLido(
      lido.replace("<lido:lidoRecID", "<lido:notALidoElement/><lido:lidoRecID"),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^line 4: .*notALidoElement'?: This element is not expected/);
  });

  it("fail a PREMIS file object without its characteristics", async () => {
    const problems = await checks.checkPremis(
      premis.replace(/<premis:objectCharacteristics>[\s\S]*?<\/premis:objectCharacteristics>/, ""),
    );
    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0]).toMatch(/^line \d+: .*objectCharacteristics/);
  });

  it("fail a document that is not well-formed XML, and one of the other standard", async () => {
    expect((await checks.checkPremis("<premis:premis"))[0]).toMatch(/^line 1: /);
    expect(await checks.checkLido(premis)).not.toEqual([]);
  });
});
