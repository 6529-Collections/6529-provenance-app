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
    expect(() => arweaveIdFromString("AAAA")).toThrow(/3 bytes/);
  });
});
