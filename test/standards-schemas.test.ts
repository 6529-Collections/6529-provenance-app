// SPDX-License-Identifier: Apache-2.0
// The golden IIIF and Linked Art exports against the official schemas: the IIIF presentation
// validator's Presentation 3 schema, the Linked Art class schemas, and JSON-LD expansion with the
// official Linked Art context. scripts/standards-schemas.mjs pins each file by commit and SHA-256;
// the first run fetches them from GitHub.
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

  it("fails a document the schema forbids and one the context cannot expand", async () => {
    const doc = linkedArt.documents.find((d) => d["type"] === "Person");
    expect(doc).toBeDefined();
    expect(checks.checkLinkedArt({ ...doc, not_a_linked_art_term: true })).not.toEqual([]);
    expect(await checks.expandLinkedArt({ ...doc, not_a_linked_art_term: true })).not.toEqual([]);
  });
});
