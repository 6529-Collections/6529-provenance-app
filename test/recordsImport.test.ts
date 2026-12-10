// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { bytesToHex, hexToBytes, keccak256, sha256, toHex, type Hex } from "viem";
import { literalId, MAX_EFFECTIVE_AT } from "../src/actions.js";
import { ZERO32 } from "../src/cid.js";
import { assignExpectedVersions, parseRecordRows, recordFromFile } from "../src/recordsImport.js";
import vectors from "./fixtures/museum-vectors.json" with { type: "json" };

const v = vectors.records[0]!;

describe("parseRecordRows", () => {
  const row = {
    subject: v.subjectPreimage,
    recordType: v.recordTypeLiteral,
    schema: v.schemaLiteral,
    algorithm: 1,
    digest: v.keccak256,
    canonicalization: "RFC8785_JCS",
    effectiveAt: v.effectiveAt,
    cid: v.cidText,
    label: v.label,
  };

  it("takes literals and text and gives the registry's IDs", () => {
    const [r] = parseRecordRows(JSON.stringify([row]));
    expect(r!.input).toMatchObject({
      subjectId: v.subjectId,
      recordType: v.recordTypeId,
      schemaId: v.schemaId,
      contentHash: { algorithm: 1, digest: v.keccak256, canonicalizationId: vectors.canonicalization.id },
      effectiveAt: BigInt(v.effectiveAt),
      cid: v.cid,
      arweaveId: ZERO32,
    });
  });

  it("accepts both forms of an ID when they name one ID", () => {
    const [r] = parseRecordRows(
      JSON.stringify([
        {
          ...row,
          schemaId: v.schemaId.toUpperCase().replace("0X", "0x"),
          canonicalizationId: literalId("RFC8785_JCS"),
        },
      ]),
    );
    expect(r!.input.schemaId.toLowerCase()).toBe(v.schemaId.toLowerCase());
    expect(r!.input.contentHash.canonicalizationId).toBe(vectors.canonicalization.id);
  });

  it("accepts hex IDs, an ISO date and an object with records", () => {
    const [r] = parseRecordRows(
      JSON.stringify({
        records: [
          {
            ...row,
            subject: undefined,
            subjectId: v.subjectId,
            recordType: v.recordTypeId,
            effectiveAt: "2026-08-23T09:46:57Z",
          },
        ],
      }),
    );
    expect(r!.input.subjectId).toBe(v.subjectId);
    expect(r!.input.effectiveAt).toBe(1787478417n);
  });

  it.each([
    [{ ...row, algorithm: 3 }, /algorithm is 1/],
    [{ ...row, digest: "0x12" }, /32 bytes/],
    [{ ...row, cid: undefined }, /CID or an Arweave ID/],
    [{ ...row, subject: undefined }, /give subjectId/],
    [{ ...row, recordType: "HAS SPACE" }, /neither a 32-byte hex ID nor a literal/],
    [{ ...row, label: "x".repeat(129) }, /the label is 129 bytes, over the 128 the registry.s build takes/],
    [
      { ...row, effectiveAt: 0 },
      /^Row 1: effectiveAt 0 is 0 Unix seconds; the registry takes Unix seconds from 1, so 0 and times before 1970 cannot be published\.$/,
    ],
    [{ ...row, effectiveAt: -5 }, /^Row 1: effectiveAt -5 is -5 Unix seconds; the registry takes/],
    [
      { ...row, effectiveAt: "1969-12-31T23:59:59Z" },
      /^Row 1: effectiveAt "1969-12-31T23:59:59Z" is -1 Unix seconds;/,
    ],
    [{ ...row, effectiveAt: "not a date" }, /effectiveAt "not a date" is neither Unix seconds/],
    // A date-time without a time zone reads differently in two zones.
    [{ ...row, effectiveAt: "2026-08-23T09:46:57" }, /with a time zone/],
    [{ ...row, effectiveAt: "2026-08-23" }, /with a time zone/],
    // Date.parse would roll these over to another day.
    [{ ...row, effectiveAt: "2026-02-30T00:00:00Z" }, /not a date and time that exists/],
    [{ ...row, effectiveAt: "2026-12-31T24:00:00Z" }, /not a date and time that exists/],
    [{ ...row, effectiveAt: "2026-04-31T00:00:00+09:00" }, /not a date and time that exists/],
    [{ ...row, effectiveAt: 1.5 }, /effectiveAt 1.5/],
    // From v1.0.0-beta.2 the registry reverts above 2^40 - 1 (rule PUB-2), which a time in
    // milliseconds from November 2004 on passes.
    [
      { ...row, effectiveAt: 1764000000000 },
      /^Row 1: effectiveAt 1764000000000 is above 2\^40 - 1 Unix seconds \(MAX_EFFECTIVE_AT\), the latest the package publishes; a time in milliseconds from November 2004 on is this large\.$/,
    ],
    [{ ...row, effectiveAt: "1099511627776" }, /^Row 1: effectiveAt "1099511627776" is above 2\^40 - 1/],
    // The registry reverts with InvalidHash on a zero digest.
    [{ ...row, digest: ZERO32 }, /^Row 1: the digest is zero\.$/],
    // A shortened ID must not become another subject by hashing it as text.
    [{ ...row, subject: undefined, subjectId: "0x1234" }, /subjectId "0x1234" is not 32 bytes of hex/],
    [{ ...row, subject: "a", subjectId: `0x${"11".repeat(32)}` }, /is not the keccak256 of subject "a"/],
    // A row that gives both forms of an ID gives one ID, as subject and subjectId must.
    [{ ...row, schemaId: `0x${"22".repeat(32)}` }, /schemaId 0x(22){32} is not the ID of schema "/],
    [
      { ...row, canonicalizationId: literalId("RAW_BYTES") },
      /canonicalizationId 0x[0-9a-f]{64} is not the ID of canonicalization "RFC8785_JCS"/,
    ],
    [{ ...row, recordType: "0x1234" }, /starts with 0x but is not 32 bytes of hex/],
    [{ ...row, subject: undefined, subjectId: ZERO32 }, /subject ID is zero/],
    [{ ...row, cid: `0x01550010${"ab".repeat(16)}` }, /20 bytes; the registry takes 34 to 64/],
    [{ ...row, cid: `0x01551220${"ab".repeat(16)}` }, /digest length 32/],
    [{ ...row, cid: "0x123" }, /odd number of digits/],
    [{ ...row, arweaveId: "0x12" }, /Arweave ID 0x12 is not 32 bytes/],
    // Text atob reads but no Arweave ID has: the last character sets the 2 bits past the 32 bytes,
    // standard base64, padding, whitespace. The first reads as the zero ID, which is no ID at all.
    [{ ...row, arweaveId: `${"A".repeat(42)}B` }, /sets bits past its 32 bytes in its last character/],
    [{ ...row, arweaveId: `B${"A".repeat(41)}B` }, /sets bits past its 32 bytes in its last character/],
    [{ ...row, arweaveId: `+${"A".repeat(42)}` }, /holds a character outside base64url/],
    [{ ...row, arweaveId: `B${"A".repeat(42)}=` }, /44 characters, expected 43/],
    [{ ...row, arweaveId: `BAAAAAAAAA\n\t  ${"A".repeat(33)}` }, /47 characters, expected 43/],
    // Each field has one JSON type: nothing is converted, so "5" never becomes 5, nor 1 a label.
    [{ ...row, expectedVersion: "5" }, /expectedVersion "5" is not a whole number from 0/],
    [{ ...row, expectedVersion: true }, /expectedVersion true is not a whole number from 0/],
    [{ ...row, expectedVersion: "0x10" }, /expectedVersion "0x10" is not a whole number from 0/],
    [{ ...row, expectedVersion: -1 }, /expectedVersion -1 is not a whole number from 0/],
    [{ ...row, expectedVersion: 1.5 }, /expectedVersion 1.5 is not a whole number from 0/],
    [{ ...row, label: 5 }, /label is text, not 5/],
    [{ ...row, cid: 5 }, /cid is text, not 5/],
    [{ ...row, cid: true }, /cid is text, not true/],
    [{ ...row, arweaveId: 7 }, /arweaveId is text, not 7/],
    [{ ...row, recordType: 16 }, /recordType is text, not 16/],
    [{ ...row, schema: ["PUBLIC_ENTITY"] }, /schema is text, not \["PUBLIC_ENTITY"\]/],
    [{ ...row, canonicalization: { literal: "RFC8785_JCS" } }, /canonicalization is text/],
    [{ ...row, digest: 5 }, /digest is 32 bytes of hex/],
    // Text that is not well-formed UTF-16 becomes U+FFFD in UTF-8, so two texts would share bytes.
    // The strict parser refuses it in any string.
    [{ ...row, subject: `${v.subjectPreimage}\ud800` }, /The records file is not JSON: lone surrogate/],
    [{ ...row, label: "a\udc00b" }, /The records file is not JSON: lone surrogate/],
  ])("rejects a bad row (%#)", (bad, message) => {
    expect(() => parseRecordRows(JSON.stringify([bad]))).toThrow(message);
  });

  it("reads a 43-character Arweave ID whose text starts with 0x or 0X as an Arweave ID", () => {
    const raw = new Uint8Array(32).fill(7);
    for (const [b0, b1, start] of [
      [0xd3, 0x17, "0x"],
      [0xd1, 0x77, "0X"],
    ] as const) {
      raw[0] = b0;
      raw[1] = b1;
      const text = btoa(String.fromCharCode(...raw))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      expect(text.slice(0, 2)).toBe(start);
      expect(text).toHaveLength(43);
      const [r] = parseRecordRows(JSON.stringify([{ ...row, arweaveId: text }]));
      expect(r!.input.arweaveId).toBe(bytesToHex(raw));
    }
    // 32 bytes of hex stays hex, and text of another length that starts with 0x is still refused.
    const hex = `0x${"ab".repeat(32)}`;
    expect(parseRecordRows(JSON.stringify([{ ...row, arweaveId: hex }]))[0]!.input.arweaveId).toBe(hex);
    expect(() => parseRecordRows(JSON.stringify([{ ...row, arweaveId: `0x${"a".repeat(42)}` }]))).toThrow(
      /Row 1: the Arweave ID 0xa+ is not 32 bytes/,
    );
    // `0x` and 41 hex digits is 43 characters, but reads as a hex ID cut short, so it is refused.
    expect(() => parseRecordRows(JSON.stringify([{ ...row, arweaveId: `0x${"a1".repeat(20)}b` }]))).toThrow(
      /Row 1: the Arweave ID 0x[0-9a-f]+ is not 32 bytes/,
    );
  });

  it("names the row of an Arweave ID that is not 32 bytes of base64url", () => {
    expect(() => parseRecordRows(JSON.stringify([{ ...row, arweaveId: "abc" }]))).toThrow(
      /^Row 1: the Arweave ID abc is not 32 bytes of hex or base64url \(Arweave ID: 3 characters, expected 43 base64url characters without padding\)\.$/,
    );
  });

  it("takes effectiveAt up to 2^40 - 1 Unix seconds, as a number or digits", () => {
    for (const effectiveAt of [1099511627775, "1099511627775"]) {
      const [r] = parseRecordRows(JSON.stringify([{ ...row, effectiveAt }]));
      expect(r!.input.effectiveAt).toBe(MAX_EFFECTIVE_AT);
    }
  });

  it("refuses a row that is not an object", () => {
    for (const bad of [null, 5, "row", [row]])
      expect(() => parseRecordRows(JSON.stringify([bad]))).toThrow(/Row 1 is not an object/);
  });

  it("refuses a records file with a member twice, which plain JSON.parse reads as the last one", () => {
    const text = JSON.stringify([row]).replace('"algorithm":1', '"algorithm":2,"algorithm":1');
    expect(text).toContain('"algorithm":2,"algorithm":1');
    expect(() => parseRecordRows(text)).toThrow(
      /The records file is not JSON: .*duplicate member name "algorithm"/,
    );
  });

  it("takes expectedVersion as a whole number", () => {
    const [r] = parseRecordRows(JSON.stringify([{ ...row, expectedVersion: 5 }]));
    expect(r!.input.expectedVersion).toBe(5);
    expect(assignExpectedVersions([r!], new Map()).map((x) => x.expectedVersion)).toEqual([5]);
  });

  it("converts a CIDv0 to the CIDv1 the registry takes", () => {
    const [r] = parseRecordRows(
      JSON.stringify([{ ...row, cid: "QmUNLLsPACCz1vLxQVkXqqLX5R1X345qqfHbsf67hvA3Nn" }]),
    );
    expect(r!.input.cid.slice(0, 10)).toBe("0x01701220");
    expect(r!.input.cid.length).toBe(2 + 36 * 2);
  });
});

describe("assignExpectedVersions", () => {
  it("reads counts from the registry and numbers repeats in order", () => {
    const rows = parseRecordRows(
      JSON.stringify([
        {
          subject: "a",
          recordType: "T",
          schema: "S",
          algorithm: 1,
          digest: `0x${"11".repeat(32)}`,
          canonicalization: "C",
          effectiveAt: 1,
          cid: v.cidText,
        },
        {
          subject: "b",
          recordType: "T",
          schema: "S",
          algorithm: 1,
          digest: `0x${"11".repeat(32)}`,
          canonicalization: "C",
          effectiveAt: 1,
          cid: v.cidText,
        },
        {
          subject: "a",
          recordType: "T",
          schema: "S",
          algorithm: 1,
          digest: `0x${"11".repeat(32)}`,
          canonicalization: "C",
          effectiveAt: 1,
          cid: v.cidText,
        },
      ]),
    );
    const counts = new Map([[rows[0]!.input.subjectId.toLowerCase(), 2]]);
    expect(assignExpectedVersions(rows, counts).map((r) => r.expectedVersion)).toEqual([2, 0, 3]);
  });
});

describe("recordFromFile", () => {
  const options = {
    recordType: v.recordTypeLiteral,
    schema: v.schemaLiteral,
    canonicalization: "RFC8785_JCS",
    algorithm: 1 as const,
    effectiveAt: BigInt(v.effectiveAt),
    label: "name" as const,
  };
  const bytes = hexToBytes(v.payloadJcs as Hex);

  it("puts the name into the subject template as it is, $ patterns included", () => {
    const subject = (name: string) =>
      recordFromFile(name, bytes, { ...options, subjectTemplate: "W-{name}" }).input.subjectId;
    // String.replaceAll reads $' and $& in a replacement string as patterns.
    expect(subject("0001$'")).toBe(keccak256(toHex("W-0001$'")));
    expect(subject("0001$'")).not.toBe(subject("0001"));
    expect(subject("a$&b")).toBe(keccak256(toHex("a$&b".replace(/^/, "W-"))));
    expect(subject("$$")).toBe(keccak256(toHex("W-$$")));
  });

  it("refuses a subject template without {name}, which would give every file one subject ID", () => {
    for (const subjectTemplate of ["museum:{Name}", "museum:", "{ name }"])
      expect(() => recordFromFile("a.md", bytes, { ...options, subjectTemplate })).toThrow(
        `a.md: the subject template ${JSON.stringify(subjectTemplate)} has no {name}, so every file would get the same subject ID.`,
      );
    const a = recordFromFile("a.md", bytes, { ...options, subjectTemplate: "museum:{name}" });
    const b = recordFromFile("b.md", bytes, { ...options, subjectTemplate: "museum:{name}" });
    expect(a.input.subjectId).not.toBe(b.input.subjectId);
  });

  it("refuses a name or template that is not well-formed text", () => {
    expect(() => recordFromFile("a\ud800", bytes, { ...options, subjectTemplate: "W-{name}" })).toThrow(
      /"a\\ud800": the file name holds a lone surrogate/,
    );
    expect(() => recordFromFile("a", bytes, { ...options, subjectTemplate: "W-\udc00{name}" })).toThrow(
      /the subject template holds a lone surrogate/,
    );
  });

  it("builds the Museum vector from its canonical bytes", () => {
    const f = recordFromFile("6529NM-W-0029", hexToBytes(v.payloadJcs as Hex), {
      recordType: v.recordTypeLiteral,
      schema: v.schemaLiteral,
      canonicalization: "RFC8785_JCS",
      algorithm: 1,
      subjectTemplate: "6529networkmuseum.subject.public_entity.v1:{name}",
      effectiveAt: BigInt(v.effectiveAt),
      label: "none",
    });
    expect(f.input.subjectId).toBe(v.subjectId);
    expect(f.input.contentHash.digest).toBe(v.keccak256);
    expect(f.input.cid).toBe(v.cid);
    expect(f.input.schemaId).toBe(v.schemaId);
  });

  it("gives a file over 1 MiB the CID IPFS gives it, not a single raw block", () => {
    const bytes = Uint8Array.from({ length: 1048577 }, (_, k) => k % 251);
    const f = recordFromFile("big.bin", bytes, {
      recordType: "PUBLIC_MEDIA",
      schema: "PUBLIC_MEDIA_V1",
      canonicalization: "RAW_BYTES",
      algorithm: 2,
      subjectTemplate: "x:{name}",
      effectiveAt: 1n,
      label: "name",
    });
    // The independent value in vectors/cid.json: a dag-pb root over two raw leaves.
    expect(f.input.cid).toBe("0x017012206971925b50e1cd9cf30f816ee4a117acf3b3fd5e47c584d1e6e6807dadb4a25d");
    expect(f.canonical).toEqual(bytes);
  });

  it("refuses a canonicalization it does not know", () => {
    expect(() =>
      recordFromFile("a.txt", new Uint8Array([1]), {
        recordType: "T",
        schema: "S",
        canonicalization: "SOMETHING_ELSE",
        algorithm: 2,
        subjectTemplate: "x:{name}",
        effectiveAt: 1n,
        label: "none",
      }),
    ).toThrow(/does not know the canonicalization/);
  });

  it("hashes Markdown after LF normalization and takes the first heading as label", () => {
    const bytes = new TextEncoder().encode("Intro\r\n# The Title #\r\nBody\r\n");
    const f = recordFromFile("doc.md", bytes, {
      recordType: "PUBLIC_DOCUMENT",
      schema: "PUBLIC_DOCUMENT_V1",
      canonicalization: "LF_NORMALIZED",
      aliases: { LF_NORMALIZED: "lf" },
      algorithm: 2,
      subjectTemplate: "x:{name}",
      effectiveAt: 1n,
      label: "heading",
    });
    expect(f.input.label).toBe("The Title");
    expect(f.input.contentHash.digest).toBe(sha256(new TextEncoder().encode("Intro\n# The Title #\nBody\n")));
    expect(f.input.contentHash.canonicalizationId).toBe(literalId("LF_NORMALIZED"));
    expect(f.canonicalLength).toBe(bytes.length - 3);
    expect(new TextDecoder().decode(f.canonical)).toBe("Intro\n# The Title #\nBody\n");
  });

  it("cuts a label to the build's limit at a code point", () => {
    const options = {
      recordType: "PUBLIC_DOCUMENT",
      schema: "PUBLIC_DOCUMENT_V1",
      canonicalization: "RAW_BYTES",
      algorithm: 2 as const,
      subjectTemplate: "x:{name}",
      effectiveAt: 1n,
      label: "name" as const,
    };
    // 99 two-byte characters and an emoji: 202 bytes of UTF-8.
    const name = `${"\u00e9".repeat(99)}\u{1F600}`;
    expect(recordFromFile(name, new Uint8Array([1]), options).input.label).toBe("\u00e9".repeat(64));
    const wide = recordFromFile(name, new Uint8Array([1]), { ...options, maxLabelBytes: 256 });
    expect(wide.input.label).toBe(name);
    expect(recordFromFile(name, new Uint8Array([1]), { ...options, maxLabelBytes: 0 }).input.label).toBe("");
    for (const maxLabelBytes of [-1, 1.5, Number.NaN])
      expect(() => recordFromFile(name, new Uint8Array([1]), { ...options, maxLabelBytes })).toThrow(
        RangeError,
      );
    expect(recordFromFile(name, new Uint8Array([1]), { ...options, maxLabelBytes: 201 }).input.label).toBe(
      "\u00e9".repeat(99),
    );
  });
});

describe("parseRecordRows and the build's label limit", () => {
  it("takes a label up to the limit it is given", () => {
    const row = {
      subject: "a",
      recordType: "PUBLIC_ENTITY",
      schema: "PUBLIC_ENTITY_V1",
      canonicalization: "RFC8785_JCS",
      algorithm: 1,
      digest: `0x${"11".repeat(32)}`,
      effectiveAt: 1,
      cid: "bafkreify54kj6vsc2c4kediv4ryl2orwu24zxywr7mu3qddm7nt7jxdqxe",
      label: "x".repeat(200),
    };
    expect(() => parseRecordRows(JSON.stringify([row]))).toThrow(/200 bytes, over the 128/);
    expect(parseRecordRows(JSON.stringify([row]), { maxLabelBytes: 256 })[0]!.input.label).toHaveLength(200);
    expect(() => parseRecordRows(JSON.stringify([row]), { maxLabelBytes: -1 })).toThrow(RangeError);
  });
});
