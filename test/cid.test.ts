// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { bytesToHex, hexToBytes, type Hex } from "viem";
import {
  arweaveIdFromString,
  arweaveIdToString,
  base32Decode,
  base32Encode,
  base58Decode,
  base58Encode,
  BLOCK_MAX_DEPTH,
  blockDecodeProblem,
  cidCoversBytes,
  cidToString,
  cidV0ToV1,
  decodeCidBytes,
  encodeCidV1,
  parseCid,
  parseCidV1,
  rawCidV1,
} from "../src/cid.js";
import vectors from "./fixtures/museum-vectors.json" with { type: "json" };

describe("CIDs", () => {
  it("computes the raw CIDv1 of the Museum vectors", () => {
    for (const r of vectors.records) {
      const cid = rawCidV1(hexToBytes(r.payloadJcs as Hex));
      expect(bytesToHex(cid)).toBe(r.cid);
      expect(cidToString(cid)).toBe(r.cidText);
      expect(bytesToHex(parseCid(r.cidText))).toBe(r.cid);
    }
  });

  it("decodes codec and hash of a raw CID", () => {
    const d = decodeCidBytes(vectors.records[0]!.cid as Hex);
    expect(d).toMatchObject({
      version: 1,
      codec: 0x55,
      codecName: "raw",
      hashCode: 0x12,
      hashName: "sha2-256",
    });
    expect(bytesToHex(d.digest)).toBe(vectors.records[0]!.sha256);
    expect(cidCoversBytes(d)).toBe(true);
  });

  it("round-trips a dag-pb CIDv1 and a CIDv0", () => {
    // The CIDv0 and CIDv1 of the same empty UnixFS directory.
    const v0 = "QmUNLLsPACCz1vLxQVkXqqLX5R1X345qqfHbsf67hvA3Nn";
    const v0bytes = parseCid(v0);
    expect(base58Encode(v0bytes)).toBe(v0);
    expect(decodeCidBytes(v0bytes)).toMatchObject({ version: 0, codecName: "dag-pb" });
    const v1 = encodeCidV1(0x70, 0x12, v0bytes.slice(2));
    expect(cidToString(v1)).toBe("bafybeiczsscdsbs7ffqz55asqdf3smv6klcw3gofszvwlyarci47bgf354");
    expect(cidCoversBytes(decodeCidBytes(v1))).toBe(false);
  });

  it("refuses CID text whose form and version disagree", () => {
    const v0 = parseCid("QmUNLLsPACCz1vLxQVkXqqLX5R1X345qqfHbsf67hvA3Nn");
    // Base32 text of the bare CIDv0 multihash: base32 text is a CIDv1, so this is no CID.
    expect(() => parseCid(`b${base32Encode(v0)}`)).toThrow(/base32 text is a CIDv1.*0x12, not version 1/);
    expect(() => parseCidV1(`b${base32Encode(v0)}`)).toThrow(/not version 1/);
    expect(() => parseCidV1(`B${base32Encode(v0).toUpperCase()}`)).toThrow(/not version 1/);
    // Base58 text that starts Qm but is not a 34-byte SHA-256 multihash.
    expect(() => parseCid("QmQmQm")).toThrow(/does not decode to a 34-byte SHA-256 multihash/);
    // Hex is the binary form, of either version.
    expect(bytesToHex(parseCidV1(bytesToHex(v0)))).toBe(bytesToHex(cidV0ToV1(v0)));
  });

  it("refuses CID text longer than any CID the registry holds before decoding it", () => {
    // Base58 decoding takes time quadratic in the text's length; 200,000 characters would take
    // seconds, so the length is checked first, as parseCidV1 checks it.
    const started = Date.now();
    expect(() => parseCid(`Qm${"z".repeat(200_000)}`)).toThrow(/200002 characters is longer than any CID/);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(() => parseCid(`b${"a".repeat(200)}`)).toThrow(/longer than any CID/);
    expect(() => parseCid(`0x${"01".repeat(65)}`)).toThrow(/longer than any CID/);
    // The longest text of a 64-byte CID, as hex, is still read, with spaces around it.
    expect(parseCid(`  0x01${"00".repeat(63)}  `)).toHaveLength(64);
  });

  it("encodes a multi-byte codec varint", () => {
    const cid = encodeCidV1(0x0129, 0x1b, new Uint8Array(32));
    expect(bytesToHex(cid.slice(0, 5))).toBe("0x01a9021b20");
    expect(decodeCidBytes(cid)).toMatchObject({
      codec: 0x0129,
      codecName: "dag-json",
      hashName: "keccak-256",
    });
  });

  it("rejects a CID whose digest length is wrong", () => {
    expect(() => decodeCidBytes("0x0155122001")).toThrow(/digest length/);
    expect(() => decodeCidBytes("0x02551220")).toThrow(/version 2/);
  });

  it("matches RFC 4648 base32 vectors", () => {
    const cases: [string, string][] = [
      ["", ""],
      ["f", "my"],
      ["fo", "mzxq"],
      ["foo", "mzxw6"],
      ["foob", "mzxw6yq"],
      ["fooba", "mzxw6ytb"],
      ["foobar", "mzxw6ytboi"],
    ];
    for (const [plain, encoded] of cases) {
      expect(base32Encode(new TextEncoder().encode(plain))).toBe(encoded);
      expect(new TextDecoder().decode(base32Decode(encoded))).toBe(plain);
    }
  });

  it("keeps leading zero bytes in base58", () => {
    const b = Uint8Array.from([0, 0, 1, 2]);
    expect(base58Decode(base58Encode(b))).toEqual(b);
  });
});

describe("Arweave IDs", () => {
  it("round-trips 32 bytes through base64url", () => {
    const id: Hex = "0xfbffbf000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c";
    const text = arweaveIdToString(id);
    expect(text).toHaveLength(43);
    expect(text).not.toMatch(/[+/=]/);
    expect(arweaveIdFromString(text)).toBe(id);
  });
  it("rejects the wrong length", () => {
    expect(() => arweaveIdFromString("AAAA")).toThrow(
      "Arweave ID: 4 characters, expected 43 base64url characters without padding",
    );
  });

  it("reads each of the 16 last characters that leave the 2 bits past the 32 bytes at zero", () => {
    const last = "AEIMQUYcgkosw048";
    for (const c of last) {
      const text = `B${"A".repeat(41)}${c}`;
      expect(arweaveIdToString(arweaveIdFromString(text))).toBe(text);
    }
    // The other 48 characters set one of those bits, so atob would read 4 texts as one ID.
    const other = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"].filter(
      (c) => !last.includes(c),
    );
    expect(other).toHaveLength(48);
    for (const c of other)
      expect(() => arweaveIdFromString(`B${"A".repeat(41)}${c}`)).toThrow(
        /sets bits past its 32 bytes in its last character, so no ID has this text/,
      );
  });

  it.each([
    ["standard base64 +", `+${"A".repeat(42)}`, /holds a character outside base64url/],
    ["standard base64 /", `${"A".repeat(42)}/`, /holds a character outside base64url/],
    ["padding", `B${"A".repeat(42)}=`, /44 characters/],
    ["embedded whitespace", `BAAAAAAAAA\n\t  ${"A".repeat(33)}`, /47 characters/],
    ["whitespace around it", ` ${"A".repeat(42)}A `, /45 characters/],
    ["whitespace in place of a character", `${"A".repeat(21)} ${"A".repeat(21)}`, /outside base64url/],
  ])("refuses %s", (_name, text, message) => {
    expect(() => arweaveIdFromString(text)).toThrow(message);
  });
});

describe("blockDecodeProblem", () => {
  const cbor = (hex: string) => blockDecodeProblem(0x71, hexToBytes(`0x${hex}`));
  const text = (codec: number, t: string) => blockDecodeProblem(codec, new TextEncoder().encode(t));
  // A raw CIDv1 as a DAG-CBOR link: tag 42 around 0x00 and the CID's 36 bytes.
  const link = `d82a582500${bytesToHex(rawCidV1(new Uint8Array([1]))).slice(2)}`;

  it("takes any bytes for raw", () => {
    expect(blockDecodeProblem(0x55, Uint8Array.from([0xff, 0xfe]))).toBeUndefined();
  });

  it("takes DAG-CBOR in its strict form", () => {
    for (const ok of [
      "a261610162626282f5f6", // {"a": 1, "bb": [true, null]}
      "1818", // 24, the first integer that needs a byte
      "3903e7", // -1000
      "fb3ff0000000000000", // 1.0 as a 64-bit float
      "fb0000000000000000", // 0.0
      "fbbff0000000000000", // -1.0
      "4401020304", // a byte string
      "a0", // {}
      link,
      `a1616c${link}`, // {"l": link}
    ])
      expect(cbor(ok), ok).toBeUndefined();
  });

  it.each([
    ["", /end inside an item/],
    ["1801", /shortest form/],
    ["190001", /shortest form/],
    ["5801ff", /shortest form/],
    ["9f01ff", /indefinite length/],
    ["1c", /reserved additional information 28/],
    ["a2626262016161f5", /out of order or repeated/],
    ["a261610161610f", /out of order or repeated/],
    ["a10101", /key that is not a text string/],
    ["62c328", /not UTF-8/],
    ["fa3f800000", /fewer than 64 bits/],
    ["fb7ff8000000000000", /NaN or an infinity/],
    ["fb7ff0000000000000", /NaN or an infinity/],
    ["fb8000000000000000", /negative zero/],
    ["f7", /undefined/],
    ["f820", /simple value/],
    ["c101", /tag 1; dag-cbor has tag 42 only/],
    ["d82a01", /something other than a byte string/],
    ["d82a4101", /do not start with 0x00/],
    ["d82a42000f", /not a CID/],
    ["0102", /1 bytes after the item/],
    ["5bffffffffffffffff", /past the end/],
    ["5a00010000", /past the end/],
    ["7b2261223a317d", /end inside an item's head/], // the JSON {"a":1} read as CBOR: a text string with an 8-byte length
  ])("refuses DAG-CBOR %s", (hex, why) => {
    expect(cbor(hex)).toMatch(why);
  });

  it("refuses arrays nested past BLOCK_MAX_DEPTH, without overflowing the stack", () => {
    expect(cbor("81".repeat(BLOCK_MAX_DEPTH) + "01")).toBeUndefined();
    expect(cbor("81".repeat(BLOCK_MAX_DEPTH + 1) + "01")).toMatch(/nested deeper than 512/);
    expect(cbor("81".repeat(100_000) + "01")).toMatch(/nested deeper than 512/);
  });

  it("takes json and dag-json as I-JSON, and dag-json without the / member", () => {
    expect(text(0x0200, '{"a": [1, 2.5, "x"]}')).toBeUndefined();
    expect(text(0x0129, '{"a":{"b":null}}')).toBeUndefined();
    expect(text(0x0200, '{"a":1,"a":2}')).toMatch(/not json: .*duplicate/);
    expect(text(0x0200, "\ufeff{}")).toMatch(/byte order mark/);
    expect(text(0x0129, "# Markdown")).toMatch(/not dag-json/);
    expect(text(0x0200, '{"/":"x"}')).toBeUndefined();
    expect(
      text(0x0129, '[{"a":{"/":"bafkreify54kj6vsc2c4kediv4ryl2orwu24zxywr7mu3qddm7nt7jxdqxe"}}]'),
    ).toMatch(/member named \//);
    expect(blockDecodeProblem(0x0200, Uint8Array.from([0x22, 0xff, 0x22]))).toMatch(/not valid UTF-8/);
  });

  it("decodes no other codec", () => {
    expect(blockDecodeProblem(0x70, new Uint8Array())).toMatch(/does not decode the codec 0x70/);
  });
});
