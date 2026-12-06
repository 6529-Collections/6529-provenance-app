// SPDX-License-Identifier: Apache-2.0
// The exports on profile V1.3 records: the profile's V1.3 examples and invented records of the same
// registry. Each mapping V1.3 adds is checked, and every document the tests write is checked
// against its official schema: the Linked Art class schemas with JSON-LD expansion, the IIIF
// Presentation 3 schema, and the LIDO 1.1 and PREMIS 3.0 XML Schemas.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Hex } from "viem";
import { loadStandardsChecks, type StandardsChecks } from "../scripts/standards-schemas.mjs";
import { buildIiif as writeIiif, type IiifSourceRecord } from "../src/iiif.js";
import { toLido as writeLido } from "../src/lido.js";
import {
  edtfToTimeSpan,
  exactNumber,
  exportLinkedArt as writeLinkedArt,
  LINKED_ART_PROFILES,
  type LinkedArtNode,
  type ProfilePayload,
  type ProfileVersion,
} from "../src/linkedArt/index.js";
import { payloadShapeProblem } from "../src/payloadShape.js";
import { toPremis as writePremis } from "../src/premis.js";
import { type CatalogRecord, type ProfileRecord, edgeHoldsAt, edtfRange } from "../src/recordCatalog.js";
import { profileSubjectId } from "../src/subjectId.js";
import { wellFormedProblem } from "./standards-fixtures.js";
import {
  IMAGE,
  V13_REGISTRY,
  type V13Version,
  v13Catalog,
  v13Example,
  v13Examples,
  v13Record,
  v13Supporting,
} from "./v13-fixtures.js";

/** XML with the indentation between elements removed, so a test can match a run of elements. */
const flat = (xml: string): string => xml.replace(/>\s+</g, "><");

const BASE = "https://example.org/linked-art/";
const IIIF_BASE = "https://example.org/iiif/";
const AS_OF = new Date("2027-01-01T00:00:00Z");
const sid = (recordType: string, localId: string): Hex =>
  profileSubjectId("example.org", recordType, localId);

// Every document the tests write, checked against its schema after the last test.
const linkedArtDocs = new Map<string, LinkedArtNode>();
const iiifDocs = new Map<string, unknown>();
const lidoDocs = new Set<string>();
const premisDocs = new Set<string>();

const asProfileVersions = (versions: readonly V13Version[]): ProfileVersion[] =>
  versions.map((v) => ({
    registry: v.registry,
    subjectId: v.subjectId,
    version: v.version,
    digest: v.digest,
    digestAlgorithm: 1,
    payload: v.payload as unknown as ProfilePayload,
  }));
const asCatalog = (versions: readonly V13Version[]): CatalogRecord[] =>
  versions.map((v) => ({
    subjectId: v.subjectId,
    version: v.version,
    payload: v.payload as unknown as ProfileRecord,
    contentHash: { algorithm: 1, digest: v.digest },
  }));
const asIiif = (versions: readonly V13Version[]): IiifSourceRecord[] =>
  versions.map((v) => ({
    subjectId: v.subjectId,
    version: v.version,
    digest: v.digest,
    digestAlgorithm: 1,
    payload: v.payload as unknown as IiifSourceRecord["payload"],
  }));

const linkedArt = (versions: readonly V13Version[]) => {
  const out = writeLinkedArt(asProfileVersions(versions), { baseUri: BASE, asOf: AS_OF });
  for (const d of out.documents) linkedArtDocs.set(JSON.stringify(d), d);
  return out;
};
const lido = (versions: readonly V13Version[]) => {
  const out = writeLido(asCatalog(versions), {
    registry: V13_REGISTRY,
    kinds: ["work", "object"],
    asOf: AS_OF,
  });
  lidoDocs.add(out.xml);
  return out;
};
const premis = (versions: readonly V13Version[]) => {
  const out = writePremis(asCatalog(versions), { registry: V13_REGISTRY });
  premisDocs.add(out.xml);
  return out;
};
const iiif = (versions: readonly V13Version[]) => {
  const out = writeIiif(asIiif(versions), {
    baseUri: IIIF_BASE,
    registry: V13_REGISTRY,
    imageSizes: new Map([[IMAGE.cid, { width: 640, height: 480 }]]),
    asOf: AS_OF,
  });
  for (const f of [...out.manifests, ...out.collections, out.index])
    iiifDocs.set(JSON.stringify(f.json), f.json);
  return out;
};

const catalog = v13Catalog();
const byId = (docs: LinkedArtNode[], recordType: string, localId: string): LinkedArtNode => {
  const id = sid(recordType, localId).toLowerCase();
  const doc = docs.find((d) => String(d["id"]).endsWith(`/${id}`));
  if (!doc) throw new Error(`no document for ${localId}`);
  return doc;
};
const english = { id: "http://vocab.getty.edu/aat/300388277", type: "Language", _label: "English" };

describe("the V1.3 fixtures", () => {
  it("read every V1.3 example, and each payload has the types the exports read", () => {
    const examples = v13Examples();
    expect(examples.length).toBeGreaterThan(30);
    for (const e of [...examples, ...catalog]) expect(payloadShapeProblem(e.payload), e.file).toBeUndefined();
  });
});

describe("EDTF sub-year groupings 25 to 41", () => {
  it.each([
    ["2021-25", "2021-03-01T00:00:00Z", "2021-05-31T23:59:59Z", "2021-03", "2021-05"],
    ["2021-26", "2021-06-01T00:00:00Z", "2021-08-31T23:59:59Z", "2021-06", "2021-08"],
    ["2021-27", "2021-09-01T00:00:00Z", "2021-11-30T23:59:59Z", "2021-09", "2021-11"],
    ["2023-28", "2023-12-01T00:00:00Z", "2024-02-29T23:59:59Z", "2023-12", "2024-02"],
    ["1938-29", "1938-09-01T00:00:00Z", "1938-11-30T23:59:59Z", "1938-09", "1938-11"],
    ["2021-30", "2021-12-01T00:00:00Z", "2022-02-28T23:59:59Z", "2021-12", "2022-02"],
    ["2021-31", "2021-03-01T00:00:00Z", "2021-05-31T23:59:59Z", "2021-03", "2021-05"],
    ["2021-32", "2021-06-01T00:00:00Z", "2021-08-31T23:59:59Z", "2021-06", "2021-08"],
    ["2021-33", "2021-01-01T00:00:00Z", "2021-03-31T23:59:59Z", "2021-01", "2021-03"],
    ["2021-34", "2021-04-01T00:00:00Z", "2021-06-30T23:59:59Z", "2021-04", "2021-06"],
    ["2021-35", "2021-07-01T00:00:00Z", "2021-09-30T23:59:59Z", "2021-07", "2021-09"],
    ["2021-36", "2021-10-01T00:00:00Z", "2021-12-31T23:59:59Z", "2021-10", "2021-12"],
    ["2021-37", "2021-01-01T00:00:00Z", "2021-04-30T23:59:59Z", "2021-01", "2021-04"],
    ["2021-38", "2021-05-01T00:00:00Z", "2021-08-31T23:59:59Z", "2021-05", "2021-08"],
    ["2021-39", "2021-09-01T00:00:00Z", "2021-12-31T23:59:59Z", "2021-09", "2021-12"],
    ["2021-40", "2021-01-01T00:00:00Z", "2021-06-30T23:59:59Z", "2021-01", "2021-06"],
    ["2021-41", "2021-07-01T00:00:00Z", "2021-12-31T23:59:59Z", "2021-07", "2021-12"],
    ["-0500-40", "-0500-01-01T00:00:00Z", "-0500-06-30T23:59:59Z", "-0500-01", "-0500-06"],
  ])("%s spans %s to %s in Linked Art, %s to %s in LIDO and PREMIS", (edtf, begin, end, earliest, latest) => {
    expect(edtfToTimeSpan(edtf)).toEqual({
      type: "TimeSpan",
      identified_by: [{ type: "Name", content: edtf }],
      begin_of_the_begin: begin,
      end_of_the_end: end,
    });
    expect(edtfRange(edtf)).toEqual({ earliest, latest });
  });

  it.each(["2021-41~", "2021-29/2022-32", "../2021-41", "XXXX-33", "1X2X-25", "2021-42", "2021-25-05"])(
    "reads no date from %s, a form V1.3 refuses",
    (edtf) => {
      expect(edtfToTimeSpan(edtf)).toBeUndefined();
    },
  );

  it("keeps the seasons 21 to 24 as V1.2 reads them", () => {
    expect(edtfToTimeSpan("2021-21")?.end_of_the_end).toBe("2021-12-31T23:59:59Z");
    expect(edtfRange("2023-24")).toEqual({ earliest: "2023", latest: "2024-02" });
  });

  it("adds a date as recorded as a Name per language, in tag order", () => {
    expect(edtfToTimeSpan("1938", { asRecorded: { ja: "昭和十三年", en: "1938" } })?.identified_by).toEqual([
      { type: "Name", content: "1938" },
      { type: "Name", content: "1938", language: [english] },
      {
        type: "Name",
        content: "昭和十三年",
        language: [{ id: "http://id.loc.gov/vocabulary/iso639-1/ja", type: "Language", _label: "ja" }],
      },
    ]);
  });

  it("reads the codes in a V1.3 record only, so an earlier record reads as it did before V1.3", () => {
    const work = (profile: string) =>
      v13Record(
        "PRV_ENTITY",
        "EX-W-0102",
        "object",
        { label: { en: "A quarter" }, date: "2021-33" },
        { profile },
      );
    const v13 = linkedArt([work("PRV_PROFILE_V1.3")]).documents[0]!;
    expect((v13["produced_by"] as LinkedArtNode)["timespan"]).toMatchObject({
      begin_of_the_begin: "2021-01-01T00:00:00Z",
    });
    // The V1.1 schema takes any two digits as a month, so `2021-33` is a valid V1.1 date.
    const v11 = linkedArt([work("PRV_PROFILE_V1.1")]);
    expect((v11.documents[0]!["produced_by"] as LinkedArtNode)["timespan"]).toBeUndefined();
    expect(v11.notes.map((n) => n.note)).toContain("date 2021-33 is not an EDTF date the export reads");
    expect(edtfRange("2021-33", false)).toEqual({ earliest: "2021-12", latest: "2021-12" });
  });

  it("holds a relation dated by a grouping at any time, as a single date does", () => {
    expect(edgeHoldsAt("2021-33", new Date("2026-01-01T00:00:00Z"))).toBe(true);
  });
});

describe("payloadShapeProblem on the fields V1.3 adds", () => {
  const work = (body: Record<string, unknown>) =>
    v13Record("PRV_ENTITY", "EX-W-0100", "work", { label: { en: "A work" }, ...body }).payload;
  it.each([
    [{ date: "1938", date_as_recorded: { ja: 1938 } }, "body.date_as_recorded.ja is not a string"],
    [{ date: "1938", date_as_recorded: "1938" }, "body.date_as_recorded is not an object"],
    [
      { when_as_recorded: { "not a tag": "x" } },
      'body.when_as_recorded key "not a tag" is not a language tag',
    ],
    [{ protocol: { name: "A protocol" } }, "body.protocol.uri is not a string"],
    [
      { protocol: { name: "A protocol", uri: "https://example.org/", labels: [1] } },
      "body.protocol.labels[0] is not a string",
    ],
    [{ price: { amount: 1500, currency: "USD" } }, "body.price.amount is not a string"],
    [{ price: { amount: "1500" } }, "body.price.currency is not a string"],
    [
      { price: { amount: "1", currency: "USD", amount_as_recorded: { en: ["one"] } } },
      "body.price.amount_as_recorded.en is not a string",
    ],
  ])("refuses %j", (body, message) => {
    expect(payloadShapeProblem(work(body))).toBe(`the payload does not have the profile's shape: ${message}`);
  });
});

describe("Linked Art on V1.3 records", () => {
  const { documents, skipped, notes } = linkedArt(catalog);

  it("maps profile V1.3 and says so when it skips an earlier version", () => {
    expect(LINKED_ART_PROFILES).toEqual(["PRV_PROFILE_V1.1", "PRV_PROFILE_V1.2", "PRV_PROFILE_V1.3"]);
    const v10 = v13Record(
      "PRV_ENTITY",
      "EX-W-0101",
      "work",
      { label: { en: "Old" } },
      { profile: "PRV_PROFILE_V1.0" },
    );
    expect(linkedArt([v10]).skipped.map((s) => s.reason)).toEqual([
      "profile PRV_PROFILE_V1.0 is not mapped; only PRV_PROFILE_V1.1, PRV_PROFILE_V1.2 and PRV_PROFILE_V1.3 are",
    ]);
  });

  it("dates a decision by its when, with the date as the register wrote it", () => {
    const decision = byId(documents, "PRV_DECISION", "EX-ACC-1938-0012");
    expect(decision["timespan"]).toEqual({
      type: "TimeSpan",
      identified_by: [
        { type: "Name", content: "1938-11-05" },
        { type: "Name", content: "5th November 1938", language: [english] },
      ],
      begin_of_the_begin: "1938-11-05T00:00:00Z",
      end_of_the_end: "1938-11-05T23:59:59Z",
    });
  });

  it("names a creation date and an event date as their sources wrote them", () => {
    const print = byId(documents, "PRV_ENTITY", "EX-W-0005");
    expect((print["created_by"] as LinkedArtNode)["timespan"]).toMatchObject({
      identified_by: [
        { type: "Name", content: "1938" },
        { type: "Name", content: "昭和十三年", language: [{ _label: "ja" }] },
      ],
      begin_of_the_begin: "1938-01-01T00:00:00Z",
    });
    const sale = byId(documents, "PRV_EVENT", "EX-EV-1938-0002");
    expect(sale["timespan"]).toEqual({
      type: "TimeSpan",
      identified_by: [
        { type: "Name", content: "1938-29" },
        {
          type: "Name",
          content: "primavera de 1938",
          language: [{ id: "http://id.loc.gov/vocabulary/iso639-1/pt", type: "Language", _label: "pt-BR" }],
        },
      ],
      begin_of_the_begin: "1938-09-01T00:00:00Z",
      end_of_the_end: "1938-11-30T23:59:59Z",
    });
  });

  it("notes a decision's when it cannot read, and gives it no time span", () => {
    const decision = v13Record("PRV_DECISION", "EX-ACC-0099", "accession", {
      decided_by: [{ agent: { record_type: "PRV_ENTITY", local_id: "EX-G-0001" }, role: "committee" }],
      text: { en: "Accessioned." },
      outcome: "accessioned",
      when: "1938-13",
    });
    const out = linkedArt([decision]);
    expect(out.documents[0]!["timespan"]).toBeUndefined();
    expect(out.notes.map((n) => n.note)).toContain("when 1938-13 is not an EDTF date the export reads");
  });

  it("gives a moral right its kind, its holder and its validity as recorded", () => {
    const work = byId(documents, "PRV_ENTITY", "EX-W-0001");
    const right = (work["subject_to"] as LinkedArtNode[]).find((r) => r["_label"] === "moral rights")!;
    expect(right["classified_as"]).toEqual([
      {
        id: "https://6529.io/provenance/terms/families/PRV_RIGHTS.md#kind-moral_rights",
        type: "Type",
        _label: "moral rights",
      },
      {
        id: "https://6529.io/provenance/terms/families/PRV_RIGHTS.md#status-asserted",
        type: "Type",
        _label: "asserted",
      },
      {
        id: "https://6529.io/provenance/terms/families/PRV_RIGHTS.md#scope-attribution",
        type: "Type",
        _label: "attribution",
      },
    ]);
    expect(right["possessed_by"]).toEqual([expect.objectContaining({ type: "Person", _label: "An author" })]);
    const texts = (right["referred_to_by"] as LinkedArtNode[]).map((s) => s["content"]);
    expect(texts).toEqual([
      "moral rights: scope attribution; status asserted; valid 1938/..; jurisdiction FR",
      "perpétuel",
      "The author's right to be named with the work. French law makes it perpetual and inalienable.",
    ]);
    const recorded = (right["referred_to_by"] as LinkedArtNode[])[1]!;
    expect(recorded["classified_as"]).toEqual([
      expect.objectContaining({ id: "https://6529.io/provenance/terms/json-ld.md#valid_as_recorded" }),
    ]);
    expect(recorded["language"]).toEqual([
      { id: "http://id.loc.gov/vocabulary/iso639-1/fr", type: "Language", _label: "fr" },
    ]);
    // The licence beside it keeps the V1.2 form.
    const licence = (work["subject_to"] as LinkedArtNode[]).find((r) => r["_label"] === "CC BY-NC 4.0")!;
    expect((licence["classified_as"] as LinkedArtNode[])[0]).toEqual({
      id: "https://creativecommons.org/licenses/by-nc/4.0/",
      type: "Type",
      _label: "CC BY-NC 4.0",
    });
  });

  it("names a cultural protocol's Right by the protocol and cites its address and labels", () => {
    const work = byId(documents, "PRV_ENTITY", "EX-W-0004");
    const [right] = work["subject_to"] as LinkedArtNode[];
    expect(right).toMatchObject({
      type: "Right",
      _label: "Local Contexts TK Labels",
      identified_by: [{ type: "Name", content: "Local Contexts TK Labels" }],
      possessed_by: [expect.objectContaining({ type: "Group", _label: "A community" })],
    });
    expect((right!["classified_as"] as LinkedArtNode[]).map((t) => t["_label"])).toEqual([
      "cultural protocol",
      "community protocol",
      "access",
    ]);
    expect((right!["referred_to_by"] as LinkedArtNode[])[1]).toEqual({
      type: "LinguisticObject",
      _label: "Local Contexts TK Labels",
      classified_as: [
        {
          id: "https://6529.io/provenance/terms/json-ld.md#protocol",
          type: "Type",
          _label: "protocol",
          classified_as: [{ id: "http://vocab.getty.edu/aat/300418049", type: "Type", _label: "Brief Text" }],
        },
      ],
      content:
        "Local Contexts TK Labels (https://localcontextshub.org/projects/00000000-0000-0000-0000-000000000000/); labels TK A",
    });
  });

  it("states a V1.3 position on a class without subject_to as text that names its kind", () => {
    const moral = v13Example("rights.example-moral-rights");
    const about = {
      ...moral.payload,
      about: [
        { role: "primary", ref: { ns: "example.org", record_type: "PRV_ENTITY", local_id: "EX-W-0003" } },
      ],
    };
    const out = linkedArt([...v13Supporting(), { ...moral, payload: about }]);
    const object = byId(out.documents, "PRV_ENTITY", "EX-W-0003");
    expect((object["referred_to_by"] as LinkedArtNode[]).map((s) => s["content"])).toEqual([
      "moral rights; scope attribution; status asserted; valid 1938/..; jurisdiction FR; held by An author",
      "perpétuel",
      "The author's right to be named with the work. French law makes it perpetual and inalienable.",
    ]);
  });

  it("links an object to the work that names the same Counterparty asset, and identifies both by it", () => {
    const object = byId(documents, "PRV_ENTITY", "EX-OBJ-0099");
    expect(object["type"]).toBe("DigitalObject");
    expect(object["digitally_shows"]).toEqual([
      expect.objectContaining({ type: "VisualItem", _label: "RAREPEPE" }),
    ]);
    expect(object["identified_by"]).toContainEqual({
      type: "Identifier",
      classified_as: [
        {
          id: "https://6529.io/provenance/terms/core.md#identifier-counterparty",
          type: "Type",
          _label: "counterparty",
        },
      ],
      content: "RAREPEPE",
    });
  });

  it("reads a counterparty identifier of a V1.2 record as a token, as the token index does", () => {
    const v12 = catalog
      .filter((v) =>
        ["EX-OBJ-0099", "EX-W-0099"].includes(
          String((v.payload["subject"] as { local_id: string }).local_id),
        ),
      )
      .map((v) => ({ ...v, payload: { ...v.payload, profile: "PRV_PROFILE_V1.2" } }));
    const out = linkedArt(v12);
    const object = byId(out.documents, "PRV_ENTITY", "EX-OBJ-0099");
    expect(object["type"]).toBe("DigitalObject");
    expect(object["digitally_shows"]).toEqual([
      expect.objectContaining({ type: "VisualItem", _label: "RAREPEPE" }),
    ]);
  });

  it("links a V1.2 object and work whose ERC addresses differ only in case, as the token index does", () => {
    const mixed = "eip155:1/erc721:0xA7d8d9ef8D8Ce8992Df33D8b8CF4Aebabd5bD270/7";
    const work = v13Record(
      "PRV_ENTITY",
      "EX-W-0301",
      "work",
      { label: { en: "A token work" }, identifiers: [{ scheme: "caip19", value: mixed }] },
      { profile: "PRV_PROFILE_V1.2" },
    );
    const object = v13Record(
      "PRV_ENTITY",
      "EX-OBJ-0301",
      "object",
      { label: { en: "Its token" }, identifiers: [{ scheme: "caip19", value: mixed.toLowerCase() }] },
      { profile: "PRV_PROFILE_V1.2" },
    );
    const out = linkedArt([...catalog, work, object]);
    expect(byId(out.documents, "PRV_ENTITY", "EX-OBJ-0301")["digitally_shows"]).toEqual([
      expect.objectContaining({ type: "VisualItem", _label: "A token work" }),
    ]);
  });

  it("resolves an account on any CAIP-2 chain to the group that lists it", () => {
    const transfer = byId(documents, "PRV_EVENT", "EX-EV-1938-0013");
    expect(transfer["part"]).toEqual([
      expect.objectContaining({
        type: "Acquisition",
        transferred_title_of: [expect.objectContaining({ _label: "A painting sold in 1938" })],
        transferred_title_from: [expect.objectContaining({ _label: "An author" })],
        transferred_title_to: [expect.objectContaining({ type: "Group", _label: "An institution" })],
      }),
    ]);
    expect(transfer["timespan"]).toMatchObject({
      begin_of_the_begin: "1938-07-01T00:00:00Z",
      end_of_the_end: "1938-09-30T23:59:59Z",
    });
  });

  it("pays a price as a Payment beside the Acquisition, from the buyer to the seller", () => {
    const sale = byId(documents, "PRV_EVENT", "EX-EV-1938-0014");
    expect((sale["part"] as LinkedArtNode[]).map((p) => p["type"])).toEqual(["Acquisition", "Payment"]);
    expect((sale["part"] as LinkedArtNode[])[1]).toEqual({
      type: "Payment",
      _label: "1500.00 USD",
      paid_amount: {
        type: "MonetaryAmount",
        value: 1500,
        currency: {
          id: "https://6529.io/provenance/terms/families/PRV_EVENT.md#currency-USD",
          type: "Currency",
          _label: "USD",
        },
        identified_by: [
          {
            type: "Name",
            content: "1:500$000",
            language: [{ id: "http://id.loc.gov/vocabulary/iso639-1/pt", type: "Language", _label: "pt-BR" }],
          },
        ],
      },
      paid_from: [expect.objectContaining({ type: "Person", _label: "An author" })],
      paid_to: [expect.objectContaining({ type: "Group", _label: "An institution" })],
    });
  });

  it("keeps an amount no JSON number holds exactly as text, and names a crypto asset by its CAIP-19 ID", () => {
    const transfer = byId(documents, "PRV_EVENT", "EX-EV-2026-0016");
    // A token's acquisition with a price is also a Provenance Activity, whose parts take a Payment.
    expect((transfer["classified_as"] as LinkedArtNode[]).map((t) => t["_label"])).toEqual([
      "Provenance Activity",
      "acquisition (collections management)",
      "transfer",
    ]);
    expect(transfer["participant"]).toBeUndefined();
    expect(transfer["part"]).toEqual([
      {
        type: "Payment",
        _label: "0.123456789012345678 eip155:1/slip44:60",
        referred_to_by: [expect.objectContaining({ content: "0.123456789012345678 eip155:1/slip44:60" })],
        paid_from: [expect.objectContaining({ _label: "An artist" })],
        paid_to: [expect.objectContaining({ _label: "An institution" })],
      },
    ]);
    expect(notes.map((n) => n.note)).toContain(
      "price 0.123456789012345678 eip155:1/slip44:60: no JSON number keeps the amount exactly, so it is a statement",
    );
  });

  it("pays the profile's token purchase in ether, from the institution to the artist", () => {
    const purchase = byId(documents, "PRV_EVENT", "EX-EV-2026-0006");
    expect((purchase["classified_as"] as LinkedArtNode[]).map((t) => t["_label"])).toEqual([
      "Provenance Activity",
      "acquisition (collections management)",
      "sale",
    ]);
    expect(purchase["carried_out_by"]).toEqual([expect.objectContaining({ _label: "An institution" })]);
    expect(purchase["influenced_by"]).toEqual([
      expect.objectContaining({ type: "DigitalObject", _label: "Token 5" }),
    ]);
    expect(purchase["part"]).toEqual([
      {
        type: "Payment",
        _label: "0.5 eip155:1/slip44:60",
        paid_amount: {
          type: "MonetaryAmount",
          value: 0.5,
          currency: { id: "eip155:1/slip44:60", type: "Currency", _label: "eip155:1/slip44:60" },
        },
        paid_from: [expect.objectContaining({ type: "Group", _label: "An institution" })],
        paid_to: [expect.objectContaining({ type: "Person", _label: "An artist" })],
      },
    ]);
  });

  it("keeps the profile's 1938 auction price as statements, since the sale names no buyer", () => {
    const sale = byId(documents, "PRV_EVENT", "EX-EV-1938-0003");
    expect(sale["part"]).toBeUndefined();
    const price = (sale["referred_to_by"] as LinkedArtNode[]).slice(-2);
    expect(price.map((s) => s["content"])).toEqual(["1200 GBP", "£1,200"]);
    expect((price[1]!["classified_as"] as LinkedArtNode[])[0]!["id"]).toBe(
      "https://6529.io/provenance/terms/json-ld.md#amount_as_recorded",
    );
  });

  it("names a Counterparty currency by its reference, and keeps a mint's price as text", () => {
    const sale = catalog.find((v) => v.file === "invented EX-EV-1938-0014")!;
    const pepecash = v13Record(
      "PRV_EVENT",
      "EX-EV-2016-0001",
      "sale",
      {
        ...(sale.payload["body"] as object),
        when: "2016-09",
        price: { amount: "250", currency: "counterparty:PEPECASH" },
      },
      { evidence: [{ class: "A", ref: "https://example.org/tx/3" }] },
    );
    const mint = v13Record(
      "PRV_EVENT",
      "EX-EV-2021-0001",
      "mint",
      {
        when: "2021-03",
        objects: [{ record_type: "PRV_ENTITY", local_id: "EX-T-0005" }],
        price: { amount: "0.05", currency: "eip155:1/slip44:60" },
      },
      { evidence: [{ class: "A", ref: "https://example.org/tx/4" }] },
    );
    const out = linkedArt([...catalog, pepecash, mint]);
    const payment = (byId(out.documents, "PRV_EVENT", "EX-EV-2016-0001")["part"] as LinkedArtNode[])[1]!;
    expect((payment["paid_amount"] as LinkedArtNode)["currency"]).toEqual({
      id: "counterparty:PEPECASH",
      type: "Currency",
      _label: "counterparty:PEPECASH",
    });
    const minted = byId(out.documents, "PRV_EVENT", "EX-EV-2021-0001");
    expect(minted["part"]).toBeUndefined();
    expect((minted["referred_to_by"] as LinkedArtNode[]).map((s) => s["content"])).toEqual([
      "0.05 eip155:1/slip44:60",
    ]);
  });

  it("states a price as text on an event that states no acquisition", () => {
    const sale = v13Record(
      "PRV_EVENT",
      "EX-EV-1938-0005",
      "sale",
      {
        when: "1938",
        objects: [{ record_type: "PRV_ENTITY", local_id: "EX-W-0003" }],
        price: { amount: "20", currency: "GBP", amount_as_recorded: { en: "twenty pounds" } },
      },
      { evidence: [{ class: "D", ref: "https://example.org/x" }] },
    );
    const out = linkedArt([...catalog, sale]);
    const doc = byId(out.documents, "PRV_EVENT", "EX-EV-1938-0005");
    expect(doc["part"]).toBeUndefined();
    expect((doc["referred_to_by"] as LinkedArtNode[]).map((s) => s["content"])).toEqual([
      "20 GBP",
      "twenty pounds",
    ]);
    expect(out.notes.map((n) => n.note)).toContain(
      "price: no acquisition is stated, so the price is a statement, not a Payment",
    );
  });

  it.each([
    ["1500.00", 1500],
    ["0.1", 0.1],
    ["0", 0],
    ["0.000000000000000001", 1e-18],
    ["100000000000000000000000", 1e23],
    ["9007199254740993", undefined],
    ["0.123456789012345678", undefined],
    ["1e3", undefined],
    ["", undefined],
  ])("exactNumber(%s) is %s", (amount, value) => {
    expect(exactNumber(amount)).toBe(value);
  });

  it("skips signed attestations and the declaration, whatever their scheme, and fails on none", () => {
    const attestations = catalog.filter((v) => v.payload["record_type"] === "PRV_ATTESTATION");
    expect(attestations.length).toBeGreaterThan(5);
    for (const a of attestations)
      expect(skipped.find((s) => s.subjectId === a.subjectId)?.reason, a.file).toBe(
        "signed attestations are not mapped",
      );
    // The Sepolia examples are another registry, mapped on their own.
    const other = v13Examples().filter((e) => e.registry !== V13_REGISTRY);
    expect(() => linkedArt(other)).not.toThrow();
    expect(notes.length).toBeGreaterThan(0);
  });
});

describe("LIDO on V1.3 records", () => {
  const written = lido(catalog);
  const { subjects } = written;
  const xml = flat(written.xml);
  const recordOf = (localId: string): string => {
    const id = sid("PRV_ENTITY", localId);
    const start = xml.indexOf(`>${id}</lido:lidoRecID>`);
    expect(start, localId).toBeGreaterThan(0);
    return xml.slice(xml.lastIndexOf("<lido:lido>", start), xml.indexOf("</lido:lido>", start));
  };

  it("writes well-formed XML, one record per work and object", () => {
    expect(wellFormedProblem(written.xml)).toBeUndefined();
    const expected = catalog
      .filter(
        (v) =>
          v.payload["record_type"] === "PRV_ENTITY" && ["work", "object"].includes(String(v.payload["kind"])),
      )
      .map((v) => v.subjectId);
    expect(expected).toContain(sid("PRV_ENTITY", "EX-W-0002"));
    expect(expected).toContain(sid("PRV_ENTITY", "EX-W-0003"));
    expect(subjects).toEqual(expected);
    for (const id of expected) expect(xml, id).toContain(`>${id}</lido:lidoRecID>`);
  });

  it("dates an accession by the decision's when, displayed as the register wrote it", () => {
    const r = recordOf("EX-W-0002");
    expect(r).toContain(
      '<lido:eventDate><lido:displayDate xml:lang="en">5th November 1938</lido:displayDate><lido:date><lido:earliestDate>1938-11-05</lido:earliestDate><lido:latestDate>1938-11-05</lido:latestDate></lido:date></lido:eventDate>',
    );
    expect(r).not.toContain("2026-12-03");
  });

  it("displays a production date as recorded, one displayDate per language, and a grouping's months", () => {
    expect(recordOf("EX-W-0005")).toContain(
      '<lido:displayDate xml:lang="ja">昭和十三年</lido:displayDate><lido:date><lido:earliestDate>1938</lido:earliestDate><lido:latestDate>1938</lido:latestDate>',
    );
    expect(recordOf("EX-W-0001")).toContain(
      '<lido:displayDate xml:lang="en">First quarter of 1938</lido:displayDate><lido:displayDate xml:lang="fr">premier trimestre 1938</lido:displayDate><lido:date><lido:earliestDate>1938-01</lido:earliestDate><lido:latestDate>1938-03</lido:latestDate>',
    );
  });

  it("orders accessions by the date of each decision", () => {
    const later = v13Record(
      "PRV_DECISION",
      "EX-ACC-1950-0001",
      "accession",
      {
        decided_by: [{ agent: { record_type: "PRV_ENTITY", local_id: "EX-G-0001" }, role: "committee" }],
        text: { en: "Accessioned again." },
        outcome: "accessioned",
        when: "1950",
      },
      {
        about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: "EX-W-0002" } }],
        effective_at: "2026-01-01T00:00:00Z",
      },
    );
    const r = lido([...catalog, later]).xml;
    expect(r.indexOf("5th November 1938")).toBeGreaterThan(0);
    expect(r.indexOf("5th November 1938")).toBeLessThan(r.indexOf(">1950<"));
  });

  it("orders a decision dated to the second against another's effective_at on the same day", () => {
    const decision = (localId: string, top: Record<string, unknown>, when?: string) =>
      v13Record(
        "PRV_DECISION",
        localId,
        "accession",
        {
          decided_by: [{ agent: { record_type: "PRV_ENTITY", local_id: "EX-G-0001" }, role: "committee" }],
          text: { en: `Accession ${localId}.` },
          outcome: "accessioned",
          ...(when === undefined ? {} : { when }),
        },
        { about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: "EX-W-0004" } }], ...top },
      );
    const evening = decision(
      "EX-ACC-2026-0018",
      { effective_at: "2026-02-01T00:00:00Z" },
      "2026-01-01T18:00:00Z",
    );
    const morning = decision("EX-ACC-2026-0009", { effective_at: "2026-01-01T09:00:00Z" });
    const r = lido([...catalog, evening, morning]).xml;
    const at = (d: V13Version) => r.indexOf(`>${d.subjectId}</lido:eventID>`);
    expect(at(morning)).toBeGreaterThan(0);
    expect(at(morning)).toBeLessThan(at(evening));
  });

  it("names moral rights and a cultural protocol by kind, with the protocol's address and labels", () => {
    expect(recordOf("EX-W-0001")).toContain(
      "<lido:rightsType><lido:term>moral rights: asserted; scope: attribution</lido:term></lido:rightsType><lido:rightsDate><lido:earliestDate>1938</lido:earliestDate></lido:rightsDate>",
    );
    expect(recordOf("EX-W-0004")).toContain(
      "<lido:term>cultural protocol: community protocol; protocol: Local Contexts TK Labels (https://localcontextshub.org/projects/00000000-0000-0000-0000-000000000000/); labels: TK A; scope: access</lido:term>",
    );
  });

  it("joins a work and an object by a V1.3 Counterparty asset, and publishes its name", () => {
    const r = recordOf("EX-W-0099");
    expect(r).toContain(
      '<lido:objectPublishedID lido:type="http://terminology.lido-schema.org/lido00100" lido:source="Counterparty">RAREPEPE</lido:objectPublishedID>',
    );
    expect(r).toContain(">EX.2026.0099</lido:workID>");
  });

  it("joins no record whose caip19 value is a counterparty: reference to the Counterparty asset", () => {
    const v12 = v13Record(
      "PRV_ENTITY",
      "EX-OBJ-0300",
      "object",
      { label: { en: "Another card" }, identifiers: [{ scheme: "caip19", value: "counterparty:RAREPEPE" }] },
      { profile: "PRV_PROFILE_V1.2" },
    );
    const x = flat(lido([...catalog, v12]).xml);
    const start = x.indexOf(`>${sid("PRV_ENTITY", "EX-W-0099")}</lido:lidoRecID>`);
    const r = x.slice(x.lastIndexOf("<lido:lido>", start), x.indexOf("</lido:lido>", start));
    expect(r).not.toContain("counterparty:RAREPEPE");
    const la = linkedArt([...catalog, v12]);
    const card = byId(la.documents, "PRV_ENTITY", "EX-OBJ-0300");
    expect(card["digitally_shows"] ?? card["shows"]).toBeUndefined();
  });
});

describe("PREMIS on V1.3 records", () => {
  const written = premis(catalog);
  const out = { ...written, xml: flat(written.xml) };

  it("describes every version, attestations of every scheme included", () => {
    expect(wellFormedProblem(written.xml)).toBeUndefined();
    expect(out.omitted.filter((o) => o.reason.includes("shape"))).toEqual([]);
    // Each version given is an object identified by its registry, subject ID and version.
    expect(catalog.some((v) => v.payload["record_type"] === "PRV_ATTESTATION")).toBe(true);
    for (const v of catalog)
      expect(out.xml, v.file).toContain(
        `<premis:objectIdentifierType>ProvenanceRegistry version</premis:objectIdentifierType><premis:objectIdentifierValue>${V13_REGISTRY.toLowerCase()}/${v.subjectId}/${v.version}</premis:objectIdentifierValue>`,
      );
  });

  it("gives moral rights and a cultural protocol basis other, named by the kind, with their notes", () => {
    expect(out.xml).toContain(
      "<premis:rightsBasis>other</premis:rightsBasis><premis:otherRightsInformation><premis:otherRightsBasis>moral rights</premis:otherRightsBasis><premis:otherRightsApplicableDates><premis:startDate>1938</premis:startDate></premis:otherRightsApplicableDates><premis:otherRightsNote>The author's right to be named with the work. French law makes it perpetual and inalienable.</premis:otherRightsNote><premis:otherRightsNote>Status asserted; jurisdiction FR.</premis:otherRightsNote>",
    );
    expect(out.xml).toContain(
      "<premis:otherRightsBasis>cultural protocol</premis:otherRightsBasis><premis:otherRightsNote>The community asks that anyone who shows or reuses the work names it as the source.</premis:otherRightsNote><premis:otherRightsNote>Protocol: Local Contexts TK Labels (https://localcontextshub.org/projects/00000000-0000-0000-0000-000000000000/); labels TK A.</premis:otherRightsNote><premis:otherRightsNote>Status community_protocol; jurisdiction AU-NT.</premis:otherRightsNote>",
    );
  });

  it("writes a subdivision or EU jurisdiction of a copyright statement as given, in lower case", () => {
    const status = (jurisdiction: string) =>
      v13Record(
        "PRV_RIGHTS",
        `EX-W-0001/display-${jurisdiction}`,
        "copyright_status",
        {
          scope: "display",
          status: "in_copyright",
          jurisdiction,
        },
        { about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: "EX-W-0001" } }] },
      );
    const xml = flat(premis([...catalog, status("BR-SP"), status("EU")]).xml);
    expect(xml).toContain("<premis:copyrightJurisdiction>br-sp</premis:copyrightJurisdiction>");
    expect(xml).toContain("<premis:copyrightJurisdiction>eu</premis:copyrightJurisdiction>");
  });
});

describe("IIIF on V1.3 records", () => {
  const build = iiif(catalog);
  const manifestOf = (localId: string) => {
    const m = build.manifests.find((f) => f.localId === localId);
    if (!m) throw new Error(`no Manifest for ${localId}`);
    return m.json;
  };
  const md = (localId: string, label: string) =>
    manifestOf(localId)
      .metadata.filter((e) => e.label["en"]?.[0] === label)
      .map((e) => e.value);

  it("lists a date as recorded beside the EDTF date", () => {
    expect(md("EX-W-0001", "Date")).toEqual([{ none: ["1938-33"] }]);
    expect(md("EX-W-0001", "Date as recorded")).toEqual([
      { en: ["First quarter of 1938"], fr: ["premier trimestre 1938"] },
    ]);
  });

  it("sets rights from the licence beside a moral right, and lists the moral right", () => {
    expect(manifestOf("EX-W-0001").rights).toBe("http://creativecommons.org/licenses/by-nc/4.0/");
    expect(md("EX-W-0001", "Rights statement").map((v) => v["en"]![0])).toContainEqual(
      expect.stringMatching(
        /^kind moral_rights; scope attribution; status asserted; valid 1938\/\.\.; jurisdiction FR;/,
      ),
    );
  });

  it("lists a cultural protocol with its address and labels, and sets no rights from it", () => {
    expect(manifestOf("EX-W-0004").rights).toBeUndefined();
    expect(md("EX-W-0004", "Rights statement")[0]!["en"]![0]).toMatch(
      /^kind cultural_protocol; scope access; status community_protocol; protocol Local Contexts TK Labels, https:\/\/localcontextshub\.org\/projects\/0{8}-0{4}-0{4}-0{4}-0{12}\/; labels TK A; jurisdiction AU-NT;/,
    );
  });

  // Without the V1.3 rule, each of these would stop the licence from setting `rights`: a second
  // statement on image reproduction, or a statement whose body the build cannot read.
  const moral = catalog.find((v) => v.payload["kind"] === "moral_rights")!;
  const withBody = (changes: Record<string, unknown>, top: Record<string, unknown> = {}): V13Version => ({
    ...moral,
    payload: { ...moral.payload, ...top, body: { ...(moral.payload["body"] as object), ...changes } },
  });
  const sealed: V13Version = (() => {
    const stub = v13Record(
      "PRV_RIGHTS",
      "EX-W-0001/access",
      "cultural_protocol",
      {},
      {
        about: moral.payload["about"],
        visibility: "sealed",
        sealed: {
          digest: `keccak256:0x${"ab".repeat(32)}`,
          schema: "PRV_RIGHTS_V1.3",
          reason: "community_request",
        },
      },
    );
    delete stub.payload["body"];
    return stub;
  })();
  it.each([
    ["a moral right on image reproduction", [withBody({ scope: "image_reproduction" })]],
    ["a sealed cultural protocol", [moral, sealed]],
    [
      "a restricted cultural protocol on image reproduction",
      [
        withBody(
          {
            scope: "image_reproduction",
            status: "restricted",
            protocol: { name: "A protocol", uri: "https://example.org/p" },
          },
          { kind: "cultural_protocol" },
        ),
      ],
    ],
  ])("lets the licence set rights beside %s", (_name, statements) => {
    const out = iiif([...catalog.filter((v) => v !== moral), ...(statements as V13Version[])]);
    expect(out.manifests.find((f) => f.localId === "EX-W-0001")!.json.rights).toBe(
      "http://creativecommons.org/licenses/by-nc/4.0/",
    );
  });

  it("still stops rights at a takedown beside a cultural protocol on the same work", () => {
    const protocol = v13Record(
      "PRV_RIGHTS",
      "EX-W-0001/access",
      "cultural_protocol",
      {
        scope: "access",
        status: "community_protocol",
        protocol: { name: "A protocol", uri: "https://example.org/p" },
      },
      { about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: "EX-W-0001" } }] },
    );
    const withProtocol = [...catalog, protocol];
    expect(iiif(withProtocol).manifests.find((f) => f.localId === "EX-W-0001")!.json.rights).toBe(
      "http://creativecommons.org/licenses/by-nc/4.0/",
    );
    const takedown = v13Record(
      "PRV_RIGHTS",
      "EX-W-0001/takedown",
      "takedown",
      { scope: "display", status: "restricted" },
      {
        about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: "EX-W-0001" } }],
      },
    );
    expect(
      iiif([...withProtocol, takedown]).manifests.find((f) => f.localId === "EX-W-0001")!.json.rights,
    ).toBeUndefined();
  });

  it("stops rights at a cultural protocol under a profile it does not read, beside a V1.2 licence", () => {
    const licence = catalog.find((v) => v.file === "rights.example-licence.v2.v1-3.json")!;
    const v12 = { ...licence, payload: { ...licence.payload, profile: "PRV_PROFILE_V1.2" } };
    const rest = catalog.filter((v) => v !== licence);
    const rightsOf = (records: V13Version[]) =>
      iiif(records).manifests.find((f) => f.localId === "EX-W-0001")!.json.rights;
    expect(rightsOf([...rest, v12])).toBe("http://creativecommons.org/licenses/by-nc/4.0/");
    const v20 = v13Record(
      "PRV_RIGHTS",
      "EX-W-0001/access",
      "cultural_protocol",
      {
        scope: "access",
        status: "community_protocol",
        protocol: { name: "A protocol", uri: "https://example.org/p" },
      },
      {
        profile: "PRV_PROFILE_V2.0",
        about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: "EX-W-0001" } }],
      },
    );
    expect(rightsOf([...rest, v12, v20])).toBeUndefined();
  });
});

// The vocabulary terms V1.2 added stay in V1.3; every export reads them in a V1.3 record as in V1.2.
describe("V1.2 vocabulary terms in V1.3 records", () => {
  const PAINTING = "http://vocab.getty.edu/aat/300033618";
  const OIL = "http://vocab.getty.edu/aat/300015050";
  const IMPASTO = "http://vocab.getty.edu/aat/300053373";
  const PAINTER = "http://vocab.getty.edu/aat/300025136";
  const vocab = {
    classified_as: [PAINTING],
    materials: [OIL],
    techniques: [IMPASTO],
    created_by: [
      {
        agent: { ns: "example.org", record_type: "PRV_ENTITY", local_id: "EX-A-0001" },
        role: "artist",
        role_classified_as: [PAINTER],
      },
    ],
  };
  const work = v13Record("PRV_ENTITY", "EX-W-0200", "work", {
    label: { en: "A painting" },
    media: [{ role: "component", content: IMAGE }],
    ...vocab,
  });
  const object = v13Record("PRV_ENTITY", "EX-OBJ-0200", "object", { label: { en: "A canvas" }, ...vocab });
  const records = [...catalog, work, object];

  it("Linked Art classifies the thing, makes the object of its materials, and classifies the role", () => {
    const { documents } = linkedArt(records);
    const visual = byId(documents, "PRV_ENTITY", "EX-W-0200");
    expect(visual["classified_as"]).toContainEqual({ id: PAINTING, type: "Type" });
    const creation = visual["created_by"] as LinkedArtNode;
    expect(creation["technique"]).toEqual([{ id: IMPASTO, type: "Type" }]);
    expect(JSON.stringify(creation["part"])).toContain(PAINTER);
    const thing = byId(documents, "PRV_ENTITY", "EX-OBJ-0200");
    expect(thing["type"]).toBe("HumanMadeObject");
    expect(thing["made_of"]).toEqual([{ id: OIL, type: "Material" }]);
  });

  it("LIDO writes the work type, the materials and techniques, and the role's term", () => {
    const r = flat(lido(records).xml);
    const start = r.indexOf(`>${sid("PRV_ENTITY", "EX-W-0200")}</lido:lidoRecID>`);
    const record = r.slice(r.lastIndexOf("<lido:lido>", start), r.indexOf("</lido:lido>", start));
    expect(record).toContain(
      `<lido:objectWorkType><lido:conceptID lido:type="http://terminology.lido-schema.org/lido00099">${PAINTING}</lido:conceptID></lido:objectWorkType>`,
    );
    expect(record).toContain(
      `<lido:termMaterialsTech lido:type="material"><lido:conceptID lido:type="http://terminology.lido-schema.org/lido00099">${OIL}</lido:conceptID>`,
    );
    expect(record).toContain(
      `<lido:termMaterialsTech lido:type="technique"><lido:conceptID lido:type="http://terminology.lido-schema.org/lido00099">${IMPASTO}</lido:conceptID>`,
    );
    expect(record).toContain(
      `<lido:roleActor><lido:conceptID lido:type="http://terminology.lido-schema.org/lido00099">${PAINTER}</lido:conceptID></lido:roleActor>`,
    );
  });

  it("IIIF lists the classification, material and technique", () => {
    const manifest = iiif(records).manifests.find((f) => f.localId === "EX-W-0200")!.json;
    const md = (label: string) => manifest.metadata.find((e) => e.label["en"]?.[0] === label)?.value;
    expect(md("Classification")).toEqual({ none: [PAINTING] });
    expect(md("Material")).toEqual({ none: [OIL] });
    expect(md("Technique")).toEqual({ none: [IMPASTO] });
  });
});

describe("the official schemas on every V1.3 document the tests wrote", () => {
  let checks: StandardsChecks;
  beforeAll(async () => {
    checks = await loadStandardsChecks();
  }, 60_000);

  it("has documents of each standard to check", () => {
    expect(linkedArtDocs.size).toBeGreaterThan(0);
    expect(iiifDocs.size).toBeGreaterThan(0);
    expect(lidoDocs.size).toBeGreaterThan(0);
    expect(premisDocs.size).toBeGreaterThan(0);
  });

  afterAll(async () => {
    const failures: string[] = [];
    for (const doc of linkedArtDocs.values()) {
      const problems = [...checks.checkLinkedArt(doc), ...(await checks.expandLinkedArt(doc))];
      if (problems.length)
        failures.push(`Linked Art ${String(doc["id"])}: ${problems.slice(0, 3).join("; ")}`);
    }
    for (const doc of iiifDocs.values()) {
      const problems = checks.checkIiif(doc);
      if (problems.length)
        failures.push(`IIIF ${String((doc as { id: string }).id)}: ${problems.slice(0, 3).join("; ")}`);
    }
    for (const xml of lidoDocs) {
      const problems = await checks.checkLido(xml);
      if (problems.length) failures.push(`LIDO: ${problems.slice(0, 3).join("; ")}`);
    }
    for (const xml of premisDocs) {
      const problems = await checks.checkPremis(xml);
      if (problems.length) failures.push(`PREMIS: ${problems.slice(0, 3).join("; ")}`);
    }
    expect(failures).toEqual([]);
  }, 180_000);
});
