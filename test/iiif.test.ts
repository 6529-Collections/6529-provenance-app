// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cidToString, rawCidV1 } from "../src/cid.js";
import {
  buildIiif,
  iiifImageNeeds,
  imageSize,
  type IiifSourceRecord,
  type ProfilePayload,
} from "../src/iiif.js";

const DIR = new URL("./fixtures/iiif/", import.meta.url);
const REGISTRY = "eip155:11155111:0x10e1c00d13c9281d9aed0c8581c41fea95c2bc03";
const BASE = "https://example.org/iiif/";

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
    expect(take.provider?.[0]?.id).toBe(REGISTRY);
    expect(take.seeAlso?.[0]).toMatchObject({ type: "Dataset", format: "application/json" });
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
      expect(id.startsWith(BASE) || id.startsWith("https://media.6529.io/ipfs/") || id === REGISTRY, id).toBe(
        true,
      );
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
  const rec = (payload: ProfilePayload, subjectId: string, version = 1): IiifSourceRecord => ({
    payload,
    subjectId,
    version,
  });
  const opts = (sizes: [string, number, number][]) => ({
    baseUri: BASE,
    registry: REGISTRY,
    imageSizes: new Map(sizes.map(([c, w, h]) => [c, { width: w, height: h }])),
  });

  it("links a documentation image and never paints it", () => {
    const work = entity("W-1", {
      label: { en: "Work" },
      media: [media("component", "bafkwork"), media("documentation", "bafkdoc")],
    });
    const b = buildIiif(
      [rec(work, "0x01")],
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
    const b = buildIiif([rec(work, "0x02")], opts([["bafkdoc", 30, 40]]));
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
    const b = buildIiif([rec(work, "0x03")], opts([["bafkok", 5, 5]]));
    expect(b.manifests[0]!.json.items).toHaveLength(1);
    expect(b.skipped).toEqual([
      { localId: "W-3", cid: "bafknosize", reason: "no width and height given for this image" },
      { localId: "W-3", cid: "bafkvideo", reason: "video/mp4 is not an image" },
    ]);
  });

  it("takes rights from an active licence about the entity, as a Creative Commons http URI", () => {
    const work = entity("W-4", { label: { en: "Licensed" }, media: [media("component", "bafk4")] });
    const rights: ProfilePayload = {
      profile: "PRV_PROFILE_V1.1",
      record_type: "PRV_RIGHTS",
      kind: "licence",
      subject: { ns: "example", local_id: "W-4.RIGHTS" },
      about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: "W-4" } }],
      status: "active",
      visibility: "public",
      body: {
        scope: "all_listed_uses",
        status: "licensed",
        licence: { name: "CC BY-NC 4.0", uri: "https://creativecommons.org/licenses/by-nc/4.0/" },
      },
    };
    const m = buildIiif([rec(work, "0x04"), rec(rights, "0x44")], opts([["bafk4", 1, 1]])).manifests[0]!.json;
    expect(m.rights).toBe("http://creativecommons.org/licenses/by-nc/4.0/");
    expect(m.metadata).toContainEqual({
      label: { en: ["Licence"] },
      value: { none: ["CC BY-NC 4.0 (licensed)"] },
    });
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
    const b = buildIiif(
      [rec(v2, "0x05", 2), rec(v1, "0x05", 1), rec(withdrawn, "0x06"), rec(v10, "0x07")],
      opts([["bafk5", 1, 1]]),
    );
    expect(b.manifests.map((m) => m.json.label)).toEqual([{ en: ["New"] }]);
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
      [
        rec(a, "0x0a"),
        rec(b, "0x0b"),
        rec(memberOf("R1", "A", "B"), "0xa1"),
        rec(memberOf("R2", "B", "A"), "0xa2"),
      ],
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
    const out = buildIiif([{ payload, subjectId: "0x" + "12".repeat(32), version: 1 }], {
      baseUri: BASE,
      registry: REGISTRY,
      imageSizes: new Map([["bafkreidd", { width: 10, height: 20 }]]),
    });
    expect(out.manifests).toHaveLength(1);
    const md = out.manifests[0]!.json.metadata;
    const row = (label: string) => md.find((m) => Object.values(m.label).flat().includes(label))?.value;
    expect(row("Classification")).toEqual({ none: ["http://vocab.getty.edu/aat/300266042"] });
    expect(row("Material")).toEqual({ none: ["http://vocab.getty.edu/aat/300028566"] });
    expect(row("Technique")).toEqual({ none: ["http://vocab.getty.edu/aat/300054641"] });
  });
});
