// SPDX-License-Identifier: Apache-2.0
// The portable vectors for profile V1.3: vectors/exports-v13.json and vectors/token-index.json.
// Each builder takes only the inputs a vector file holds and gives the whole file, so the writer
// (test/vectors.write.test.ts) and the reader (test/vectors.test.ts) run the same code: the writer
// on the inputs below, the reader on the inputs the file holds.
import type { Hex } from "viem";
import { buildIiif } from "../src/iiif.js";
import { toLido } from "../src/lido.js";
import { edtfToTimeSpan, exactNumber, exportLinkedArt, type ProfilePayload } from "../src/linkedArt/index.js";
import { toPremis } from "../src/premis.js";
import { edtfRange, type ProfileRecord } from "../src/recordCatalog.js";
import {
  buildTokenIndex,
  findSubjectsByToken,
  profileTokens,
  tokenIndexProblems,
  tokenKey,
  tokenLookupProblems,
  type TokenIndexVersion,
} from "../src/tokenIndex.js";

/** One version an export reads: the registry's facts and the payload. */
export interface VectorVersion {
  subjectId: Hex;
  version: number;
  digest: Hex;
  payload: Record<string, unknown>;
}

export interface ExportInputs {
  registry: string;
  asOf: string;
  linkedArtBaseUri: string;
  iiifBaseUri: string;
  imageSizes: Record<string, { width: number; height: number }>;
  versions: VectorVersion[];
  edtf: { edtf: string; groupings: boolean }[];
  amounts: string[];
}

/** vectors/exports-v13.json: what each export writes for the V1.3 records given. */
export function exportVectors(input: ExportInputs): object {
  const asOf = new Date(input.asOf);
  const catalog = input.versions.map((v) => ({
    subjectId: v.subjectId,
    version: v.version,
    payload: v.payload as unknown as ProfileRecord,
    contentHash: { algorithm: 1, digest: v.digest },
  }));
  const linkedArt = exportLinkedArt(
    input.versions.map((v) => ({
      registry: input.registry,
      subjectId: v.subjectId,
      version: v.version,
      digest: v.digest,
      digestAlgorithm: 1,
      payload: v.payload as unknown as ProfilePayload,
    })),
    { baseUri: input.linkedArtBaseUri, asOf },
  );
  const iiif = buildIiif(
    input.versions.map((v) => ({
      subjectId: v.subjectId,
      version: v.version,
      digest: v.digest,
      digestAlgorithm: 1,
      payload: v.payload as never,
    })),
    {
      baseUri: input.iiifBaseUri,
      registry: input.registry,
      imageSizes: new Map(Object.entries(input.imageSizes)),
      asOf,
    },
  );
  const lido = toLido(catalog, { registry: input.registry, kinds: ["work", "object"], asOf });
  const premis = toPremis(catalog, { registry: input.registry });
  return {
    description:
      "Profile V1.3 records and what the exports write for them. edtf gives each date's Linked Art TimeSpan (edtfToTimeSpan, null when it reads none) and its earliest and latest dates (edtfRange), with groupings true for a V1.3 record. amounts gives the JSON number a price's amount becomes (exactNumber), null when none states it exactly. linkedArt is exportLinkedArt with baseUri linkedArtBaseUri and asOf; iiif is buildIiif with iiifBaseUri, imageSizes and asOf; lido is toLido with kinds work and object and asOf; premis is toPremis. Every digest is Keccak-256 (algorithm 1).",
    input,
    edtf: input.edtf.map((e) => ({
      ...e,
      timeSpan: edtfToTimeSpan(e.edtf, { groupings: e.groupings }) ?? null,
      range: edtfRange(e.edtf, e.groupings),
    })),
    amounts: input.amounts.map((amount) => ({ amount, value: exactNumber(amount) ?? null })),
    linkedArt,
    iiif: {
      manifests: iiif.manifests,
      collections: iiif.collections,
      index: iiif.index,
      skipped: iiif.skipped,
    },
    lido: { xml: lido.xml, subjects: lido.subjects },
    premis: { xml: premis.xml, objects: premis.objects, rightsStatements: premis.rightsStatements },
  };
}

export interface TokenInputs {
  keys: string[];
  payloads: { name: string; payload: Record<string, unknown> }[];
  release: { subjectId: Hex; payload: Record<string, unknown> }[];
  manifests: { name: string; manifest: Record<string, unknown> }[];
  lookups: string[];
}

/** vectors/token-index.json: token keys, the tokens payloads name, and a release's tokens member. */
export function tokenVectors(input: TokenInputs): object {
  const release: TokenIndexVersion[] = input.release;
  const tokens = buildTokenIndex(release);
  const rows = release.map((r) => ({ subject_id: r.subjectId }));
  const manifest = { kind: "6529-provenance release manifest v1", records: rows, tokens };
  return {
    description:
      "The token index of profile/docs/token-index.md. keys gives each value's key (tokenKey, null when it names no token). payloads gives the tokens each payload names (profileTokens). tokens is the tokens member for the release's versions (buildTokenIndex). manifests gives whether each manifest's tokens member is right for the release's versions (tokenIndexProblems, valid when it finds no problem). lookups gives the subjects that member lists under each query (findSubjectsByToken) and whether each listed subject has a version in the release that names the token (tokenLookupProblems, none for every query here).",
    input,
    keys: input.keys.map((value) => ({ value, key: tokenKey(value) ?? null })),
    payloads: input.payloads.map((p) => ({ name: p.name, tokens: profileTokens(p.payload) })),
    tokens,
    manifests: input.manifests.map((m) => ({
      name: m.name,
      valid: tokenIndexProblems(m.manifest, release).length === 0,
    })),
    lookups: input.lookups.map((token) => {
      const { subjects } = findSubjectsByToken(manifest, token);
      return { token, subjects, problems: tokenLookupProblems(token, subjects, release).length };
    }),
  };
}
