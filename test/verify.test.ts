// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bytesToHex, hexToBytes, keccak256, sha256, type Hex } from "viem";
import { encodeCidV1, rawCidV1, unixfsFileCidV1 } from "../src/cid.js";
import { canonicalizationAliasesFor } from "../src/config/registries.js";
import {
  algorithmPairing,
  CANONICALIZATION_ALGORITHMS,
  canonicalize,
  canonicalizationKind,
  canonicalizationKindFor,
  normalizeLf,
  PROFILE_CANONICALIZATIONS,
  verifyBytes,
  verifyBytes as verifyBytesOf,
  type VerifyOptions,
} from "../src/verify.js";
import vectors from "./fixtures/museum-vectors.json" with { type: "json" };

const enc = new TextEncoder();
const v = vectors.records[0]!;
const envelope = readFileSync(join(__dirname, "fixtures", "6529NM-W-0029.envelope.json"));
const payload = hexToBytes(v.payloadJcs as Hex);
const BOM = [0xef, 0xbb, 0xbf];

describe("verifyBytes with RFC8785_JCS", () => {
  const expected = {
    algorithm: 1,
    digest: v.keccak256 as Hex,
    canonicalizationLiteral: "RFC8785_JCS",
    cid: v.cid as Hex,
  };

  it("matches the canonical payload", () => {
    const r = verifyBytes(payload, expected);
    expect(r.verdict).toBe("match");
    expect(r.digestMatch).toBe(true);
    expect(r.scope).toBe("whole");
    expect(r.canonical.alreadyCanonical).toBe(true);
    expect(r.cid.status).toBe("match");
    expect(r.canonicalCid).toBeUndefined();
  });

  it("does not match pretty-printed JSON whose canonical form hashes to the digest", () => {
    const pretty = enc.encode(JSON.stringify(JSON.parse(new TextDecoder().decode(payload)), null, 2));
    const r = verifyBytes(pretty, expected);
    expect(r.verdict).toBe("not-canonical");
    expect(r.digestMatch).toBe(false);
    expect(r.canonicalDigestMatch).toBe(true);
    expect(r.cid.status).toBe("mismatch");
    expect(r.canonicalCid?.status).toBe("match");
  });

  it("gives canonical-match for pretty-printed JSON only with acceptCanonicalForm", () => {
    const pretty = enc.encode(JSON.stringify(JSON.parse(new TextDecoder().decode(payload)), null, 2));
    const r = verifyBytes(pretty, expected, { acceptCanonicalForm: true });
    expect(r.verdict).toBe("canonical-match");
    expect(r.digestMatch).toBe(false);
  });

  it("does not match canonical JSON behind a byte order mark", () => {
    const r = verifyBytes(Uint8Array.from([...BOM, ...payload]), expected);
    expect(r.verdict).toBe("not-canonical");
    expect(r.digestMatch).toBe(false);
    expect(r.canonical.alreadyCanonical).toBe(false);
  });

  it("reports not-canonical when non-canonical bytes were published as they are", () => {
    const pretty = enc.encode('{ "a": 1 }');
    const r = verifyBytes(pretty, { ...expected, digest: keccak256(pretty), cid: undefined });
    expect(r.digestMatch).toBe(true);
    expect(r.verdict).toBe("not-canonical");
  });

  it("does not try members unless asked", () => {
    const r = verifyBytes(new Uint8Array(envelope), expected);
    expect(r.verdict).toBe("mismatch");
    expect(r.digestMatch).toBe(false);
    expect(r.pointersTried).toEqual([""]);
  });

  it("with tryMembers, matches the payload inside the institution's envelope file as a member", () => {
    const r = verifyBytes(new Uint8Array(envelope), expected, { tryMembers: true });
    expect(r.verdict).toBe("member-match");
    expect(r.digestMatch).toBe(false);
    expect(r.canonicalDigestMatch).toBe(true);
    expect(r.scope).toBe("member");
    expect(r.canonical.pointer).toBe("/payload");
    expect(r.canonical.alreadyCanonical).toBe(false);
    expect(r.cid.status).toBe("match");
    // "$schema" holds a string, so it is not tried.
    expect(r.pointersTried).toEqual(["", "/envelope", "/payload"]);
  });

  it("verifies only the member when the envelope around a genuine payload is forged", () => {
    const file = JSON.parse(envelope.toString("utf8")) as {
      envelope: { recordType: string; effectiveAt: number };
    };
    file.envelope.recordType = "FORGED_TYPE";
    file.envelope.effectiveAt = 1;
    const r = verifyBytes(enc.encode(JSON.stringify(file)), expected, { tryMembers: true });
    // The payload is the published one, so it matches; the envelope was not checked.
    expect(r.verdict).toBe("member-match");
    expect(r.digestMatch).toBe(false);
    expect(r.canonical.pointer).toBe("/payload");
  });

  it("tries only object-valued members", () => {
    const hello = enc.encode('"hello"');
    const r = verifyBytes(
      enc.encode('{"junk":"hello","more":"stuff"}'),
      { algorithm: 2, digest: sha256(hello), canonicalizationLiteral: "RFC8785_JCS" },
      { tryMembers: true },
    );
    expect(r.verdict).toBe("mismatch");
    expect(r.pointersTried).toEqual([""]);
  });

  it("reports scope whole for a mismatch of the whole document", () => {
    const r = verifyBytes(enc.encode('{"a":1}'), expected);
    expect(r.verdict).toBe("mismatch");
    expect(r.scope).toBe("whole");
    expect(r.canonical.pointer).toBe("");
  });

  it("uses an explicit pointer and does not search when one is given", () => {
    const r = verifyBytes(new Uint8Array(envelope), expected, "/envelope");
    expect(r.verdict).toBe("mismatch");
    expect(r.scope).toBe("member");
    expect(r.pointersTried).toEqual(["/envelope"]);
    const p = verifyBytes(new Uint8Array(envelope), expected, { pointer: "/payload" });
    expect(p.verdict).toBe("member-match");
  });

  it("reads a pointer behind a byte order mark, as tryMembers does", () => {
    const withBom = Uint8Array.from([...BOM, ...envelope]);
    const p = verifyBytes(withBom, expected, { pointer: "/payload" });
    const t = verifyBytes(withBom, expected, { tryMembers: true });
    expect([p.verdict, t.verdict]).toEqual(["member-match", "member-match"]);
    expect(p.contentVerified).toBe(false);
  });

  it("refuses a pointer for a canonicalization other than JCS", () => {
    const r = verifyBytes(payload, { ...expected, canonicalizationLiteral: "RAW_BYTES_LF" }, "/a");
    expect(r.verdict).toBe("invalid");
  });

  it("reports scope whole for an explicit empty pointer", () => {
    const r = verifyBytes(payload, expected, "");
    expect(r.verdict).toBe("match");
    expect(r.scope).toBe("whole");
  });

  it("reports a mismatch when one byte of content changes", () => {
    const text = new TextDecoder().decode(payload).replace("published", "publishet");
    const r = verifyBytes(enc.encode(text), expected);
    expect(r.verdict).toBe("mismatch");
    expect(r.digestMatch).toBe(false);
    expect(r.cid.status).toBe("mismatch");
  });

  it("matches with SHA-256 over the same bytes", () => {
    const r = verifyBytes(payload, { ...expected, algorithm: 2, digest: v.sha256 as Hex });
    expect(r.verdict).toBe("match");
  });

  it("gives invalid, with the error, for JSON that is not I-JSON", () => {
    const r = verifyBytes(enc.encode('{"a":1,"a":1}'), expected);
    expect(r.verdict).toBe("invalid");
    expect(r.digestMatch).toBe(false);
    expect(r.error).toMatch(/duplicate/);
  });

  it("gives invalid for an unknown hash algorithm", () => {
    const r = verifyBytes(payload, { ...expected, algorithm: 3 });
    expect(r.verdict).toBe("invalid");
    expect(r.error).toMatch(/algorithm 3/);
  });
});

describe("verifyBytes with LF text", () => {
  const lf = enc.encode("# Title\n\nLine one\nLine two\n");
  const crlf = enc.encode("# Title\r\n\r\nLine one\rLine two\r\n");
  // RAW_BYTES_LF is the profile's literal; LF_NORMALIZED means LF text only on a registry whose
  // alias map says so, as the Sepolia Museum catalog registry's does.
  for (const [literal, aliases] of [
    ["LF_NORMALIZED", { LF_NORMALIZED: "lf" }],
    ["RAW_BYTES_LF", undefined],
  ] as const) {
    const expected = {
      algorithm: 2,
      digest: sha256(lf),
      canonicalizationLiteral: literal,
      cid: bytesToHex(rawCidV1(lf)),
    };
    const verifyBytes = (b: Uint8Array, e: typeof expected, o: VerifyOptions = {}) =>
      verifyBytesOf(b, e, { aliases, ...o });
    it(`${literal}: LF text matches`, () => {
      const r = verifyBytes(lf, expected);
      expect(r.verdict).toBe("match");
      expect(r.canonical.alreadyCanonical).toBe(true);
    });

    it(`${literal}: CRLF and CR text is not a match`, () => {
      const r = verifyBytes(crlf, expected);
      expect(r.verdict).toBe("not-canonical");
      expect(r.digestMatch).toBe(false);
      expect(r.canonicalDigestMatch).toBe(true);
      expect(r.canonical.alreadyCanonical).toBe(false);
      expect(r.cid.status).toBe("mismatch");
      expect(r.canonicalCid?.status).toBe("match");
      expect(verifyBytes(crlf, expected, { acceptCanonicalForm: true }).verdict).toBe("canonical-match");
    });

    it(`${literal}: text behind a byte order mark is not a match`, () => {
      const r = verifyBytes(Uint8Array.from([...BOM, ...lf]), expected);
      expect(r.verdict).toBe("not-canonical");
      expect(r.canonical.alreadyCanonical).toBe(false);
    });
  }

  it("reads LF_NORMALIZED by the meaning each registry gives it, and not at all without one", () => {
    const e = {
      algorithm: 2,
      digest: sha256(lf),
      canonicalizationLiteral: "LF_NORMALIZED",
      cid: bytesToHex(rawCidV1(lf)),
    };
    // No alias map: the name alone means nothing.
    expect(verifyBytesOf(lf, e).verdict).toBe("unknown-form");
    expect(verifyBytesOf(lf, e).verified).toBe(false);
    // Registry A maps it to LF text, registry B to raw bytes: the same CRLF bytes get two answers.
    const a = verifyBytesOf(crlf, e, { aliases: { LF_NORMALIZED: "lf" } });
    const b = verifyBytesOf(crlf, e, { aliases: { LF_NORMALIZED: "raw" } });
    expect(a.verdict).toBe("not-canonical");
    expect(a.canonicalDigestMatch).toBe(true);
    expect(b.verdict).toBe("mismatch");
    for (const name of ["RAW", "IDENTITY"]) expect(canonicalizationKind(name)).toBe("unknown");
  });

  it("binds a registration to the profile's spec CID, or to the registry's alias", () => {
    const jcs = PROFILE_CANONICALIZATIONS["RFC8785_JCS"]!;
    expect(canonicalizationKindFor({ literal: "RFC8785_JCS", specCid: jcs.specCid })).toBe("jcs");
    // The same literal registered with no spec, or another spec, is not the profile's.
    expect(canonicalizationKindFor({ literal: "RFC8785_JCS", specCid: "0x" })).toBe("unknown");
    expect(canonicalizationKindFor({ literal: "RAW_BYTES", specCid: jcs.specCid })).toBe("unknown");
    const catalog = canonicalizationAliasesFor(11155111, "0xee91c45A1893fbb45ce8EeA170eF05d8d85bb850");
    expect(canonicalizationKindFor({ literal: "RFC8785_JCS", specCid: "0x" }, catalog)).toBe("jcs");
    expect(canonicalizationKindFor({ literal: "LF_NORMALIZED", specCid: "0x" }, catalog)).toBe("lf");
    // An alias pins the spec CID it was read with.
    expect(canonicalizationKindFor({ literal: "LF_NORMALIZED", specCid: jcs.specCid }, catalog)).toBe(
      "unknown",
    );
    const profile = canonicalizationAliasesFor(11155111, "0xFF4d580292E85A9532E7653fadFD53F97cdA6B5e");
    expect(canonicalizationKindFor({ literal: "LF_NORMALIZED", specCid: "0x" }, profile)).toBe("unknown");
  });

  it("says a lone CR is not canonical, although the length does not change", () => {
    const c = canonicalize("lf", Uint8Array.from([0x61, 0x0d, 0x62]));
    expect(Array.from(c.bytes)).toEqual([0x61, 0x0a, 0x62]);
    expect(c.alreadyCanonical).toBe(false);
  });

  it("normalizes byte by byte", () => {
    expect(Array.from(normalizeLf(Uint8Array.from([0x61, 0x0d, 0x0d, 0x0a, 0x62, 0x0d])))).toEqual([
      0x61, 0x0a, 0x0a, 0x62, 0x0a,
    ]);
  });
});

describe("dag-pb CIDs", () => {
  const bytes = Uint8Array.from({ length: 1048577 }, (_, k) => k % 251);
  const expected = { algorithm: 2, digest: sha256(bytes), canonicalizationLiteral: "RAW_BYTES" };

  it("checks a file over 1 MiB against the CID IPFS gives it", () => {
    const r = verifyBytes(bytes, { ...expected, cid: bytesToHex(unixfsFileCidV1(bytes)) });
    expect(r.verdict).toBe("match");
    expect(r.cid.status).toBe("match");
  });

  it("leaves a dag-pb CID from other import settings unchecked, and does not call it verified", () => {
    const other = encodeCidV1(0x70, 0x12, hexToBytes(sha256(Uint8Array.from([1]))));
    const r = verifyBytes(bytes, { ...expected, cid: bytesToHex(other) });
    expect(r.cid.status).toBe("not-checkable");
    expect(r.verdict).toBe("cid-unchecked");
    expect(r.verified).toBe(false);
    expect(r.contentVerified).toBe(true);
  });

  it("checks single-block codecs and the identity multihash from the bytes", () => {
    const small = enc.encode("# A text long enough for an identity CID\n");
    const exp = { algorithm: 2, digest: sha256(small), canonicalizationLiteral: "RAW_BYTES_LF" };
    const json = enc.encode('{"a":[1,"b",null]}');
    const jsonExp = { algorithm: 2, digest: sha256(json), canonicalizationLiteral: "RFC8785_JCS" };
    // {"a": 1, "bb": [true, null]} in DAG-CBOR.
    const cbor = hexToBytes("0xa261610162626282f5f6");
    const cborExp = { algorithm: 2, digest: sha256(cbor), canonicalizationLiteral: "RAW_BYTES" };
    for (const [codec, bytes, e] of [
      [0x71, cbor, cborExp],
      [0x0129, json, jsonExp],
      [0x0200, json, jsonExp],
    ] as const) {
      const same = verifyBytes(bytes, {
        ...e,
        cid: bytesToHex(encodeCidV1(codec, 0x12, hexToBytes(sha256(bytes)))),
      });
      expect([same.verdict, same.cid.status]).toEqual(["match", "match"]);
      const other = encodeCidV1(codec, 0x12, hexToBytes(sha256(Uint8Array.from([1]))));
      const r = verifyBytes(bytes, { ...e, cid: bytesToHex(other) });
      expect([r.verdict, r.verified, r.contentVerified]).toEqual(["cid-mismatch", false, true]);
      // Markdown under the same codec: the multihash names the bytes, and they do not decode.
      const text = verifyBytes(small, {
        ...exp,
        cid: bytesToHex(encodeCidV1(codec, 0x12, hexToBytes(sha256(small)))),
      });
      expect([text.verdict, text.verified, text.contentVerified, text.cid.status]).toEqual([
        "cid-unchecked",
        false,
        true,
        "not-checkable",
      ]);
      expect(text.cid.status === "not-checkable" && text.cid.reason).toMatch(/do(es)? not address them as a/);
    }
    const keccakCbor = encodeCidV1(0x71, 0x1b, hexToBytes(keccak256(cbor)));
    expect(verifyBytes(cbor, { ...cborExp, cid: bytesToHex(keccakCbor) }).verdict).toBe("match");
    const identity = encodeCidV1(0x55, 0x00, small);
    expect(verifyBytes(small, { ...exp, cid: bytesToHex(identity) }).verdict).toBe("match");
    const wrong = verifyBytes(small, { ...exp, cid: bytesToHex(encodeCidV1(0x55, 0x00, small.slice(1))) });
    expect(wrong.verdict).toBe("cid-mismatch");
    expect(wrong.cid.status === "mismatch" && wrong.cid.computed).toBe(bytesToHex(small));
  });

  it("leaves a blake3 multihash and an unknown codec unchecked", () => {
    const small = enc.encode("x");
    const exp = { algorithm: 2, digest: sha256(small), canonicalizationLiteral: "RAW_BYTES" };
    for (const cid of [
      encodeCidV1(0x55, 0x1e, new Uint8Array(32)),
      encodeCidV1(0x0300, 0x12, new Uint8Array(32)),
    ]) {
      const r = verifyBytes(small, { ...exp, cid: bytesToHex(cid) });
      expect([r.cid.status, r.verdict, r.verified, r.contentVerified]).toEqual([
        "not-checkable",
        "cid-unchecked",
        false,
        true,
      ]);
    }
  });

  it("calls a CID that does not decode a cid-mismatch", () => {
    const r = verifyBytes(bytes, { ...expected, cid: `0x0155122${"0".repeat(63)}` });
    expect(r.cid.status).toBe("invalid");
    expect(r.verdict).toBe("cid-mismatch");
  });

  it("calls a raw CID that names other bytes a cid-mismatch", () => {
    const r = verifyBytes(bytes, { ...expected, cid: bytesToHex(rawCidV1(Uint8Array.from([1]))) });
    expect(r.verdict).toBe("cid-mismatch");
    expect(r.verified).toBe(false);
    expect(r.digestMatch).toBe(true);
    expect(r.form).toBe("canonical");
  });
});

describe("unknown canonicalization", () => {
  it("hashes the bytes as fetched and says so", () => {
    const b = enc.encode("x");
    const r = verifyBytes(b, {
      algorithm: 1,
      digest: keccak256(b),
      canonicalizationLiteral: "SOMETHING_ELSE",
    });
    // The digest matches, but the form is unchecked, so it is not a match.
    expect(r.verdict).toBe("unknown-form");
    expect(r.verified).toBe(false);
    expect(r.digestMatch).toBe(true);
    expect(r.form).toBe("unknown");
    expect(r.kind).toBe("unknown");
    expect(r.canonical.note).toMatch(/does not know/);
    expect(canonicalizationKind(undefined)).toBe("unknown");
  });
});

describe("hash algorithm and canonicalization pairs", () => {
  it("knows the algorithm and spec CID each canonicalization page has in profile.json", () => {
    const profile = JSON.parse(readFileSync(join(__dirname, "..", "profile", "profile.json"), "utf8")) as {
      canonicalizations: { literal: string; hashAlgorithm: number; specCidHex: string }[];
    };
    expect(profile.canonicalizations.map((c) => c.literal).sort()).toEqual(
      Object.keys(PROFILE_CANONICALIZATIONS).sort(),
    );
    for (const c of profile.canonicalizations) {
      const known = PROFILE_CANONICALIZATIONS[c.literal]!;
      expect([known.specCid, known.algorithm], c.literal).toEqual([c.specCidHex, c.hashAlgorithm]);
      expect(CANONICALIZATION_ALGORITHMS[known.kind as "jcs" | "lf" | "raw"]).toBe(c.hashAlgorithm);
    }
  });

  it("flags a pair the page does not name, without changing the verdict", () => {
    expect(algorithmPairing("jcs", 1)).toBe("named");
    expect(algorithmPairing("jcs", 2)).toBe("not-named");
    expect(algorithmPairing("lf", 2)).toBe("named");
    expect(algorithmPairing("raw", 1)).toBe("not-named");
    expect(algorithmPairing("unknown", 1)).toBe("unknown");
    const named = verifyBytes(payload, {
      algorithm: 1,
      digest: v.keccak256 as Hex,
      canonicalizationLiteral: "RFC8785_JCS",
    });
    const sha = verifyBytes(payload, {
      algorithm: 2,
      digest: sha256(payload),
      canonicalizationLiteral: "RFC8785_JCS",
    });
    expect([named.pairing, named.verdict]).toEqual(["named", "match"]);
    expect([sha.pairing, sha.verdict, sha.verified]).toEqual(["not-named", "match", true]);
    // A registry's alias for RAW_BYTES_LF names SHA-256, as the profile's literal does.
    const text = enc.encode("# Title\n");
    const aliases = canonicalizationAliasesFor(11155111, "0xee91c45A1893fbb45ce8EeA170eF05d8d85bb850");
    const lf = verifyBytes(
      text,
      { algorithm: 2, digest: sha256(text), canonicalizationLiteral: "LF_NORMALIZED" },
      { aliases },
    );
    expect([lf.kind, lf.pairing]).toEqual(["lf", "named"]);
    const unknown = verifyBytes(text, {
      algorithm: 2,
      digest: sha256(text),
      canonicalizationLiteral: "LF_NORMALIZED",
    });
    expect([unknown.kind, unknown.pairing]).toEqual(["unknown", "unknown"]);
  });
});
