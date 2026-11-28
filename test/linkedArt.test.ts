// SPDX-License-Identifier: Apache-2.0
// The Linked Art export: EDTF bounds, a golden export of real Museum records, the Linked Art terms it
// emits, and the versions it skips.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keccak256, type Address, type Hex } from "viem";
import { parseProfileJson } from "../src/jcs.js";
import {
  edtfToTimeSpan,
  exportLinkedArt,
  profileSubjectId,
  type LinkedArtNode,
  type ProfilePayload,
  type ProfileVersion,
} from "../src/linkedArt/index.js";

const DIR = join(import.meta.dirname, "fixtures", "linked-art");
const BASE = "https://example.org/linked-art/";
const GATEWAY = (cid: string): string => `https://media.6529.io/ipfs/${cid}`;

interface IndexRow {
  local_id: string;
  file: string;
  subjectId: Hex;
  version: number;
  cid: string;
  publisher: Address;
  publishedAt: number;
  digest: Hex;
}
const index = JSON.parse(readFileSync(join(DIR, "museum", "index.json"), "utf8")) as {
  registry: string;
  records: IndexRow[];
};
const bytesOf = (row: IndexRow): Uint8Array => readFileSync(join(DIR, "museum", row.file));
const museum: ProfileVersion[] = index.records.map((row) => ({
  registry: index.registry,
  subjectId: row.subjectId,
  version: row.version,
  cid: row.cid,
  publisher: row.publisher,
  publishedAt: row.publishedAt,
  payload: parseProfileJson(new TextDecoder().decode(bytesOf(row))) as unknown as ProfilePayload,
}));
const run = (versions: ProfileVersion[]) => exportLinkedArt(versions, { baseUri: BASE, contentUrl: GATEWAY });
const byLabel = (docs: LinkedArtNode[], type: string, label: string): LinkedArtNode => {
  const d = docs.find((x) => x["type"] === type && x["_label"] === label);
  if (!d) throw new Error(`no ${type} ${label}`);
  return d;
};

describe("edtfToTimeSpan", () => {
  it.each([
    ["1952", "1952-01-01T00:00:00Z", "1952-12-31T23:59:59Z"],
    ["2026-08", "2026-08-01T00:00:00Z", "2026-08-31T23:59:59Z"],
    ["2024-02", "2024-02-01T00:00:00Z", "2024-02-29T23:59:59Z"],
    ["2026-08-02", "2026-08-02T00:00:00Z", "2026-08-02T23:59:59Z"],
    ["2026-08-02T10:15:02Z", "2026-08-02T10:15:02Z", "2026-08-02T10:15:02Z"],
    ["19XX", "1900-01-01T00:00:00Z", "1999-12-31T23:59:59Z"],
    ["2026-XX", "2026-01-01T00:00:00Z", "2026-12-31T23:59:59Z"],
    ["1938-11~", "1938-11-01T00:00:00Z", "1938-11-30T23:59:59Z"],
    ["1890/1899", "1890-01-01T00:00:00Z", "1899-12-31T23:59:59Z"],
    ["-0500/-0450", "-0500-01-01T00:00:00Z", "-0450-12-31T23:59:59Z"],
    ["2026-04-3X", "2026-04-30T00:00:00Z", "2026-04-30T23:59:59Z"],
    ["2024-02-2X", "2024-02-20T00:00:00Z", "2024-02-29T23:59:59Z"],
    ["2026-XX-31", "2026-01-31T00:00:00Z", "2026-12-31T23:59:59Z"],
    ["2021-21", "2021-01-01T00:00:00Z", "2021-12-31T23:59:59Z"],
    ["2021-23~", "2021-01-01T00:00:00Z", "2021-12-31T23:59:59Z"],
    ["2023-24", "2023-01-01T00:00:00Z", "2024-02-29T23:59:59Z"],
  ])("%s spans %s to %s and keeps its text", (edtf, begin, end) => {
    expect(edtfToTimeSpan(edtf)).toEqual({
      type: "TimeSpan",
      identified_by: [{ type: "Name", content: edtf }],
      begin_of_the_begin: begin,
      end_of_the_end: end,
    });
  });

  it("leaves an open end without a bound", () => {
    expect(edtfToTimeSpan("../1999")).toEqual({
      type: "TimeSpan",
      identified_by: [{ type: "Name", content: "../1999" }],
      end_of_the_end: "1999-12-31T23:59:59Z",
    });
    expect(edtfToTimeSpan("1950/..")?.begin_of_the_begin).toBe("1950-01-01T00:00:00Z");
    expect(edtfToTimeSpan("1950/..")?.end_of_the_end).toBeUndefined();
  });

  it.each([
    "2026-13",
    "2026-02-30",
    "2026-02-3X",
    "2026-04-31",
    "1999/1990",
    "nineteen fifty",
    "1952-01-01/1952/1953",
    "2026-1",
  ])("refuses %s", (edtf) => {
    expect(edtfToTimeSpan(edtf)).toBeUndefined();
  });
});

describe("exportLinkedArt on Museum records", () => {
  it("reads fixtures that are the bytes the registry committed to", () => {
    for (const row of index.records) expect(keccak256(bytesOf(row)), row.local_id).toBe(row.digest);
  });

  it("matches the reviewed export", () => {
    const result = run(museum);
    const file = join(DIR, "expected.json");
    if (process.env["WRITE_LINKED_ART"] === "1") writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
    expect(result).toEqual(JSON.parse(readFileSync(file, "utf8")));
  });

  it("gives the same documents whatever order the versions come in", () => {
    expect(run([...museum].reverse())).toEqual(run(museum));
  });

  const { documents, skipped } = run(museum);

  it("makes the work a VisualItem and the token-holding object a DigitalObject that shows it", () => {
    const work = byLabel(documents, "VisualItem", "CENTURY #31");
    const object = byLabel(documents, "DigitalObject", "CENTURY #31");
    expect(object["digitally_shows"]).toEqual([
      { id: work["id"], type: "VisualItem", _label: "CENTURY #31" },
    ]);
    expect(work["created_by"]).toMatchObject({
      type: "Creation",
      carried_out_by: [{ type: "Person", _label: "Casey Reas" }],
    });
    const identifiers = (object["identified_by"] as LinkedArtNode[]).filter(
      (n) => n["type"] === "Identifier",
    );
    expect(identifiers.map((i) => i["content"])).toContain("6529NM.2026.001.01");
  });

  it("puts set membership on the member, with a sort value for the set", () => {
    const lot = byLabel(documents, "Set", "6529NM.2026.001");
    const object = byLabel(documents, "DigitalObject", "CENTURY #31");
    expect(object["member_of"]).toContainEqual({ id: lot["id"], type: "Set", _label: "6529NM.2026.001" });
    expect(object["identified_by"]).toContainEqual({
      type: "Identifier",
      classified_as: [{ id: "http://vocab.getty.edu/aat/300456575", type: "Type", _label: "Sort Value" }],
      content: "000001",
      assigned_by: [
        {
          type: "AttributeAssignment",
          influenced_by: [{ id: lot["id"], type: "Set", _label: "6529NM.2026.001" }],
        },
      ],
    });
  });

  it("makes the accession a Provenance Activity whose Acquisition transfers title to the Museum", () => {
    const accession = documents.find((d) => String(d["id"]).includes("/provenance/"))!;
    expect(accession["classified_as"]).toContainEqual({
      id: "http://vocab.getty.edu/aat/300055863",
      type: "Type",
      _label: "Provenance Activity",
    });
    const [part] = accession["part"] as LinkedArtNode[];
    expect(part).toMatchObject({
      type: "Acquisition",
      transferred_title_to: [{ type: "Group", _label: "6529 Network Museum" }],
    });
    expect(part!["transferred_title_of"]).toContainEqual(
      expect.objectContaining({ _label: "CENTURY #31", type: "DigitalObject" }),
    );
  });

  it("puts the licence on the thing it is about as a Right classified by its URI", () => {
    const object = byLabel(documents, "DigitalObject", "CENTURY #31");
    const [right] = object["subject_to"] as LinkedArtNode[];
    expect(right!["classified_as"]).toContainEqual({
      id: "https://creativecommons.org/licenses/by-nc/4.0/",
      type: "Type",
      _label: "CC BY-NC 4.0",
    });
  });

  it("cites every record it carries, with its registry, version, publisher and file", () => {
    const object = byLabel(documents, "DigitalObject", "CENTURY #31");
    const cited = (object["subject_of"] as LinkedArtNode[]).map((s) => s["_label"]);
    // Its own record first, then the records that add to it, in subject ID order.
    expect(cited[0]).toBe("PRV_ENTITY 6529networkmuseum/6529NM.2026.001.01, version 1");
    expect(cited.slice(1).sort()).toEqual([
      "PRV_OBSERVATION 6529networkmuseum/6529NM.2026.001.COND.01, version 1",
      "PRV_RIGHTS 6529networkmuseum/6529NM.2026.001.RIGHTS.01, version 1",
    ]);
    const own = (object["subject_of"] as LinkedArtNode[])[0]!;
    const row = index.records.find((r) => r.local_id === "6529NM.2026.001.01")!;
    expect(own["identified_by"]).toContainEqual(
      expect.objectContaining({ content: `${index.registry}/${row.subjectId}/1` }),
    );
    expect(own["digitally_carried_by"]).toEqual([
      {
        type: "DigitalObject",
        format: "application/json",
        access_point: [{ id: GATEWAY(row.cid), type: "DigitalObject" }],
      },
    ]);
  });

  it("skips the registry declaration and an observation of a page outside the registry", () => {
    expect(skipped.map((s) => s.reason).sort()).toEqual([
      "a registry declaration describes the registry, not a collection",
      "the thing it observed is not in the export",
    ]);
  });
});

// Every property and class the export can emit, each checked against the Linked Art context
// (https://linked.art/ns/v1/linked-art.json) on 28 November 2026. `member_of`, `part` and `part_of`
// are defined in the scoped contexts of the classes that carry them.
const TERMS = new Set([
  "@context",
  "made_of",
  "technique",
  "id",
  "type",
  "_label",
  "about",
  "access_point",
  "assigned_by",
  "begin_of_the_begin",
  "carried_out_by",
  "classified_as",
  "content",
  "created_by",
  "current_custodian",
  "digitally_carried_by",
  "digitally_shown_by",
  "digitally_shows",
  "end_of_the_end",
  "equivalent",
  "format",
  "identified_by",
  "influenced_by",
  "language",
  "member_of",
  "notation",
  "part",
  "part_of",
  "possessed_by",
  "produced_by",
  "referred_to_by",
  "representation",
  "shows",
  "subject_of",
  "subject_to",
  "timespan",
  "took_place_at",
  "transferred_title_from",
  "transferred_title_of",
  "transferred_title_to",
  "used_for",
  "used_specific_object",
]);
const CLASSES = new Set([
  "Acquisition",
  "Material",
  "Activity",
  "AttributeAssignment",
  "Creation",
  "DigitalObject",
  "Group",
  "HumanMadeObject",
  "Identifier",
  "Language",
  "LinguisticObject",
  "Name",
  "Person",
  "Place",
  "Production",
  "PropositionalObject",
  "Right",
  "Set",
  "TimeSpan",
  "Type",
  "VisualItem",
]);

function walk(node: unknown, visit: (n: LinkedArtNode) => void): void {
  if (Array.isArray(node)) for (const x of node) walk(x, visit);
  else if (typeof node === "object" && node !== null) {
    visit(node as LinkedArtNode);
    for (const v of Object.values(node)) walk(v, visit);
  }
}

describe("the documents' terms", () => {
  it("uses only Linked Art properties and classes, and every internal link resolves", () => {
    const { documents } = run([...museum, ...invented()]);
    const ids = new Set(documents.map((d) => d["id"]));
    for (const doc of documents) {
      expect(doc["@context"]).toBe("https://linked.art/ns/v1/linked-art.json");
      expect(String(doc["id"]).startsWith(BASE)).toBe(true);
      walk(doc, (n) => {
        for (const k of Object.keys(n)) expect(TERMS, `${String(doc["id"])}: ${k}`).toContain(k);
        if (typeof n["type"] === "string") expect(CLASSES, String(n["type"])).toContain(n["type"]);
        if (n !== doc && typeof n["id"] === "string" && n["id"].startsWith(BASE))
          expect(ids).toContain(n["id"]);
      });
    }
  });
});

// --- Invented records for the families the Museum's release does not use ----------------------

const REG = "eip155:11155111:0x1111111111111111111111111111111111111111";
function version(payload: Record<string, unknown>, extra: Partial<ProfileVersion> = {}): ProfileVersion {
  const p = {
    profile: "PRV_PROFILE_V1.1",
    effective_at: "2026-11-23T00:00:00Z",
    revision: { reason: "initial" },
    status: "active",
    assertion: { mode: "asserted" },
    lang: "en",
    visibility: "public",
    ...payload,
  } as unknown as ProfilePayload;
  return {
    registry: REG,
    subjectId: profileSubjectId(p.subject.ns, p.record_type, p.subject.local_id),
    version: 1,
    payload: p,
    ...extra,
  };
}
const ent = (local_id: string, kind: string, body: Record<string, unknown>) =>
  version({ record_type: "PRV_ENTITY", kind, subject: { ns: "example.org", local_id }, body });
const ref = (local_id: string, record_type = "PRV_ENTITY") => ({ record_type, local_id });

function invented(): ProfileVersion[] {
  // The profile's own invented sale, as its example file gives it.
  const sale = JSON.parse(
    readFileSync(
      join(import.meta.dirname, "..", "profile", "examples", "valid", "event.example-sale.v1-1.json"),
      "utf8",
    ),
  ) as { envelope: { subjectId: Hex }; payload: ProfilePayload };
  return [
    ent("EX-W-0001", "object", { label: { en: "Untitled", fr: "Sans titre" }, date: "1937" }),
    ent("EX-A-0001", "agent", { label: { en: "A seller" } }),
    ent("EX-A-0002", "agent", { label: { en: "A buyer" } }),
    ent("EX-P-0001", "place", { label: { en: "A gallery" } }),
    ent("EX-I-0001", "group", { label: { en: "An institution" } }),
    { registry: REG, subjectId: sale.envelope.subjectId, version: 1, payload: sale.payload },
    version({
      record_type: "PRV_EVENT",
      kind: "exhibition_showing",
      subject: { ns: "example.org", local_id: "EX-EV-0002" },
      body: {
        when: "2026-03/2026-05",
        objects: [ref("EX-W-0001")],
        where: ref("EX-P-0001"),
        participants: [{ agent: ref("EX-I-0001"), role: "organizer" }],
        summary: { en: "Shown in a gallery." },
      },
    }),
    version({
      record_type: "PRV_EVENT",
      kind: "transfer",
      subject: { ns: "example.org", local_id: "EX-EV-0003" },
      body: {
        when: "1950",
        objects: [ref("EX-W-0001")],
        participants: [
          { agent: ref("EX-A-0001"), role: "seller" },
          { agent: ref("EX-A-0002"), role: "buyer" },
        ],
      },
    }),
  ];
}

describe("exportLinkedArt on invented events", () => {
  const { documents } = run(invented());

  it("makes an exhibition showing an Exhibiting activity at its place", () => {
    const show = documents.find(
      (d) => (d["referred_to_by"] as LinkedArtNode[] | undefined)?.[0]?.["content"] === "Shown in a gallery.",
    )!;
    expect(show["classified_as"]).toContainEqual({
      id: "http://vocab.getty.edu/aat/300054766",
      type: "Type",
      _label: "Exhibiting",
    });
    expect(show["took_place_at"]).toEqual([expect.objectContaining({ type: "Place", _label: "A gallery" })]);
    expect(show["timespan"]).toMatchObject({
      begin_of_the_begin: "2026-03-01T00:00:00Z",
      end_of_the_end: "2026-05-31T23:59:59Z",
    });
    expect(show["carried_out_by"]).toEqual([
      expect.objectContaining({ type: "Group", _label: "An institution" }),
    ]);
  });

  it("makes a transfer an Acquisition from the seller to the buyer", () => {
    const transfer = documents.find((d) => d["_label"] === "transfer EX-EV-0003")!;
    expect(transfer["part"]).toEqual([
      expect.objectContaining({
        type: "Acquisition",
        transferred_title_of: [expect.objectContaining({ type: "HumanMadeObject", _label: "Untitled" })],
        transferred_title_from: [expect.objectContaining({ _label: "A seller" })],
        transferred_title_to: [expect.objectContaining({ _label: "A buyer" })],
      }),
    ]);
  });

  it("keeps the sale's approximate date and its summary in both languages", () => {
    const sale = documents.find((d) => d["_label"] === "sale EX-EV-1938-0001")!;
    expect(sale["timespan"]).toMatchObject({
      identified_by: [{ type: "Name", content: "1938-11~" }],
      begin_of_the_begin: "1938-11-01T00:00:00Z",
      end_of_the_end: "1938-11-30T23:59:59Z",
    });
    const langs = (sale["referred_to_by"] as LinkedArtNode[]).map(
      (s) => (s["language"] as LinkedArtNode[])[0]!["notation"],
    );
    expect(langs).toEqual(["en", "de"]);
  });

  it("gives a physical object a Production with its date, and a name per language", () => {
    const object = byLabel(documents, "HumanMadeObject", "Untitled");
    expect(object["produced_by"]).toMatchObject({
      type: "Production",
      timespan: { begin_of_the_begin: "1937-01-01T00:00:00Z" },
    });
    expect((object["identified_by"] as LinkedArtNode[]).map((n) => n["content"])).toEqual([
      "Untitled",
      "Sans titre",
    ]);
  });
});

describe("which versions it skips", () => {
  const base = ent("EX-W-0009", "object", { label: { en: "A thing" } });
  const reasons = (vs: ProfileVersion[]) => run(vs).skipped.map((s) => s.reason);
  const withPayload = (patch: Record<string, unknown>): ProfileVersion => ({
    ...base,
    payload: { ...base.payload, ...patch } as ProfilePayload,
  });

  it("keeps only the latest version of a subject", () => {
    const result = run([base, { ...base, version: 2 }]);
    expect(result.skipped).toEqual([expect.objectContaining({ version: 1 })]);
    expect(result.documents).toHaveLength(1);
  });

  it.each([
    [
      { profile: "PRV_PROFILE_V1.0" },
      "profile PRV_PROFILE_V1.0 is not mapped; only PRV_PROFILE_V1.1 and PRV_PROFILE_V1.2 are",
    ],
    [{ visibility: "sealed", body: undefined }, "a sealed record has no public body to map"],
    [{ status: "withdrawn" }, "status withdrawn: the institution no longer states it as current"],
    [
      { assertion: { mode: "disputed" } },
      "assertion mode disputed: the institution records the claim and disputes it",
    ],
  ])("skips %j", (patch, reason) => {
    expect(reasons([withPayload(patch)])).toEqual([reason]);
  });

  it("skips a version whose payload names another subject", () => {
    const [reason] = reasons([{ ...base, subjectId: keccak256("0x01") }]);
    expect(reason).toMatch(/^the payload's subject derives 0x[0-9a-f]{64}, not the version's subject ID$/);
  });

  it("notes a reference to a subject outside the export", () => {
    const set = ent("EX-S-0001", "set", { label: { en: "A set" }, members: [ref("EX-W-0404")] });
    expect(run([set]).notes).toEqual([
      {
        subjectId: set.subjectId,
        version: 1,
        note: "members: PRV_ENTITY EX-W-0404 is not a record in the export",
      },
    ]);
  });
});

describe("options", () => {
  it("uses the given term base and content URLs", () => {
    const media = ent("EX-M-0001", "digital_object", {
      label: { en: "A file" },
      media: [
        {
          role: "manifestation",
          content: {
            cid: "bafkreiexample",
            sha256: `0x${"00".repeat(32)}`,
            bytes: 1,
            media_type: "image/png",
            canonicalization: "RAW_BYTES",
          },
        },
      ],
    });
    const [doc] = exportLinkedArt([media], {
      baseUri: "urn:test:",
      termBase: "https://terms.example/",
    }).documents;
    expect(doc!["id"]).toBe(`urn:test:digital/${media.subjectId}`);
    expect(doc!["access_point"]).toEqual([{ id: "ipfs://bafkreiexample", type: "DigitalObject" }]);
    expect(doc!["format"]).toBe("image/png");
    expect((doc!["classified_as"] as LinkedArtNode[])[0]!["id"]).toBe(
      "https://terms.example/families/PRV_ENTITY.md#kind-digital_object",
    );
  });
});

describe("exportLinkedArt on profile V1.2 vocabulary terms", () => {
  const v12 = (local_id: string, kind: string, body: Record<string, unknown>): ProfileVersion => {
    const v = ent(local_id, kind, body);
    return { ...v, payload: { ...v.payload, profile: "PRV_PROFILE_V1.2" } };
  };
  const artist = v12("EX-A-0010", "agent", { label: { en: "An artist" } });
  const work = v12("EX-W-0010", "object", {
    label: { en: "A classified object" },
    classified_as: ["http://vocab.getty.edu/aat/300133025", "http://vocab.getty.edu/aat/300266042"],
    materials: ["http://vocab.getty.edu/aat/300028566"],
    techniques: ["http://vocab.getty.edu/aat/300054641"],
    created_by: [
      {
        agent: ref("EX-A-0010"),
        role: "artist",
        role_classified_as: ["http://vocab.getty.edu/aat/300025103"],
      },
    ],
  });
  const result = run([artist, work]);
  const doc = result.documents.find((d) => d["_label"] === "A classified object")!;

  it("maps a V1.2 record", () => {
    expect(result.skipped).toEqual([]);
    expect(doc).toBeDefined();
  });

  it("adds the record's classification to the kind's type", () => {
    const ids = (doc["classified_as"] as { id: string }[]).map((t) => t.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "http://vocab.getty.edu/aat/300133025",
        "http://vocab.getty.edu/aat/300266042",
      ]),
    );
  });

  it("makes the object of its materials and its production use its techniques", () => {
    expect(doc["made_of"]).toEqual([{ id: "http://vocab.getty.edu/aat/300028566", type: "Material" }]);
    const production = doc["produced_by"] as Record<string, unknown>;
    expect(production["technique"]).toEqual([{ id: "http://vocab.getty.edu/aat/300054641", type: "Type" }]);
  });

  it("gives a classified role its own part, classified by the role and its terms", () => {
    const parts = (doc["produced_by"] as { part: Record<string, unknown>[] }).part;
    expect(parts).toHaveLength(1);
    const ids = (parts[0]!["classified_as"] as { id: string }[]).map((t) => t.id);
    expect(ids).toContain("http://vocab.getty.edu/aat/300025103");
  });
});
