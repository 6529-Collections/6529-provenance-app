// SPDX-License-Identifier: Apache-2.0
// The token index a V1.3 release manifest may carry (profile/docs/token-index.md), against the
// profile's vectors, which its checker writes (profile/vectors/tokens.json), and against the
// profile's schemas for the places a token can be named.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as core from "../src/index.js";
import { parseProfileJson } from "../src/jcs.js";
import { PROFILE_RECORD_TYPES, PROFILE_VERSIONS } from "../src/profileVersions.js";
import { profileSubjectId } from "../src/subjectId.js";
import {
  buildTokenIndex,
  findSubjectsByToken,
  isProfileToken,
  profileTokens,
  tokenIndexProblems,
  tokenKey,
  tokenLookupProblems,
  uriReferencePaths,
  type TokenIndexVersion,
} from "../src/tokenIndex.js";

const PROFILE = join(import.meta.dirname, "..", "profile");
const load = (path: string): unknown => parseProfileJson(readFileSync(join(PROFILE, path), "utf8"));

interface Vectors {
  records: { file: string; tokens: string[] }[];
  manifests: {
    files: string[];
    payloads?: Record<string, unknown>[];
    cases: {
      name: string;
      manifest: { records: { subject_id: string }[]; tokens?: unknown };
      valid: boolean;
    }[];
  };
}
const vectors = load("vectors/tokens.json") as Vectors;
const payloadOf = (file: string): Record<string, unknown> =>
  (load(file) as { payload: Record<string, unknown> }).payload;
const versionOf = (file: string): TokenIndexVersion => {
  const p = payloadOf(file);
  const subject = p["subject"] as { ns: string; local_id: string };
  return { subjectId: profileSubjectId(subject.ns, String(p["record_type"]), subject.local_id), payload: p };
};

describe("profileTokens", () => {
  it("names the tokens the checker names for every valid example", () => {
    expect(vectors.records.length).toBe(readdirSync(join(PROFILE, "examples", "valid")).length);
    for (const r of vectors.records) expect(profileTokens(payloadOf(r.file)), r.file).toEqual(r.tokens);
  });

  it("reads no value under ext, and nothing from a payload of no profile version it knows", () => {
    const entity = payloadOf("examples/valid/entity.century-31.v1-3.json");
    expect(profileTokens({ ...entity, profile: "PRV_PROFILE_V9.9" })).toEqual([]);
    expect(profileTokens({ ...entity, record_type: "PRV_OTHER" })).toEqual([]);
    expect(profileTokens(entity)).toEqual([
      "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031",
    ]);
    const bare = { ...entity, about: [], evidence: [], body: { label: { en: "x" } } };
    expect(profileTokens({ ...bare, ext: { x: { ref: "counterparty:RAREPEPE" } } })).toEqual([]);
    expect(profileTokens(null)).toEqual([]);
  });

  it("reads a set of 200,000 members without overflowing the call stack", () => {
    const set = payloadOf("examples/valid/entity.example-counterparty.v1-3.json");
    const members = Array.from({ length: 200_000 }, () => "counterparty:RAREPEPE");
    const big = { ...set, kind: "set", body: { label: { en: "A big set" }, members } };
    expect(profileTokens(big)).toEqual(["counterparty:RAREPEPE"]);
  });

  it("reads a protocol's address only where the V1.3 schema types it", () => {
    const rights = payloadOf("examples/valid/rights.example-cultural-protocol.v1-3.json");
    const body = { ...(rights["body"] as object), protocol: { name: "x", uri: "counterparty:RAREPEPE" } };
    expect(profileTokens({ ...rights, body })).toEqual(["counterparty:RAREPEPE"]);
    expect(profileTokens({ ...rights, body, profile: "PRV_PROFILE_V1.2" })).toEqual([]);
  });

  it.each([
    ["eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031", true],
    ["hedera:mainnet/nft:0.0.55492/12", true],
    ["counterparty:RAREPEPE", true],
    ["counterparty:A95428956661682177", true],
    ["counterparty:RAREPEPE.card_1", true],
    ["eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270", false],
    ["counterparty:APEPE", false],
    ["counterparty:rarepepe", false],
    ["eip155:1:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270", false],
  ])("isProfileToken(%s) is %s", (value, expected) => {
    expect(isProfileToken(value)).toBe(expected);
  });

  const MAX = (2n ** 256n - 1n).toString();
  it.each([
    [
      "eip155:1/erc721:0xA7d8d9ef8D8Ce8992Df33D8b8CF4Aebabd5bD270/100000031",
      "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031",
    ],
    [
      `eip155:1/erc1155:0x2222222222222222222222222222222222222222/${MAX}`,
      `eip155:1/erc1155:0x2222222222222222222222222222222222222222/${MAX}`,
    ],
    [`eip155:1/erc1155:0x2222222222222222222222222222222222222222/${(2n ** 256n).toString()}`, undefined],
    ["eip155:1/erc20:0x2222222222222222222222222222222222222222/1", undefined],
    ["eip155:1/erc721:0x2222222222222222222222222222222222222222/01", undefined],
    ["eip155:01/erc721:0x2222222222222222222222222222222222222222/1", undefined],
    ["hedera:mainnet/nft:0.0.55492/12", "hedera:mainnet/nft:0.0.55492/12"],
    ["counterparty:RAREPEPE", "counterparty:RAREPEPE"],
    [`counterparty:RAREPEPE.${"a".repeat(241)}`, `counterparty:RAREPEPE.${"a".repeat(241)}`],
    [`counterparty:RAREPEPE.${"a".repeat(242)}`, undefined],
    ["eip155:1/erc721:0x2222222222222222222222222222222222222222", undefined],
  ])("tokenKey(%s) is %s", (value, key) => {
    expect(tokenKey(value)).toBe(key);
  });
});

describe("the places a token can be named", () => {
  // A walk of each schema in profile/schemas/: every property path that reaches the `uri_ref`
  // definition, through $ref, allOf, oneOf, anyOf and if/then/else, outside `ext`.
  type Schema = Record<string, unknown>;
  function uriRefPaths(root: Schema): string[] {
    const out = new Set<string>();
    const resolve = (ref: string): Schema =>
      ref
        .slice(2)
        .split("/")
        .reduce<Schema>((node, part) => node[part] as Schema, root);
    const walk = (s: unknown, path: string[], seen: Set<string>): void => {
      if (s === null || typeof s !== "object") return;
      const node = s as Schema;
      const ref = typeof node["$ref"] === "string" ? node["$ref"] : undefined;
      if (ref !== undefined) {
        if (ref.endsWith("/uri_ref")) out.add(path.join("."));
        const key = `${ref} ${path.join(".")}`;
        if (!seen.has(key)) walk(resolve(ref), path, new Set([...seen, key]));
      }
      for (const k of ["allOf", "oneOf", "anyOf"])
        for (const sub of (node[k] as unknown[] | undefined) ?? []) walk(sub, path, seen);
      for (const k of ["then", "else"]) walk(node[k], path, seen);
      for (const [name, sub] of Object.entries((node["properties"] as Schema | undefined) ?? {}))
        walk(sub, [...path, name], seen);
      // A member the schema does not name: no table path has one, so a schema that types a URI
      // reference there fails this test.
      if (typeof node["additionalProperties"] === "object")
        walk(node["additionalProperties"], [...path, "*"], seen);
      if (node["items"] !== undefined) {
        const last = path.length ? path.slice(0, -1).concat(`${path.at(-1)!}[]`) : ["[]"];
        walk(node["items"], last, seen);
      }
    };
    walk(root, [], new Set());
    return [...out].filter((p) => p !== "ext" && !p.startsWith("ext.")).sort();
  }

  it("match every schema of every version", () => {
    const files = readdirSync(join(PROFILE, "schemas")).filter((f) =>
      /^PRV_[A-Z]+_V1\.\d\.schema\.json$/.test(f),
    );
    expect(files.length).toBe(PROFILE_RECORD_TYPES.length * Object.keys(PROFILE_VERSIONS).length);
    for (const f of files) {
      const [, recordType, version] = /^(PRV_[A-Z]+)_V(1\.\d)\.schema\.json$/.exec(f)!;
      expect(uriReferencePaths(`PRV_PROFILE_V${version!}`, recordType!), f).toEqual(
        uriRefPaths(load(`schemas/${f}`) as Schema),
      );
    }
  });
});

describe("the tokens member of a release manifest", () => {
  // The rows of each manifest: the files, then the payloads the vectors hold inline, such as a V1.2
  // record that writes its token's address in mixed case.
  const subjectOf = (p: Record<string, unknown>): TokenIndexVersion => {
    const subject = p["subject"] as { ns: string; local_id: string };
    return {
      subjectId: profileSubjectId(subject.ns, String(p["record_type"]), subject.local_id),
      payload: p,
    };
  };
  const versions = [
    ...vectors.manifests.files.map(versionOf),
    ...(vectors.manifests.payloads ?? []).map(subjectOf),
  ];
  const right = vectors.manifests.cases[0]!.manifest;

  it("is built as the checker builds it", () => {
    expect(buildTokenIndex(versions)).toEqual(right.tokens);
    expect(Object.keys(buildTokenIndex(versions))).toEqual(Object.keys(right.tokens as object));
  });

  it.each(vectors.manifests.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(
      tokenIndexProblems(c.manifest, versions).length === 0,
      JSON.stringify(tokenIndexProblems(c.manifest, versions)),
    ).toBe(c.valid);
  });

  it("checks the form without the records, and the map against them", () => {
    const outOfOrder = vectors.manifests.cases.find((c) => c.name === "subject IDs out of order")!;
    expect(tokenIndexProblems(outOfOrder.manifest)).toEqual([
      'tokens["counterparty:RAREPEPE"]: the subject IDs are not in ascending order, or one repeats',
    ]);
    const missing = vectors.manifests.cases.find((c) => c.name === "a subject left out")!;
    expect(tokenIndexProblems(missing.manifest)).toEqual([]);
    expect(tokenIndexProblems(missing.manifest, versions)).toHaveLength(1);
    expect(tokenIndexProblems({ kind: "x", tokens: [] })).toEqual(["tokens is not an object"]);
    expect(tokenIndexProblems("x")).toEqual(["the manifest is not a JSON object"]);
  });

  it("finds a token's subjects only in a member whose form is right, and checks each one", () => {
    const token = "counterparty:RAREPEPE";
    const found = findSubjectsByToken(right, token);
    expect(found).toEqual({
      indexed: true,
      subjects: (right.tokens as Record<string, string[]>)[token],
      problems: [],
    });
    expect(tokenLookupProblems(token, found.subjects, versions)).toEqual([]);
    // A listed subject none of whose versions names the token makes the member wrong.
    const accession = versions[1]!;
    expect(tokenLookupProblems(token, [...found.subjects, accession.subjectId], versions)).toHaveLength(1);
    // A token written with its ERC address in mixed case is looked up by its key.
    const erc = "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031";
    const mixed = "eip155:1/erc721:0xA7d8d9ef8D8Ce8992Df33D8b8CF4Aebabd5bD270/100000031";
    const byKey = findSubjectsByToken(right, erc);
    expect(byKey.subjects.length).toBeGreaterThan(0);
    expect(findSubjectsByToken(right, mixed)).toEqual(byKey);
    expect(tokenLookupProblems(mixed, byKey.subjects, versions)).toEqual([]);
    // Rows may write their subject IDs in upper-case hex; the map's lower-case values still match.
    const upperRows = vectors.manifests.cases.find((c) => c.name.startsWith("rows in upper-case hex"))!;
    expect(findSubjectsByToken(upperRows.manifest, token)).toEqual(found);
    const wrong = vectors.manifests.cases.find((c) => c.name === "an upper-case subject ID")!;
    expect(findSubjectsByToken(wrong.manifest, token)).toMatchObject({ indexed: true, subjects: [] });
    expect(
      findSubjectsByToken(
        vectors.manifests.cases.find((c) => c.name === "no tokens member")!.manifest,
        token,
      ),
    ).toEqual({
      indexed: false,
      subjects: [],
      problems: [],
    });
    expect(findSubjectsByToken(right, "counterparty:XCPX")).toMatchObject({ subjects: [], problems: [] });
  });

  it("is part of the main entry point", () => {
    for (const name of [
      "buildTokenIndex",
      "findSubjectsByToken",
      "profileTokens",
      "tokenIndexProblems",
      "tokenKey",
    ])
      expect(core).toHaveProperty(name);
  });
});
