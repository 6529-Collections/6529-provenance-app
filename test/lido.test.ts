// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { keccak256 } from "viem";
import { afterAll, describe, expect, it } from "vitest";
import { loadStandardsChecks } from "../scripts/standards-schemas.mjs";
import { cidToString, rawCidV1 } from "../src/cid.js";
import * as core from "../src/index.js";
import { LIDO_TERMS, toLido as writeLido } from "../src/lido.js";
import { payloadShapeProblem } from "../src/payloadShape.js";
import { type CatalogRecord, RecordCatalog, edtfRange, identifierUri } from "../src/recordCatalog.js";
import { profileSubjectId } from "../src/subjectId.js";
import { escapeAttr, escapeText } from "../src/xml.js";
import { chain, golden, loadRecords, wellFormedProblem } from "./standards-fixtures.js";

// Every document the tests in this file write, with the test that wrote it. The last test checks
// each one against the LIDO 1.1 XML Schema.
const written = new Map<string, string>();
const toLido: typeof writeLido = (...args) => {
  const out = writeLido(...args);
  if (!written.has(out.xml)) written.set(out.xml, expect.getState().currentTestName ?? "outside a test");
  return out;
};

const GATEWAY = "https://media.6529.io/ipfs/";
const { records, bytes } = loadRecords();
const lido = toLido(records, { registry: chain.registry, gateway: GATEWAY });

/** The `lido:lido` element of a subject, as text. */
function recordOf(xml: string, subjectId: string): string {
  const start = xml.indexOf(`>${subjectId}</lido:lidoRecID>`);
  expect(start).toBeGreaterThan(0);
  return xml.slice(xml.lastIndexOf("<lido:lido>", start), xml.indexOf("</lido:lido>", start));
}

const W0001 = chain.records.find((r) => r.file.endsWith("6529NM-W-0001.json"))!.subjectId;
const W0022 = chain.records.find((r) => r.file.endsWith("6529NM-W-0022.json"))!.subjectId;
const W0024 = chain.records.find((r) => r.file.endsWith("6529NM-W-0024.json"))!.subjectId;

describe("the fixtures", () => {
  it("are the bytes the registry published: each hashes to its digest and its raw CID", () => {
    for (const row of chain.records) {
      const raw = bytes.get(row.subjectId)!;
      expect(keccak256(raw), row.file).toBe(row.digest);
      expect(cidToString(rawCidV1(raw)), row.file).toBe(row.cid);
      expect(raw.length, row.file).toBe(row.size);
    }
  });
});

describe("toLido", () => {
  it("writes the expected document for the fixture records", () => {
    expect(lido.xml).toBe(golden("lido.xml", lido.xml));
  });

  it("writes well-formed XML in the LIDO namespace", () => {
    expect(wellFormedProblem(lido.xml)).toBeUndefined();
    expect(lido.xml).toContain('<lido:lidoWrap xmlns:lido="http://www.lido-schema.org"');
  });

  it("writes one record per work, in the order given", () => {
    expect(lido.subjects).toEqual([W0001, W0022, W0024]);
    expect(lido.xml.split("<lido:lido>").length - 1).toBe(3);
  });

  it("joins the work with the accessioned object that names the same token", () => {
    const x = recordOf(lido.xml, W0001);
    expect(x).toContain(
      `<lido:objectPublishedID lido:type="${LIDO_TERMS.local}" lido:source="CAIP-19">eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031</lido:objectPublishedID>`,
    );
    expect(x).toContain(
      `<lido:workID lido:type="${LIDO_TERMS.accessionNumber}">6529NM.2026.001.01</lido:workID>`,
    );
    expect(x).toContain('<lido:appellationValue xml:lang="en">6529 Network Museum</lido:appellationValue>');
    expect(x).toContain(
      `<lido:conceptID lido:type="${LIDO_TERMS.uri}">${LIDO_TERMS.changeOfLegalTitle}</lido:conceptID>`,
    );
    expect(x).toContain("<lido:displayDate>2026-08-02T06:30:00Z</lido:displayDate>");
    expect(x).toContain("<lido:earliestDate>2026-08-02</lido:earliestDate>");
    expect(x).toContain(
      `<lido:conceptID lido:type="${LIDO_TERMS.uri}">https://creativecommons.org/licenses/by-nc/4.0/</lido:conceptID>`,
    );
    expect(x).toContain("<lido:term>CC BY-NC 4.0; scope: all listed uses</lido:term>");
  });

  it("names the artist once, with the roles from the entity and from the relation", () => {
    const x = recordOf(lido.xml, W0001);
    const production = x.slice(
      x.indexOf(LIDO_TERMS.production),
      x.indexOf("</lido:eventSet>", x.indexOf(LIDO_TERMS.production)),
    );
    expect(production.split("<lido:eventActor>").length - 1).toBe(1);
    expect(production).toContain('<lido:appellationValue xml:lang="en">Casey Reas</lido:appellationValue>');
    expect(production).toContain("<lido:term>artist</lido:term>");
    expect(production).toContain("<lido:term>creator</lido:term>");
  });

  it("dates production from the work's EDTF date", () => {
    const x = recordOf(lido.xml, W0024);
    expect(x).toContain("<lido:displayDate>1952</lido:displayDate>");
    expect(x).toContain("<lido:earliestDate>1952</lido:earliestDate>");
    expect(x).toContain("<lido:latestDate>1952</lido:latestDate>");
  });

  it("links the media of a digital object that documents the work, with its role", () => {
    const x = recordOf(lido.xml, W0022);
    expect(x).toMatch(
      /<lido:linkResource lido:formatResource="image\/webp">https:\/\/media\.6529\.io\/ipfs\/bafkrei[a-z2-7]+<\/lido:linkResource>/,
    );
    expect(x).toContain("<lido:term>derivative</lido:term>");
    expect(x).toContain("মুক্তিযুদ্ধ - Fight for Freedom");
  });

  it("links the record itself by its CID and publication time", () => {
    const row = chain.records.find((r) => r.subjectId === W0001)!;
    const x = recordOf(lido.xml, W0001);
    expect(x).toContain(`>${GATEWAY}${row.cid}</lido:recordInfoLink>`);
    expect(x).toContain(
      `<lido:recordMetadataDate>${new Date(row.publishedAt * 1000).toISOString().replace(".000", "")}`,
    );
  });

  it("exports other entity kinds on request", () => {
    const objects = toLido(records, { registry: chain.registry, kinds: ["object"] });
    expect(objects.subjects).toHaveLength(1);
    expect(objects.xml).toContain("<lido:term>object</lido:term>");
    expect(wellFormedProblem(objects.xml)).toBeUndefined();
  });

  it("uses ipfs:// links without a gateway", () => {
    expect(toLido(records, { registry: chain.registry }).xml).toMatch(/>ipfs:\/\/bafkrei[a-z2-7]+</);
  });

  it("leaves out a payload with no subject instead of failing the export", () => {
    const w = records.find((r) => r.subjectId === W0024)!;
    const broken = { ...w, subjectId: `0x${"ab".repeat(32)}`, payload: { ...w.payload, subject: undefined } };
    const out = toLido([...records, broken as unknown as CatalogRecord], { registry: chain.registry });
    expect(out.subjects).toContain(W0024);
    expect(out.omitted.map((o) => o.subjectId)).toContain(`0x${"ab".repeat(32)}`);
  });

  it("never lets a payload published under another subject stand in for the subject it claims", () => {
    const w = records.find((r) => r.subjectId === W0024)!;
    const impostorId = profileSubjectId(w.payload.subject.ns, "PRV_ENTITY", "6529NM-SOMETHING-ELSE");
    const impostor: CatalogRecord = {
      ...w,
      subjectId: impostorId,
      version: 9,
      payload: { ...w.payload, body: { ...w.payload.body, label: { en: "An impostor" } } },
    };
    const out = toLido([...records, impostor], { registry: chain.registry });
    expect(out.xml).not.toContain("An impostor");
    expect(out.subjects).toContain(W0024);
    expect(out.omitted).toContainEqual({
      subjectId: impostorId,
      version: 9,
      reason:
        "the payload's subject does not derive to the version's subject ID, so the payload does not conform",
    });
  });

  it("leaves out a deleted version and resolves to the newest live one", () => {
    const w = records.find((r) => r.subjectId === W0024)!;
    const newer: CatalogRecord = {
      ...w,
      version: 2,
      payload: { ...w.payload, body: { ...w.payload.body, label: { en: "Version two" } } },
    };
    const deleted: CatalogRecord = { ...newer, version: 3, deleted: true };
    const out = toLido([...records, newer, deleted], { registry: chain.registry });
    expect(out.subjects.filter((s) => s === W0024)).toHaveLength(1);
    expect(recordOf(out.xml, W0024)).toContain("Version two");
  });

  it("names a current repository only from a custody statement, not from an accession decision", () => {
    const x = recordOf(lido.xml, W0001);
    expect(x).toContain("<lido:repositorySet>");
    expect(x).not.toContain(LIDO_TERMS.currentRepository);
    const decision = records.find((r) => r.payload.record_type === "PRV_DECISION")!;
    const heldBy: CatalogRecord = {
      ...decision,
      subjectId: profileSubjectId(decision.payload.subject.ns, "PRV_RELATION", "6529NM-REL-HELD"),
      payload: {
        ...decision.payload,
        record_type: "PRV_RELATION",
        kind: "held_by",
        subject: { ns: decision.payload.subject.ns, local_id: "6529NM-REL-HELD" },
        about: [],
        body: {
          source: { record_type: "PRV_ENTITY", local_id: "6529NM.2026.001.01" },
          target: { record_type: "PRV_ENTITY", local_id: "6529NM-I-0001" },
        },
      },
    };
    const held = recordOf(toLido([...records, heldBy], { registry: chain.registry }).xml, W0001);
    const set = held.slice(held.indexOf("<lido:repositorySet"), held.indexOf("</lido:repositorySet>"));
    expect(set).toContain(`lido:type="${LIDO_TERMS.currentRepository}"`);
    expect(set).toContain('<lido:appellationValue xml:lang="en">6529 Network Museum</lido:appellationValue>');
    // A holder the export does not hold keeps its registry and subject.
    const elsewhere = "eip155:1:0x2222222222222222222222222222222222222222";
    const away: CatalogRecord = {
      ...heldBy,
      subjectId: profileSubjectId(decision.payload.subject.ns, "PRV_RELATION", "6529NM-REL-HELD-2"),
      payload: {
        ...heldBy.payload,
        effective_at: "2030-01-01T00:00:00Z",
        subject: { ns: decision.payload.subject.ns, local_id: "6529NM-REL-HELD-2" },
        body: { ...heldBy.payload.body, target: { registry: elsewhere, subject: `0x${"ab".repeat(32)}` } },
      },
    };
    const moved = recordOf(toLido([...records, heldBy, away], { registry: chain.registry }).xml, W0001);
    const now = moved.slice(moved.indexOf("<lido:repositorySet"), moved.indexOf("</lido:repositorySet>"));
    expect(now).toContain(`lido:source="${elsewhere}">0x${"ab".repeat(32)}</lido:legalBodyID>`);
    expect(now).not.toContain("6529 Network Museum");
  });

  it("names no current repository from a custody whose when has closed, however late it was published", () => {
    const decision = records.find((r) => r.payload.record_type === "PRV_DECISION")!;
    const custody = (
      byte: string,
      when: string | undefined,
      effectiveAt: string,
      target: Record<string, unknown>,
    ): CatalogRecord => ({
      ...decision,
      subjectId: profileSubjectId(decision.payload.subject.ns, "PRV_RELATION", `6529NM-REL-HELD-${byte}`),
      payload: {
        ...decision.payload,
        record_type: "PRV_RELATION",
        kind: "held_by",
        effective_at: effectiveAt,
        subject: { ns: decision.payload.subject.ns, local_id: `6529NM-REL-HELD-${byte}` },
        about: [],
        body: {
          source: { record_type: "PRV_ENTITY", local_id: "6529NM.2026.001.01" },
          target,
          ...(when === undefined ? {} : { when }),
        },
      },
    });
    const museum = { record_type: "PRV_ENTITY", local_id: "6529NM-I-0001" };
    const elsewhere = {
      registry: "eip155:1:0x2222222222222222222222222222222222222222",
      subject: `0x${"ab".repeat(32)}`,
    };
    const asOf = new Date("2026-12-01T00:00:00Z");
    const setOf = (extra: CatalogRecord[]): string => {
      const x = recordOf(toLido([...records, ...extra], { registry: chain.registry, asOf }).xml, W0001);
      return x.slice(x.indexOf("<lido:repositorySet"), x.indexOf("</lido:repositorySet>"));
    };
    // A past custody published after the current one does not replace it.
    const now = setOf([
      custody("c1", undefined, "2026-08-02T00:00:00Z", museum),
      custody("c2", "1990/1995", "2030-01-01T00:00:00Z", elsewhere),
    ]);
    expect(now).toContain(`lido:type="${LIDO_TERMS.currentRepository}"`);
    expect(now).toContain("6529 Network Museum");
    expect(now).not.toContain(`0x${"ab".repeat(32)}`);
    // A custody that closed names no current repository; one still open does.
    expect(setOf([custody("c3", "2005/2020", "2026-08-02T00:00:00Z", museum)])).not.toContain(
      LIDO_TERMS.currentRepository,
    );
    expect(setOf([custody("c4", "2005/..", "2026-08-02T00:00:00Z", museum)])).toContain(
      LIDO_TERMS.currentRepository,
    );
  });

  it("names a licence by its URI and any status short of a full grant, and anything else by kind and status", () => {
    const rightsRecord = records.find((r) => r.payload.record_type === "PRV_RIGHTS")!;
    const variant = (byte: string, kind: string, status: string): CatalogRecord => ({
      ...rightsRecord,
      subjectId: profileSubjectId(
        rightsRecord.payload.subject.ns,
        "PRV_RIGHTS",
        `${rightsRecord.payload.subject.local_id}-${byte}`,
      ),
      payload: {
        ...rightsRecord.payload,
        kind,
        subject: {
          ns: rightsRecord.payload.subject.ns,
          local_id: `${rightsRecord.payload.subject.local_id}-${byte}`,
        },
        body: { ...rightsRecord.payload.body, status },
      },
    });
    const termsFor = (r: CatalogRecord): string[] => {
      const out = toLido([...records.filter((x) => x !== rightsRecord), r], { registry: chain.registry });
      return [...out.xml.matchAll(/<lido:rightsType>[\s\S]*?<\/lido:rightsType>/g)].map((m) => m[0]);
    };
    const licenceUri = "https://creativecommons.org/licenses/by-nc/4.0/";
    const granted = termsFor(variant("e1", "licence", "licensed"));
    expect(granted.some((t) => t.includes(licenceUri) && t.includes("<lido:term>CC BY-NC 4.0; scope:"))).toBe(
      true,
    );
    // A licence short of a full grant keeps its URI and says its status.
    const restricted = termsFor(variant("e3", "licence", "restricted"));
    expect(
      restricted.some(
        (t) => t.includes(licenceUri) && t.includes("CC BY-NC 4.0; status: restricted; scope:"),
      ),
    ).toBe(true);
    // A restriction or takedown that cites a licence is not the licence.
    for (const [kind, status, term] of [
      ["restriction", "restricted", "restriction: restricted; licence: CC BY-NC 4.0"],
      ["takedown", "restricted", "takedown: restricted; licence: CC BY-NC 4.0"],
    ] as const) {
      const terms = termsFor(variant("e2", kind, status));
      expect(terms.some((t) => t.includes(licenceUri))).toBe(false);
      expect(terms.some((t) => t.includes(term))).toBe(true);
    }
    // A body with no status breaks every PRV_RIGHTS schema; its term leaves the status out.
    const noStatus = termsFor(variant("e4", "restriction", undefined as unknown as string));
    expect(noStatus.some((t) => t.includes("<lido:term>restriction; licence: CC BY-NC 4.0"))).toBe(true);
    const licenceNoStatus = termsFor(variant("e5", "licence", undefined as unknown as string));
    expect(licenceNoStatus.some((t) => t.includes("<lido:term>CC BY-NC 4.0; scope:"))).toBe(true);
    expect([...noStatus, ...licenceNoStatus].join("")).not.toContain("undefined");
  });

  it("writes no element from a value of a record, and leaves out the record, saying why", () => {
    const work = records.find((r) => r.subjectId === W0001)!;
    // A label value shaped like the writer's own element, as a hostile payload could carry it.
    const forged = { name: "lido:evil", attrs: [["onload", "x"]], children: ["injected"] };
    const r: CatalogRecord = {
      ...work,
      payload: { ...work.payload, body: { ...work.payload.body, label: { en: forged } } },
    };
    const out = toLido([...records.filter((x) => x !== work), r], { registry: chain.registry });
    expect(out.xml).not.toContain("lido:evil");
    expect(out.xml).not.toContain("injected");
    expect(out.subjects).not.toContain(W0001);
    expect(out.omitted).toContainEqual({
      subjectId: W0001,
      version: work.version,
      reason: "the payload does not have the profile's shape: body.label.en is not a string",
    });
    expect(wellFormedProblem(out.xml)).toBeUndefined();
  });

  it("lets no older version of a work stand in for a newer one whose payload lacks the types", () => {
    const work = records.find((r) => r.subjectId === W0001)!;
    const newer: CatalogRecord = {
      ...work,
      version: work.version + 1,
      payload: { ...work.payload, body: { ...work.payload.body, label: { en: 5 } } },
    };
    const out = toLido([...records, newer], { registry: chain.registry });
    expect(out.subjects).not.toContain(W0001);
    expect(out.omitted).toContainEqual({
      subjectId: W0001,
      version: work.version + 1,
      reason: "the payload does not have the profile's shape: body.label.en is not a string",
    });
  });

  it("leaves out a rights record whose cited licence is not an object with a name, and says why", () => {
    const rightsRecord = records.find((r) => r.payload.record_type === "PRV_RIGHTS")!;
    const full = toLido(records, { registry: chain.registry });
    for (const licence of [
      null,
      "CC BY-NC 4.0",
      { uri: "https://creativecommons.org/licenses/by-nc/4.0/" },
    ]) {
      const r: CatalogRecord = {
        ...rightsRecord,
        payload: { ...rightsRecord.payload, body: { ...rightsRecord.payload.body, licence } },
      };
      const out = toLido([...records.filter((x) => x !== rightsRecord), r], { registry: chain.registry });
      // The document is still written, with every work, and the record is omitted with the reason.
      expect(out.subjects).toEqual(full.subjects);
      expect(out.xml).not.toContain("creativecommons.org/licenses/by-nc");
      expect(out.omitted).toContainEqual({
        subjectId: r.subjectId,
        version: r.version,
        reason: expect.stringMatching(/^the payload does not have the profile's shape: body\.licence/),
      });
    }
  });

  it("leaves out a sealed or withdrawn work and says why", () => {
    const w = records.find((r) => r.subjectId === W0024)!;
    const { body: _hidden, ...rest } = w.payload;
    const sealed = toLido(
      [...records.filter((r) => r !== w), { ...w, payload: { ...rest, visibility: "sealed" } }],
      {
        registry: chain.registry,
      },
    );
    expect(sealed.subjects).not.toContain(W0024);
    expect(sealed.omitted).toEqual([
      { subjectId: W0024, version: 1, reason: "visibility sealed: no public body" },
    ]);
    const withdrawn = toLido(
      [...records.filter((r) => r !== w), { ...w, payload: { ...w.payload, status: "withdrawn" } }],
      { registry: chain.registry },
    );
    expect(withdrawn.subjects).not.toContain(W0024);
    expect(withdrawn.omitted[0]!.reason).toBe(
      "status withdrawn: the institution no longer states it as current",
    );
  });

  it("keeps an accession decision without effective_at only when its when dates it", () => {
    const i = records.findIndex(
      (r) => r.payload.record_type === "PRV_DECISION" && r.payload.kind === "accession",
    );
    const undated = structuredClone(records[i]!);
    delete (undated.payload as unknown as Record<string, unknown>)["effective_at"];
    // Every schema requires effective_at, but the shape check lets a payload without it through.
    expect(payloadShapeProblem(undated.payload)).toBeUndefined();
    const dated = structuredClone(undated);
    dated.payload.body = { ...dated.payload.body, when: "1999-05" };
    const run = (d: CatalogRecord) =>
      toLido(
        records.map((r, j) => (j === i ? d : r)),
        { registry: chain.registry, gateway: GATEWAY },
      );
    const id = `>${undated.subjectId}</lido:eventID>`;

    const without = run(undated);
    expect(without.xml).not.toContain(id);
    expect(without.omitted).toEqual(lido.omitted);
    expect(wellFormedProblem(without.xml)).toBeUndefined();

    const out = run(dated);
    const at = out.xml.indexOf(id);
    expect(at).toBeGreaterThan(0);
    const event = out.xml.slice(
      out.xml.lastIndexOf("<lido:eventSet>", at),
      out.xml.indexOf("</lido:eventSet>", at),
    );
    expect(event).toContain(LIDO_TERMS.changeOfLegalTitle);
    expect(event).toContain("<lido:earliestDate>1999-05</lido:earliestDate>");
    expect(out.omitted).toEqual(lido.omitted);
    expect(wellFormedProblem(out.xml)).toBeUndefined();
  });

  it("escapes markup and drops characters XML cannot hold", () => {
    const w = records.find((r) => r.subjectId === W0024)!;
    const odd: CatalogRecord = {
      ...w,
      payload: { ...w.payload, body: { ...w.payload.body, label: { en: `A & B <C> "D" 'E'\u0001￾` } } },
    };
    const out = toLido([odd], { registry: chain.registry });
    expect(wellFormedProblem(out.xml)).toBeUndefined();
    expect(out.xml).toContain(`A &amp; B &lt;C&gt; "D" 'E'</lido:appellationValue>`);
    expect(escapeAttr(`a"b'c<d>&\n`)).toBe("a&quot;b&apos;c&lt;d&gt;&amp;&#10;");
    expect(escapeText("x\u0000y\uD800z")).toBe("xyz");
  });

  it("is not part of the main entry point", () => {
    expect("toLido" in core).toBe(false);
    expect("toPremis" in core).toBe(false);
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      exports: Record<string, { import?: string; types?: string }>;
    };
    expect(pkg.exports["./lido"]).toEqual({ types: "./dist/lido.d.ts", import: "./dist/lido.js" });
    expect(pkg.exports["./premis"]).toEqual({ types: "./dist/premis.d.ts", import: "./dist/premis.js" });
  });
});

describe("RecordCatalog.refKey", () => {
  it("names one subject the same whatever the reference's form or property order", () => {
    const catalog = new RecordCatalog(records, chain.registry);
    const work = records.find((r) => r.subjectId === W0001)!;
    const artist = records.find((r) => r.payload.subject.local_id === "6529NM-ART-0001")!;
    const keys = [
      { record_type: "PRV_ENTITY", local_id: "6529NM-ART-0001" },
      { local_id: "6529NM-ART-0001", record_type: "PRV_ENTITY", ns: "6529networkmuseum" },
      { registry: chain.registry.toUpperCase(), subject: artist.subjectId },
    ].map((ref) => catalog.refKey(ref, work));
    expect(new Set(keys).size).toBe(1);
    const missing = [
      { record_type: "PRV_ENTITY", local_id: "NOT-HERE" },
      { local_id: "NOT-HERE", record_type: "PRV_ENTITY" },
    ].map((ref) => catalog.refKey(ref, work));
    expect(missing[0]).toBe(missing[1]);
  });

  it("merges a creator the work and a relation name in different forms", () => {
    const work = records.find((r) => r.subjectId === W0001)!;
    const reordered: CatalogRecord = {
      ...work,
      payload: {
        ...work.payload,
        body: {
          ...work.payload.body,
          created_by: [
            {
              agent: { local_id: "6529NM-ART-0001", ns: "6529networkmuseum", record_type: "PRV_ENTITY" },
              role: "artist",
            },
          ],
        },
      },
    };
    const out = toLido(
      records.map((r) => (r === work ? reordered : r)),
      { registry: chain.registry },
    );
    const x = recordOf(out.xml, W0001);
    expect(x.split("<lido:eventActor>").length - 1).toBe(2);
  });
});

describe("edtfRange", () => {
  it.each([
    ["1952", { earliest: "1952", latest: "1952" }],
    ["1984?", { earliest: "1984", latest: "1984" }],
    ["2021-03/2021-05", { earliest: "2021-03", latest: "2021-05" }],
    ["199X", { earliest: "1990", latest: "1999" }],
    ["2020-XX", { earliest: "2020-01", latest: "2020-12" }],
    ["2020-02-XX", { earliest: "2020-02-01", latest: "2020-02-29" }],
    ["2026-08-02T06:30:00Z", { earliest: "2026-08-02", latest: "2026-08-02" }],
    ["2021-21", { earliest: "2021", latest: "2021" }],
    ["2023-24", { earliest: "2023", latest: "2024-02" }],
    ["2021-1X", { earliest: "2021-10", latest: "2021-12" }],
    ["2021-0X", { earliest: "2021-01", latest: "2021-09" }],
    ["2021-04-3X", { earliest: "2021-04-30", latest: "2021-04-30" }],
    // An X stands for any digit, and only real dates count.
    ["199X-02-29", { earliest: "1992-02-29", latest: "1996-02-29" }],
    ["199X-0X-31", { earliest: "1990-01-31", latest: "1999-08-31" }],
    ["2026-X3", { earliest: "2026-03", latest: "2026-03" }],
    ["-199X", { earliest: "-1999", latest: "-1990" }],
    ["-199X-02", { earliest: "-1999-02", latest: "-1990-02" }],
    ["0000-02-29", { earliest: "0000-02-29", latest: "0000-02-29" }],
    // A date no real day matches is clamped to the calendar, as before.
    ["2026-02-30", { earliest: "2026-02-28", latest: "2026-02-28" }],
    ["../2001", { latest: "2001" }],
    ["2001/..", { earliest: "2001" }],
    ["not a date", {}],
  ])("%s", (edtf, range) => {
    expect(edtfRange(edtf)).toEqual(range);
  });
});

describe("identifierUri", () => {
  it.each([
    ["ulan", "500115493", "http://vocab.getty.edu/ulan/500115493"],
    ["aat", "300033618", "http://vocab.getty.edu/aat/300033618"],
    ["wikidata", "Q5582", "http://www.wikidata.org/entity/Q5582"],
    ["doi", "10.1000/182", "https://doi.org/10.1000/182"],
    ["anything", "https://example.org/x", "https://example.org/x"],
    ["ulan", "not-a-number", undefined],
    ["accession_number", "6529NM.2026.001.01", undefined],
    // Names an object inherits are no vocabulary: before, `toString` gave "[object Object]",
    // `constructor` a String object and `__proto__` a TypeError.
    ["toString", "x", undefined],
    ["constructor", "x", undefined],
    ["__proto__", "x", undefined],
    ["hasOwnProperty", "x", undefined],
  ])("%s %s", (scheme, value, uri) => {
    expect(identifierUri(scheme, value)).toBe(uri);
  });

  it("feeds actor IDs from an agent's identifiers", () => {
    const artist = records.find((r) => r.payload.subject.local_id === "6529NM-ART-0001")!;
    const withUlan: CatalogRecord = {
      ...artist,
      payload: {
        ...artist.payload,
        body: { ...artist.payload.body, identifiers: [{ scheme: "ulan", value: "500115493" }] },
      },
    };
    const out = toLido(
      records.map((r) => (r === artist ? withUlan : r)),
      { registry: chain.registry },
    );
    expect(recordOf(out.xml, W0001)).toContain(
      `<lido:actorID lido:type="${LIDO_TERMS.uri}">http://vocab.getty.edu/ulan/500115493</lido:actorID>`,
    );
  });
});

describe("toLido on profile V1.2 vocabulary terms", () => {
  const work = records.find((r) => r.subjectId === W0001)!;
  const classified: CatalogRecord = {
    ...work,
    payload: {
      ...work.payload,
      profile: "PRV_PROFILE_V1.2",
      body: {
        ...work.payload.body,
        classified_as: ["http://vocab.getty.edu/aat/300266042"],
        materials: ["http://vocab.getty.edu/aat/300028566"],
        techniques: ["http://vocab.getty.edu/aat/300054641"],
        created_by: [
          {
            agent: { record_type: "PRV_ENTITY", local_id: "6529NM-ART-0001" },
            role: "artist",
            role_classified_as: ["http://vocab.getty.edu/aat/300025103"],
          },
        ],
      },
    },
  };
  const x = recordOf(
    toLido(
      records.map((r) => (r === work ? classified : r)),
      { registry: chain.registry },
    ).xml,
    W0001,
  );

  it("classifies the work by its terms", () => {
    const workTypes = x
      .split("<lido:objectWorkType>")
      .slice(1)
      .map((s) => s.split("</lido:objectWorkType>")[0]!);
    expect(workTypes.some((t) => t.includes(">http://vocab.getty.edu/aat/300266042<"))).toBe(true);
  });

  it("lists its materials and techniques in the production", () => {
    expect(x).toContain('<lido:termMaterialsTech lido:type="material">');
    expect(x).toContain('<lido:termMaterialsTech lido:type="technique">');
    expect(x).toContain(">http://vocab.getty.edu/aat/300028566<");
    expect(x).toContain(">http://vocab.getty.edu/aat/300054641<");
  });

  it("gives the creator's role its term", () => {
    const roles = x
      .split("<lido:roleActor>")
      .slice(1)
      .map((s) => s.split("</lido:roleActor>")[0]!);
    expect(roles.some((t) => t.includes(">http://vocab.getty.edu/aat/300025103<"))).toBe(true);
  });
});

// Runs after every test in this file, whichever of them ran, so a filtered run (`-t`) checks the
// documents its tests wrote and a full run checks them all. A failure here fails the file.
afterAll(async () => {
  const checks = await loadStandardsChecks();
  const failures: { test: string; problems: string[] }[] = [];
  for (const [xml, test] of written) {
    const problems = await checks.checkLido(xml);
    if (problems.length) failures.push({ test, problems: problems.slice(0, 3) });
  }
  expect(failures, "documents that leave the LIDO 1.1 XML Schema").toEqual([]);
}, 120_000);

describe("the LIDO 1.1 XML Schema", () => {
  it("has the documents of every test in a full run to check", () => {
    // The module-level export above is always written; a full run adds the other tests' documents.
    expect(written.size).toBeGreaterThan(0);
  });
});
