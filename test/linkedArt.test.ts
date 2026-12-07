// SPDX-License-Identifier: Apache-2.0
// The Linked Art export: EDTF bounds, a golden export of real Museum records, the Linked Art terms it
// emits, and the versions it skips.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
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
import { loadStandardsChecks, type StandardsChecks } from "../scripts/standards-schemas.mjs";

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
  digest: row.digest,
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
    // An X stands for any digit, and only real dates count.
    ["199X-02-29", "1992-02-29T00:00:00Z", "1996-02-29T23:59:59Z"],
    ["XXXX-02-29", "0000-02-29T00:00:00Z", "9996-02-29T23:59:59Z"],
    ["1X00-02-29", "1200-02-29T00:00:00Z", "1600-02-29T23:59:59Z"],
    ["199X-0X-31", "1990-01-31T00:00:00Z", "1999-08-31T23:59:59Z"],
    ["2026-X3", "2026-03-01T00:00:00Z", "2026-03-31T23:59:59Z"],
    ["2026-1X-3X", "2026-10-30T00:00:00Z", "2026-12-31T23:59:59Z"],
    ["2026-04-X5", "2026-04-05T00:00:00Z", "2026-04-25T23:59:59Z"],
    ["-199X", "-1999-01-01T00:00:00Z", "-1990-12-31T23:59:59Z"],
    ["-019X-02-29", "-0196-02-29T00:00:00Z", "-0192-02-29T23:59:59Z"],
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
    "1900-02-29",
    "190X-02-30",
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

  it("orders the documents by code units, whatever the runtime's locale collates", () => {
    const ids = run(museum).documents.map((d) => String(d["id"]));
    // A string array's default sort compares UTF-16 code units.
    expect(ids).toEqual([...ids].sort());
    // A locale that collated in reverse would not change the order.
    const original = String.prototype.localeCompare;
    const reversed = vi.spyOn(String.prototype, "localeCompare").mockImplementation(function (
      this: string,
      that: string,
    ) {
      return -original.call(this, that);
    });
    try {
      expect(run(museum).documents.map((d) => String(d["id"]))).toEqual(ids);
    } finally {
      reversed.mockRestore();
    }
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

  it("keeps the accession decision an Activity that concerns the objects, with no Acquisition", () => {
    const accession = documents.find(
      (d) =>
        d["type"] === "Activity" &&
        (d["classified_as"] as LinkedArtNode[]).some((t) => String(t["id"]).endsWith("#kind-accession")),
    )!;
    expect(accession["classified_as"]).not.toContainEqual(
      expect.objectContaining({ id: "http://vocab.getty.edu/aat/300055863" }),
    );
    expect(accession["classified_as"]).toContainEqual(
      expect.objectContaining({ _label: "accessioned", type: "Type" }),
    );
    expect(accession["part"]).toBeUndefined();
    expect(accession["carried_out_by"]).toContainEqual(expect.objectContaining({ type: "Group" }));
    // A DigitalObject is not an object the API's `used_specific_object` takes; P15 holds it.
    expect(accession["influenced_by"]).toContainEqual(
      expect.objectContaining({ _label: "CENTURY #31", type: "DigitalObject" }),
    );
  });

  it("gives a DigitalObject's licence as a statement with its URI and the use it covers", () => {
    const object = byLabel(documents, "DigitalObject", "CENTURY #31");
    expect(object["subject_to"]).toBeUndefined();
    const statements = (object["referred_to_by"] as LinkedArtNode[]).map((s) => String(s["content"]));
    expect(statements).toContainEqual(
      expect.stringMatching(
        /^CC BY-NC 4\.0 \(https:\/\/creativecommons\.org\/licenses\/by-nc\/4\.0\/\); scope /,
      ),
    );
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
      expect.objectContaining({
        content: `${index.registry}/${row.subjectId}/1`,
        assigned_by: [
          expect.objectContaining({
            type: "AttributeAssignment",
            timespan: expect.objectContaining({
              begin_of_the_begin: new Date(row.publishedAt * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
            }),
          }),
        ],
      }),
    );
    expect(own["created_by"]).toBeUndefined();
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
  "digitally_carries",
  "digitally_shown_by",
  "digitally_shows",
  "end_of_the_end",
  "equivalent",
  "format",
  "identified_by",
  "influenced_by",
  "language",
  "member_of",
  "part",
  "participant",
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
  let checks: StandardsChecks;
  beforeAll(async () => {
    checks = await loadStandardsChecks();
  }, 60_000);

  it("passes the Linked Art class schemas and expands, invented records included", async () => {
    const { documents } = run([...museum.map((v) => ({ ...v, registry: REG })), ...invented(), ...edges()]);
    for (const doc of documents) {
      expect(checks.checkLinkedArt(doc), String(doc["id"])).toEqual([]);
      expect(await checks.expandLinkedArt(doc), String(doc["id"])).toEqual([]);
    }
  });

  it("makes a ULAN, AAT, TGN or Wikidata value that names no URI an Identifier, never an equivalent", async () => {
    const odd = [
      { scheme: "aat", value: "not a uri <b>" },
      { scheme: "ulan", value: "_:b0" },
      { scheme: "wikidata", value: "@context" },
      { scheme: "tgn", value: "javascript:alert(1)" },
    ];
    const named = [
      { scheme: "ulan", value: "500115493" },
      { scheme: "wikidata", value: "Q5582" },
      { scheme: "aat", value: "http://vocab.getty.edu/aat/300033618" },
      { scheme: "viaf", value: "96994048" },
    ];
    const { documents } = run([
      ent("EX-W-0901", "work", { label: { en: "Odd values" }, identifiers: odd }),
      ent("EX-W-0902", "work", { label: { en: "Named values" }, identifiers: named }),
    ]);
    const contents = (d: LinkedArtNode): unknown[] =>
      (d["identified_by"] as LinkedArtNode[])
        .filter((x) => x["type"] === "Identifier")
        .map((x) => x["content"]);
    const first = documents.find((d) => d["_label"] === "Odd values")!;
    expect(first["equivalent"]).toBeUndefined();
    expect(contents(first)).toEqual(odd.map((i) => i.value));
    const second = documents.find((d) => d["_label"] === "Named values")!;
    expect((second["equivalent"] as LinkedArtNode[]).map((e) => e["id"])).toEqual([
      "http://vocab.getty.edu/ulan/500115493",
      "http://www.wikidata.org/entity/Q5582",
      "http://vocab.getty.edu/aat/300033618",
    ]);
    // A VIAF number stays an Identifier.
    expect(contents(second)).toEqual(["96994048"]);
    for (const doc of documents) {
      expect(checks.checkLinkedArt(doc), String(doc["id"])).toEqual([]);
      expect(await checks.expandLinkedArt(doc), String(doc["id"])).toEqual([]);
    }
  });

  it("uses only Linked Art properties and classes, and every internal link resolves", () => {
    const { documents } = run([...museum.map((v) => ({ ...v, registry: REG })), ...invented(), ...edges()]);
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
      evidence: [{ class: "B", ref: "https://example.org/archive/deed-1950", label: "Deed of transfer" }],
      body: {
        when: "1950",
        objects: [ref("EX-W-0001")],
        participants: [
          { agent: ref("EX-A-0001"), role: "seller" },
          { agent: ref("EX-A-0002"), role: "buyer" },
        ],
      },
    }),
    version({
      record_type: "PRV_EVENT",
      kind: "transfer",
      subject: { ns: "example.org", local_id: "EX-EV-0004" },
      body: {
        when: "1960",
        objects: [ref("EX-W-0001")],
        participants: [{ agent: ref("EX-A-0002"), role: "seller" }],
      },
    }),
    // A token sent into the institution's Safe, recorded as a community tester recorded the works
    // they sent into a DAO's Safe on Sepolia: a work with its token, and a transfer to the institution.
    ent("EX-W-0002", "work", {
      label: { en: "A generative work" },
      identifiers: [
        { scheme: "caip19", value: "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/474" },
      ],
    }),
    ent("EX-T-0002", "token", {
      label: { en: "Token 474" },
      identifiers: [
        { scheme: "caip19", value: "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/474" },
      ],
    }),
    version({
      record_type: "PRV_EVENT",
      kind: "transfer",
      subject: { ns: "example.org", local_id: "EX-EV-0005" },
      evidence: [{ class: "A", ref: "https://etherscan.io/tx/0x0123", label: "The token's transfer" }],
      body: {
        when: "2026-12-04",
        objects: [ref("EX-T-0002"), ref("EX-W-0002")],
        participants: [
          { agent: ref("EX-A-0001"), role: "from" },
          { agent: ref("EX-I-0001"), role: "to" },
        ],
      },
    }),
    // A transfer into a Safe, named by its account, which the DAO's record lists as its own.
    ent("EX-I-0002", "group", {
      label: { en: "A DAO" },
      identifiers: [{ scheme: "caip10", value: "eip155:1:0xc255958a848df9d919ecc80b3e9c9178c5b35501" }],
    }),
    version({
      record_type: "PRV_EVENT",
      kind: "transfer",
      subject: { ns: "example.org", local_id: "EX-EV-0007" },
      evidence: [{ class: "A", ref: "https://etherscan.io/tx/0x0789", label: "The token's transfer" }],
      body: {
        when: "2026-12-04",
        objects: [ref("EX-T-0002")],
        participants: [
          { agent: ref("EX-A-0001"), role: "from" },
          { agent: "eip155:1:0xC255958a848DF9d919eCC80B3E9c9178c5b35501", role: "to" },
          { agent: "eip155:1:0x00000000000000000000000000000000000000aa", role: "witness" },
        ],
      },
    }),
    // The same, naming only who gave the token: nobody is named as acquiring it.
    version({
      record_type: "PRV_EVENT",
      kind: "sale",
      subject: { ns: "example.org", local_id: "EX-EV-0006" },
      evidence: [{ class: "A", ref: "https://etherscan.io/tx/0x0456", label: "The token's sale" }],
      body: {
        when: "2025",
        objects: [ref("EX-T-0002")],
        participants: [{ agent: ref("EX-A-0002"), role: "seller" }],
      },
    }),
    version({
      record_type: "PRV_DECISION",
      kind: "accession",
      subject: { ns: "example.org", local_id: "EX-D-0001" },
      about: [{ role: "primary", ref: ref("EX-W-0001") }],
      body: {
        decided_by: [{ agent: ref("EX-I-0001"), role: "committee" }],
        text: { en: "Declined." },
        outcome: "declined",
      },
    }),
  ];
}

/** Records that reach the shapes the Museum's release does not: files of texts and works, rights on a work, pins. */
function edges(): ProfileVersion[] {
  const file = (cid: string, media_type: string) => ({
    cid,
    sha256: `0x${"11".repeat(32)}`,
    bytes: 10,
    media_type,
    canonicalization: media_type.startsWith("text/") ? "RAW_BYTES_LF" : "RAW_BYTES",
  });
  return [
    ent("EX-W-0101", "work", {
      label: { en: "A work with files" },
      media: [
        { role: "manifestation", content: file("bafkreiworkfile", "text/html") },
        { role: "documentation", content: file("bafkreiworkphoto", "image/jpeg") },
        { role: "documentation", content: file("bafkreiworknote", "text/plain") },
      ],
    }),
    ent("EX-A-0101", "agent", { label: { "en-GB": "A member" } }),
    ent("EX-X-0101", "exhibition", { label: { en: "An exhibition" }, description: { en: "Shown once." } }),
    ent("EX-W-0102", "object", { label: { en: "A frame" } }),
    ent("EX-W-0103", "object", { label: { en: "A framed print" } }),
    ent("EX-M-0102", "digital_object", { label: { en: "A file part" } }),
    ent("EX-M-0103", "digital_object", { label: { en: "A file whole" } }),
    ent("EX-W-0104", "work", { label: { en: "A panel" } }),
    ent("EX-W-0105", "work", { label: { en: "A diptych" } }),
    ...[
      ["EX-R-0101", "EX-W-0102", "EX-W-0103"],
      ["EX-R-0102", "EX-M-0102", "EX-M-0103"],
      ["EX-R-0103", "EX-W-0104", "EX-W-0105"],
    ].map(([id, source, target]) =>
      version({
        record_type: "PRV_RELATION",
        kind: "component_of",
        subject: { ns: "example.org", local_id: id },
        body: { source: ref(source!), target: ref(target!) },
      }),
    ),
    ent("EX-S-0101", "set", {
      label: { en: "A set with a person" },
      members: [ref("EX-A-0101"), ref("EX-W-0101")],
    }),
    version({
      record_type: "PRV_DOCUMENT",
      kind: "essay",
      subject: { ns: "example.org", local_id: "EX-T-0101" },
      body: {
        title: { en: "An essay" },
        content_lang: "en-GB",
        content: file("bafkreiessay", "text/markdown"),
      },
    }),
    version({
      record_type: "PRV_RIGHTS",
      kind: "licence",
      subject: { ns: "example.org", local_id: "EX-W-0101/image_reproduction" },
      about: [{ role: "primary", ref: ref("EX-W-0101") }],
      body: {
        scope: "image_reproduction",
        status: "licensed",
        licence: { name: "CC BY 4.0", uri: "https://creativecommons.org/licenses/by/4.0/" },
        valid: "2020/..",
        jurisdiction: "international",
        holders: [{ agent: ref("EX-A-0101"), role: "rights_holder" }],
      },
    }),
  ];
}

describe("exportLinkedArt on invented events", () => {
  const { documents } = run(invented());

  it("reads a payload without lang as English instead of dropping the document", () => {
    const work = ent("EX-W-0099", "object", { label: { en: "No language", fr: "Sans langue" } });
    const { lang: _lang, ...withoutLang } = work.payload as unknown as Record<string, unknown>;
    const result = run([{ ...work, payload: withoutLang as unknown as ProfilePayload }]);
    expect(result.documents.map((d) => d["_label"])).toEqual(["No language"]);
  });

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

  it("makes a transfer with parties and evidence an Acquisition from the seller to the buyer", () => {
    const transfer = documents.find((d) => d["_label"] === "transfer EX-EV-0003")!;
    expect(transfer["classified_as"]).toContainEqual(
      expect.objectContaining({ id: "http://vocab.getty.edu/aat/300055863" }),
    );
    expect(transfer["part"]).toEqual([
      expect.objectContaining({
        type: "Acquisition",
        transferred_title_of: [expect.objectContaining({ type: "HumanMadeObject", _label: "Untitled" })],
        transferred_title_from: [expect.objectContaining({ _label: "A seller" })],
        transferred_title_to: [expect.objectContaining({ _label: "A buyer" })],
      }),
    ]);
  });

  it("states no Acquisition for a transfer without evidence or a sale without parties", () => {
    const result = run(invented());
    for (const label of ["transfer EX-EV-0004", "sale EX-EV-1938-0001"]) {
      const event = result.documents.find((d) => d["_label"] === label)!;
      expect(event["part"], label).toBeUndefined();
      expect(event["classified_as"], label).not.toContainEqual(
        expect.objectContaining({ id: "http://vocab.getty.edu/aat/300055863" }),
      );
      expect(event["used_specific_object"], label).toEqual([
        expect.objectContaining({ type: "HumanMadeObject", _label: "Untitled" }),
      ]);
    }
    const notes = result.notes.map((n) => n.note);
    expect(notes).toContain("no Acquisition: the event cites no evidence of the transfer");
    expect(notes).toContain("no Acquisition: the event names no one who gave or received title");
    const later = result.documents.find((d) => d["_label"] === "transfer EX-EV-0004")!;
    expect(later["participant"]).toEqual([expect.objectContaining({ _label: "A buyer" })]);
  });

  it("makes a token's transfer to the institution an acquisition the institution carries out", () => {
    const result = run(invented());
    const into = result.documents.find((d) => d["_label"] === "transfer EX-EV-0005")!;
    expect(into["type"]).toBe("Activity");
    expect(into["part"]).toBeUndefined();
    expect(into["classified_as"]).toEqual([
      {
        id: "http://vocab.getty.edu/aat/300157782",
        type: "Type",
        _label: "acquisition (collections management)",
      },
      expect.objectContaining({ _label: "transfer" }),
    ]);
    expect(into["carried_out_by"]).toEqual([
      expect.objectContaining({ type: "Group", _label: "An institution" }),
    ]);
    expect(into["participant"]).toEqual([expect.objectContaining({ type: "Person", _label: "A seller" })]);
    expect(into["influenced_by"]).toEqual([
      expect.objectContaining({ type: "DigitalObject", _label: "Token 474" }),
      expect.objectContaining({ type: "VisualItem", _label: "A generative work" }),
    ]);
    const notes = result.notes.filter(
      (n) => n.subjectId === profileSubjectId("example.org", "PRV_EVENT", "EX-EV-0005"),
    );
    expect(notes.map((n) => n.note)).toEqual([
      "no Acquisition: the Linked Art API transfers title of a HumanMadeObject only, and the event names none; the transfer is an Activity classified as acquisition (collections management), carried out by the receiver",
    ]);
    // A sale that names only the seller says nobody acquired the token, so it stays a plain Activity.
    const sold = result.documents.find((d) => d["_label"] === "sale EX-EV-0006")!;
    expect(sold["classified_as"]).not.toContainEqual(
      expect.objectContaining({ _label: "acquisition (collections management)" }),
    );
    expect(sold["carried_out_by"]).toBeUndefined();
    expect(sold["participant"]).toEqual([expect.objectContaining({ _label: "A buyer" })]);
  });

  it("reads a receiving account as the agent whose record lists it as a caip10 identifier", () => {
    const result = run(invented());
    const into = result.documents.find((d) => d["_label"] === "transfer EX-EV-0007")!;
    expect(into["classified_as"]).toContainEqual(
      expect.objectContaining({ id: "http://vocab.getty.edu/aat/300157782" }),
    );
    expect(into["carried_out_by"]).toEqual([expect.objectContaining({ type: "Group", _label: "A DAO" })]);
    expect(into["participant"]).toEqual([expect.objectContaining({ _label: "A seller" })]);
    const notes = result.notes
      .filter((n) => n.subjectId === profileSubjectId("example.org", "PRV_EVENT", "EX-EV-0007"))
      .map((n) => n.note);
    expect(notes).toContain(
      "participants: eip155:1:0x00000000000000000000000000000000000000aa is an account that no agent record in the export lists as a caip10 identifier",
    );
    // An account two records claim names neither.
    const twice = run([
      ...invented(),
      ent("EX-I-0003", "group", {
        label: { en: "Another DAO" },
        identifiers: [{ scheme: "caip10", value: "eip155:1:0xc255958a848df9d919ecc80b3e9c9178c5b35501" }],
      }),
    ]);
    const unresolved = twice.documents.find((d) => d["_label"] === "transfer EX-EV-0007")!;
    expect(unresolved["carried_out_by"]).toBeUndefined();
    expect(twice.notes.map((n) => n.note)).toContain(
      "participants: eip155:1:0xC255958a848DF9d919eCC80B3E9c9178c5b35501 is an account that 2 agent records list as a caip10 identifier",
    );
  });

  it("keeps a declined accession the act of deciding, which moves no title", () => {
    const declined = documents.find((d) => d["_label"] === "accession EX-D-0001")!;
    expect(declined["part"]).toBeUndefined();
    expect(declined["classified_as"]).toContainEqual(expect.objectContaining({ _label: "declined" }));
    expect(declined["used_specific_object"]).toEqual([
      expect.objectContaining({ type: "HumanMadeObject", _label: "Untitled" }),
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
      (s) => (s["language"] as LinkedArtNode[])[0],
    );
    expect(langs).toEqual([
      { id: "http://vocab.getty.edu/aat/300388277", type: "Language", _label: "English" },
      { id: "http://id.loc.gov/vocabulary/iso639-1/de", type: "Language", _label: "de" },
    ]);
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

describe("the profile's examples of a price, a Safe's signers and an essay link", () => {
  const example = (name: string): ProfileVersion => {
    const doc = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "..", "profile", "examples", "valid", `${name}.v1-2.json`),
        "utf8",
      ),
    ) as { envelope: { registry: string; subjectId: Hex; version: number }; payload: ProfilePayload };
    return {
      registry: doc.envelope.registry,
      subjectId: doc.envelope.subjectId,
      version: 1,
      payload: doc.payload,
    };
  };
  const records = [
    example("event.example-token-purchase"),
    example("observation.example-safe-signers"),
    example("entity.example-essay-link"),
    example("relation.example-essay-documents-work"),
    ent("EX-T-0005", "token", {
      label: { en: "Token 5" },
      identifiers: [
        { scheme: "caip19", value: "eip155:1/erc721:0x7777777777777777777777777777777777777777/5" },
      ],
    }),
    ent("EX-A-0005", "agent", { label: { en: "An artist" } }),
    ent("EX-A-0006", "agent", { label: { en: "An author" } }),
    ent("EX-I-0001", "group", {
      label: { en: "An institution" },
      identifiers: [{ scheme: "caip10", value: "eip155:1:0x2222222222222222222222222222222222222222" }],
    }),
  ];
  const { documents, skipped } = run(records);
  let checks: StandardsChecks;
  beforeAll(async () => {
    checks = await loadStandardsChecks();
  }, 60_000);

  it("maps the purchase as the institution's acquisition and keeps the price in its text", () => {
    const sale = documents.find((d) => d["_label"] === "sale EX-EV-2026-0005")!;
    expect(sale["classified_as"]).toContainEqual(
      expect.objectContaining({ id: "http://vocab.getty.edu/aat/300157782" }),
    );
    expect(sale["carried_out_by"]).toEqual([expect.objectContaining({ _label: "An institution" })]);
    expect(sale["participant"]).toEqual([expect.objectContaining({ _label: "An artist" })]);
    expect(JSON.stringify(sale["referred_to_by"])).toContain("for 0.5 ETH");
  });

  it("cites the signers' observation on the institution that holds the Safe's account", () => {
    const institution = byLabel(documents, "Group", "An institution");
    expect((institution["subject_of"] as LinkedArtNode[]).map((s) => s["_label"])).toContain(
      "PRV_OBSERVATION example.org/EX-OBS-2026-0005, version 1",
    );
  });

  it("makes the essay a text about the token, named by its address", () => {
    const essay = byLabel(documents, "LinguisticObject", "Light as a material");
    expect(essay["about"]).toEqual([expect.objectContaining({ type: "DigitalObject", _label: "Token 5" })]);
    expect(JSON.stringify(essay["identified_by"])).toContain(
      "https://example.org/essays/light-as-a-material",
    );
    expect(skipped).toEqual([]);
  });

  it("passes the Linked Art class schemas and expands", async () => {
    for (const doc of documents) {
      expect(checks.checkLinkedArt(doc), String(doc["id"])).toEqual([]);
      expect(await checks.expandLinkedArt(doc), String(doc["id"])).toEqual([]);
    }
  });
});

describe("files, rights on a work, and references the API shapes differently", () => {
  const { documents, notes } = run(edges());

  it("gives a text's file its own DigitalObject that carries it", () => {
    const essay = byLabel(documents, "LinguisticObject", "An essay");
    expect(essay["digitally_carried_by"]).toBeUndefined();
    expect(essay["language"]).toEqual([
      { id: "http://vocab.getty.edu/aat/300388277", type: "Language", _label: "English (en-GB)" },
    ]);
    const file = documents.find((d) => d["_label"] === "Text of An essay")!;
    expect(file).toMatchObject({
      type: "DigitalObject",
      format: "text/markdown",
      access_point: [{ id: GATEWAY("bafkreiessay"), type: "DigitalObject" }],
      digitally_carries: [{ id: essay["id"], type: "LinguisticObject", _label: "An essay" }],
    });
    expect(String(file["id"])).toBe(`${String(essay["id"]).replace("/text/", "/digital/")}/bafkreiessay`);
  });

  it("lets a work's files show it, and keeps a note file as a text about it", () => {
    const work = byLabel(documents, "VisualItem", "A work with files");
    expect(work["representation"]).toBeUndefined();
    expect(work["digitally_shown_by"]).toBeUndefined();
    const shows = documents.filter((d) =>
      (d["digitally_shows"] as LinkedArtNode[] | undefined)?.some((r) => r["id"] === work["id"]),
    );
    expect(shows.map((d) => [d["_label"], d["format"]]).sort()).toEqual([
      ["File of A work with files", "text/html"],
      ["Image of A work with files", "image/jpeg"],
    ]);
    expect(work["subject_of"]).toContainEqual({
      type: "LinguisticObject",
      digitally_carried_by: [
        {
          type: "DigitalObject",
          format: "text/plain",
          access_point: [{ id: GATEWAY("bafkreiworknote"), type: "DigitalObject" }],
        },
      ],
    });
  });

  it("puts a work's licence in a Right with the use, dates and place it covers", () => {
    const work = byLabel(documents, "VisualItem", "A work with files");
    const [right] = work["subject_to"] as LinkedArtNode[];
    expect(right!["classified_as"]).toContainEqual({
      id: "https://creativecommons.org/licenses/by/4.0/",
      type: "Type",
      _label: "CC BY 4.0",
    });
    expect(right!["timespan"]).toBeUndefined();
    expect((right!["referred_to_by"] as LinkedArtNode[])[0]!["content"]).toBe(
      "licence: scope image reproduction; status licensed; valid 2020/..; jurisdiction international",
    );
    expect(right!["possessed_by"]).toEqual([expect.objectContaining({ type: "Person", _label: "A member" })]);
  });

  it("makes a component part of one whole, and a work part of a list of wholes", () => {
    const part = byLabel(documents, "DigitalObject", "A file part");
    expect(part["part_of"]).toEqual(
      expect.objectContaining({ type: "DigitalObject", _label: "A file whole" }),
    );
    expect(byLabel(documents, "HumanMadeObject", "A frame")["part_of"]).toEqual(
      expect.objectContaining({ _label: "A framed print" }),
    );
    expect(byLabel(documents, "VisualItem", "A panel")["part_of"]).toEqual([
      expect.objectContaining({ type: "VisualItem", _label: "A diptych" }),
    ]);
  });

  it("notes a person in a Set, which the API's member_of does not take", () => {
    const person = byLabel(documents, "Person", "A member");
    expect(person["member_of"]).toBeUndefined();
    expect(notes.map((n) => n.note)).toContain(
      "member of A set with a person: a Person is a member of a Group only in Linked Art",
    );
    expect(byLabel(documents, "VisualItem", "A work with files")["member_of"]).toBeDefined();
  });
});

describe("pinned references", () => {
  const thing = ent("EX-W-0201", "object", { label: { en: "A pinned thing" } });
  const pinnedThing: ProfileVersion = { ...thing, version: 2, digest: keccak256("0x02") };
  const essay = (pin: Record<string, unknown>) =>
    version({
      record_type: "PRV_DOCUMENT",
      kind: "essay",
      subject: { ns: "example.org", local_id: "EX-T-0201" },
      about: [{ role: "primary", ref: { registry: REG, subject: thing.subjectId, ...pin } }],
      body: { title: { en: "About a pinned thing" } },
    });
  const about = (pin: Record<string, unknown>) => {
    const result = run([pinnedThing, essay(pin)]);
    return {
      doc: byLabel(result.documents, "LinguisticObject", "About a pinned thing"),
      notes: result.notes,
    };
  };

  it("resolves a pin to the version the export maps when the digest matches", () => {
    expect(about({ version: 2, digest: keccak256("0x02") }).doc["about"]).toEqual([
      expect.objectContaining({ _label: "A pinned thing" }),
    ]);
    expect(about({}).doc["about"]).toEqual([expect.objectContaining({ _label: "A pinned thing" })]);
  });

  it("resolves a pin written as the schema writes it, and checks its algorithm when the version gives one", () => {
    const pin = { version: 2, digest: `keccak256:${keccak256("0x02")}` };
    const labelled = [expect.objectContaining({ _label: "A pinned thing" })];
    expect(about(pin).doc["about"]).toEqual(labelled);
    const withAlgorithm = (algorithm: number) =>
      byLabel(
        run([{ ...pinnedThing, digestAlgorithm: algorithm }, essay(pin)]).documents,
        "LinguisticObject",
        "About a pinned thing",
      )["about"];
    expect(withAlgorithm(1)).toEqual(labelled);
    expect(withAlgorithm(2)).toBeUndefined();
  });

  it.each([
    [{ version: 1, digest: keccak256("0x01") }, "pins version 1, which the export does not map"],
    [
      { version: 2, digest: keccak256("0x03") },
      "pins a digest or hash algorithm that differs from the version's",
    ],
    [
      { version: 2, digest: `keccak256:${keccak256("0x03")}` },
      "pins a digest or hash algorithm that differs",
    ],
    [{ version: 2, digest: `md5:${keccak256("0x02")}` }, "pins a digest or hash algorithm that differs"],
    [{ version: 2 }, "pins a version without both version and digest"],
  ])("leaves %j unresolved and says why", (pin, why) => {
    const { doc, notes } = about(pin);
    expect(doc["about"]).toBeUndefined();
    expect(notes.map((n) => n.note).join("\n")).toContain(why);
  });
});

describe("relations in time", () => {
  const object = ent("EX-W-0401", "object", { label: { en: "A held thing" } });
  const set = ent("EX-S-0401", "set", { label: { en: "A set" } });
  const keeper = ent("EX-I-0401", "group", { label: { en: "A keeper" } });
  const relation = (kind: string, target: string, when?: string) =>
    version({
      record_type: "PRV_RELATION",
      kind,
      subject: { ns: "example.org", local_id: `EX-R-0401-${kind}` },
      body: { source: ref("EX-W-0401"), target: ref(target), ...(when === undefined ? {} : { when }) },
    });
  const mapped = (when?: string) => {
    const result = exportLinkedArt(
      [object, set, keeper, relation("member_of", "EX-S-0401", when), relation("held_by", "EX-I-0401", when)],
      { baseUri: BASE, contentUrl: GATEWAY, asOf: new Date("2026-12-01T00:00:00Z") },
    );
    const doc = byLabel(result.documents, "HumanMadeObject", "A held thing");
    return { doc, skipped: result.skipped.map((s) => s.reason) };
  };

  it("maps membership and custody that hold now, or have no end", () => {
    for (const when of [undefined, "2020/..", "2021"]) {
      const { doc } = mapped(when);
      expect(doc["member_of"]).toEqual([expect.objectContaining({ _label: "A set" })]);
      expect(doc["current_custodian"]).toEqual([expect.objectContaining({ _label: "A keeper" })]);
    }
  });

  it("leaves out membership and custody whose when has closed, and says why", () => {
    const { doc, skipped } = mapped("1990/1995");
    expect(doc["member_of"]).toBeUndefined();
    expect(doc["current_custodian"]).toBeUndefined();
    expect(skipped.filter((r) => r.includes("does not hold at 2026-12-01T00:00:00.000Z"))).toHaveLength(2);
  });
});

describe("registries", () => {
  it("maps one registry per export", () => {
    const other = {
      ...ent("EX-W-0301", "object", { label: { en: "Elsewhere" } }),
      registry: `${REG.slice(0, -1)}2`,
    };
    expect(() => run([ent("EX-W-0302", "object", { label: { en: "Here" } }), other])).toThrow(RangeError);
  });
});

describe("payloads built to break the export", () => {
  it("copies no JSON-LD keyword from a payload, and leaves out the record, saying why", () => {
    const evil = { "@context": "https://example.org/evil", "@id": "https://example.org/evil" };
    const versions = [
      ent("EX-W-0401", "object", { label: { en: evil } }),
      ent("EX-W-0402", "object", { label: { en: "Fine" }, description: { en: [evil] } }),
      ent("EX-W-0403", "work", {
        label: { en: "A work" },
        media: [
          {
            role: "component",
            content: {
              cid: "../../../../tmp/x",
              sha256: "0x00",
              bytes: 1,
              media_type: "image/png",
              canonicalization: "RAW_BYTES",
            },
          },
        ],
      }),
      ent("EX-W-0404", "object", { label: { en: "Kept" } }),
    ];
    const out = run(versions);
    expect(out.documents.map((d) => d["_label"])).toEqual(["Kept"]);
    expect(out.skipped.map((s) => s.reason).sort()).toEqual([
      "the payload does not have the profile's shape: body.description.en is not a string",
      "the payload does not have the profile's shape: body.label.en is not a string",
      "the payload does not have the profile's shape: body.media[0].content.cid is not b and lowercase letters and digits",
    ]);
    // No key but the document's own @context starts with @, at any depth.
    const keys = (x: unknown, top: boolean): string[] =>
      x !== null && typeof x === "object"
        ? Object.entries(x).flatMap(([k, v]) => [...(top && k === "@context" ? [] : [k]), ...keys(v, false)])
        : [];
    for (const d of out.documents) expect(keys(d, true).filter((k) => k.startsWith("@"))).toEqual([]);
    expect(JSON.stringify(out.documents)).not.toContain("example.org/evil");
  });

  it("maps a decision without effective_at or when, with no TimeSpan", () => {
    const decision = version({
      record_type: "PRV_DECISION",
      kind: "accession",
      subject: { ns: "example.org", local_id: "EX-D-0901" },
      about: [{ role: "primary", ref: ref("EX-W-0901") }],
      body: { text: { en: "Accessioned." }, outcome: "accessioned" },
    });
    // Every schema requires effective_at; the shape check does not, so a payload can lack it.
    const { effective_at: _at, ...payload } = decision.payload as unknown as Record<string, unknown>;
    const out = run([
      ent("EX-W-0901", "object", { label: { en: "A thing" } }),
      { ...decision, payload: payload as unknown as ProfilePayload },
    ]);
    const activity = out.documents.find((d) => d["type"] === "Activity")!;
    expect(activity["referred_to_by"]).toBeDefined();
    expect(Object.keys(activity)).not.toContain("timespan");
  });

  it("adds each of thousands of values to one list in linear time, and an equal value once", () => {
    const n = 6000;
    const identifiers = Array.from({ length: n }, (_, i) => ({
      scheme: "accession_number",
      value: `A-${i}`,
    }));
    identifiers.push({ scheme: "accession_number", value: "A-0" });
    const started = Date.now();
    const out = run([ent("EX-W-0406", "object", { label: { en: "Many" }, identifiers })]);
    // Comparing each value with every value before it took seconds at this size.
    expect(Date.now() - started).toBeLessThan(1500);
    const ids = out.documents[0]!["identified_by"] as LinkedArtNode[];
    expect(ids.filter((x) => x["type"] === "Identifier")).toHaveLength(n);
  });

  it("notes a qualifier value that String cannot convert", () => {
    const thing = ent("EX-W-0405", "object", { label: { en: "Thing" } });
    const artist = ent("EX-A-0405", "agent", { label: { en: "Artist" } });
    // The strict parser makes objects with no prototype, and String throws on them.
    const odd = parseProfileJson('{"a":{"b":1}}') as Record<string, unknown>;
    const rel = version({
      record_type: "PRV_RELATION",
      kind: "created_by",
      subject: { ns: "example.org", local_id: "EX-R-0405" },
      body: { source: ref("EX-W-0405"), target: ref("EX-A-0405"), qualifier: { role: "artist", note: odd } },
    });
    const out = run([thing, artist, rel]);
    expect(out.notes.map((n) => n.note)).toContain('qualifier note={"a":{"b":1}} is not mapped');
  });
});

// A record whose payload lacks the profile's types maps to nothing. Where a rule links a token or
// an account to the one record that names it, such a record still counts, so leaving it out does
// not make the link.
describe("a record whose payload lacks the profile's types, beside the one record a rule needs", () => {
  const TOKEN = "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/474";
  const ACCOUNT = "eip155:1:0xc255958a848df9d919ecc80b3e9c9178c5b35501";
  // `description` is a language map; text there fails the shape check.
  const unread = (localId: string, kind: unknown, identifiers: unknown[], extra = {}) =>
    version({
      record_type: "PRV_ENTITY",
      kind,
      subject: { ns: "example.org", local_id: localId },
      body: { label: { en: "Unread" }, description: "Text where a language map belongs", identifiers },
      ...extra,
    });
  const shows = (versions: ProfileVersion[]) =>
    run(versions).documents.find((d) => d["_label"] === "Token 474")!["digitally_shows"];
  const receiver = (versions: ProfileVersion[]) => {
    const out = run(versions);
    return {
      by: out.documents.find((d) => d["_label"] === "transfer EX-EV-0007")!["carried_out_by"],
      notes: out.notes.map((n) => n.note),
      skipped: out.skipped.map((s) => s.reason),
    };
  };

  it("links no object to the work when a work it cannot read names the same token", () => {
    expect(shows(invented())).toEqual([expect.objectContaining({ _label: "A generative work" })]);
    for (const kind of ["work", 7])
      expect(shows([...invented(), unread("EX-W-0010", kind, [{ scheme: "caip19", value: TOKEN }])])).toBe(
        undefined,
      );
    // A record of another kind, or one that reads as withdrawn, leaves the link.
    for (const other of [
      unread("EX-W-0010", "agent", [{ scheme: "caip19", value: TOKEN }]),
      unread("EX-W-0010", "work", [{ scheme: "caip19", value: TOKEN }], { status: "withdrawn" }),
    ])
      expect(shows([...invented(), other])).toEqual([
        expect.objectContaining({ _label: "A generative work" }),
      ]);
  });

  it("resolves no account that an agent record it cannot read also lists", () => {
    expect(receiver(invented()).by).toEqual([expect.objectContaining({ type: "Group", _label: "A DAO" })]);
    for (const kind of ["group", "agent", 7]) {
      const out = receiver([
        ...invented(),
        unread("EX-I-0010", kind, [{ scheme: "caip10", value: ACCOUNT }]),
      ]);
      expect(out.by).toBeUndefined();
      expect(out.notes).toContain(
        "participants: eip155:1:0xC255958a848DF9d919eCC80B3E9c9178c5b35501 is an account that an agent record the export cannot map also lists as a caip10 identifier",
      );
      expect(out.skipped).toContainEqual(
        kind === 7
          ? "the payload does not have the profile's shape: kind is not a string"
          : "the payload does not have the profile's shape: body.description is not an object",
      );
    }
    // A work that lists the account, or an agent record that reads as disputed, leaves it to the DAO.
    for (const other of [
      unread("EX-I-0010", "work", [{ scheme: "caip10", value: ACCOUNT }]),
      unread("EX-I-0010", "group", [{ scheme: "caip10", value: ACCOUNT }], {
        assertion: { mode: "disputed" },
      }),
    ])
      expect(receiver([...invented(), other]).by).toEqual([expect.objectContaining({ _label: "A DAO" })]);
  });

  it("links no object to the work when a work whose subject breaks the profile's rules names the token", () => {
    // The namespace has a capital letter. The subject ID is that subject's hash, so the record still
    // says it exists: unread or not, it holds the token back, and a readable one maps to nothing.
    const outside = (description: unknown, ns = "Example.org", recordType = "PRV_ENTITY") =>
      version({
        record_type: recordType,
        kind: "work",
        subject: { ns, local_id: "EX-W-0011" },
        body: { label: { en: "Outside" }, description, identifiers: [{ scheme: "caip19", value: TOKEN }] },
      });
    for (const description of ["Text where a language map belongs", { en: "Readable" }]) {
      // A capital in the namespace, or the record type in another case, which hashes as PRV_ENTITY.
      for (const record of [outside(description), outside(description, "example.org", "PRV_Entity")]) {
        const out = run([...invented(), record]);
        expect(out.documents.find((d) => d["_label"] === "Token 474")!["digitally_shows"]).toBe(undefined);
        expect(out.documents.some((d) => d["_label"] === "Outside")).toBe(false);
      }
    }
    // An agent record whose subject breaks the rules holds back the account it lists in the same way.
    const agent = version({
      record_type: "PRV_ENTITY",
      kind: "group",
      subject: { ns: "Example.org", local_id: "EX-I-0011" },
      body: { label: { en: "Outside" }, identifiers: [{ scheme: "caip10", value: ACCOUNT }] },
    });
    expect(receiver([...invented(), agent]).by).toBeUndefined();
    expect(run([...invented(), outside({ en: "Readable" })]).skipped.map((x) => x.reason)).toContainEqual(
      expect.stringMatching(/^the payload's subject breaks the profile's rules: The namespace "Example.org"/),
    );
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
      "profile PRV_PROFILE_V1.0 is not mapped; only PRV_PROFILE_V1.1, PRV_PROFILE_V1.2 and PRV_PROFILE_V1.3 are",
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
