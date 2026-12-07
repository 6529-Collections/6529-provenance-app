// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bytesToHex, hexToBytes, sha256, type Hex } from "viem";
import { cidToString, encodeCidV1, rawCidV1, UNIXFS_CHUNK_BYTES, unixfsFileCidV1 } from "../src/cid.js";
import {
  fetchFileIndex,
  FILE_INDEX_KIND,
  FILE_INDEX_MAX_PROBLEMS,
  fileIndexPathProblem,
  verifyFileIndex,
  type FileIndexEntry,
} from "../src/fileIndex.js";
import { jcsOfValue, type JsonValue } from "../src/jcs.js";

const enc = new TextEncoder();
const jcs = (value: unknown) => jcsOfValue(value as JsonValue);
const hexOf = (b: Uint8Array) => bytesToHex(b);

/** The entry of a file with this content: SHA-256, size and raw CIDv1. */
function entryFor(content: string): FileIndexEntry {
  const b = enc.encode(content);
  return { sha256: sha256(b).slice(2), bytes: b.length, cid: cidToString(rawCidV1(b)) };
}

const small = {
  catalog: "TEST-CATALOG",
  files: { "a.txt": entryFor("a"), "dir/b.md": entryFor("# b\n") },
  kind: FILE_INDEX_KIND,
};

/** An index in RFC 8785 form, checked against the raw CIDv1 of its own bytes. */
function checkValue(value: unknown) {
  const b = jcs(value);
  return verifyFileIndex(b, rawCidV1(b));
}

/** A valid index over 1 MiB: `n` entries of files up to 1 MiB, each with the raw CID of its digest. */
function bigIndex(n = 7000): Uint8Array {
  const files: Record<string, FileIndexEntry> = {};
  for (let i = 0; i < n; i++) {
    const digest = hexToBytes(sha256(enc.encode(`file ${i}`)));
    files[`media/file-${String(i).padStart(6, "0")}.bin`] = {
      sha256: bytesToHex(digest).slice(2),
      bytes: i,
      cid: cidToString(encodeCidV1(0x55, 0x12, digest)),
    };
  }
  return jcs({ catalog: "BIG", files, kind: FILE_INDEX_KIND });
}

// A dag-pb root over raw leaves in the balanced layout, with a chunk size of the caller's choice:
// the same file added with other import settings.
function varint(n: number): number[] {
  const out: number[] = [];
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
}
const pb = (field: number, wire: 0 | 2, payload: number[]) =>
  wire === 2
    ? [...varint((field << 3) | 2), ...varint(payload.length), ...payload]
    : [...varint(field << 3), ...payload];
function dagPbRoot(bytes: Uint8Array, chunk: number): Uint8Array {
  const links: number[] = [];
  const sizes: number[] = [];
  for (let off = 0; off < bytes.length; off += chunk) {
    const leaf = bytes.subarray(off, off + chunk);
    sizes.push(leaf.length);
    links.push(
      ...pb(2, 2, [
        ...pb(1, 2, Array.from(rawCidV1(leaf))),
        ...pb(2, 2, []),
        ...pb(3, 0, varint(leaf.length)),
      ]),
    );
  }
  const unixfs = [
    ...pb(1, 0, varint(2)),
    ...pb(3, 0, varint(bytes.length)),
    ...sizes.flatMap((s) => pb(4, 0, varint(s))),
  ];
  return encodeCidV1(0x70, 0x12, hexToBytes(sha256(Uint8Array.from([...links, ...pb(1, 2, unixfs)]))));
}

describe("verifyFileIndex against the root CID", () => {
  it("verifies the Museum catalog's index, a raw CIDv1 of 153,071 bytes", () => {
    const dir = join(import.meta.dirname, "..", "profile", "examples", "sepolia");
    const onchain = JSON.parse(readFileSync(join(dir, "onchain.json"), "utf8")) as {
      fileIndex: { rootCidHex: Hex; file: string; files: number };
    };
    const bytes = new Uint8Array(readFileSync(join(dir, onchain.fileIndex.file)));
    const r = verifyFileIndex(bytes, onchain.fileIndex.rootCidHex);
    expect(r).toMatchObject({
      status: "verified",
      layout: "single-block",
      codec: "raw",
      size: 153071,
      problems: [],
    });
    expect(Object.keys(r.index!.files)).toHaveLength(onchain.fileIndex.files);
    expect(r.index!.catalog).toMatch(/^6529NM-PUBCAT-/);
  });

  it("verifies a raw index and returns it", () => {
    const r = checkValue(small);
    expect(r.status).toBe("verified");
    expect(r.index).toEqual(small);
  });

  it("verifies an index over 1 MiB by rebuilding its dag-pb root", () => {
    const bytes = bigIndex();
    expect(bytes.length).toBeGreaterThan(UNIXFS_CHUNK_BYTES);
    const r = verifyFileIndex(bytes, unixfsFileCidV1(bytes));
    expect(r).toMatchObject({ status: "verified", layout: "unixfs", codec: "dag-pb", size: bytes.length });
    expect(Object.keys(r.index!.files)).toHaveLength(7000);
  });

  it("refuses a tampered raw index before parsing it", () => {
    const good = jcs(small);
    const tampered = enc.encode(new TextDecoder().decode(good).replace('"bytes":1', '"bytes":2'));
    const r = verifyFileIndex(tampered, rawCidV1(good));
    expect(r).toMatchObject({ status: "mismatch", layout: "single-block" });
    expect(r.index).toBeUndefined();
    expect(r.problems).toEqual(["the bytes do not hash to the root CID's sha2-256 digest"]);
  });

  it("refuses a tampered index over 1 MiB", () => {
    const bytes = bigIndex();
    const root = unixfsFileCidV1(bytes);
    const tampered = bytes.slice();
    tampered[UNIXFS_CHUNK_BYTES + 10] = tampered[UNIXFS_CHUNK_BYTES + 10]! ^ 1;
    const r = verifyFileIndex(tampered, root);
    expect(r).toMatchObject({ status: "mismatch", layout: "unixfs" });
    expect(r.index).toBeUndefined();
    expect(r.problems[0]).toMatch(/do not rebuild the dag-pb root/);
  });

  it("reports a dag-pb root built with other import settings as a mismatch", () => {
    const bytes = bigIndex();
    const other = dagPbRoot(bytes, 256 * 1024);
    expect(hexOf(dagPbRoot(bytes, UNIXFS_CHUNK_BYTES))).toBe(hexOf(unixfsFileCidV1(bytes)));
    const r = verifyFileIndex(bytes, other);
    expect(r).toMatchObject({ status: "mismatch", layout: "unixfs" });
    expect(r.index).toBeUndefined();
    expect(r.problems[0]).toMatch(/added with other import settings/);
    // An index up to 1 MiB is one raw block, so any dag-pb root of it is a mismatch.
    const b = jcs(small);
    expect(verifyFileIndex(b, dagPbRoot(b, 1024)).status).toBe("mismatch");
  });

  it("reports a root CID it cannot check as unsupported, without parsing the bytes", () => {
    const b = jcs(small);
    const blake3 = verifyFileIndex(b, encodeCidV1(0x55, 0x1e, new Uint8Array(32)));
    expect(blake3).toMatchObject({ status: "unsupported", codec: "raw" });
    expect(blake3.layout).toBeUndefined();
    expect(blake3.index).toBeUndefined();
    expect(blake3.problems[0]).toMatch(/raw over blake3/);
    const codec = verifyFileIndex(b, encodeCidV1(0x0300, 0x12, hexToBytes(sha256(b))));
    expect(codec).toMatchObject({ status: "unsupported", codec: "0x300" });
  });

  it("verifies an index under a json or dag-json root, and leaves one under dag-cbor unsupported", () => {
    const b = jcs(small);
    for (const codec of [0x0200, 0x0129])
      expect(verifyFileIndex(b, encodeCidV1(codec, 0x12, hexToBytes(sha256(b))))).toMatchObject({
        status: "verified",
        layout: "single-block",
      });
    // The JSON bytes hash to the dag-cbor root's digest, but they are not a dag-cbor block.
    const cbor = verifyFileIndex(b, encodeCidV1(0x71, 0x12, hexToBytes(sha256(b))));
    expect(cbor).toMatchObject({ status: "unsupported", layout: "single-block", codec: "dag-cbor" });
    expect(cbor.index).toBeUndefined();
    expect(cbor.problems[0]).toMatch(
      /^the bytes hash to the root CID's digest, but the bytes are not dag-cbor: .*, so the root CID does not address them as a dag-cbor block$/,
    );
  });

  it("reports a root CID that does not decode as unsupported", () => {
    const b = jcs(small);
    const r = verifyFileIndex(b, "0x0155122001");
    expect(r).toMatchObject({ status: "unsupported" });
    expect(r.codec).toBeUndefined();
    expect(r.index).toBeUndefined();
    expect(r.problems[0]).toMatch(/^the root CID does not decode: CID: digest length/);
  });
});

describe("verifyFileIndex and the format", () => {
  const entry = small.files["a.txt"];
  const withFiles = (files: Record<string, unknown>) => ({ ...small, files });

  it("refuses bytes that are not I-JSON, or hold a duplicate member name", () => {
    const notJson = enc.encode("{");
    expect(verifyFileIndex(notJson, rawCidV1(notJson))).toMatchObject({ status: "invalid" });
    const dup = enc.encode(`{"files":{},"kind":"${FILE_INDEX_KIND}","kind":"${FILE_INDEX_KIND}"}`);
    const r = verifyFileIndex(dup, rawCidV1(dup));
    expect(r.status).toBe("invalid");
    expect(r.problems[0]).toMatch(/not I-JSON: duplicate member name "kind"/);
    const bom = Uint8Array.from([0xef, 0xbb, 0xbf, ...jcs(small)]);
    expect(verifyFileIndex(bom, rawCidV1(bom)).status).toBe("invalid");
  });

  it("refuses an index that is not in RFC 8785 form", () => {
    const pretty = enc.encode(JSON.stringify(small, null, 2));
    const r = verifyFileIndex(pretty, rawCidV1(pretty));
    expect(r).toMatchObject({ status: "invalid" });
    expect(r.index).toBeUndefined();
    expect(r.problems).toEqual([
      "the index is not in RFC 8785 form: written again under RFC 8785 it gives other bytes",
    ]);
    // A number written another way: 1.0 is 1 under RFC 8785.
    const text = new TextDecoder().decode(jcs(small)).replace('"bytes":1,', '"bytes":1.0,');
    const b = enc.encode(text);
    expect(verifyFileIndex(b, rawCidV1(b)).problems[0]).toMatch(/not in RFC 8785 form/);
  });

  it("checks the top-level fields", () => {
    expect(checkValue([]).problems).toEqual(["the index is not a JSON object"]);
    expect(checkValue({ ...small, kind: "file index v2" }).problems).toEqual([
      `kind is not ${JSON.stringify(FILE_INDEX_KIND)}`,
    ]);
    expect(checkValue({ ...small, extra: 1 }).problems).toEqual(["the index has an unknown field extra"]);
    expect(checkValue({ ...small, catalog: 7 }).problems).toEqual(["catalog is not a string"]);
    expect(checkValue({ kind: FILE_INDEX_KIND }).problems).toEqual(["files is not an object"]);
    expect(checkValue({ ...small, files: [] }).problems).toEqual(["files is not an object"]);
    const noCatalog = checkValue({ files: small.files, kind: FILE_INDEX_KIND });
    expect(noCatalog.status).toBe("verified");
    expect("catalog" in noCatalog.index!).toBe(false);
  });

  it("checks each path", () => {
    const bad = ["", "/a.txt", "a//b", "a/", "../a", "a/../b", "./a", "a\\b", "a\tb", "a\u007fb"];
    for (const path of bad) {
      const r = checkValue(withFiles({ [path]: entry }));
      expect(r.status, path).toBe("invalid");
      expect(r.problems[0], path).toContain(`files[${JSON.stringify(path)}]: the path`);
    }
    for (const path of ["a.txt", "dir/sub/file name.md", "...", "a..b/c", "__proto__", "café.txt"])
      expect(checkValue(withFiles({ [path]: entry })).status, path).toBe("verified");
    expect(fileIndexPathProblem("a/./b")).toBe("the path has a . segment");
    const long = `/${"x".repeat(5000)}`;
    expect(checkValue(withFiles({ [long]: entry })).problems[0]).toBe(
      `files[${JSON.stringify(long.slice(0, 200))}, 5001 characters]: the path starts with /; it must be relative`,
    );
    expect(fileIndexPathProblem("C:\\x")).toMatch(/backslash/);
  });

  it("keeps a __proto__ path as an own entry", () => {
    const r = checkValue(withFiles({ ["__proto__"]: entry }));
    expect(Object.keys(r.index!.files)).toEqual(["__proto__"]);
    expect(Object.getPrototypeOf(r.index!.files)).toBeNull();
  });

  it("gives undefined for a path the index does not list, never an inherited function", () => {
    const r = checkValue(small);
    expect(Object.getPrototypeOf(r.index!.files)).toBeNull();
    for (const path of ["toString", "constructor", "hasOwnProperty", "__proto__"])
      expect(r.index!.files[path], path).toBeUndefined();
    // Both names pass the path rule, so an index can list them as files.
    const listed = checkValue(withFiles({ toString: entry, constructor: entry }));
    expect(Object.keys(listed.index!.files)).toEqual(["constructor", "toString"]);
    expect(listed.index!.files["toString"]).toEqual(entry);
  });

  it("checks each entry's fields and types", () => {
    const cases: [unknown, RegExp][] = [
      ["x", /is not an object/],
      [{ ...entry, sha256: entry.sha256.toUpperCase() }, /sha256 is not 64 lowercase hex/],
      [{ ...entry, sha256: `0x${entry.sha256}` }, /sha256 is not 64 lowercase hex/],
      [{ ...entry, sha256: 5 }, /sha256 is not 64 lowercase hex/],
      [{ ...entry, bytes: -1 }, /bytes is not a non-negative safe integer/],
      [{ ...entry, bytes: 1.5 }, /bytes is not a non-negative safe integer/],
      [{ ...entry, bytes: "1" }, /bytes is not a non-negative safe integer/],
      [{ ...entry, bytes: 2 ** 53 }, /bytes is not a non-negative safe integer/],
      [{ ...entry, cid: entry.cid.toUpperCase() }, /cid is not lowercase base32 CIDv1 text/],
      [{ ...entry, cid: "QmUNLLsPACCz1vLxQVkXqqLX5R1X345qqfHbsf67hvA3Nn" }, /cid is not lowercase base32/],
      [{ ...entry, cid: entry.cid.slice(0, -2) }, /cid does not parse/],
      [{ ...entry, cid: "bafkqaaa" }, /cid does not parse/],
      [{ ...entry, extra: true }, /has an unknown field extra/],
      [{ sha256: entry.sha256, bytes: entry.bytes }, /cid is not lowercase base32/],
      [{ ...entry, cid: small.files["dir/b.md"].cid }, /not the raw CIDv1 of its sha256/],
    ];
    for (const [e, problem] of cases) {
      const r = checkValue(withFiles({ "a.txt": e }));
      expect(r.status, JSON.stringify(e)).toBe("invalid");
      expect(r.problems.join("\n"), JSON.stringify(e)).toMatch(problem);
      expect(r.index).toBeUndefined();
    }
  });

  it("takes any CID for a file over 1 MiB", () => {
    const big = {
      ...entry,
      bytes: UNIXFS_CHUNK_BYTES + 1,
      cid: "bafybeidjogjfwuhbzwopgd4bn3skcf5m6oz72xshywcndzxgqb623nfclu",
    };
    expect(checkValue(withFiles({ "big.bin": big })).status).toBe("verified");
  });

  it("lists at most FILE_INDEX_MAX_PROBLEMS problems and counts the rest", () => {
    const files: Record<string, unknown> = {};
    for (let i = 0; i < FILE_INDEX_MAX_PROBLEMS + 10; i++) files[`/f${i}`] = entry;
    const r = checkValue(withFiles(files));
    expect(r.problems).toHaveLength(FILE_INDEX_MAX_PROBLEMS + 1);
    expect(r.problems.at(-1)).toBe("and 10 more problems");
  });

  it("counts problems without holding them, for an index with 300,000 bad entries", () => {
    const files: Record<string, null> = {};
    for (let i = 0; i < 300_000; i++) files[`f${i}`] = null;
    const r = checkValue(withFiles(files));
    expect(r.status).toBe("invalid");
    expect(r.problems).toHaveLength(FILE_INDEX_MAX_PROBLEMS + 1);
    expect(r.problems.at(-1)).toBe(`and ${300_000 - FILE_INDEX_MAX_PROBLEMS} more problems`);
  });
});

describe("fetchFileIndex", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stub(answer: (url: string) => Uint8Array | undefined) {
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      seen.push(url);
      const body = answer(url);
      return body ? new Response(new Uint8Array(body)) : new Response("", { status: 504 });
    });
    return seen;
  }
  const good = jcs(small);
  const root = hexOf(rawCidV1(good));

  it("goes on to the next gateway when one serves other bytes", async () => {
    const forged = jcs({ ...small, catalog: "FORGED" });
    stub((u) => (u.startsWith("https://media.6529.io") ? forged : good));
    const r = await fetchFileIndex(root);
    expect(r).toMatchObject({ status: "verified", url: `https://ipfs.6529.io/ipfs/${cidToString(root)}` });
    expect(r.attempts[0]).toMatchObject({ ok: false, status: 200 });
    expect(r.index).toEqual(small);
  });

  it("checks a dag-pb root against the reassembled bytes a gateway serves", async () => {
    const bytes = bigIndex();
    stub(() => bytes);
    const r = await fetchFileIndex(hexOf(unixfsFileCidV1(bytes)));
    expect(r).toMatchObject({ status: "verified", layout: "unixfs", size: bytes.length });
  });

  it("returns mismatch when every location that answered served other bytes", async () => {
    const bytes = bigIndex();
    const root = hexOf(dagPbRoot(bytes, 256 * 1024));
    stub((u) => (u.startsWith("https://dweb.link") ? undefined : bytes));
    const r = await fetchFileIndex(root);
    expect(r).toMatchObject({ status: "mismatch", layout: "unixfs" });
    expect(r.index).toBeUndefined();
    expect(r.url).toBeUndefined();
    expect(r.problems).toHaveLength(3);
    expect(r.attempts).toHaveLength(4);
  });

  it("returns an invalid index that the root CID addresses, with its problems", async () => {
    const pretty = enc.encode(JSON.stringify(small, null, 2));
    stub(() => pretty);
    const r = await fetchFileIndex(hexOf(rawCidV1(pretty)));
    expect(r).toMatchObject({ status: "invalid" });
    expect(r.index).toBeUndefined();
    expect(r.attempts).toHaveLength(1);
  });

  it("does not fetch for a root CID it cannot check", async () => {
    const seen = stub(() => good);
    const r = await fetchFileIndex(hexOf(encodeCidV1(0x55, 0x1e, new Uint8Array(32))));
    expect(r).toMatchObject({ status: "unsupported", attempts: [] });
    expect(seen).toHaveLength(0);
  });

  it("throws when no location answers, and for an empty rootCid", async () => {
    stub(() => undefined);
    await expect(fetchFileIndex(root)).rejects.toThrow(/No location returned the content/);
    await expect(fetchFileIndex("0x")).rejects.toThrow(/names no file index/);
  });
});
