// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadStandardsChecks, type StandardsChecks } from "../scripts/standards-schemas.mjs";
import { cidToString, rawCidV1 } from "../src/cid.js";
import {
  buildIiif,
  iiifImageNeeds,
  imageSize,
  type IiifBuild,
  type IiifOptions,
  type IiifSourceRecord,
  type ProfilePayload,
} from "../src/iiif.js";
import { parseProfileJson } from "../src/jcs.js";
import { profileSubjectId } from "../src/subjectId.js";

const DIR = new URL("./fixtures/iiif/", import.meta.url);
const REGISTRY = "eip155:11155111:0x10e1c00d13c9281d9aed0c8581c41fea95c2bc03";
/** The subject ID of the work the rights tests describe, `example` / `PRV_ENTITY` / `W-R`. */
const W_R_ID = profileSubjectId("example", "PRV_ENTITY", "W-R");
const BASE = "https://example.org/iiif/";
// A provider id for the tests only; the Museum has not named one.
const PROVIDER = "https://example.org/agents/publisher";

// The IIIF presentation validator's Presentation 3 schema, pinned in scripts/standards-schemas.mjs.
let checks: StandardsChecks;
beforeAll(async () => {
  checks = await loadStandardsChecks();
}, 60_000);
// A sealed stub of a payload: no body, and `about` kept as if `sealed.public` listed it.
const sealedOf = (p: ProfilePayload): ProfilePayload => {
  const { body: _body, ...stub } = p;
  return { ...stub, visibility: "sealed" };
};
const resources = (b: IiifBuild) => [
  ...b.manifests.map((m) => m.json),
  ...b.collections.map((c) => c.json),
  b.index.json,
];

interface Row {
  local_id: string;
  subjectId: string;
  version: number;
  cid: string;
  payload: string;
}
const rows = JSON.parse(readFileSync(new URL("records.json", DIR), "utf8")) as Row[];
const bytesOf = (r: Row): Uint8Array => new Uint8Array(readFileSync(new URL(r.payload, DIR)));
const records: IiifSourceRecord[] = rows.map((r) => ({
  payload: JSON.parse(new TextDecoder().decode(bytesOf(r))) as ProfilePayload,
  subjectId: r.subjectId,
  version: r.version,
  cid: r.cid,
}));

// Measured with imageSize on the fetched bytes, after their SHA-256 matched the record.
const SIZES = new Map([
  ["bafkreiaifvuq5udss6qvqpx2oalh7ultlzqrvfjqzudffwxjz6xossbno4", { width: 1600, height: 1600 }],
  ["bafkreigsr2e3pssymr6obn5as6okqe4niij4hqfubagxnn7rks2seyjlaq", { width: 1280, height: 1920 }],
]);

const hexBytes = (h: string): Uint8Array => new Uint8Array(Buffer.from(h, "hex"));

describe("imageSize", () => {
  it("reads the Museum's PNG and extended WebP headers", () => {
    // The first bytes of two Museum images on IPFS.
    const png = hexBytes("89504e470d0a1a0a0000000d494844520000064000000640080200");
    const webp = hexBytes("524946462aca070057454250565038580a00000020000000ff04007f0700");
    expect(imageSize(png)).toEqual({ width: 1600, height: 1600, format: "image/png" });
    expect(imageSize(webp)).toEqual({ width: 1280, height: 1920, format: "image/webp" });
  });

  it("reads lossy and lossless WebP, GIF and JPEG", () => {
    const riff = (chunk: string, data: number[]): Uint8Array =>
      new Uint8Array([
        ...Buffer.from("RIFF"),
        0,
        0,
        0,
        0,
        ...Buffer.from("WEBP"),
        ...Buffer.from(chunk),
        0,
        0,
        0,
        0,
        ...data,
      ]);
    // VP8: frame tag, start code 9D 01 2A, then 14-bit width 640 and height 480.
    const vp8 = riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0x80, 0x02, 0xe0, 0x01]);
    expect(imageSize(vp8)).toEqual({ width: 640, height: 480, format: "image/webp" });
    // VP8L: signature 0x2F, then width - 1 = 99 and height - 1 = 49 packed in 14 bits each.
    const w = 99;
    const h = 49;
    const vp8l = riff("VP8L", [
      0x2f,
      w & 0xff,
      ((w >> 8) & 0x3f) | ((h & 0x03) << 6),
      (h >> 2) & 0xff,
      (h >> 10) & 0x0f,
      0,
      0,
      0,
      0,
      0,
    ]);
    expect(imageSize(vp8l)).toEqual({ width: 100, height: 50, format: "image/webp" });
    const gif = new Uint8Array([...Buffer.from("GIF89a"), 0x2c, 0x01, 0xc8, 0x00]);
    expect(imageSize(gif)).toEqual({ width: 300, height: 200, format: "image/gif" });
    // SOI, an APP0 segment of length 4, then SOF0: length 17, precision 8, height 2, width 3.
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x03,
    ]);
    expect(imageSize(jpeg)).toEqual({ width: 3, height: 2, format: "image/jpeg" });
  });

  it("reads an extended WebP's 24-bit canvas size", () => {
    // VP8X: flags and 3 reserved bytes, then width - 1 = 70,000 and height - 1 = 300 in 24 bits each.
    const w = 70_000;
    const h = 300;
    const vp8x = new Uint8Array([
      ...Buffer.from("RIFF"),
      0,
      0,
      0,
      0,
      ...Buffer.from("WEBPVP8X"),
      10,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      w & 0xff,
      (w >> 8) & 0xff,
      (w >> 16) & 0xff,
      h & 0xff,
      (h >> 8) & 0xff,
      (h >> 16) & 0xff,
    ]);
    expect(imageSize(vp8x)).toEqual({ width: 70_001, height: 301, format: "image/webp" });
  });

  it("stops at a JPEG that ends in a lone 0xFF", () => {
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff]))).toBeUndefined();
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xff, 0xff, 0xff]))).toBeUndefined();
  });

  it("returns undefined for other formats and broken headers", () => {
    expect(imageSize(new Uint8Array())).toBeUndefined();
    expect(imageSize(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeUndefined();
    expect(imageSize(hexBytes("89504e470d0a1a0a0000000d49484452"))).toBeUndefined(); // cut before the size
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeUndefined(); // JPEG with no frame
  });
});

describe("buildIiif on Museum records", () => {
  it("uses fixtures that hash to their on-chain CIDs", () => {
    for (const r of rows) expect(cidToString(rawCidV1(bytesOf(r))), r.local_id).toBe(r.cid);
  });

  const built = buildIiif(records, { baseUri: BASE, registry: REGISTRY, imageSizes: SIZES });

  it("matches the golden output", () => {
    const golden = new URL("expected.json", DIR);
    const json = JSON.stringify(built, null, 2) + "\n";
    if (process.env["WRITE_IIIF_GOLDEN"] === "1") writeFileSync(golden, json);
    expect(json).toBe(readFileSync(golden, "utf8"));
  });

  it("paints each media record's own image, one Manifest each", () => {
    expect(built.manifests.map((m) => m.localId)).toEqual(["6529NM-MED-0004", "6529NM-MED-0020"]);
    const take = built.manifests[1]!.json;
    expect(take.label).toEqual({ en: ["Take the Key! presentation record"] });
    expect(take.items).toHaveLength(1);
    const canvas = take.items[0]!;
    expect([canvas.width, canvas.height]).toEqual([1280, 1920]);
    const painting = canvas.items[0]!.items[0]!;
    expect(painting.motivation).toBe("painting");
    expect(painting.target).toBe(canvas.id);
    expect(painting.body).toEqual({
      id: "https://media.6529.io/ipfs/bafkreigsr2e3pssymr6obn5as6okqe4niij4hqfubagxnn7rks2seyjlaq",
      type: "Image",
      format: "image/webp",
      width: 1280,
      height: 1920,
    });
    expect(take.metadata).toContainEqual({ label: { en: ["Documents"] }, value: { en: ["Take the Key!"] } });
    expect(take.seeAlso?.[0]).toMatchObject({ type: "Dataset", format: "application/json" });
  });

  it("writes no provider without providerId, and keeps the institution and the registry", () => {
    for (const d of resources(built)) {
      expect(d.provider, d.id).toBeUndefined();
      expect(d.metadata, d.id).toContainEqual({ label: { en: ["Registry"] }, value: { none: [REGISTRY] } });
      expect(d.requiredStatement, d.id).toEqual({
        label: { en: ["Published by"] },
        value: { en: ["6529 Network Museum catalog registry, profile v1 (Sepolia test)"] },
      });
    }
  });

  it("passes the IIIF presentation validator's schema without a provider", () => {
    for (const d of resources(built)) expect(checks.checkIiif(d), d.id).toEqual([]);
  });

  it("names the provider Agent by providerId and passes the schema with it", () => {
    const withProvider = buildIiif(records, {
      baseUri: BASE,
      registry: REGISTRY,
      imageSizes: SIZES,
      providerId: PROVIDER,
      providerHomepage: "https://example.org/about",
    });
    const docs = resources(withProvider);
    expect(docs).toHaveLength(resources(built).length);
    for (const d of docs) {
      expect(d.provider, d.id).toEqual([
        {
          id: PROVIDER,
          type: "Agent",
          label: { en: ["6529 Network Museum catalog registry, profile v1 (Sepolia test)"] },
          homepage: [
            {
              id: "https://example.org/about",
              type: "Text",
              label: { en: ["6529 Network Museum catalog registry, profile v1 (Sepolia test)"] },
              format: "text/html",
            },
          ],
        },
      ]);
      expect(checks.checkIiif(d), d.id).toEqual([]);
    }
  });

  it("fails the schema with the registry's CAIP-10 account as the provider id", () => {
    const m = structuredClone(built.manifests[0]!.json);
    m.provider = [{ id: REGISTRY, type: "Agent", label: { en: ["x"] } }];
    expect(checks.checkIiif(m)).toContainEqual(expect.stringContaining("/provider/0/id must match pattern"));
  });

  it("builds a Collection for each container, nesting a set inside its program", () => {
    expect(built.collections.map((c) => c.localId)).toEqual([
      "6529NM-AP-ENT-0001",
      "6529NM-CA-2026-002",
      "6529NM-CA-2026-003",
    ]);
    const program = built.collections[0]!.json;
    const set3 = built.collections[2]!.json;
    expect(program.items).toEqual([{ id: set3.id, type: "Collection", label: set3.label }]);
    // CA-2026-002 holds W-0008, which MED-0020 documents.
    expect(built.collections[1]!.json.items.map((i) => i.id)).toEqual([built.manifests[1]!.json.id]);
    expect(built.index.json.items.map((i) => i.type)).toEqual([
      "Collection",
      "Collection",
      "Collection",
      "Manifest",
      "Manifest",
    ]);
  });

  it("writes only ids under the base URI or the gateway", () => {
    const ids: string[] = [];
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object")
        for (const [k, x] of Object.entries(v)) {
          if (k === "id" && typeof x === "string") ids.push(x);
          walk(x);
        }
    };
    walk(built);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids)
      expect(id.startsWith(BASE) || id.startsWith("https://media.6529.io/ipfs/"), id).toBe(true);
  });

  it("follows the IIIF Presentation 3.0 rules it relies on", () => {
    const isLangMap = (v: unknown): boolean =>
      !!v &&
      typeof v === "object" &&
      Object.values(v).every(
        (a) => Array.isArray(a) && a.length > 0 && a.every((s) => typeof s === "string"),
      );
    const http = /^https?:\/\//;
    const docs = [
      ...built.manifests.map((m) => m.json),
      ...built.collections.map((c) => c.json),
      built.index.json,
    ];
    for (const d of docs) {
      expect(d["@context"]).toBe("http://iiif.io/api/presentation/3/context.json");
      expect(d.id).toMatch(http);
      expect(isLangMap(d.label), d.id).toBe(true); // a Manifest or Collection must have a label
      for (const m of d.metadata) expect(isLangMap(m.label) && isLangMap(m.value), d.id).toBe(true);
      if (d.summary) expect(isLangMap(d.summary)).toBe(true);
      if (d.rights) expect(d.rights).toMatch(/^http:\/\/(creativecommons\.org|rightsstatements\.org)\//);
      for (const p of d.provider ?? []) expect(p.type === "Agent" && isLangMap(p.label)).toBe(true);
    }
    for (const { json: m } of built.manifests) {
      expect(m.items.length).toBeGreaterThan(0); // a Manifest must have at least one Canvas
      for (const c of m.items) {
        expect(c.type).toBe("Canvas");
        expect(c.id).toMatch(http);
        expect(Number.isInteger(c.width) && c.width > 0 && Number.isInteger(c.height) && c.height > 0).toBe(
          true,
        );
        for (const page of c.items) {
          expect(page.type).toBe("AnnotationPage");
          for (const a of page.items) {
            expect([a.type, a.motivation, a.target]).toEqual(["Annotation", "painting", c.id]);
            expect([a.body.type, a.body.width, a.body.height]).toEqual(["Image", c.width, c.height]);
            expect(a.body.format).toMatch(/^image\//);
          }
        }
      }
    }
    for (const { json: c } of built.collections)
      for (const i of c.items) expect(["Manifest", "Collection"]).toContain(i.type);
  });

  it("lists the images it needs measured", () => {
    expect(iiifImageNeeds(records).map((n) => [n.localId, n.cid])).toEqual([
      ["6529NM-MED-0004", "bafkreiaifvuq5udss6qvqpx2oalh7ultlzqrvfjqzudffwxjz6xossbno4"],
      ["6529NM-MED-0020", "bafkreigsr2e3pssymr6obn5as6okqe4niij4hqfubagxnn7rks2seyjlaq"],
    ]);
  });
});

describe("buildIiif rules", () => {
  const entity = (
    localId: string,
    body: Record<string, unknown>,
    extra: Partial<ProfilePayload> = {},
  ): ProfilePayload => ({
    profile: "PRV_PROFILE_V1.1",
    record_type: "PRV_ENTITY",
    kind: "work",
    subject: { ns: "example", local_id: localId },
    status: "active",
    visibility: "public",
    body,
    ...extra,
  });
  const media = (role: string, cid: string, mediaType = "image/png") => ({
    role,
    content: {
      cid,
      sha256: "0x" + "00".repeat(32),
      bytes: 10,
      media_type: mediaType,
      canonicalization: "RAW_BYTES",
    },
  });
  // The registry stores a payload under the subject ID its subject derives to.
  const rec = (payload: ProfilePayload, version = 1): IiifSourceRecord => ({
    payload,
    subjectId: profileSubjectId(payload.subject.ns, payload.record_type, payload.subject.local_id),
    version,
  });
  const opts = (sizes: [string, number, number][]) => ({
    baseUri: BASE,
    registry: REGISTRY,
    imageSizes: new Map(sizes.map(([c, w, h]) => [c, { width: w, height: h }])),
  });

  it("leaves out a payload whose values lack the profile's types, and says why", () => {
    // An object where text belongs, and a file CID with a path in it.
    const forged = entity("W-F", {
      label: { en: { "@id": "https://example.org/evil" } },
      media: [media("component", "bafkf")],
    });
    const traversal = entity("W-T", { label: { en: "T" }, media: [media("component", "../../../x")] });
    const good = entity("W-G", { label: { en: "Good" }, media: [media("component", "bafkg")] });
    const b = buildIiif(
      [rec(forged), rec(traversal), rec(good)],
      opts([
        ["bafkf", 1, 1],
        ["../../../x", 1, 1],
        ["bafkg", 1, 1],
      ]),
    );
    expect(b.manifests.map((m) => m.localId)).toEqual(["W-G"]);
    expect(b.skipped).toEqual([
      expect.objectContaining({
        localId: "W-F",
        reason: expect.stringContaining("body.label.en is not a string"),
      }),
      expect.objectContaining({
        localId: "W-T",
        reason: expect.stringContaining("body.media[0].content.cid"),
      }),
    ]);
    expect(JSON.stringify(b)).not.toContain("example.org/evil");
  });

  it("keeps text that starts with < and ends with > as text in summary, metadata and requiredStatement", () => {
    const html = '<img src="x" onerror="alert(1)">';
    const declaration: ProfilePayload = {
      profile: "PRV_PROFILE_V1.1",
      record_type: "PRV_REGISTRY",
      kind: "declaration",
      subject: { ns: "example", local_id: "REGISTRY" },
      status: "active",
      visibility: "public",
      body: { name: { en: html } },
    };
    const work = entity("W-H", {
      label: { en: html },
      description: { en: html },
      date: html,
      media: [media("component", "bafkh")],
    });
    const m = buildIiif([rec(declaration), rec(work)], opts([["bafkh", 1, 1]])).manifests[0]!.json;
    // Section 4.5 of Presentation 3.0: a value with a space after its > is text.
    expect(m.summary).toEqual({ en: [`${html} `] });
    expect(m.requiredStatement?.value).toEqual({ en: [`${html} `] });
    expect(m.metadata.find((e) => e.label["en"]?.[0] === "Date")?.value).toEqual({ none: [`${html} `] });
    // A label is never read as HTML, so it keeps its text.
    expect(m.label).toEqual({ en: [html] });
    const values = [m.summary, m.requiredStatement?.value, ...m.metadata.map((e) => e.value)];
    for (const v of values)
      for (const texts of Object.values(v ?? {}))
        for (const t of texts) expect(t.startsWith("<") && t.endsWith(">"), t).toBe(false);
  });

  it("links a documentation image and never paints it", () => {
    const work = entity("W-1", {
      label: { en: "Work" },
      media: [media("component", "bafkwork"), media("documentation", "bafkdoc")],
    });
    const b = buildIiif(
      [rec(work)],
      opts([
        ["bafkwork", 10, 20],
        ["bafkdoc", 30, 40],
      ]),
    );
    const m = b.manifests[0]!.json;
    expect(m.items).toHaveLength(1);
    expect(m.items[0]!.items[0]!.items[0]!.body.id).toBe("https://media.6529.io/ipfs/bafkwork");
    expect(m.seeAlso).toContainEqual({
      id: "https://media.6529.io/ipfs/bafkdoc",
      type: "Image",
      format: "image/png",
      label: { en: ["Documentation"] },
    });
  });

  it("makes no Manifest from documentation images alone, and says why", () => {
    const work = entity("W-2", {
      label: { en: "Only documented" },
      media: [media("documentation", "bafkdoc")],
    });
    const b = buildIiif([rec(work)], opts([["bafkdoc", 30, 40]]));
    expect(b.manifests).toEqual([]);
    expect(b.skipped).toEqual([
      { localId: "W-2", reason: "no image to paint, so no Manifest (a Manifest needs a Canvas)" },
    ]);
  });

  it("skips an image with no size and media that is not an image", () => {
    const work = entity("W-3", {
      label: { en: "Mixed" },
      media: [
        media("component", "bafknosize"),
        media("manifestation", "bafkvideo", "video/mp4"),
        media("derivative", "bafkok"),
      ],
    });
    const b = buildIiif([rec(work)], opts([["bafkok", 5, 5]]));
    expect(b.manifests[0]!.json.items).toHaveLength(1);
    expect(b.skipped).toEqual([
      { localId: "W-3", cid: "bafknosize", reason: "no width and height given for this image" },
      { localId: "W-3", cid: "bafkvideo", reason: "video/mp4 is not an image" },
    ]);
  });

  it("skips an image whose size is not a positive safe integer", () => {
    for (const [w, h] of [
      [1.5, 10],
      [10, 2.5],
      [Infinity, 10],
      [10, -Infinity],
      [0, 10],
      [10, 0],
      [-1, 10],
      [2 ** 53, 10],
      [10, Number.MAX_SAFE_INTEGER + 2],
      [NaN, 10],
    ] as const) {
      const work = entity("W-D", { label: { en: "Sized" }, media: [media("component", "bafkd")] });
      const b = buildIiif([rec(work)], opts([["bafkd", w, h]]));
      expect(b.manifests, `${w} x ${h}`).toEqual([]);
      expect(b.skipped[0], `${w} x ${h}`).toEqual({
        localId: "W-D",
        cid: "bafkd",
        reason: `width and height must be positive safe integers, got ${w} x ${h}`,
      });
    }
    const ok = buildIiif(
      [rec(entity("W-E", { label: { en: "Big" }, media: [media("component", "bafke")] }))],
      opts([["bafke", Number.MAX_SAFE_INTEGER, 1]]),
    );
    expect(ok.manifests[0]!.json.items[0]!.width).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("leaves out a payload with no subject instead of failing the build", () => {
    const work = entity("W-S", { label: { en: "Kept" }, media: [media("component", "bafks")] });
    const broken = {
      ...entity("W-X", { label: { en: "Broken" } }),
      subject: undefined,
    } as unknown as ProfilePayload;
    const b = buildIiif([rec(work), { payload: broken, subjectId: `0x${"ab".repeat(32)}`, version: 1 }], {
      ...opts([["bafks", 1, 1]]),
    });
    expect(b.manifests.map((m) => m.json.label)).toEqual([{ en: ["Kept"] }]);
    expect(b.skipped.map((s) => s.localId)).toContain("");
  });

  it("never lets a payload published under another subject stand in for the subject it claims", () => {
    const real = entity("W-I", { label: { en: "The real work" }, media: [media("component", "bafki")] });
    const fake = entity("W-I", { label: { en: "An impostor" }, media: [media("component", "bafki")] });
    const impostorId = profileSubjectId("example", "PRV_ENTITY", "W-SOMETHING-ELSE");
    const b = buildIiif(
      [rec(real), { payload: fake, subjectId: impostorId, version: 2 }],
      opts([["bafki", 1, 1]]),
    );
    expect(b.manifests.map((m) => m.json.label)).toEqual([{ en: ["The real work"] }]);
    expect(b.skipped).toContainEqual({
      localId: "W-I",
      reason: `version 2 under subject ID ${impostorId}: the payload's subject does not derive to it`,
    });
  });

  it("lets no older version stand in for a newest version that is broken", () => {
    const v1 = entity("W-B", { label: { en: "Old" }, media: [media("component", "bafkb")] });
    const subjectId = rec(v1).subjectId;
    const malformed = entity("W-B", { label: { en: { text: "New" } }, media: [media("component", "bafkb")] });
    for (const payload of [null, malformed, { ...malformed, subject: "W-B" }]) {
      const v2 = { payload: payload as unknown as ProfilePayload, subjectId, version: 2 };
      const b = buildIiif([rec(v1, 1), v2], opts([["bafkb", 1, 1]]));
      expect(b.manifests).toEqual([]);
      expect(b.skipped.some((s) => s.reason.startsWith("version 2 under subject ID"))).toBe(true);
      expect(iiifImageNeeds([rec(v1, 1), v2])).toEqual([]);
    }
  });

  it("uses only the latest public V1.1 version of an active record", () => {
    const v1 = entity("W-5", { label: { en: "Old" }, media: [media("component", "bafk5")] });
    const v2 = entity("W-5", { label: { en: "New" }, media: [media("component", "bafk5")] });
    const withdrawn = entity(
      "W-6",
      { label: { en: "Withdrawn" }, media: [media("component", "bafk5")] },
      { status: "withdrawn" },
    );
    const v10 = entity(
      "W-7",
      { label: { en: "V1.0" }, media: [media("component", "bafk5")] },
      { profile: "PRV_PROFILE_V1.0" },
    );
    const b = buildIiif([rec(v2, 2), rec(v1, 1), rec(withdrawn), rec(v10)], opts([["bafk5", 1, 1]]));
    expect(b.manifests.map((m) => m.json.label)).toEqual([{ en: ["New"] }]);
  });

  it("leaves out a subject whose latest version is sealed, whatever an older version said", () => {
    const v1 = entity("W-8", { label: { en: "Public" }, media: [media("component", "bafk8")] });
    const v2 = sealedOf(v1);
    const b = buildIiif([rec(v1, 1), rec(v2, 2)], opts([["bafk8", 1, 1]]));
    expect(b.manifests).toEqual([]);
    expect(iiifImageNeeds([rec(v1, 1), rec(v2, 2)])).toEqual([]);
  });

  it("lists each container once when membership loops, with the nested Collection's thumbnail", () => {
    // A is a member of B and B of A.
    const a = entity("A", { label: { en: "A" }, media: [media("component", "bafka")] }, { kind: "set" });
    const b = entity("B", { label: { en: "B" } }, { kind: "set" });
    const memberOf = (localId: string, source: string, target: string): ProfilePayload => ({
      profile: "PRV_PROFILE_V1.1",
      record_type: "PRV_RELATION",
      kind: "member_of",
      subject: { ns: "example", local_id: localId },
      status: "active",
      visibility: "public",
      body: {
        source: { record_type: "PRV_ENTITY", local_id: source },
        target: { record_type: "PRV_ENTITY", local_id: target },
      },
    });
    const built = buildIiif(
      [rec(a), rec(b), rec(memberOf("R1", "A", "B")), rec(memberOf("R2", "B", "A"))],
      opts([["bafka", 4, 3]]),
    );
    const byLabel = Object.fromEntries(built.collections.map((c) => [c.json.label["en"]![0]!, c.json]));
    expect(Object.keys(byLabel).sort()).toEqual(["A", "B"]);
    // A is built first and lists B's Collection. B, built inside A, lists A's Manifest and stops there.
    expect(byLabel["A"]!.items.map((i) => i.type)).toEqual(["Collection"]);
    expect(byLabel["B"]!.items.map((i) => i.type)).toEqual(["Manifest"]);
    // A's first item is B's Collection, so A shows B's thumbnail.
    expect(byLabel["A"]!.thumbnail?.[0]?.id).toBe("https://media.6529.io/ipfs/bafka");
  });

  it("puts a work in a Collection only by a membership the institution states now", () => {
    const work = entity("W-M", { label: { en: "Member" }, media: [media("component", "bafkm")] });
    const set = entity("S-M", { label: { en: "Set" } }, { kind: "set" });
    const membership = (
      extra: Partial<ProfilePayload>,
      body: Record<string, unknown> = {},
    ): ProfilePayload => ({
      profile: "PRV_PROFILE_V1.2",
      record_type: "PRV_RELATION",
      kind: "member_of",
      subject: { ns: "example", local_id: "R-M" },
      status: "active",
      visibility: "public",
      ...extra,
      body: {
        source: { record_type: "PRV_ENTITY", local_id: "W-M" },
        target: { record_type: "PRV_ENTITY", local_id: "S-M" },
        ...body,
      },
    });
    const items = (rel: ProfilePayload): string[] => {
      const built = buildIiif([rec(work), rec(set), rec(rel)], {
        ...opts([["bafkm", 1, 1]]),
        asOf: new Date("2026-12-01T00:00:00Z"),
      });
      return built.collections.flatMap((c) => c.json.items.map((i) => i.type));
    };
    expect(items(membership({}))).toEqual(["Manifest"]);
    expect(items(membership({}, { when: "2020/.." }))).toEqual(["Manifest"]);
    expect(items(membership({}, { when: "2021" }))).toEqual(["Manifest"]);
    // Disputed, withdrawn or ended, the membership puts nothing in the Collection.
    expect(items(membership({ assertion: { mode: "disputed" } }))).toEqual([]);
    expect(items(membership({ status: "withdrawn" }))).toEqual([]);
    expect(items(membership({}, { when: "2005/2020" }))).toEqual([]);
  });

  it("lists a Collection's members by display_order, then local ID, whatever the input order", () => {
    const set = entity("S-O", { label: { en: "Ordered" } }, { kind: "set" });
    const works = ["W-OA", "W-OB", "W-OC", "W-OD"].map((id) =>
      entity(id, {
        label: { en: id },
        media: [media("component", `bafk${id.toLowerCase().replace("-", "")}`)],
      }),
    );
    const membership = (id: string, source: string, order?: number): ProfilePayload => ({
      profile: "PRV_PROFILE_V1.2",
      record_type: "PRV_RELATION",
      kind: "member_of",
      subject: { ns: "example", local_id: id },
      status: "active",
      visibility: "public",
      body: {
        source: { record_type: "PRV_ENTITY", local_id: source },
        target: { record_type: "PRV_ENTITY", local_id: "S-O" },
        ...(order === undefined ? {} : { qualifier: { display_order: order } }),
      },
    });
    const input = [
      rec(set),
      ...works.map((w) => rec(w)),
      rec(membership("R-OA", "W-OA")),
      rec(membership("R-OB", "W-OB", 2)),
      rec(membership("R-OC", "W-OC", 1)),
      rec(membership("R-OD", "W-OD")),
    ];
    const sizes = opts(
      works.map(
        (w) => [`bafk${w.subject.local_id.toLowerCase().replace("-", "")}`, 1, 1] as [string, number, number],
      ),
    );
    const order = (records: IiifSourceRecord[]) =>
      buildIiif(records, sizes).collections[0]!.json.items.map((i) => i.label["en"]![0]);
    expect(order(input)).toEqual(["W-OC", "W-OB", "W-OA", "W-OD"]);
    expect(order([...input].reverse())).toEqual(["W-OC", "W-OB", "W-OA", "W-OD"]);
    // A second membership gives W-OD order 3 and a third order 0.5: the smaller wins, either way round.
    const twice = [...input, rec(membership("R-OD2", "W-OD", 3)), rec(membership("R-OD3", "W-OD", 0.5))];
    expect(order(twice)).toEqual(["W-OD", "W-OC", "W-OB", "W-OA"]);
    expect(order([...twice].reverse())).toEqual(["W-OD", "W-OC", "W-OB", "W-OA"]);
  });

  it("orders members it does not hold by their keys, as 0.7.2 did", () => {
    // Members the build does not hold have no local ID to compare, so their keys decide.
    const set = entity("S-K", { label: { en: "Keyed" } }, { kind: "set" });
    const relation = (id: string, kind: string, source: string, target: string): ProfilePayload => ({
      profile: "PRV_PROFILE_V1.2",
      record_type: "PRV_RELATION",
      kind,
      subject: { ns: "example", local_id: id },
      status: "active",
      visibility: "public",
      body: {
        source: { record_type: "PRV_ENTITY", local_id: source },
        target: { record_type: "PRV_ENTITY", local_id: target },
      },
    });
    const image = (id: string, cid: string) =>
      entity(id, { label: { en: id }, media: [media("derivative", cid)] }, { kind: "digital_object" });
    for (const [first, second] of [
      ["A", "A!B"],
      ['A"x', "A#x"],
    ] as const) {
      const input = [
        rec(set),
        rec(image("IMG-1", "bafkimga")),
        rec(image("IMG-2", "bafkimgb")),
        rec(relation("R-1", "member_of", first, "S-K")),
        rec(relation("R-2", "member_of", second, "S-K")),
        rec(relation("D-1", "documents", "IMG-1", first)),
        rec(relation("D-2", "documents", "IMG-2", second)),
      ];
      const built = buildIiif(
        input,
        opts([
          ["bafkimga", 1, 1],
          ["bafkimgb", 1, 1],
        ]),
      );
      expect(
        built.collections[0]!.json.items.map((i) => i.label["en"]![0]),
        first,
      ).toEqual(["IMG-1", "IMG-2"]);
    }
  });

  it("sets no rights from a disputed licence", () => {
    const work = entity("W-D", { label: { en: "Disputed" }, media: [media("component", "bafkd")] });
    const licence = (assertion?: { mode: string }): ProfilePayload => ({
      profile: "PRV_PROFILE_V1.2",
      record_type: "PRV_RIGHTS",
      kind: "licence",
      subject: { ns: "example", local_id: "W-D.RIGHTS.1" },
      about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: "W-D" } }],
      status: "active",
      visibility: "public",
      ...(assertion === undefined ? {} : { assertion }),
      body: {
        scope: "image_reproduction",
        status: "licensed",
        licence: { name: "CC BY 4.0", uri: "https://creativecommons.org/licenses/by/4.0/" },
      },
    });
    const rights = (l: ProfilePayload) =>
      buildIiif([rec(work), rec(l)], opts([["bafkd", 1, 1]])).manifests[0]!.json.rights;
    expect(rights(licence())).toBe("http://creativecommons.org/licenses/by/4.0/");
    expect(rights(licence({ mode: "disputed" }))).toBeUndefined();
  });

  it("refuses a provider id or homepage that is not an http(s) URI, and a homepage alone", () => {
    for (const bad of [
      REGISTRY,
      "ftp://example.org/agent",
      "https://",
      "https:///agent",
      "https://user@/agent",
      "https://user@:443/",
      "https://:8080/",
      "https://example.org/a b",
      "https://example.org/a<b>",
      "https://example.org/é",
      "https://example.org/\u0001",
    ])
      expect(() => buildIiif([], { ...opts([]), providerId: bad }), bad).toThrow(
        /providerId must be an http\(s\) URI/,
      );
    expect(() => buildIiif([], { ...opts([]), providerHomepage: "https://example.org/" })).toThrow(
      /providerHomepage needs providerId/,
    );
    expect(() =>
      buildIiif([], { ...opts([]), providerId: PROVIDER, providerHomepage: "javascript:alert(1)" }),
    ).toThrow(/providerHomepage must be an http\(s\) URI/);
    expect(buildIiif([], { ...opts([]), providerId: "http://example.org/?a=1#b" }).manifests).toEqual([]);
  });

  it("writes no provider when no registry declaration names the institution", () => {
    const work = entity("W-P", { label: { en: "Work" }, media: [media("component", "bafkp")] });
    const b = buildIiif([rec(work)], { ...opts([["bafkp", 1, 1]]), providerId: PROVIDER });
    expect(b.manifests[0]!.json.provider).toBeUndefined();
    expect(b.index.json.provider).toBeUndefined();
  });

  it("refuses limits that are not positive integers and an invalid asOf", () => {
    for (const n of [0, -1, 1.5, Infinity, NaN]) {
      expect(() => buildIiif([], { ...opts([]), maxCollectionDepth: n })).toThrow(/maxCollectionDepth/);
      expect(() => buildIiif([], { ...opts([]), maxCollectionSteps: n })).toThrow(/maxCollectionSteps/);
    }
    expect(() => buildIiif([], { ...opts([]), asOf: new Date("not a date") })).toThrow(/asOf/);
  });

  it("refuses a base URI that is not http(s) or does not end in a slash", () => {
    expect(() => buildIiif([], { ...opts([]), baseUri: "https://example.org/iiif" })).toThrow(
      /ending in "\/"/,
    );
    expect(() => buildIiif([], { ...opts([]), baseUri: "ipfs://x/" })).toThrow(/http\(s\) URI/);
    expect(() => buildIiif([], { ...opts([]), baseUri: "https://example.org/?q=/" })).toThrow(
      /http\(s\) URI/,
    );
    expect(() => buildIiif([], { ...opts([]), baseUri: "https://example.org/a\u0001/" })).toThrow(
      /http\(s\) URI/,
    );
  });

  describe("rights", () => {
    const AS_OF = new Date("2026-11-29T00:00:00Z");
    const CC_BY_NC = { name: "CC BY-NC 4.0", uri: "https://creativecommons.org/licenses/by-nc/4.0/" };
    const CC0 = { name: "CC0 1.0", uri: "https://creativecommons.org/publicdomain/zero/1.0/" };
    const IN_COPYRIGHT = { name: "In Copyright", uri: "http://rightsstatements.org/vocab/InC/1.0/" };
    let n = 0;
    beforeEach(() => {
      n = 0;
    });
    const statement = (
      body: Record<string, unknown>,
      kind = "licence",
      about = "W-R",
      role = "primary",
    ): ProfilePayload => ({
      profile: "PRV_PROFILE_V1.2",
      record_type: "PRV_RIGHTS",
      kind,
      subject: { ns: "example", local_id: `W-R.RIGHTS.${++n}` },
      about: [{ role, ref: { record_type: "PRV_ENTITY", local_id: about } }],
      status: "active",
      visibility: "public",
      body,
    });
    const reproduction = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
      scope: "image_reproduction",
      status: "licensed",
      licence: CC_BY_NC,
      ...extra,
    });
    const manifestWith = (statements: ProfilePayload[], extra: Partial<IiifOptions> = {}) => {
      const work = entity("W-R", { label: { en: "Licensed" }, media: [media("component", "bafkr")] });
      const built = buildIiif(
        [rec(work), ...statements.map((s, i) => ({ ...rec(s), cid: `bafkrights${i}` }))],
        { ...opts([["bafkr", 1, 1]]), asOf: AS_OF, ...extra },
      );
      return built.manifests[0]!.json;
    };
    const rightsRows = (m: {
      metadata: { label: Record<string, string[]>; value: Record<string, string[]> }[];
    }) => m.metadata.filter((r) => r.label["en"]?.[0] === "Rights statement").map((r) => r.value["en"]![0]!);

    it("sets rights from the one current licence to reproduce the entity's images", () => {
      const m = manifestWith([statement(reproduction())]);
      expect(m.rights).toBe("http://creativecommons.org/licenses/by-nc/4.0/");
      expect(rightsRows(m)).toEqual([
        "kind licence; scope image_reproduction; status licensed; licence CC BY-NC 4.0, " +
          "https://creativecommons.org/licenses/by-nc/4.0/; record W-R.RIGHTS.1 version 1, " +
          "https://media.6529.io/ipfs/bafkrights0",
      ]);
      expect(checks.checkIiif(m)).toEqual([]);
    });

    it.each([
      ["no valid interval", {}],
      ["a valid year", { valid: "2026" }],
      ["a valid day", { valid: "2026-11-29" }],
      ["an interval open at its end", { valid: "2020/.." }],
      ["an interval open at its start", { valid: "../2026-11-29" }],
      ["an interval ending on the moment's second", { valid: "2026-11-28T23:59:59Z/2026-11-29T00:00:00Z" }],
      ["a leap day", { valid: "2024-02-29/.." }],
      ["jurisdiction international", { jurisdiction: "international" }],
    ])("sets rights with %s", (_name, extra) => {
      const m = manifestWith([statement(reproduction(extra))]);
      expect(m.rights).toBe("http://creativecommons.org/licenses/by-nc/4.0/");
      expect(checks.checkIiif(m)).toEqual([]);
    });

    it.each([
      ["a Creative Commons public-domain tool", "https://creativecommons.org/publicdomain/zero/1.0/"],
      ["a RightsStatements.org statement", "https://rightsstatements.org/vocab/InC/1.0/"],
    ])("writes %s as its http URI", (_name, uri) => {
      const m = manifestWith([statement(reproduction({ licence: { name: "x", uri } }))]);
      expect(m.rights).toBe(uri.replace(/^https:/, "http:"));
      expect(checks.checkIiif(m)).toEqual([]);
    });

    it("is not stopped by a statement about another use", () => {
      const other = statement({ scope: "display", status: "licensed", licence: { name: "Other" } });
      expect(manifestWith([statement(reproduction()), other]).rights).toBe(
        "http://creativecommons.org/licenses/by-nc/4.0/",
      );
    });

    // With no statement on image reproduction, the one statement with a Creative Commons or
    // RightsStatements.org URI sets `rights`, whatever its scope.
    it.each([
      [
        "a licence with scope all_listed_uses",
        () => [statement(reproduction({ scope: "all_listed_uses" }))],
        "http://creativecommons.org/licenses/by-nc/4.0/",
      ],
      [
        "a licence with scope display",
        () => [statement(reproduction({ scope: "display" }))],
        "http://creativecommons.org/licenses/by-nc/4.0/",
      ],
      [
        "a copyright status with the RightsStatements.org In Copyright URI",
        () => [
          statement(
            { scope: "all_listed_uses", status: "in_copyright", licence: IN_COPYRIGHT },
            "copyright_status",
          ),
        ],
        "http://rightsstatements.org/vocab/InC/1.0/",
      ],
      [
        "a licence with status public_domain and CC0",
        () => [statement({ scope: "all_listed_uses", status: "public_domain", licence: CC0 })],
        "http://creativecommons.org/publicdomain/zero/1.0/",
      ],
      [
        "a URI beside statements without one",
        () => [
          statement({ scope: "all_listed_uses", status: "in_copyright" }, "copyright_status"),
          statement(reproduction({ scope: "all_listed_uses" })),
          statement({ scope: "display", status: "licensed", licence: { name: "Other" } }),
        ],
        "http://creativecommons.org/licenses/by-nc/4.0/",
      ],
      [
        "a copyright status on image reproduction",
        () => [
          statement(
            { scope: "image_reproduction", status: "in_copyright", licence: IN_COPYRIGHT },
            "copyright_status",
          ),
          statement(reproduction({ scope: "all_listed_uses" })),
        ],
        "http://rightsstatements.org/vocab/InC/1.0/",
      ],
    ])("sets rights from %s", (_name, make, expected) => {
      const statements = make();
      const m = manifestWith(statements);
      expect(m.rights).toBe(expected);
      expect(rightsRows(m)).toHaveLength(statements.length);
      expect(checks.checkIiif(m)).toEqual([]);
    });

    it.each([
      [
        "scope all_listed_uses without a URI",
        () => [statement(reproduction({ scope: "all_listed_uses", licence: { name: "CC BY-NC 4.0" } }))],
      ],
      [
        "a copyright status without a URI",
        () => [statement({ scope: "all_listed_uses", status: "in_copyright" }, "copyright_status")],
      ],
      [
        "a copyright status with a Creative Commons URI",
        () => [
          statement({ scope: "all_listed_uses", status: "public_domain", licence: CC0 }, "copyright_status"),
        ],
      ],
      [
        "a copyright status with status restricted",
        () => [
          statement(
            { scope: "all_listed_uses", status: "restricted", licence: IN_COPYRIGHT },
            "copyright_status",
          ),
        ],
      ],
      [
        "a licence with status in_copyright",
        () => [statement(reproduction({ scope: "all_listed_uses", status: "in_copyright" }))],
      ],
      [
        "status restricted on another scope",
        () => [statement(reproduction({ scope: "all_listed_uses", status: "restricted" }))],
      ],
      [
        "two statements with a URI and none on reproduction",
        () => [
          statement(reproduction({ scope: "all_listed_uses" })),
          statement({ scope: "display", status: "in_copyright", licence: IN_COPYRIGHT }, "copyright_status"),
        ],
      ],
      [
        "a statement on reproduction that does not count, beside a licence with a URI",
        () => [
          statement(reproduction({ licence: { name: "CC BY-NC 4.0" } })),
          statement(reproduction({ scope: "all_listed_uses" })),
        ],
      ],
      [
        "a licence on another scope whose validity has ended",
        () => [statement(reproduction({ scope: "all_listed_uses", valid: "2020/2025" }))],
      ],
      [
        "a takedown beside a licence on another scope",
        () => [
          statement(reproduction({ scope: "all_listed_uses" })),
          statement({ scope: "display", status: "restricted" }, "takedown"),
        ],
      ],
      ["kind permission", () => [statement(reproduction(), "permission")]],
      ["status restricted", () => [statement(reproduction({ status: "restricted" }))]],
      ["no licence URI", () => [statement(reproduction({ licence: { name: "CC BY-NC 4.0" } }))]],
      [
        "a licence URI outside Creative Commons and RightsStatements.org",
        () => [statement(reproduction({ licence: { name: "x", uri: "https://example.org/licence" } }))],
      ],
      [
        "a Creative Commons page that is not a licence",
        () => [
          statement(reproduction({ licence: { name: "x", uri: "https://creativecommons.org/about/" } })),
        ],
      ],
      ["a validity that has ended", () => [statement(reproduction({ valid: "2020/2025" }))]],
      ["a validity that has not begun", () => [statement(reproduction({ valid: "2027-01/.." }))]],
      ["an uncertain validity", () => [statement(reproduction({ valid: "2020?/.." }))]],
      ["unspecified digits", () => [statement(reproduction({ valid: "202X/.." }))]],
      ["a season", () => [statement(reproduction({ valid: "2026-24" }))]],
      ["a lone open end", () => [statement(reproduction({ valid: ".." }))]],
      ["a reversed interval", () => [statement(reproduction({ valid: "2030/2020" }))]],
      ["a day that does not exist", () => [statement(reproduction({ valid: "2023-02-29/.." }))]],
      ["a jurisdiction", () => [statement(reproduction({ jurisdiction: "US" }))]],
      ["two statements on reproduction", () => [statement(reproduction()), statement(reproduction())]],
      [
        "a takedown about the entity",
        () => [statement(reproduction()), statement({ scope: "display", status: "restricted" }, "takedown")],
      ],
      [
        "a restriction about the entity",
        () => [
          statement(reproduction()),
          statement({ scope: "commercial_use", status: "restricted" }, "restriction"),
        ],
      ],
    ])("sets no rights with %s, and lists every statement", (_name, make) => {
      const statements = make();
      const m = manifestWith(statements);
      expect(m.rights).toBeUndefined();
      expect(rightsRows(m)).toHaveLength(statements.length);
      expect(checks.checkIiif(m)).toEqual([]);
    });

    it("finds a statement that names the entity by its registry and subject ID, and a pin only to its version", () => {
      const byChain = (
        body: Record<string, unknown>,
        kind: string,
        ref: Record<string, unknown>,
      ): ProfilePayload => ({
        ...statement(body, kind),
        about: [
          {
            role: "primary",
            ref: {
              registry: REGISTRY.toUpperCase(),
              subject: W_R_ID.toUpperCase().replace("0X", "0x"),
              ...ref,
            },
          },
        ],
      });
      const restriction = { scope: "commercial_use", status: "restricted" };
      // A restriction that names the work by registry and subject blocks the licence.
      const blocked = manifestWith([statement(reproduction()), byChain(restriction, "restriction", {})]);
      expect(blocked.rights).toBeUndefined();
      expect(rightsRows(blocked)).toHaveLength(2);
      // A licence in that form applies as a subject reference would.
      expect(manifestWith([byChain(reproduction(), "licence", {})]).rights).toBe(
        "http://creativecommons.org/licenses/by-nc/4.0/",
      );
      // A pin applies only to the version and digest it names; the work here carries no digest.
      expect(manifestWith([byChain(reproduction(), "licence", { version: 1, digest: "0x01" })]).rights).toBe(
        undefined,
      );
      // Another registry's subject is another thing.
      const elsewhere: ProfilePayload = {
        ...statement(restriction, "restriction"),
        about: [{ role: "primary", ref: { registry: `${REGISTRY.slice(0, -1)}0`, subject: W_R_ID } }],
      };
      expect(manifestWith([statement(reproduction()), elsewhere]).rights).toBe(
        "http://creativecommons.org/licenses/by-nc/4.0/",
      );
    });

    it("resolves a pin written as the schema writes it, with the version's hash algorithm", () => {
      const digest = `0x${"ab".repeat(32)}`;
      const build = (statements: ProfilePayload[]) => {
        const work = entity("W-R", { label: { en: "Licensed" }, media: [media("component", "bafkr")] });
        return buildIiif(
          [
            { ...rec(work), digest, digestAlgorithm: 1 },
            ...statements.map((s, i) => ({ ...rec(s), cid: `bafkrights${i}` })),
          ],
          { ...opts([["bafkr", 1, 1]]), asOf: AS_OF },
        ).manifests[0]!.json;
      };
      const pinned = (body: Record<string, unknown>, kind: string, pin: string): ProfilePayload => ({
        ...statement(body, kind),
        about: [{ role: "primary", ref: { registry: REGISTRY, subject: W_R_ID, version: 1, digest: pin } }],
      });
      const restriction = { scope: "commercial_use", status: "restricted" };
      // A restriction pinned to the work in the schema's own form blocks the licence.
      expect(
        build([statement(reproduction()), pinned(restriction, "restriction", `keccak256:${digest}`)]).rights,
      ).toBe(undefined);
      // A licence pinned that way applies; so does one with a bare digest, as earlier callers wrote it.
      expect(build([pinned(reproduction(), "licence", `keccak256:${digest}`)]).rights).toBe(
        "http://creativecommons.org/licenses/by-nc/4.0/",
      );
      expect(build([pinned(reproduction(), "licence", digest)]).rights).toBe(
        "http://creativecommons.org/licenses/by-nc/4.0/",
      );
      // A prefix that names another algorithm, or none the registry has, does not resolve.
      expect(build([pinned(reproduction(), "licence", `sha256:${digest}`)]).rights).toBeUndefined();
      expect(build([pinned(reproduction(), "licence", `md5:${digest}`)]).rights).toBeUndefined();
    });

    it("names the scope, status, licence, validity, jurisdiction and record of a statement it does not apply", () => {
      const m = manifestWith([
        statement(reproduction({ scope: "all_listed_uses", valid: "2020/..", jurisdiction: "GB" })),
      ]);
      expect(m.rights).toBeUndefined();
      expect(rightsRows(m)).toEqual([
        "kind licence; scope all_listed_uses; status licensed; licence CC BY-NC 4.0, " +
          "https://creativecommons.org/licenses/by-nc/4.0/; valid 2020/..; jurisdiction GB; " +
          "record W-R.RIGHTS.1 version 1, https://media.6529.io/ipfs/bafkrights0",
      ]);
    });

    it.each([
      ["a sealed stub that names the entity", sealedOf],
      [
        "a record under profile V1.0",
        (p: ProfilePayload): ProfilePayload => ({ ...p, profile: "PRV_PROFILE_V1.0" }),
      ],
    ])("sets no rights beside %s, whose body it does not read, and lists it", (_name, change) => {
      const licence = statement(reproduction());
      const hidden = change(statement({ scope: "display", status: "licensed" }));
      const m = manifestWith([licence, hidden]);
      expect(m.rights).toBeUndefined();
      expect(rightsRows(m)[1]).toBe(
        `kind licence; visibility ${hidden.visibility}; profile ${hidden.profile}; body not read; ` +
          "record W-R.RIGHTS.2 version 1, https://media.6529.io/ipfs/bafkrights1",
      );
      expect(checks.checkIiif(m)).toEqual([]);
    });

    // A statement whose payload `payloadShapeProblem` refuses maps to nothing, but it still says
    // that a statement exists. Toolkit 0.5.2 to 0.5.4 left it out, so a licence beside it set rights.
    describe("a statement whose payload lacks the profile's types", () => {
      const build = (statements: ProfilePayload[]) => {
        const work = entity("W-R", { label: { en: "Licensed" }, media: [media("component", "bafkr")] });
        return buildIiif([rec(work), ...statements.map((s, i) => ({ ...rec(s), cid: `bafkrights${i}` }))], {
          ...opts([["bafkr", 1, 1]]),
          asOf: AS_OF,
        });
      };
      const LICENCE_ROW =
        "kind licence; scope image_reproduction; status licensed; licence CC BY-NC 4.0, " +
        "https://creativecommons.org/licenses/by-nc/4.0/; record W-R.RIGHTS.1 version 1, " +
        "https://media.6529.io/ipfs/bafkrights0";

      it("sets no rights beside a takedown with a malformed body, and lists the takedown unread", () => {
        const licence = statement(reproduction());
        // `terms` is a language map; text there fails the shape check.
        const takedown = statement(
          { scope: "image_reproduction", status: "restricted", terms: "Withdrawn at the artist's request" },
          "takedown",
        );
        const b = build([licence, takedown]);
        const m = b.manifests[0]!.json;
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toEqual([
          LICENCE_ROW,
          "kind takedown; payload without the profile's types; body not read; " +
            "record W-R.RIGHTS.2 version 1, https://media.6529.io/ipfs/bafkrights1",
        ]);
        expect(b.skipped).toEqual([
          expect.objectContaining({
            localId: "W-R.RIGHTS.2",
            reason: expect.stringContaining("body.terms is not an object"),
          }),
        ]);
        expect(JSON.stringify(b)).not.toContain("artist's request");
        expect(checks.checkIiif(m)).toEqual([]);
      });

      it("sets no rights beside a takedown whose subject breaks the profile's rules, and lists it unread", () => {
        // A local ID with a space breaks the profile's subject rules. The subject ID is that
        // subject's hash, so the takedown still says it exists, and its body is not read.
        const licence = statement(reproduction());
        const takedown: ProfilePayload = {
          ...statement({ scope: "image_reproduction", status: "restricted" }, "takedown"),
          subject: { ns: "example", local_id: "W-R.RIGHTS 2" },
        };
        const b = build([licence, takedown]);
        const m = b.manifests[0]!.json;
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toHaveLength(2);
        expect(rightsRows(m)).toContain(LICENCE_ROW);
        expect(rightsRows(m)).toContain(
          "kind takedown; subject outside the profile's rules; body not read; " +
            "record W-R.RIGHTS 2 version 1, https://media.6529.io/ipfs/bafkrights1",
        );
        expect(checks.checkIiif(m)).toEqual([]);
      });

      it("sets no rights beside a takedown whose record type is written in another case", () => {
        // The subject ID lowercases the record type, so PRV_Rights names the same subject as
        // PRV_RIGHTS, and the record type breaks the profile's rules.
        const licence = statement(reproduction());
        const takedown: ProfilePayload = {
          ...statement({ scope: "image_reproduction", status: "restricted" }, "takedown"),
          record_type: "PRV_Rights",
        };
        const b = build([licence, takedown]);
        const m = b.manifests[0]!.json;
        expect(m.rights).toBeUndefined();
        expect(b.skipped).toContainEqual(
          expect.objectContaining({
            localId: "W-R.RIGHTS.2",
            reason: expect.stringContaining(`breaks the profile's rules: The record type "PRV_Rights"`),
          }),
        );
        expect(rightsRows(m)).toContain(
          "kind takedown; subject outside the profile's rules; body not read; " +
            "record W-R.RIGHTS.2 version 1, https://media.6529.io/ipfs/bafkrights1",
        );
      });

      it("sets no rights beside a takedown whose reference writes the work's record type in another case", () => {
        const licence = statement(reproduction());
        const takedown: ProfilePayload = {
          ...statement({ scope: "image_reproduction", status: "restricted" }, "takedown"),
          about: [{ role: "primary", ref: { record_type: "PRV_Entity", local_id: "W-R" } }],
        };
        expect(build([licence, takedown]).manifests[0]!.json.rights).toBeUndefined();
      });

      it("sets no rights beside a takedown whose subject breaks the rules and that gives no status", () => {
        const licence = statement(reproduction());
        const { status: _status, ...noStatus } = statement(
          { scope: "image_reproduction", status: "restricted" },
          "takedown",
        );
        const takedown = {
          ...noStatus,
          subject: { ns: "example", local_id: "W-R.RIGHTS 2" },
        } as ProfilePayload;
        const m = build([licence, takedown]).manifests[0]!.json;
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toHaveLength(2);
      });

      it("sets no rights from a licence whose subject breaks the rules, and reads none of its body", () => {
        const licence: ProfilePayload = {
          ...statement(reproduction()),
          subject: { ns: "example", local_id: "W-R.RIGHTS 1" },
        };
        const m = build([licence]).manifests[0]!.json;
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toEqual([
          "kind licence; subject outside the profile's rules; body not read; " +
            "record W-R.RIGHTS 1 version 1, https://media.6529.io/ipfs/bafkrights0",
        ]);
      });

      it.each([
        [
          "a restriction whose terms hold a number",
          () =>
            statement({ scope: "commercial_use", status: "restricted", terms: { en: 42 } }, "restriction"),
          "kind restriction",
        ],
        [
          "a takedown whose status is not text",
          () => ({ ...statement({ scope: "display" }, "takedown"), status: 1 as unknown as string }),
          "kind takedown",
        ],
        [
          "a statement whose kind is not text",
          () => ({ ...statement({ scope: "display" }), kind: ["takedown"] as unknown as string }),
          "kind not read",
        ],
        [
          "a second licence whose licence is text",
          () => statement(reproduction({ scope: "display", licence: "CC BY 4.0" })),
          "kind licence",
        ],
        [
          "a restriction whose about reference carries a field the profile does not give",
          () => ({
            ...statement({ scope: "display", status: "restricted" }, "restriction"),
            about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: "W-R", note: "x" } }],
          }),
          "kind restriction",
        ],
      ])("sets no rights beside %s", (_name, make, kind) => {
        const b = build([statement(reproduction()), make()]);
        const m = b.manifests[0]!.json;
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toEqual([
          LICENCE_ROW,
          `${kind}; payload without the profile's types; body not read; ` +
            "record W-R.RIGHTS.2 version 1, https://media.6529.io/ipfs/bafkrights1",
        ]);
        expect(b.skipped).toHaveLength(1);
      });

      it("reads one parsed with the profile's JSON parser, whose objects have no prototype", () => {
        const licence = statement(reproduction());
        const takedown = parseProfileJson(
          JSON.stringify({
            ...statement({ scope: "display", status: "restricted" }, "takedown"),
            kind: { "@id": "https://example.org/evil" },
          }),
        ) as unknown as ProfilePayload;
        const b = build([licence, takedown]);
        expect(b.manifests[0]!.json.rights).toBeUndefined();
        expect(rightsRows(b.manifests[0]!.json)[1]).toMatch(/^kind not read; payload without/);
        expect(JSON.stringify(b)).not.toContain("example.org/evil");
      });

      it("counts none that reads as withdrawn, superseded or disputed", () => {
        const malformed = { scope: "display", terms: "x" };
        for (const change of [
          { status: "withdrawn" },
          { status: "superseded" },
          { assertion: { mode: "disputed" } },
        ]) {
          n = 0;
          const m = build([statement(reproduction()), { ...statement(malformed, "takedown"), ...change }])
            .manifests[0]!.json;
          expect(m.rights).toBe("http://creativecommons.org/licenses/by-nc/4.0/");
          expect(rightsRows(m)).toEqual([LICENCE_ROW]);
        }
      });
    });

    it("reads only the latest version of a statement", () => {
      const work = entity("W-R", { label: { en: "Licensed" }, media: [media("component", "bafkr")] });
      const v1 = statement(reproduction());
      const build = (v2: ProfilePayload) =>
        buildIiif([rec(work), rec(v1, 1), rec(v2, 2)], {
          ...opts([["bafkr", 1, 1]]),
          asOf: AS_OF,
        }).manifests[0]!.json;
      // Version 2 is sealed: version 1 is superseded, and version 2's body is not read.
      const sealed = build(sealedOf(v1));
      expect(sealed.rights).toBeUndefined();
      expect(rightsRows(sealed)).toEqual([
        "kind licence; visibility sealed; profile PRV_PROFILE_V1.2; body not read; record W-R.RIGHTS.1 version 2",
      ]);
      // Version 2 is withdrawn: no statement is left.
      const withdrawn = build({ ...v1, status: "withdrawn" });
      expect(withdrawn.rights).toBeUndefined();
      expect(rightsRows(withdrawn)).toEqual([]);
      // Version 2 restates the licence: it counts.
      expect(build({ ...v1 }).rights).toBe("http://creativecommons.org/licenses/by-nc/4.0/");
    });

    it("reads only statements whose primary subject is the entity", () => {
      const m = manifestWith([statement(reproduction(), "licence", "W-R", "related")]);
      expect(m.rights).toBeUndefined();
      expect(rightsRows(m)).toEqual([]);
    });

    describe("a digital object that documents a work", () => {
      // MED-R holds the image; the works hold none, so MED-R's is the only Manifest.
      const image = entity(
        "MED-R",
        { label: { en: "Image record" }, media: [media("derivative", "bafkmed")] },
        { kind: "digital_object" },
      );
      const work = (id: string) => entity(id, { label: { en: `Work ${id}` } });
      const relation = (id: string, target: string, recordType = "PRV_ENTITY"): ProfilePayload => ({
        profile: "PRV_PROFILE_V1.2",
        record_type: "PRV_RELATION",
        kind: "documents",
        subject: { ns: "example", local_id: id },
        status: "active",
        visibility: "public",
        body: {
          source: { record_type: "PRV_ENTITY", local_id: "MED-R" },
          target: { record_type: recordType, local_id: target },
        },
      });
      const build = (others: ProfilePayload[], statements: ProfilePayload[]) => {
        const built = buildIiif(
          [
            rec(image),
            ...others.map((o) => rec(o)),
            ...statements.map((s, i) => ({ ...rec(s), cid: `bafkrights${i}` })),
          ],
          { ...opts([["bafkmed", 1, 1]]), asOf: AS_OF },
        );
        expect(built.manifests.map((f) => f.localId)).toEqual(["MED-R"]);
        return built.manifests[0]!.json;
      };
      const inCopyright = (about = "W-R") =>
        statement(
          { scope: "all_listed_uses", status: "in_copyright", licence: IN_COPYRIGHT },
          "copyright_status",
          about,
        );

      it("takes the rights of the one work it documents, and lists the work's statements", () => {
        const m = build([work("W-R"), relation("REL-1", "W-R")], [inCopyright()]);
        expect(m.rights).toBe("http://rightsstatements.org/vocab/InC/1.0/");
        expect(m.metadata.find((r) => r.label["en"]?.[0] === "Documents")?.value).toEqual({
          en: ["Work W-R"],
        });
        expect(rightsRows(m)).toEqual([
          "kind copyright_status; scope all_listed_uses; status in_copyright; licence In Copyright, " +
            "http://rightsstatements.org/vocab/InC/1.0/; record W-R.RIGHTS.1 version 1, " +
            "https://media.6529.io/ipfs/bafkrights0",
        ]);
        expect(checks.checkIiif(m)).toEqual([]);
      });

      it("takes a public-domain dedication of the work", () => {
        const cc0 = statement({ scope: "all_listed_uses", status: "public_domain", licence: CC0 });
        expect(build([work("W-R"), relation("REL-1", "W-R")], [cc0]).rights).toBe(
          "http://creativecommons.org/publicdomain/zero/1.0/",
        );
      });

      it("sets no rights when it documents two works, and lists neither's statements", () => {
        const m = build(
          [work("W-R"), work("W-S"), relation("REL-1", "W-R"), relation("REL-2", "W-S")],
          [inCopyright("W-R"), inCopyright("W-S")],
        );
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toEqual([]);
      });

      it("counts only the entities it documents", () => {
        const m = build(
          [work("W-R"), relation("REL-1", "W-R"), relation("REL-2", "EV-1", "PRV_EVENT")],
          [inCopyright()],
        );
        expect(m.rights).toBe("http://rightsstatements.org/vocab/InC/1.0/");
      });

      it("sets no rights when a takedown about the work stands beside its licence", () => {
        const m = build(
          [work("W-R"), relation("REL-1", "W-R")],
          [
            statement(reproduction({ scope: "all_listed_uses" })),
            statement({ scope: "display", status: "restricted" }, "takedown"),
          ],
        );
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toHaveLength(2);
        expect(checks.checkIiif(m)).toEqual([]);
      });

      it("reads only its own statements when it has any", () => {
        const ofWork = inCopyright();
        const own = statement(
          { scope: "display", status: "licensed", licence: { name: "Other" } },
          "licence",
          "MED-R",
        );
        const m = build([work("W-R"), relation("REL-1", "W-R")], [ofWork, own]);
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toEqual([
          "kind licence; scope display; status licensed; licence Other; record W-R.RIGHTS.2 version 1, " +
            "https://media.6529.io/ipfs/bafkrights1",
        ]);
      });

      it("reads no work through a disputed or withdrawn relation", () => {
        for (const change of [{ assertion: { mode: "disputed" } }, { status: "withdrawn" }]) {
          const m = build([work("W-R"), { ...relation("REL-1", "W-R"), ...change }], [inCopyright()]);
          expect(m.rights).toBeUndefined();
          expect(rightsRows(m)).toEqual([]);
        }
      });

      it("sets no rights beside a takedown about the work whose payload lacks the profile's types", () => {
        const takedown = statement({ scope: "display", status: "restricted", terms: "x" }, "takedown");
        const m = build([work("W-R"), relation("REL-1", "W-R")], [inCopyright(), takedown]);
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toHaveLength(2);
      });

      // A `documents` relation whose payload lacks the profile's types: its `qualifier`, an object
      // in the profile, is text.
      const unread = (id: string, target: unknown): ProfilePayload => {
        const r = relation(id, "");
        return { ...r, body: { ...r.body, target, qualifier: "x" } };
      };
      const ref = (localId: string, recordType = "PRV_ENTITY") => ({
        record_type: recordType,
        local_id: localId,
      });

      it.each([
        ["documents a second work", ref("W-S")],
        ["has a target it cannot read", { local_id: "W-S" }],
      ])("sets no rights when a relation it cannot read %s", (_name, target) => {
        const m = build(
          [work("W-R"), work("W-S"), relation("REL-1", "W-R"), unread("REL-2", target)],
          [inCopyright("W-R")],
        );
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toEqual([]);
      });

      it("still reads the work beside a relation it cannot read that names the same work or a non-entity", () => {
        for (const target of [ref("W-R"), ref("EV-1", "PRV_EVENT")]) {
          const m = build([work("W-R"), relation("REL-1", "W-R"), unread("REL-2", target)], [inCopyright()]);
          expect(m.rights).toBe("http://rightsstatements.org/vocab/InC/1.0/");
        }
      });

      it("sets no rights when a relation documents, by subject ID, a work whose subject breaks the rules", () => {
        const id = profileSubjectId("example", "PRV_ENTITY", "W 2");
        const r = relation("REL-2", "");
        const bySubjectId: ProfilePayload = {
          ...r,
          body: { ...r.body, target: { registry: REGISTRY, subject: id } },
        };
        const m = build(
          [work("W-R"), work("W 2"), relation("REL-1", "W-R"), bySubjectId],
          [inCopyright("W-R")],
        );
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toEqual([]);
        // The second work is named by the registry and its subject ID; no text comes from its record.
        const documents = JSON.stringify(m.metadata.find((x) => x.label["en"]?.[0] === "Documents"));
        expect(documents).toContain(`${REGISTRY} ${id}`);
        expect(documents).not.toContain("W 2");
      });

      it("sets no rights when a relation typed in another case documents a second work", () => {
        const typed: ProfilePayload = { ...relation("REL-2", "W-S"), record_type: "PRV_Relation" };
        const m = build([work("W-R"), work("W-S"), relation("REL-1", "W-R"), typed], [inCopyright("W-R")]);
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toEqual([]);
      });

      it("sets no rights when a relation whose subject breaks the rules documents a second work", () => {
        const outside: ProfilePayload = {
          ...relation("REL-2", "W-S"),
          subject: { ns: "example", local_id: "REL 2" },
        };
        const m = build([work("W-R"), work("W-S"), relation("REL-1", "W-R"), outside], [inCopyright("W-R")]);
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toEqual([]);
      });

      it("reads no work through a relation it cannot read alone", () => {
        const m = build([work("W-R"), unread("REL-1", ref("W-R"))], [inCopyright()]);
        expect(m.rights).toBeUndefined();
        expect(rightsRows(m)).toEqual([]);
      });
    });

    it("judges validity at asOf", () => {
      const s = statement(reproduction({ valid: "2020/2025" }));
      expect(manifestWith([s], { asOf: new Date("2025-12-31T23:59:59Z") }).rights).toBeDefined();
      expect(manifestWith([s], { asOf: new Date("2026-01-01T00:00:00Z") }).rights).toBeUndefined();
    });

    it("never sets a Collection's rights, and lists its statements", () => {
      const set = entity(
        "S-R",
        { label: { en: "Set" }, members: [{ record_type: "PRV_ENTITY", local_id: "W-R" }] },
        { kind: "set" },
      );
      const work = entity("W-R", { label: { en: "Work" }, media: [media("component", "bafkr")] });
      const b = buildIiif([rec(set), rec(work), rec(statement(reproduction(), "licence", "S-R"))], {
        ...opts([["bafkr", 1, 1]]),
        asOf: AS_OF,
      });
      const c = b.collections[0]!.json;
      expect(c.rights).toBeUndefined();
      expect(rightsRows(c)).toHaveLength(1);
      expect(checks.checkIiif(c)).toEqual([]);
    });
  });

  describe("the Collection walk", () => {
    // C1 holds C2, ..., the last holds W, which has an image. `reverse` lists the records bottom up.
    const chain = (length: number, reverse = false): IiifSourceRecord[] => {
      const recs: IiifSourceRecord[] = [];
      for (let i = 1; i <= length; i++) {
        const next = i < length ? `C${i + 1}` : "W";
        const body = { label: { en: `C${i}` }, members: [{ record_type: "PRV_ENTITY", local_id: next }] };
        recs.push(rec(entity(`C${i}`, body, { kind: "set" })));
      }
      recs.push(rec(entity("W", { label: { en: "W" }, media: [media("component", "bafkw")] })));
      return reverse ? recs.reverse() : recs;
    };
    const sizes = opts([["bafkw", 2, 2]]);
    const labels = (b: IiifBuild): string[] => b.collections.map((c) => c.json.label["en"]![0]!).sort();
    // Every Collection listed anywhere is one the build wrote.
    const referencesResolve = (b: IiifBuild): void => {
      const written = new Set([...b.collections, ...b.manifests].map((f) => f.json.id));
      for (const c of [...b.collections.map((f) => f.json), b.index.json])
        for (const i of c.items) expect(written.has(i.id), i.id).toBe(true);
    };

    it("nests a chain 20,000 Collections deep without exhausting the call stack", () => {
      const b = buildIiif(chain(20_000), { ...sizes, maxCollectionDepth: 20_000 });
      expect(b.collections).toHaveLength(20_000);
      expect(b.skipped).toEqual([]);
      const first = b.collections.find((c) => c.localId === "C1")!.json;
      expect(first.items).toEqual([
        {
          id: `${BASE}collection/${profileSubjectId("example", "PRV_ENTITY", "C2")}.json`,
          type: "Collection",
          label: { en: ["C2"] },
        },
      ]);
      expect(first.thumbnail?.[0]?.id).toBe("https://media.6529.io/ipfs/bafkw");
    });

    it.each([false, true])(
      "leaves out every Collection that would nest deeper than maxCollectionDepth (records reversed: %s)",
      (reverse) => {
        const b = buildIiif(chain(10, reverse), { ...sizes, maxCollectionDepth: 4 });
        expect(labels(b)).toEqual(["C10", "C7", "C8", "C9"]);
        expect(b.skipped.map((s) => s.localId).sort()).toEqual(["C1", "C2", "C3", "C4", "C5", "C6"]);
        for (const s of b.skipped) expect(s.reason).toBe("its Collections would nest more than 4 deep");
        referencesResolve(b);
        for (const d of resources(b)) expect(checks.checkIiif(d), d.id).toEqual([]);
      },
    );

    it("nests 32 Collections deep by default", () => {
      const b = buildIiif(chain(40), sizes);
      expect(b.collections).toHaveLength(32);
      expect(b.skipped).toHaveLength(8);
    });

    it("stops at maxCollectionSteps and writes no incomplete Collection", () => {
      // S1 lists three works; S2 lists a hundred, so the walk runs out inside it.
      const ref = (id: string) => ({ record_type: "PRV_ENTITY", local_id: id });
      const works = Array.from({ length: 103 }, (_, i) =>
        rec(entity(`W${i}`, { label: { en: `W${i}` }, media: [media("component", `bafk${i}`)] })),
      );
      const s1 = entity(
        "S1",
        { label: { en: "S1" }, members: [0, 1, 2].map((i) => ref(`W${i}`)) },
        { kind: "set" },
      );
      const s2 = entity(
        "S2",
        { label: { en: "S2" }, members: Array.from({ length: 100 }, (_, i) => ref(`W${i + 3}`)) },
        { kind: "set" },
      );
      const s3 = entity("S3", { label: { en: "S3" }, members: [ref("W0")] }, { kind: "set" });
      const b = buildIiif([rec(s1), rec(s2), rec(s3), ...works], {
        ...opts(works.map((_, i) => [`bafk${i}`, 1, 1] as [string, number, number])),
        maxCollectionSteps: 50,
      });
      expect(labels(b)).toEqual(["S1"]);
      expect(b.collections[0]!.json.items).toHaveLength(3);
      expect(b.skipped).toEqual([
        {
          localId: "S2",
          reason: "the Collection walk reached its limit of 50 lookups before this Collection was complete",
        },
        {
          localId: "S3",
          reason: "the Collection walk reached its limit of 50 lookups before this Collection was complete",
        },
      ]);
      expect(b.manifests).toHaveLength(103);
      referencesResolve(b);
      for (const d of resources(b)) expect(checks.checkIiif(d), d.id).toEqual([]);
    });

    it("counts repeated lookups, so shared documenting records cannot multiply the work", () => {
      // 300 sets each list the same 300 members, all documented by one record: 90,000 member
      // lookups and as many documenting lookups without a limit.
      const ref = (id: string) => ({ record_type: "PRV_ENTITY", local_id: id });
      const members = Array.from({ length: 300 }, (_, i) => ref(`M${i}`));
      const recs: IiifSourceRecord[] = [
        rec(entity("D", { label: { en: "D" }, media: [media("component", "bafkdd")] })),
      ];
      for (let i = 0; i < 300; i++) {
        recs.push(rec(entity(`S${i}`, { label: { en: `S${i}` }, members }, { kind: "set" })));
        recs.push(rec(entity(`M${i}`, { label: { en: `M${i}` } })));
        recs.push({
          payload: {
            profile: "PRV_PROFILE_V1.1",
            record_type: "PRV_RELATION",
            kind: "documents",
            subject: { ns: "example", local_id: `R${i}` },
            status: "active",
            visibility: "public",
            body: { source: ref("D"), target: ref(`M${i}`) },
          },
          subjectId: profileSubjectId("example", "PRV_RELATION", `R${i}`),
          version: 1,
        });
      }
      // Each set costs 600 lookups: 300 members and 300 lookups of the same documenting record. The
      // member lookups alone, 90,000, would fit in 100,000; with the repeats, 166 sets do.
      const b = buildIiif(recs, { ...opts([["bafkdd", 1, 1]]), maxCollectionSteps: 100_000 });
      expect(b.collections).toHaveLength(166);
      expect(b.skipped).toHaveLength(134);
      for (const c of b.collections) expect(c.json.items).toHaveLength(1);
      referencesResolve(b);
      for (const c of b.collections) expect(checks.checkIiif(c.json), c.json.id).toEqual([]);
    });
  });
});

describe("buildIiif on profile V1.2 vocabulary terms", () => {
  it("reads a V1.2 work and lists its classification, materials and techniques", () => {
    const payload = {
      profile: "PRV_PROFILE_V1.2",
      record_type: "PRV_ENTITY",
      kind: "work",
      subject: { ns: "example", local_id: "W-12" },
      status: "active",
      visibility: "public",
      body: {
        label: { en: "Classified" },
        classified_as: ["http://vocab.getty.edu/aat/300266042"],
        materials: ["http://vocab.getty.edu/aat/300028566"],
        techniques: ["http://vocab.getty.edu/aat/300054641"],
        media: [
          {
            role: "component",
            content: {
              cid: "bafkreidd",
              sha256: "0x" + "00".repeat(32),
              bytes: 10,
              media_type: "image/png",
              canonicalization: "RAW_BYTES",
            },
          },
        ],
      },
    } as unknown as ProfilePayload;
    const out = buildIiif(
      [{ payload, subjectId: profileSubjectId("example", "PRV_ENTITY", "W-12"), version: 1 }],
      {
        baseUri: BASE,
        registry: REGISTRY,
        imageSizes: new Map([["bafkreidd", { width: 10, height: 20 }]]),
      },
    );
    expect(out.manifests).toHaveLength(1);
    const md = out.manifests[0]!.json.metadata;
    const row = (label: string) => md.find((m) => Object.values(m.label).flat().includes(label))?.value;
    expect(row("Classification")).toEqual({ none: ["http://vocab.getty.edu/aat/300266042"] });
    expect(row("Material")).toEqual({ none: ["http://vocab.getty.edu/aat/300028566"] });
    expect(row("Technique")).toEqual({ none: ["http://vocab.getty.edu/aat/300054641"] });
  });
});
