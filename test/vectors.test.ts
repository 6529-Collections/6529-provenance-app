// SPDX-License-Identifier: Apache-2.0
// Checks this implementation against vectors/*.json, the files a second implementation (such as
// the 6529-client Rust core) runs too.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bytesToHex, hexToBytes, keccak256, sha256, type Address, type Hex, type PublicClient } from "viem";
import { decodeAction, encodeAction, type RecordInput } from "../src/actions.js";
import {
  arweaveIdFromString,
  arweaveIdToString,
  cidCoversBytes,
  cidProblem,
  cidToString,
  decodeCidBytes,
  parseCidV1,
  rawCidV1,
  unixfsFileCidV1,
} from "../src/cid.js";
import type { RegistryPin } from "../src/config/registries.js";
import { FILE_INDEX_KIND, verifyFileIndex } from "../src/fileIndex.js";
import { checkGovernanceSafeTx, safeTxTypedDataJson } from "../src/governance.js";
import { canonicalizeValue, jcsBytes, parseProfileJson, parseStrictJson } from "../src/jcs.js";
import { maxRecordsWithin } from "../src/pack.js";
import { readSenderCapability } from "../src/senders.js";
import { encodeMultiSendTransactions, safeTxHash, type SafeTx } from "../src/safe.js";
import { readCurrentVersion } from "../src/current.js";
import { normalizeLf, verifyBytes } from "../src/verify.js";
import { revertError, type Revert } from "./current-model.js";
import { exportVectors, tokenVectors } from "./v13-vectors.js";

const load = (name: string) => JSON.parse(readFileSync(join(__dirname, "..", "vectors", name), "utf8"));
const enc = new TextEncoder();
const dec = new TextDecoder();

type TxJson = Record<string, string | number>;
const txOf = (t: TxJson): SafeTx => ({
  to: t["to"] as Address,
  value: BigInt(t["value"]!),
  data: t["data"] as Hex,
  operation: Number(t["operation"]) as 0 | 1,
  safeTxGas: BigInt(t["safeTxGas"]!),
  baseGas: BigInt(t["baseGas"]!),
  gasPrice: BigInt(t["gasPrice"]!),
  gasToken: t["gasToken"] as Address,
  refundReceiver: t["refundReceiver"] as Address,
  nonce: BigInt(t["nonce"]!),
});

describe("vectors/jcs.json", () => {
  for (const c of load("jcs.json").cases) {
    it(c.name, () => {
      const bytes = c.inputHex ? hexToBytes(c.inputHex) : enc.encode(c.input);
      if (c.error) expect(() => jcsBytes(bytes)).toThrow();
      else expect(dec.decode(jcsBytes(bytes))).toBe(c.output);
    });
  }
});

describe("vectors/hash.json", () => {
  const cases = load("hash.json").cases;
  it("matches the published SHA-256 and Keccak-256 test values", () => {
    const abc = cases.find((c: { name: string }) => c.name === "abc");
    expect(abc.sha256).toBe("0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(abc.keccak256).toBe("0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45");
    expect(cases[0].keccak256).toBe("0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  });
  for (const c of cases) {
    it(c.name, () => {
      expect(keccak256(c.bytes)).toBe(c.keccak256);
      expect(sha256(c.bytes)).toBe(c.sha256);
    });
  }
});

describe("vectors/lf.json", () => {
  for (const c of load("lf.json").cases) {
    it(c.name, () => expect(bytesToHex(normalizeLf(hexToBytes(c.input)))).toBe(c.output));
  }
});

describe("vectors/cid.json", () => {
  const f = load("cid.json");
  for (const c of f.cases) {
    it(c.name, () => {
      expect(bytesToHex(rawCidV1(hexToBytes(c.bytes)))).toBe(c.cid);
      expect(cidToString(c.cid)).toBe(c.text);
    });
  }
  for (const c of f.decode) {
    it(`decodes ${c.name}`, () => {
      const d = decodeCidBytes(c.cid);
      expect([d.version, d.codec, d.hashCode, bytesToHex(d.digest), cidToString(c.cid)]).toEqual([
        c.version,
        c.codec,
        c.hashCode,
        c.digest,
        c.text,
      ]);
      expect(cidCoversBytes(d)).toBe(c.checkableFromBytes);
    });
  }
  for (const c of f.unixfs.cases) {
    it(`UnixFS: ${c.name}`, () => {
      const bytes = Uint8Array.from({ length: c.length }, (_, k) => k % 251);
      const cid = unixfsFileCidV1(bytes);
      expect(bytesToHex(cid)).toBe(c.cid);
      expect(cidToString(cid)).toBe(c.text);
    });
  }
  for (const c of f.invalid) it(`rejects ${c.name}`, () => expect(() => decodeCidBytes(c.cid)).toThrow());
  for (const c of f.registry)
    it(`registry rule: ${c.name}`, () => expect(cidProblem(c.cid) === undefined).toBe(c.accepted));
  for (const c of f.text.valid)
    it(`reads text: ${c.name}`, () => expect(bytesToHex(parseCidV1(c.text))).toBe(c.cid));
  for (const c of f.text.invalid)
    it(`refuses text: ${c.name}`, () => expect(() => parseCidV1(c.text)).toThrow());
  for (const c of f.arweave.valid)
    it(`reads Arweave ID text: ${c.name}`, () => {
      expect(arweaveIdFromString(c.text)).toBe(c.id);
      expect(arweaveIdToString(c.id)).toBe(c.text);
    });
  for (const c of f.arweave.invalid)
    it(`refuses Arweave ID text: ${c.name}`, () => expect(() => arweaveIdFromString(c.text)).toThrow());
});

// The profile's integer vectors, shared with profile/tools/check.py: one rule, one set of cases.
describe("profile/vectors/integers.json", () => {
  const f = JSON.parse(readFileSync(join(__dirname, "..", "profile", "vectors", "integers.json"), "utf8"));
  for (const c of f.cases) {
    it(`token ${c.token}`, () => {
      const text = `{"n":${c.token}}`;
      if (c.valid) expect(canonicalizeValue(parseProfileJson(text))).toBe(`{"n":${c.canonical}}`);
      else expect(() => parseProfileJson(text)).toThrow();
    });
  }
});

// The profile's nesting vectors, shared with profile/tools/check.py.
describe("profile/vectors/depth.json", () => {
  const f = JSON.parse(readFileSync(join(__dirname, "..", "profile", "vectors", "depth.json"), "utf8"));
  for (const c of f.cases) {
    it(`${c.name}: ${c.valid ? "valid" : "refused"}`, () => {
      if (c.valid) expect(() => parseProfileJson(c.text)).not.toThrow();
      else expect(() => parseProfileJson(c.text)).toThrow(/nest deeper than 64/);
      // The parser's own limit for documents that are not profile payloads is 512.
      if (c.depth <= 512) expect(() => parseStrictJson(c.text)).not.toThrow();
    });
  }
});

// The file index cid rule, shared with profile/tools/check.py. Each cid sits in an entry over 1 MiB,
// whose cid does not follow from its sha256, in an index in RFC 8785 form under its own raw CID.
describe("profile/vectors/file-index-cid.json", () => {
  const f = JSON.parse(
    readFileSync(join(__dirname, "..", "profile", "vectors", "file-index-cid.json"), "utf8"),
  );
  for (const c of f.cases) {
    it(`${c.name}: ${c.valid ? "valid" : "refused"}`, () => {
      const index = {
        kind: FILE_INDEX_KIND,
        files: { "a.bin": { sha256: "00".repeat(32), bytes: 2 * 1024 * 1024, cid: c.cid } },
      };
      const bytes = enc.encode(canonicalizeValue(index));
      const r = verifyFileIndex(bytes, rawCidV1(bytes));
      expect(r.status, r.problems.join("; ")).toBe(c.valid ? "verified" : "invalid");
    });
  }
});

describe("vectors/verify.json", () => {
  for (const c of load("verify.json").cases) {
    it(c.name, () => {
      const r = verifyBytes(
        hexToBytes(c.fetched),
        { ...c.expected, canonicalizationLiteral: c.expected.canonicalization },
        c.options ?? {},
      );
      expect(r.verdict).toBe(c.result.verdict);
      expect(r.verified).toBe(c.result.verified);
      expect(r.contentVerified).toBe(c.result.contentVerified);
      expect(r.form).toBe(c.result.form);
      expect(r.digestMatch).toBe(c.result.digestMatch);
      expect(r.canonicalDigestMatch).toBe(c.result.canonicalDigestMatch);
      expect(r.scope).toBe(c.result.scope);
      expect(Boolean(r.error)).toBe(c.result.error);
      expect(r.computedDigest).toBe(c.result.computedDigest);
      expect(r.canonicalDigest).toBe(c.result.canonicalDigest);
      if (!c.result.error) {
        expect(r.canonical.pointer ?? null).toBe(c.result.pointer);
        expect(r.canonical.alreadyCanonical).toBe(c.result.alreadyCanonical);
      }
      expect(r.cid.status).toBe(c.result.cid);
      expect(r.canonicalCid?.status ?? null).toBe(c.result.canonicalCid);
      expect(r.pairing).toBe(c.result.pairing);
    });
  }
});

describe("vectors/current.json", () => {
  type Scripted = { fromVersion: number; maxVersions: number; returns?: [number, number]; reverts?: string };
  for (const c of load("current.json").cases) {
    it(c.name, async () => {
      const script: Scripted[] = [...c.calls];
      const S = `0x${"00".repeat(32)}` as Hex;
      // The registry answers from the case's calls, in order, and checks each call's arguments.
      const client = {
        getBlock: async () => ({ number: 1n }),
        getCode: async () => "0x6001",
        readContract: async ({ functionName, args }: { functionName: string; args: readonly unknown[] }) => {
          if (functionName === "getVersion") return { version: args[1] };
          expect(functionName).toBe("findCurrent");
          const next = script.shift()!;
          expect(args.slice(1)).toEqual([next.fromVersion, next.maxVersions]);
          if (next.reverts) throw revertError("findCurrent", { revert: next.reverts } as Revert, S);
          return next.returns;
        },
      } as unknown as PublicClient;
      const r = await readCurrentVersion(client, S, S, c.options);
      expect(script).toEqual([]);
      expect({
        status: r.status,
        ...(r.status === "found" ? { version: r.version.version } : {}),
        ...(r.status === "none" ? { reason: r.reason } : {}),
        ...(r.status === "incomplete" ? { resumeAt: r.resumeAt } : {}),
        calls: r.calls,
      }).toEqual(c.result);
    });
  }
});

describe("vectors/calldata.json", () => {
  for (const c of load("calldata.json").cases) {
    it(c.name, () => {
      const decoded = decodeAction(c.calldata);
      expect(decoded.kind).toBe(c.name);
      expect(encodeAction(decoded)).toBe(c.calldata);
    });
  }
});

describe("vectors/safe.json", () => {
  const f = load("safe.json");
  for (const c of f.safeTxHash) {
    it(`SafeTx hash: ${c.name}`, () => {
      expect(safeTxHash(c.chainId, c.safe, txOf(c.tx))).toBe(c.hash);
      if (c.typedData)
        expect(JSON.parse(safeTxTypedDataJson(c.chainId, c.safe, txOf(c.tx)))).toEqual(c.typedData);
    });
  }
  for (const c of f.multiSend) {
    it(`MultiSend: ${c.name}`, () => {
      const calls = c.calls.map((x: TxJson) => ({
        to: x["to"] as Address,
        value: BigInt(x["value"]!),
        data: x["data"] as Hex,
      }));
      expect(`0x8d80ff0a${c.data.slice(10)}`).toBe(c.data);
      expect(c.data.toLowerCase()).toContain(encodeMultiSendTransactions(calls).slice(2).toLowerCase());
    });
  }
});

describe("vectors/governance.json", () => {
  const f = load("governance.json");
  it("records the Desktop limits", () => {
    expect(f.maxTypedDataChars).toBe(16384);
  });
  for (const c of f.cases) {
    it(`${c.valid ? "accepts" : "refuses"}: ${c.name}`, () => {
      expect(safeTxTypedDataJson(f.pin.chainId, f.pin.safe, txOf(c.tx)).length).toBe(c.typedDataChars);
      expect(checkGovernanceSafeTx(f.pin as RegistryPin, txOf(c.tx)).length === 0).toBe(c.valid);
    });
  }
});

describe("vectors/publish-limits.json", () => {
  const f = load("publish-limits.json");
  const base = f.baseRecord;
  const records: RecordInput[] = f.records.map((r: { subjectId: Hex; label: string }) => ({
    ...base,
    contentHash: base.contentHash,
    effectiveAt: BigInt(base.effectiveAt),
    subjectId: r.subjectId,
    label: r.label,
  }));
  for (const c of f.cases)
    it(c.name, () => expect(maxRecordsWithin(f.releaseId, records, 0, c.limits)).toBe(c.maxRecords));
  it("small records: 10 KiB binds before the 20-record limit", () => {
    const small = records.map((r) => ({ ...r, label: "" }));
    expect(maxRecordsWithin(f.releaseId, small, 0, f.smallRecords.limits)).toBe(f.smallRecords.maxRecords);
  });
  for (const c of f.capabilities.cases) {
    it(`capability from ${JSON.stringify(c.answer)}`, async () => {
      const cap = await readSenderCapability({ request: async () => c.answer }, 11155111);
      expect([cap.maxCalldataBytes, cap.maxRecordsPerCall, cap.setsGas]).toEqual([
        c.maxCalldataBytes,
        c.maxRecordsPerCall,
        c.setsGas,
      ]);
    });
  }
});

// Profile V1.3: every output recomputed from the inputs the file holds.
describe("vectors/exports-v13.json", () => {
  const f = load("exports-v13.json");
  it("gives the outputs the file holds for its inputs", () => {
    expect(JSON.parse(JSON.stringify(exportVectors(f.input)))).toEqual(f);
  });
});

describe("vectors/token-index.json", () => {
  const f = load("token-index.json");
  it("gives the keys, tokens, member, verdicts and lookups the file holds", () => {
    expect(JSON.parse(JSON.stringify(tokenVectors(f.input)))).toEqual(f);
  });
});
