// SPDX-License-Identifier: Apache-2.0
// Writes vectors/*.json from the cases below: pnpm vectors:write, which sets WRITE_VECTORS=1.
// Inputs are fixed here. Outputs marked with a "source" come from outside this code (RFC 8785,
// FIPS 180, the contract repository's Museum vectors, a Safe execution on Sepolia); the others are
// this implementation's output, kept so a second implementation can be compared with it.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "vitest";
import { bytesToHex, hexToBytes, keccak256, sha256, toHex, zeroAddress, type Hex } from "viem";
import { encodeAction, literalId, type Action, type RecordInput } from "../src/actions.js";
import {
  arweaveIdToString,
  base32Encode,
  cidCoversBytes,
  cidProblem,
  cidToString,
  decodeCidBytes,
  encodeCidV1,
  parseCid,
  parseCidV1,
  rawCidV1,
} from "../src/cid.js";
import { legacyRegistries } from "../src/config/registries.js";
import { buildGovernanceSafeTxs, checkGovernanceSafeTx, safeTxTypedDataJson } from "../src/governance.js";
import { jcsBytes } from "../src/jcs.js";
import { maxRecordsWithin } from "../src/pack.js";
import { DESKTOP_FORWARDED_SENDER, STANDARD_SENDER } from "../src/senders.js";
import { encodeMultiSend, safeTxFor, safeTxHash, type SafeTx } from "../src/safe.js";
import { readCurrentVersion } from "../src/current.js";
import { normalizeLf, verifyBytes } from "../src/verify.js";
import { findCurrentModel, modelClient } from "./current-model.js";
import { profileSubjectId } from "../src/subjectId.js";
import { buildTokenIndex } from "../src/tokenIndex.js";
import { IMAGE, V13_REGISTRY, v13Catalog, v13Examples, v13Record } from "./v13-fixtures.js";
import { exportVectors, tokenVectors } from "./v13-vectors.js";
import museum from "./fixtures/museum-vectors.json" with { type: "json" };
import rfc from "./fixtures/rfc8785.json" with { type: "json" };
import sepoliaSafe from "./fixtures/sepolia-safe-tx.json" with { type: "json" };

const OUT = join(__dirname, "..", "vectors");
const enc = new TextEncoder();
const hexOfText = (s: string) => bytesToHex(enc.encode(s));
const write = (name: string, body: object) =>
  writeFileSync(join(OUT, name), `${JSON.stringify(body, null, 2)}\n`);
const v = museum.records[0]!;
const Z = `0x${"00".repeat(32)}` as Hex;

// The Museum envelope file with its envelope's record type and effective time changed and the
// payload left as published.
const forgedEnvelope = (file: Buffer) => {
  const doc = JSON.parse(file.toString("utf8")) as {
    envelope: { recordType: string; effectiveAt: number };
  };
  doc.envelope.recordType = "FORGED_TYPE";
  doc.envelope.effectiveAt = 1;
  return JSON.stringify(doc);
};
const pin = legacyRegistries[1]!;

const txJson = (tx: SafeTx) => ({
  to: tx.to,
  value: tx.value.toString(),
  data: tx.data,
  operation: tx.operation,
  safeTxGas: tx.safeTxGas.toString(),
  baseGas: tx.baseGas.toString(),
  gasPrice: tx.gasPrice.toString(),
  gasToken: tx.gasToken,
  refundReceiver: tx.refundReceiver,
  nonce: tx.nonce.toString(),
});

it.skipIf(process.env["WRITE_VECTORS"] !== "1")("writes the vectors", async () => {
  // JCS ------------------------------------------------------------------------------------
  const jcsCases: object[] = Object.entries(rfc).map(([name, c]) => ({
    name: `RFC 8785 ${name}`,
    source: "RFC 8785",
    input: c.input,
    output: c.output,
  }));
  for (const [name, input] of [
    ["whitespace and order", ' [ 3 , {"b":1, "a":[2,1]} ] '],
    ["integer beyond 2^53 rounds", "9007199254740993"],
    ["exponent forms", "[1E21, 1e-7, 0.000001, -0, 5e-324]"],
    ["nested objects sort at every level", '{"z":{"b":1,"a":2},"a":[{"d":1,"c":2}]}'],
    ["Museum payload", new TextDecoder().decode(hexToBytes(v.payloadJcs as Hex))],
  ] as const) {
    jcsCases.push({ name, input, output: new TextDecoder().decode(jcsBytes(enc.encode(input))) });
  }
  for (const [name, input] of [
    ["duplicate member", '{"a":1,"a":2}'],
    ["lone surrogate", '"\\ud800"'],
    ["trailing comma", "[1,]"],
    ["leading zero", "01"],
    ["NaN", "NaN"],
    ["number out of range", "1e999"],
    ["raw control character", '"a\nb"'],
  ] as const) {
    jcsCases.push({ name, input, error: true });
  }
  jcsCases.push({ name: "byte order mark", inputHex: "0xefbbbf31", error: true });
  write("jcs.json", {
    description:
      "RFC 8785 canonicalization. input is JSON text (UTF-8); output is the canonical text. error: true means the input must be rejected (I-JSON).",
    cases: jcsCases,
  });

  // Hashes and LF ---------------------------------------------------------------------------
  const hashInputs: [string, Hex, string?][] = [
    ["empty", "0x", "FIPS 180-4, Keccak team"],
    ["abc", hexOfText("abc"), "FIPS 180-4, Keccak team"],
    ["Museum payload", v.payloadJcs as Hex, "6529-provenance test/fixtures/museum-vectors.json"],
  ];
  write("hash.json", {
    description: "Algorithm 1 is Keccak-256, algorithm 2 is SHA-256, over the bytes given.",
    cases: hashInputs.map(([name, bytes, source]) => ({
      name,
      source,
      bytes,
      keccak256: keccak256(bytes),
      sha256: sha256(bytes),
    })),
  });
  const lfInputs: [string, string][] = [
    ["CRLF", "a\r\nb\r\n"],
    ["lone CR", "a\rb\r"],
    ["CR CR LF", "a\r\r\nb"],
    ["already LF", "a\nb\n"],
    ["no line ending", "abc"],
  ];
  write("lf.json", {
    description:
      "The lf canonical form, of RAW_BYTES_LF and of any literal a registry's alias map reads as lf: CRLF and lone CR become LF, byte by byte.",
    cases: lfInputs.map(([name, s]) => ({
      name,
      input: hexOfText(s),
      output: bytesToHex(normalizeLf(enc.encode(s))),
    })),
  });

  // CIDs ------------------------------------------------------------------------------------
  const cidCases: object[] = museum.records.map((r) => ({
    name: `raw CIDv1 of ${r.path}`,
    source: "6529-provenance test/fixtures/museum-vectors.json (Kubo 0.43.1 agrees)",
    bytes: r.payloadJcs,
    cid: r.cid,
    text: r.cidText,
  }));
  cidCases.push({
    name: "raw CIDv1 of empty bytes",
    bytes: "0x",
    cid: bytesToHex(rawCidV1(new Uint8Array())),
    text: cidToString(rawCidV1(new Uint8Array())),
  });
  // Expected CIDs from an independent implementation of the same UnixFS layout, which reproduces
  // the CIDs 6529's Kubo-based add endpoint gave four real catalog files of 1.27 MB to 2.2 MB.
  const unixfsCases = [
    {
      name: "exactly 1 MiB: one raw block",
      length: 1048576,
      cid: "0x01551220631b84027d6b9e52b539c4e8373622d23032dfadc64d60af87339c9037e4f769",
      text: "bafkreidddocae7lltzjlkooe5a3tmiwsgazn7logjvqk7bzttsidpzhxne",
    },
    {
      name: "1 MiB + 1 byte: a dag-pb root over two raw leaves",
      length: 1048577,
      cid: "0x017012206971925b50e1cd9cf30f816ee4a117acf3b3fd5e47c584d1e6e6807dadb4a25d",
      text: "bafybeidjogjfwuhbzwopgd4bn3skcf5m6oz72xshywcndzxgqb623nfclu",
    },
    {
      name: "2 MiB + 5 bytes: three leaves, the last of 5 bytes",
      length: 2097157,
      cid: "0x0170122066866e8bb8c98b4762503a4ac6fdf775ade5cfa02c8da9025e50a682637bf0e3",
      text: "bafybeidgqzxixogjrndweub2jldp353vvxs47ibmrwuqexsqu2bgg67q4m",
    },
    {
      name: "exactly 3 MiB: three full leaves",
      length: 3145728,
      cid: "0x01701220f97a62113d2fc8afcc5cfb3824d4a0724299664a2b47ce7030edc751425174e8",
      text: "bafybeihzpjrbcpjpzcx4yxh3hasnjidsikmwmsrli7hhamhny5iueulu5a",
    },
  ];
  const v0 = parseCid("QmUNLLsPACCz1vLxQVkXqqLX5R1X345qqfHbsf67hvA3Nn");
  const decodeCases = [
    { name: "raw sha2-256", cid: v.cid },
    { name: "CIDv0", cid: bytesToHex(v0) },
    { name: "dag-pb CIDv1", cid: bytesToHex(encodeCidV1(0x70, 0x12, v0.slice(2))) },
    { name: "dag-json keccak-256", cid: bytesToHex(encodeCidV1(0x0129, 0x1b, new Uint8Array(32))) },
    { name: "dag-cbor sha2-256", cid: bytesToHex(encodeCidV1(0x71, 0x12, hexToBytes(v.sha256 as Hex))) },
    { name: "json sha2-256", cid: bytesToHex(encodeCidV1(0x0200, 0x12, hexToBytes(v.sha256 as Hex))) },
    {
      name: "raw identity",
      cid: bytesToHex(encodeCidV1(0x55, 0x00, enc.encode("thirty bytes of inline content"))),
    },
    { name: "raw blake3", cid: bytesToHex(encodeCidV1(0x55, 0x1e, new Uint8Array(32))) },
  ].map((c) => {
    const d = decodeCidBytes(c.cid as Hex);
    return {
      ...c,
      text: cidToString(c.cid as Hex),
      version: d.version,
      codec: d.codec,
      hashCode: d.hashCode,
      digest: bytesToHex(d.digest),
      checkableFromBytes: cidCoversBytes(d),
    };
  });
  write("cid.json", {
    description:
      "cases: the raw CIDv1 (0x01 0x55 0x12 0x20 ‖ SHA-256) of bytes, in binary and base32 text. decode: binary CIDs and their parts, and checkableFromBytes: true for a CIDv1 of a single-block codec (raw 0x55, dag-cbor 0x71, dag-json 0x0129, json 0x0200) with a sha2-256 (0x12), keccak-256 (0x1b) or identity (0x00) multihash, whose block is the content bytes. invalid: binary CIDs that must be rejected: varints are minimal, and a sha2-256 or keccak-256 digest is 32 bytes. registry: CID bytes against the registry's rule CID-1, which accepts no CID (empty) or 34 to 64 bytes starting with 0x01 and checks nothing else. text: CIDs as a release manifest row or a records file gives them, read to the binary CIDv1 the registry would hold (parseCidV1). A CIDv0 reads as the dag-pb CIDv1 with the same multihash, so the two forms of one CID compare equal. The text's form and the CID's version agree: base32 text (b or B) decodes to a CIDv1, whose first byte is 0x01, and Qm text to a CIDv0, the 34-byte SHA-256 multihash; 0x hex is the binary form of either. Each invalid text must be refused, whatever the version it is compared with. arweave: the 32 bytes of an Arweave transaction ID and its text, 43 base64url characters without padding, read by arweaveIdFromString. The 43 characters carry 258 bits, and the last 2 are zero, so the last character is one of AEIMQUYcgkosw048. Each invalid text must be refused: another last character, which atob reads as the same bytes as one of those, standard base64's + and /, padding, whitespace and any other length.",
    unixfs: {
      description:
        "The CID of a file added to IPFS with CIDv1, raw leaves, a fixed 1 MiB chunker and the balanced layout. Byte k of the file is k mod 251. Up to 1 MiB the file is one raw block; above it, a dag-pb root whose links name the raw leaves in order, each with an empty name and the leaf's size, and whose UnixFS data is a File with the total size and each leaf's size.",
      cases: unixfsCases,
    },
    cases: cidCases,
    decode: decodeCases,
    invalid: [
      { name: "digest length wrong", cid: "0x0155122001" },
      { name: "version 2", cid: "0x02551220" },
      { name: "version varint not minimal", cid: `0x8100551220${"ab".repeat(32)}` },
      { name: "sha2-256 digest of 16 bytes", cid: `0x01551210${"ab".repeat(16)}` },
    ],
    registry: [
      { name: "empty", cid: "0x" },
      { name: "raw CIDv1, 36 bytes", cid: v.cid },
      { name: "34 bytes starting 0x01", cid: `0x01${"ab".repeat(33)}` },
      { name: "64 bytes starting 0x01", cid: `0x01${"ab".repeat(63)}` },
      { name: "33 bytes", cid: `0x01${"ab".repeat(32)}` },
      { name: "65 bytes", cid: `0x01${"ab".repeat(64)}` },
      { name: "CIDv0, 34 bytes starting 0x12", cid: bytesToHex(v0) },
      { name: "100 bytes starting 0x02", cid: `0x02${"ab".repeat(99)}` },
    ].map((c) => ({ ...c, accepted: cidProblem(c.cid as Hex) === undefined })),
    text: {
      valid: [
        { name: "base32 CIDv1", text: v.cidText },
        { name: "base32upper CIDv1, multibase prefix B", text: v.cidText.toUpperCase() },
        { name: "the same CIDv1 in hex", text: v.cid },
        { name: "a dag-pb CIDv1", text: unixfsCases[1]!.text },
        {
          name: "the same file's CIDv0 reads as that CIDv1",
          text: "QmVSFxhiMowUXt8fStnJQwBU7fG83td6YeYu1LuncTHuSc",
        },
      ].map((c) => ({ ...c, cid: bytesToHex(parseCidV1(c.text)) })),
      invalid: [
        { name: "empty text", text: "" },
        { name: "spaces around the text", text: ` ${v.cidText}` },
        { name: "longer than the hex of a 64-byte CID", text: `0x01${"00".repeat(65)}` },
        { name: "a digest one byte short of its multihash length", text: v.cidText.slice(0, -2) },
        {
          name: "34 to 64 bytes starting 0x01, so CID-1 accepts it, but the multihash claims 33 bytes of a 32-byte digest",
          text: `0x01551221${v.sha256.slice(2)}`,
        },
        { name: "a complete identity CID under the registry's 34 bytes", text: "bafkqaaa" },
        { name: "base58 text that is not a CIDv0", text: "QmQmQm" },
        { name: "base32 text of a bare CIDv0 multihash, which is not a CIDv1", text: `b${base32Encode(v0)}` },
        {
          name: "a multibase prefix this package does not read",
          text: "zb2rhe5P4gXftAwvA4eXQ5HJwsER2owDyS9sKaQRRVQPn93bA",
        },
        { name: "hex with an odd number of digits", text: "0x015" },
      ],
    },
    arweave: {
      valid: [
        { name: "32 bytes", id: "0xfbffbf000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c" as Hex },
        { name: "text that starts with 0x", id: `0xd317${"07".repeat(30)}` as Hex },
        { name: "a last byte whose low 4 bits are set", id: `0x${"00".repeat(31)}0f` as Hex },
      ].map((c) => ({ ...c, text: arweaveIdToString(c.id) })),
      invalid: [
        { name: "the last character sets the lower bit past the 32 bytes", text: `${"A".repeat(42)}B` },
        { name: "the last character sets the upper bit past the 32 bytes", text: `${"A".repeat(42)}C` },
        { name: "standard base64 +", text: `+${"A".repeat(42)}` },
        { name: "standard base64 /", text: `/${"A".repeat(42)}` },
        { name: "padded to 44 characters", text: `${"A".repeat(43)}=` },
        { name: "whitespace inside", text: `${"A".repeat(10)}\n\t  ${"A".repeat(33)}` },
        { name: "a space before it", text: ` ${"A".repeat(43)}` },
        { name: "42 characters", text: "A".repeat(42) },
        { name: "44 characters", text: "A".repeat(44) },
      ],
    },
  });

  // Verification ----------------------------------------------------------------------------
  const envelope = readFileSync(join(__dirname, "fixtures", "6529NM-W-0029.envelope.json"));
  const lfDoc = enc.encode("# Title\n\nBody\n");
  const jcsExpected = { algorithm: 1, digest: v.keccak256, canonicalization: "RFC8785_JCS", cid: v.cid };
  const lfExpected = {
    algorithm: 2,
    digest: sha256(lfDoc),
    canonicalization: "RAW_BYTES_LF",
    cid: bytesToHex(rawCidV1(lfDoc)),
  };
  const pretty = JSON.stringify(
    JSON.parse(new TextDecoder().decode(hexToBytes(v.payloadJcs as Hex))),
    null,
    2,
  );
  const bom = "0xefbbbf";
  // 43 bytes, so an identity CID of it is 47 bytes, inside the registry's 34 to 64 (CID-1).
  const idDoc = enc.encode("# Identity\n\nA text short enough to inline.\n");
  // {"a": 1, "bb": [true, null]} in DAG-CBOR, keys sorted by length, then the same map with "bb"
  // first; and an RFC 8785 document with a member named "/".
  const cborDoc = hexToBytes("0xa261610162626282f5f6");
  const cborUnsorted = hexToBytes("0xa262626282f5f6616101");
  const cborExpected = { algorithm: 2, digest: sha256(cborDoc), canonicalization: "RAW_BYTES" };
  const slashDoc = enc.encode('{"link":{"/":"bafkreify54kj6vsc2c4kediv4ryl2orwu24zxywr7mu3qddm7nt7jxdqxe"}}');
  const idExpected = { algorithm: 2, digest: sha256(idDoc), canonicalization: "RAW_BYTES_LF" };
  type VerifyCase = {
    name: string;
    fetched: string;
    expected: { algorithm: number; digest: string; canonicalization: string; cid?: string };
    options?: {
      pointer?: string;
      tryMembers?: boolean;
      acceptCanonicalForm?: boolean;
      aliases?: Record<string, "jcs" | "lf" | "raw">;
    };
  };
  const verifyInputs: VerifyCase[] = [
    { name: "canonical payload", fetched: v.payloadJcs, expected: jcsExpected },
    {
      name: "SHA-256 over the same canonical bytes",
      fetched: v.payloadJcs,
      expected: { ...jcsExpected, algorithm: 2, digest: v.sha256 },
    },
    { name: "pretty-printed JSON is not a match", fetched: hexOfText(pretty), expected: jcsExpected },
    {
      name: "pretty-printed JSON with acceptCanonicalForm",
      fetched: hexOfText(pretty),
      expected: jcsExpected,
      options: { acceptCanonicalForm: true },
    },
    {
      name: "canonical JSON behind a byte order mark is not a match",
      fetched: bom + v.payloadJcs.slice(2),
      expected: jcsExpected,
    },
    {
      name: "non-canonical JSON that was published as it is",
      fetched: hexOfText('{ "a": 1 }'),
      expected: { algorithm: 1, digest: keccak256(hexOfText('{ "a": 1 }')), canonicalization: "RFC8785_JCS" },
    },
    { name: "Museum envelope file without tryMembers", fetched: bytesToHex(envelope), expected: jcsExpected },
    {
      name: "payload inside the Museum envelope file, with tryMembers",
      fetched: bytesToHex(envelope),
      expected: jcsExpected,
      options: { tryMembers: true },
    },
    {
      name: "genuine payload inside a forged envelope matches the member only",
      fetched: bytesToHex(enc.encode(forgedEnvelope(envelope))),
      expected: jcsExpected,
      options: { tryMembers: true },
    },
    {
      name: "tryMembers skips a member that is not an object",
      fetched: hexOfText('{"junk":"hello","more":"stuff"}'),
      expected: { algorithm: 2, digest: sha256(hexOfText('"hello"')), canonicalization: "RFC8785_JCS" },
      options: { tryMembers: true },
    },
    {
      name: "explicit pointer that matches",
      fetched: bytesToHex(envelope),
      expected: jcsExpected,
      options: { pointer: "/payload" },
    },
    {
      name: "explicit pointer that does not match",
      fetched: bytesToHex(envelope),
      expected: jcsExpected,
      options: { pointer: "/envelope" },
    },
    {
      name: "one byte changed",
      fetched: bytesToHex(
        enc.encode(
          new TextDecoder().decode(hexToBytes(v.payloadJcs as Hex)).replace("published", "publishet"),
        ),
      ),
      expected: jcsExpected,
    },
    { name: "LF text", fetched: bytesToHex(lfDoc), expected: lfExpected },
    { name: "CRLF text is not a match", fetched: hexOfText("# Title\r\n\r\nBody\r\n"), expected: lfExpected },
    {
      name: "CRLF text with acceptCanonicalForm",
      fetched: hexOfText("# Title\r\n\r\nBody\r\n"),
      expected: lfExpected,
      options: { acceptCanonicalForm: true },
    },
    {
      name: "CRLF text under LF_NORMALIZED, which the registry's alias map reads as LF text, is not a match",
      fetched: hexOfText("# Title\r\n\r\nBody\r\n"),
      expected: { ...lfExpected, canonicalization: "LF_NORMALIZED" },
      options: { aliases: { LF_NORMALIZED: "lf" } },
    },
    {
      name: "LF text under LF_NORMALIZED with no alias map has an unknown form",
      fetched: bytesToHex(lfDoc),
      expected: { ...lfExpected, canonicalization: "LF_NORMALIZED" },
    },
    {
      name: "LF text under LF_NORMALIZED on a registry whose alias map reads it as raw bytes is a match",
      fetched: bytesToHex(lfDoc),
      expected: { ...lfExpected, canonicalization: "LF_NORMALIZED" },
      options: { aliases: { LF_NORMALIZED: "raw" } },
    },
    {
      name: "CRLF text under LF_NORMALIZED read as raw bytes is a mismatch",
      fetched: hexOfText("# Title\r\n\r\nBody\r\n"),
      expected: { ...lfExpected, canonicalization: "LF_NORMALIZED" },
      options: { aliases: { LF_NORMALIZED: "raw" } },
    },
    {
      name: "bytes under RAW with no alias map have an unknown form",
      fetched: bytesToHex(lfDoc),
      expected: { ...lfExpected, canonicalization: "RAW" },
    },
    {
      name: "text with a lone CR is not a match",
      fetched: hexOfText("# Title\r\rBody\n"),
      expected: lfExpected,
    },
    {
      name: "text behind a byte order mark is not a match",
      fetched: bom + bytesToHex(lfDoc).slice(2),
      expected: lfExpected,
    },
    {
      name: "unknown canonicalization: the digest matches but the form is unchecked",
      fetched: hexOfText("x"),
      expected: { algorithm: 1, digest: keccak256(hexOfText("x")), canonicalization: "SOMETHING_ELSE" },
    },
    {
      name: "canonical bytes whose CID names other bytes",
      fetched: v.payloadJcs,
      expected: { ...jcsExpected, cid: bytesToHex(rawCidV1(hexToBytes(hexOfText("other")))) },
    },
    {
      name: "LF text that is not UTF-8",
      fetched: "0x41ff0a",
      expected: { algorithm: 2, digest: sha256("0x41ff0a"), canonicalization: "RAW_BYTES_LF" },
    },
    {
      name: "duplicate member is invalid",
      fetched: hexOfText('{"a":1,"a":1}'),
      expected: { algorithm: 1, digest: v.keccak256, canonicalization: "RFC8785_JCS" },
    },
    {
      name: "explicit pointer into a file behind a byte order mark",
      fetched: bom + bytesToHex(envelope).slice(2),
      expected: jcsExpected,
      options: { pointer: "/payload" },
    },
    {
      name: "RAW_BYTES_LF text hashed with Keccak-256, a pair its page does not name",
      fetched: bytesToHex(lfDoc),
      expected: { ...lfExpected, algorithm: 1, digest: keccak256(lfDoc) },
    },
    {
      name: "dag-cbor CID whose multihash is not the hash of the bytes",
      fetched: v.payloadJcs,
      expected: {
        ...jcsExpected,
        cid: bytesToHex(encodeCidV1(0x71, 0x12, hexToBytes(sha256(hexOfText("other"))))),
      },
    },
    {
      name: "dag-cbor CID whose multihash is the SHA-256 of JSON bytes, which are not dag-cbor, is unchecked",
      fetched: v.payloadJcs,
      expected: { ...jcsExpected, cid: bytesToHex(encodeCidV1(0x71, 0x12, hexToBytes(v.sha256 as Hex))) },
    },
    {
      name: "dag-cbor CID over bytes that decode as dag-cbor",
      fetched: bytesToHex(cborDoc),
      expected: { ...cborExpected, cid: bytesToHex(encodeCidV1(0x71, 0x12, hexToBytes(sha256(cborDoc)))) },
    },
    {
      name: "dag-cbor CID over bytes whose map keys are out of order is unchecked",
      fetched: bytesToHex(cborUnsorted),
      expected: {
        algorithm: 2,
        digest: sha256(cborUnsorted),
        canonicalization: "RAW_BYTES",
        cid: bytesToHex(encodeCidV1(0x71, 0x12, hexToBytes(sha256(cborUnsorted)))),
      },
    },
    {
      name: "dag-json CID over JSON bytes",
      fetched: v.payloadJcs,
      expected: { ...jcsExpected, cid: bytesToHex(encodeCidV1(0x0129, 0x12, hexToBytes(v.sha256 as Hex))) },
    },
    {
      name: "dag-json CID over JSON with a member named /, a link the package does not decode, is unchecked",
      fetched: bytesToHex(slashDoc),
      expected: {
        algorithm: 1,
        digest: keccak256(slashDoc),
        canonicalization: "RFC8785_JCS",
        cid: bytesToHex(encodeCidV1(0x0129, 0x12, hexToBytes(sha256(slashDoc)))),
      },
    },
    {
      name: "json codec CID with a Keccak-256 multihash of the bytes",
      fetched: v.payloadJcs,
      expected: {
        ...jcsExpected,
        cid: bytesToHex(encodeCidV1(0x0200, 0x1b, hexToBytes(v.keccak256 as Hex))),
      },
    },
    {
      name: "identity multihash that holds the bytes",
      fetched: bytesToHex(idDoc),
      expected: { ...idExpected, cid: bytesToHex(encodeCidV1(0x55, 0x00, idDoc)) },
    },
    {
      name: "identity multihash that holds other bytes",
      fetched: bytesToHex(idDoc),
      expected: {
        ...idExpected,
        cid: bytesToHex(
          encodeCidV1(
            0x55,
            0x00,
            idDoc.map((b) => b ^ 1),
          ),
        ),
      },
    },
    {
      name: "dag-pb CID from other import settings is unchecked",
      fetched: v.payloadJcs,
      expected: { ...jcsExpected, cid: bytesToHex(encodeCidV1(0x70, 0x12, hexToBytes(v.sha256 as Hex))) },
    },
    {
      name: "raw CID with a blake3 multihash is unchecked",
      fetched: v.payloadJcs,
      expected: { ...jcsExpected, cid: bytesToHex(encodeCidV1(0x55, 0x1e, hexToBytes(v.sha256 as Hex))) },
    },
    {
      name: "CID with a codec the package does not know is unchecked",
      fetched: v.payloadJcs,
      expected: { ...jcsExpected, cid: bytesToHex(encodeCidV1(0x0300, 0x12, hexToBytes(v.sha256 as Hex))) },
    },
  ];
  const verifyCases = verifyInputs.map((c) => {
    const r = verifyBytes(
      hexToBytes(c.fetched as Hex),
      { ...c.expected, canonicalizationLiteral: c.expected.canonicalization } as never,
      c.options ?? {},
    );
    return {
      ...c,
      result: {
        verified: r.verified,
        contentVerified: r.contentVerified,
        verdict: r.verdict,
        form: r.form,
        digestMatch: r.digestMatch,
        canonicalDigestMatch: r.canonicalDigestMatch,
        scope: r.scope,
        computedDigest: r.computedDigest,
        canonicalDigest: r.canonicalDigest,
        pointer: r.canonical.pointer ?? null,
        alreadyCanonical: r.error ? null : r.canonical.alreadyCanonical,
        cid: r.cid.status,
        canonicalCid: r.canonicalCid?.status ?? null,
        pairing: r.pairing,
        error: Boolean(r.error),
      },
    };
  });
  write("verify.json", {
    description:
      "fetched bytes against a registry content hash. The rule: hash the bytes as fetched, compare the result with the digest, check that the bytes are in canonical form, then check the CID. The canonical form comes from the literal in expected.canonicalization: RFC8785_JCS is jcs, RAW_BYTES_LF is lf and RAW_BYTES is raw, the profile's three literals. Any other literal, LF_NORMALIZED, RAW and IDENTITY included, has a meaning only on the registry that registered it: options.aliases, a map from literal to jcs, lf or raw for that registry, gives it, and without an entry its form is unknown. An alias entry is read before the profile's meaning. digestMatch, form and cid are the three answers. verified is true exactly when verdict is match: the fetched bytes hash to the digest, are canonical, and the CID addresses them or is absent. contentVerified is true when the fetched bytes hash to the digest and are canonical, scope whole, whatever the CID: verdicts match, cid-unchecked and cid-mismatch. cid-unchecked: the bytes hash to the digest and are canonical, but the CID cannot be checked from the bytes (cid not-checkable). cid-mismatch: the bytes hash to the digest and are canonical, but the CID does not address them or is not a valid CID. unknown-form: the bytes hash to the digest but the canonicalization is unknown, so their form is unchecked. form is canonical, not-canonical, unknown or invalid (not UTF-8 for JCS or LF text, or not I-JSON). not-canonical: the fetched bytes or their canonical form hash to the digest, but the fetched bytes are not canonical (pretty-printed JSON, a CR byte, a byte order mark); it is a failure. canonical-match: the same case with options.acceptCanonicalForm. member-match: only with options.pointer, or options.tryMembers, which tries each top-level member whose value is an object, in document order; it verifies that member only, never the rest of the file. A pointer and tryMembers read the file after a leading byte order mark. mismatch: neither form hashes to the digest. invalid: the bytes cannot be read under the canonicalization. digestMatch: the fetched bytes as fetched hash to the digest. canonicalDigestMatch: the canonical bytes, of the whole file or of the member, do. cid is checked against the fetched bytes for scope whole and against the member's canonical bytes for scope member; canonicalCid against the canonical bytes when they differ from the fetched bytes, else null. Each is match, mismatch, not-checkable, absent or invalid. A CID is checked from the bytes when it is a CIDv1 of a single-block codec (raw 0x55, dag-cbor 0x71, dag-json 0x0129, json 0x0200) with a sha2-256, keccak-256 or identity multihash: its multihash must be the hash of the bytes, or for identity the bytes themselves, and the bytes must decode under the codec: json is UTF-8 I-JSON; dag-json is the same with no member named / (the link and bytes forms, which the package does not decode); dag-cbor is one item in DAG-CBOR's strict form (shortest integers and lengths, definite lengths, text keys sorted by length then bytewise with no duplicate, 64-bit floats, false, true and null as the only simple values, tag 42 links only). Bytes the multihash names that do not decode give not-checkable. A dag-pb CID with sha2-256 is checked by rebuilding the file with CIDv1, raw leaves, a 1 MiB chunker and the balanced layout (cid.json, unixfs); a different CID is not-checkable. Every other CID is not-checkable. pairing says whether the canonicalization's page names expected.algorithm: jcs names 1 (Keccak-256), lf and raw name 2 (SHA-256); named, not-named, or unknown for an unknown canonicalization. It never changes the verdict.",
    cases: verifyCases,
  });

  // Current version ------------------------------------------------------------------------------
  // The registry's answers come from a model of findCurrent (contract rule DEL-9); the calls and the
  // result are readCurrentVersion's.
  const currentInputs: {
    name: string;
    versions: string;
    subjectDeleted?: boolean;
    options: { window: number; maxCalls?: number; fromVersion?: number };
  }[] = [
    { name: "the latest version is live", versions: "..", options: { window: 1000 } },
    { name: "pages down through deleted versions", versions: ".xxxx", options: { window: 2 } },
    { name: "a window of one version", versions: ".xx", options: { window: 1 } },
    { name: "a live version between deleted ones", versions: "x.xx", options: { window: 2 } },
    {
      name: "maxCalls runs out: incomplete, with the version to resume at",
      versions: ".xxxxx",
      options: { window: 2, maxCalls: 2 },
    },
    {
      name: "resuming an incomplete read from resumeAt",
      versions: ".xxxxx",
      options: { window: 2, fromVersion: 2 },
    },
    {
      name: "(0, 0): no live version at or below the start",
      versions: "xx.",
      options: { window: 1000, fromVersion: 2 },
    },
    { name: "an unknown subject", versions: "", options: { window: 1000 } },
    { name: "a deleted subject", versions: "xx", subjectDeleted: true, options: { window: 1000 } },
    { name: "every version deleted, the subject not", versions: "xxx", options: { window: 1000 } },
  ];
  const currentCases = [];
  for (const c of currentInputs) {
    const s = { deleted: [...c.versions].map((ch) => ch === "x"), subjectDeleted: c.subjectDeleted ?? false };
    const { client, calls } = modelClient(s);
    const r = await readCurrentVersion(client, Z, Z, c.options);
    currentCases.push({
      name: c.name,
      deleted: s.deleted,
      subjectDeleted: s.subjectDeleted,
      options: c.options,
      calls: calls
        .filter((k) => k.functionName === "findCurrent")
        .map((k) => {
          const answer = findCurrentModel(s, k.args[1] as number, k.args[2] as number);
          return {
            fromVersion: k.args[1],
            maxVersions: k.args[2],
            ...("revert" in answer ? { reverts: answer.revert } : { returns: answer }),
          };
        }),
      result: {
        status: r.status,
        ...(r.status === "found" ? { version: r.version.version } : {}),
        ...(r.status === "none" ? { reason: r.reason } : {}),
        ...(r.status === "incomplete" ? { resumeAt: r.resumeAt } : {}),
        calls: r.calls,
      },
    });
  }
  write("current.json", {
    description:
      "A subject's current version, the newest one not deleted, read with findCurrent(subjectId, fromVersion, maxVersions) at one block (contract rule DEL-9). deleted lists versions 1 to n, true where the version is deleted; subjectDeleted is the subject's own flag. findCurrent reverts UnknownSubject for a subject with no versions, SubjectIsDeleted for a deleted subject and NoCurrentVersion when no version is live. Otherwise it reads down from fromVersion, or from the latest version when fromVersion is 0, at most maxVersions versions, and returns (v, 0) for the first live version v, (0, 0) after reading version 1 deleted, or (0, resumeAt) when the window ran out, resumeAt being the next version to read. The reader calls it with maxVersions = options.window, from options.fromVersion (default 0); while it returns (0, r) with r not 0, it calls again from r, at most options.maxCalls calls (default 16). calls lists each findCurrent call with what the registry returns or reverts with. result: found, with the version, which the reader then reads with getVersion; none, with the revert's name, and (0, 0) gives NoCurrentVersion; or incomplete, with resumeAt, when maxCalls calls found nothing. result.calls counts the contract calls, getVersion included. A registry of an earlier test build has no findCurrent, and the reader calls current once instead.",
    cases: currentCases,
  });

  // Calldata, MultiSend, SafeTx -------------------------------------------------------------
  const rec: RecordInput = {
    subjectId: v.subjectId as Hex,
    recordType: v.recordTypeId as Hex,
    schemaId: v.schemaId as Hex,
    contentHash: {
      algorithm: 1,
      digest: v.keccak256 as Hex,
      canonicalizationId: museum.canonicalization.id as Hex,
    },
    effectiveAt: BigInt(v.effectiveAt),
    cid: v.cid as Hex,
    arweaveId: Z,
    label: v.label,
    expectedVersion: 0,
  };
  const KEY = "0x56ec02E81f5Cd36E49cA5382A5f55a00A4906F94";
  const actions: Action[] = [
    { kind: "registerCanonicalization", literal: "RAW_BYTES_LF", specCid: "0x" },
    { kind: "registerRecordType", literal: "PUBLIC_DOCUMENT" },
    {
      kind: "registerSchema",
      literal: "PUBLIC_DOCUMENT_V1",
      documentHash: {
        algorithm: 1,
        digest: keccak256("0x7b7d"),
        canonicalizationId: literalId("RFC8785_JCS"),
      },
      cid: v.cid as Hex,
      document: "0x",
    },
    {
      kind: "openRelease",
      header: {
        manifestCid: v.cid as Hex,
        manifestHash: rec.contentHash,
        rootCid: "0x",
        arweaveId: Z,
        sourceCommit: "0x92966f2836ebf2af06edfe0fe2cff25041307c92",
        label: "release",
      },
    },
    { kind: "publish", releaseId: 3, records: [rec] },
    { kind: "sealRelease", releaseId: 3, expectedRecordCount: 1 },
    {
      kind: "deleteVersion",
      subjectId: v.subjectId as Hex,
      version: 1,
      reasonDigest: keccak256(toHex("reason")),
    },
    {
      kind: "deleteVersions",
      subjectId: v.subjectId as Hex,
      fromVersion: 1,
      toVersion: 2,
      reasonDigest: keccak256(toHex("reason")),
    },
    { kind: "deleteSubject", subjectId: v.subjectId as Hex, reasonDigest: keccak256(toHex("reason")) },
    { kind: "setPublisher", publisher: KEY, authorized: true },
    { kind: "transferOwnership", newOwner: KEY },
    { kind: "acceptOwnership" },
    { kind: "freeze" },
    { kind: "declareSuccessor", successor: KEY },
  ];
  const json = (x: unknown) =>
    JSON.parse(JSON.stringify(x, (_k, val) => (typeof val === "bigint" ? val.toString() : val)));
  write("calldata.json", {
    description:
      "Each registry write with its arguments and its ABI calldata, which is the same in every known build, v1.0.0-beta.1 included. Integers are decimal strings.",
    cases: actions.map((a) => ({ name: a.kind, action: json(a), calldata: encodeAction(a) })),
  });

  const calls = actions.slice(0, 3).map((a) => ({ to: pin.registry, value: 0n, data: encodeAction(a) }));
  const sepoliaTx = {
    ...sepoliaSafe,
    value: "0",
    safeTxGas: "0",
    baseGas: "0",
    gasPrice: "0",
    gasToken: zeroAddress,
    refundReceiver: zeroAddress,
  };
  const built = safeTxFor(calls, 19n);
  write("safe.json", {
    description:
      "SafeTx hashes (EIP-712, Safe v1.4.1 domain {chainId, verifyingContract}) and MultiSend packing (uint8 operation ‖ address ‖ uint256 value ‖ uint256 length ‖ data). typedData is the eth_signTypedData_v4 JSON.",
    safeTxHash: [
      {
        name: "executed on Sepolia",
        source: sepoliaSafe.source,
        chainId: 11155111,
        safe: sepoliaSafe.safe,
        tx: {
          to: sepoliaTx.to,
          value: "0",
          data: sepoliaTx.data,
          operation: sepoliaTx.operation,
          safeTxGas: "0",
          baseGas: "0",
          gasPrice: "0",
          gasToken: zeroAddress,
          refundReceiver: zeroAddress,
          nonce: sepoliaSafe.nonce,
        },
        hash: sepoliaSafe.safeTxHash,
      },
      {
        name: "three registrations batched",
        chainId: pin.chainId,
        safe: pin.safe,
        tx: txJson(built),
        hash: safeTxHash(pin.chainId, pin.safe, built),
        typedData: JSON.parse(safeTxTypedDataJson(pin.chainId, pin.safe, built)),
      },
    ],
    multiSend: [
      {
        name: "three registrations",
        calls: calls.map((c) => ({ operation: 0, to: c.to, value: "0", data: c.data })),
        data: encodeMultiSend(calls),
      },
    ],
  });

  // Governance allow-list -------------------------------------------------------------------
  const goodBatch = buildGovernanceSafeTxs(pin, [actions[1]!, actions[2]!], 19n)[0]!.tx;
  const goodSingle = buildGovernanceSafeTxs(pin, [{ kind: "freeze" }], 20n)[0]!.tx;
  const c = (a: Action) => ({ to: pin.registry, value: 0n, data: encodeAction(a) });
  const schemaOf = (literal: string): Action => ({
    kind: "registerSchema",
    literal,
    documentHash: {
      algorithm: 1,
      digest: keccak256(toHex(literal)),
      canonicalizationId: literalId("RFC8785_JCS"),
    },
    cid: `0x01${"ab".repeat(63)}` as Hex,
    document: "0x",
  });
  const longSchema = (i: number) => schemaOf(`S${String(i).padStart(3, "0")}${"X".repeat(124)}`);
  const govCases: [string, SafeTx][] = [
    ["batch of two registrations", goodBatch],
    ["freeze alone", goodSingle],
    [
      "setPublisher revoke alone",
      buildGovernanceSafeTxs(pin, [{ kind: "setPublisher", publisher: KEY, authorized: false }], 0n)[0]!.tx,
    ],
    ["value not zero", { ...goodSingle, value: 1n }],
    ["safeTxGas not zero", { ...goodSingle, safeTxGas: 1n }],
    ["gasPrice not zero", { ...goodSingle, gasPrice: 1n }],
    ["gasToken not zero", { ...goodSingle, gasToken: KEY }],
    ["nonce above 2^53 - 1", { ...goodSingle, nonce: 2n ** 53n }],
    ["operation 0 to another address", { ...goodSingle, to: KEY }],
    ["operation 1 to another address", { ...goodBatch, to: KEY }],
    ["batch of one", { ...goodBatch, data: encodeMultiSend([c(actions[1]!)]) }],
    [
      "batch of seventeen",
      {
        ...goodBatch,
        data: encodeMultiSend(
          Array.from({ length: 17 }, (_, i) => c({ kind: "registerRecordType", literal: `T${i}` })),
        ),
      },
    ],
    [
      "high-impact call in a batch",
      { ...goodBatch, data: encodeMultiSend([c(actions[1]!), c({ kind: "freeze" })]) },
    ],
    [
      "inner call to another address",
      { ...goodBatch, data: encodeMultiSend([c(actions[1]!), { ...c(actions[2]!), to: KEY }]) },
    ],
    [
      "inner call with value",
      { ...goodBatch, data: encodeMultiSend([c(actions[1]!), { ...c(actions[2]!), value: 1n }]) },
    ],
    ["publish is not governance", safeTxFor([c(actions[4]!)], 0n)],
    [
      "schema with an on-chain document",
      safeTxFor(
        [c({ ...(actions[2] as Extract<Action, { kind: "registerSchema" }>), document: "0x7b7d" })],
        0n,
      ),
    ],
    [
      "setPublisher of the zero address",
      safeTxFor([c({ kind: "setPublisher", publisher: zeroAddress, authorized: false })], 0n),
    ],
    [
      "publisher grant batched with a registration (high impact, batchable)",
      {
        ...goodBatch,
        data: encodeMultiSend([
          c(actions[1]!),
          c({ kind: "setPublisher", publisher: KEY, authorized: true }),
        ]),
      },
    ],
    [
      "schema with a zero document digest",
      safeTxFor(
        [
          c({
            ...(actions[2] as Extract<Action, { kind: "registerSchema" }>),
            documentHash: { algorithm: 1, digest: Z, canonicalizationId: literalId("RFC8785_JCS") },
          }),
        ],
        0n,
      ),
    ],
    [
      "deleteVersion of a zero subject",
      safeTxFor(
        [c({ kind: "deleteVersion", subjectId: Z, version: 1, reasonDigest: keccak256(toHex("reason")) })],
        0n,
      ),
    ],
    [
      "deleteVersion of version 0",
      safeTxFor(
        [
          c({
            kind: "deleteVersion",
            subjectId: v.subjectId as Hex,
            version: 0,
            reasonDigest: keccak256(toHex("reason")),
          }),
        ],
        0n,
      ),
    ],
    [
      "deleteVersions from version 0",
      safeTxFor(
        [
          c({
            kind: "deleteVersions",
            subjectId: v.subjectId as Hex,
            fromVersion: 0,
            toVersion: 1,
            reasonDigest: keccak256(toHex("reason")),
          }),
        ],
        0n,
      ),
    ],
    [
      "transferOwnership to the zero address cancels a pending transfer (AUT-2)",
      safeTxFor([c({ kind: "transferOwnership", newOwner: zeroAddress })], 0n),
    ],
    [
      "schema with no CID (a SafeTx cannot carry the document, so REG-4 needs the CID)",
      safeTxFor([c({ ...(actions[2] as Extract<Action, { kind: "registerSchema" }>), cid: "0x" })], 0n),
    ],
    [
      "schema CID that is a CIDv0 (CID-1 needs a leading 0x01)",
      safeTxFor(
        [
          c({
            ...(actions[2] as Extract<Action, { kind: "registerSchema" }>),
            cid: `0x1220${"ab".repeat(32)}`,
          }),
        ],
        0n,
      ),
    ],
    [
      "specification CID of 3 bytes (CID-1 needs 34 to 64)",
      safeTxFor([c({ kind: "registerCanonicalization", literal: "RAW_BYTES_LF", specCid: "0x015512" })], 0n),
    ],
    [
      "deleteSubject of a zero subject",
      safeTxFor([c({ kind: "deleteSubject", subjectId: Z, reasonDigest: keccak256(toHex("reason")) })], 0n),
    ],
    [
      "16 registerSchema calls with 24-character literals and 64-byte CIDs",
      safeTxFor(
        Array.from({ length: 16 }, (_, i) => c(schemaOf(`SCHEMA_${String(i).padStart(17, "0")}`))),
        2n ** 53n - 1n,
      ),
    ],
    [
      "13 registerSchema calls with 128-character literals",
      safeTxFor(
        Array.from({ length: 13 }, (_, i) => c(longSchema(i))),
        2n ** 53n - 1n,
      ),
    ],
    [
      "14 registerSchema calls with 128-character literals (typed data over 16 Ki characters)",
      safeTxFor(
        Array.from({ length: 14 }, (_, i) => c(longSchema(i))),
        0n,
      ),
    ],
  ];
  write("governance.json", {
    description:
      "Governance SafeTxs checked against the 6529 Desktop SafeTx schema for one pin. valid: true means it must be accepted; false means it must be refused.",
    pin,
    multiSendCallOnly: "0x9641d764fc13c8B624c04430C7356C1C7C8102e2",
    maxTypedDataChars: 16384,
    singleCallOnly: [
      "deleteVersion",
      "deleteVersions",
      "deleteSubject",
      "freeze",
      "declareSuccessor",
      "transferOwnership",
      "acceptOwnership",
    ],
    cases: govCases.map(([name, tx]) => ({
      name,
      tx: txJson(tx),
      typedDataChars: safeTxTypedDataJson(pin.chainId, pin.safe, tx).length,
      valid: checkGovernanceSafeTx(pin, tx).length === 0,
    })),
  });

  // Publish call limits ---------------------------------------------------------------------
  const recs: RecordInput[] = Array.from({ length: 120 }, (_, i) => ({
    ...rec,
    subjectId: keccak256(toHex(`subject ${i}`)),
    label: `Document ${i}: a title of some forty bytes`,
  }));
  write("publish-limits.json", {
    description:
      "The most records, from the first, whose publish(releaseId, records) calldata fits a sender's limits. Records are the Museum vector with the subject and label given.",
    releaseId: 3,
    baseRecord: json(rec),
    records: recs.map((r) => ({ subjectId: r.subjectId, label: r.label })),
    cases: [
      {
        name: "standard sender",
        limits: {
          maxCalldataBytes: STANDARD_SENDER.maxCalldataBytes,
          maxRecordsPerCall: STANDARD_SENDER.maxRecordsPerCall,
        },
        maxRecords: maxRecordsWithin(3, recs, 0, STANDARD_SENDER),
      },
      {
        name: "Desktop forwarded wallet",
        limits: {
          maxCalldataBytes: DESKTOP_FORWARDED_SENDER.maxCalldataBytes,
          maxRecordsPerCall: DESKTOP_FORWARDED_SENDER.maxRecordsPerCall,
        },
        maxRecords: maxRecordsWithin(3, recs, 0, DESKTOP_FORWARDED_SENDER),
      },
    ],
    smallRecords: {
      description:
        "The same records with empty labels. Even then 10 KiB holds fewer than 20 valid records, so the forwarded wallet's 20-record limit does not bind first.",
      limits: {
        maxCalldataBytes: DESKTOP_FORWARDED_SENDER.maxCalldataBytes,
        maxRecordsPerCall: DESKTOP_FORWARDED_SENDER.maxRecordsPerCall,
      },
      maxRecords: maxRecordsWithin(
        3,
        recs.map((r) => ({ ...r, label: "" })),
        0,
        DESKTOP_FORWARDED_SENDER,
      ),
    },
    capabilities: {
      description:
        "wallet_getCapabilities answers and the sender limits read from them (readSenderCapability, chain 11155111).",
      cases: [
        {
          answer: { "0xaa36a7": { desktopForwarding: { maxTransactionDataBytes: 10240 } } },
          maxCalldataBytes: 10240,
          maxRecordsPerCall: 20,
          setsGas: false,
        },
        {
          answer: {},
          maxCalldataBytes: STANDARD_SENDER.maxCalldataBytes,
          maxRecordsPerCall: STANDARD_SENDER.maxRecordsPerCall,
          setsGas: true,
        },
      ],
    },
  });
});

// Profile V1.3: the exports and the token index ----------------------------------------------
it.skipIf(process.env["WRITE_VECTORS"] !== "1")("writes the profile V1.3 vectors", () => {
  const catalog = v13Catalog();
  catalog.push(
    v13Record(
      "PRV_RIGHTS",
      "EX-W-0002/display",
      "permission",
      { scope: "display", status: "restricted", valid: "2020/2030" },
      { about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: "EX-W-0002" } }] },
    ),
  );
  write(
    "exports-v13.json",
    exportVectors({
      registry: V13_REGISTRY,
      asOf: "2027-01-01T00:00:00Z",
      linkedArtBaseUri: "https://example.org/linked-art/",
      iiifBaseUri: "https://example.org/iiif/",
      imageSizes: { [IMAGE.cid]: { width: 640, height: 480 } },
      versions: catalog.map((v) => ({
        subjectId: v.subjectId,
        version: v.version,
        digest: v.digest,
        payload: v.payload,
      })),
      edtf: [
        ...Array.from({ length: 17 }, (_, i) => ({ edtf: `2021-${25 + i}`, groupings: true })),
        { edtf: "2023-28", groupings: true },
        { edtf: "-0500-40", groupings: true },
        { edtf: "2021-21", groupings: true },
        { edtf: "2021-33", groupings: false },
        { edtf: "2021-41~", groupings: true },
        { edtf: "2021-29/2022-32", groupings: true },
        { edtf: "XXXX-33", groupings: true },
      ],
      amounts: [
        "1500.00",
        "0.5",
        "0.1",
        "0",
        "1200",
        "0.000000000000000001",
        "0.123456789012345678",
        "9007199254740993",
      ],
    }),
  );

  const example = (file: string) =>
    v13Examples().find((e) => e.file === file)!.payload as Record<string, unknown>;
  const mixedCase = {
    ...example("entity.century-31.v1-3.json"),
    profile: "PRV_PROFILE_V1.2",
    subject: { ns: "example.org", local_id: "EX-W-0007" },
    about: [{ role: "primary", ref: "eip155:1/erc721:0xa7d8d9ef8D8Ce8992Df33D8b8CF4Aebabd5bD270/100000031" }],
  };
  const caip19Counterparty = {
    ...example("entity.example-counterparty.v1-3.json"),
    profile: "PRV_PROFILE_V1.2",
    subject: { ns: "example.org", local_id: "EX-W-0098" },
    about: [],
    evidence: [],
    body: {
      label: { en: "A caip19 value that is a counterparty: reference" },
      identifiers: [{ scheme: "caip19", value: "counterparty:RAREPEPE" }],
    },
  };
  const release = [
    "attestation.example-bip137.v1-3.json",
    "entity.century-31.v1-3.json",
    "entity.example-counterparty.v1-3.json",
    "entity.example-erc1155-max-token-id.v1-3.json",
  ].map((file) => {
    const p = example(file);
    const s = p["subject"] as { ns: string; local_id: string };
    return { subjectId: profileSubjectId(s.ns, String(p["record_type"]), s.local_id), payload: p };
  });
  const withMixed = [
    ...release,
    { subjectId: profileSubjectId("example.org", "PRV_ENTITY", "EX-W-0007"), payload: mixedCase },
  ];
  const rows = withMixed.map((r) => ({ subject_id: r.subjectId }));
  const map = buildTokenIndex(withMixed);
  const erc = "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031";
  write(
    "token-index.json",
    tokenVectors({
      keys: [
        erc,
        "eip155:1/erc721:0xA7d8d9ef8D8Ce8992Df33D8b8CF4Aebabd5bD270/100000031",
        `eip155:1/erc1155:0x2222222222222222222222222222222222222222/${(2n ** 256n - 1n).toString()}`,
        `eip155:1/erc1155:0x2222222222222222222222222222222222222222/${(2n ** 256n).toString()}`,
        "eip155:1/erc20:0x2222222222222222222222222222222222222222/1",
        "eip155:1/erc721:0x2222222222222222222222222222222222222222/01",
        "eip155:1/erc721:0x2222222222222222222222222222222222222222",
        "hedera:mainnet/nft:0.0.55492/12",
        "counterparty:RAREPEPE",
        "counterparty:RAREPEPE.card_1",
        "counterparty:APEPE",
      ],
      payloads: [
        ...release.map((r, i) => ({
          name: ["bip137 attestation", "CENTURY #31", "RAREPEPE", "ERC-1155 token ID 2^256 - 1"][i]!,
          payload: r.payload,
        })),
        { name: "V1.2 record with a mixed-case ERC address", payload: mixedCase },
        {
          name: "V1.2 caip19 identifier whose value is a counterparty: reference",
          payload: caip19Counterparty,
        },
      ],
      release: withMixed,
      manifests: [
        {
          name: "the map the records give",
          manifest: { kind: "6529-provenance release manifest v1", records: rows, tokens: map },
        },
        {
          name: "rows in upper-case hex",
          manifest: {
            kind: "6529-provenance release manifest v1",
            records: rows.map((r) => ({ subject_id: `0x${r.subject_id.slice(2).toUpperCase()}` })),
            tokens: map,
          },
        },
        {
          name: "a token keyed as the V1.2 record writes it",
          manifest: {
            kind: "6529-provenance release manifest v1",
            records: rows,
            tokens: {
              ...map,
              "eip155:1/erc721:0xa7d8d9ef8D8Ce8992Df33D8b8CF4Aebabd5bD270/100000031": map[erc],
            },
          },
        },
      ],
      lookups: [
        erc,
        "eip155:1/erc721:0xA7d8d9ef8D8Ce8992Df33D8b8CF4Aebabd5bD270/100000031",
        "counterparty:RAREPEPE",
        "counterparty:PEPECASH",
      ],
    }),
  );
});
