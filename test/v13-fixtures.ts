// SPDX-License-Identifier: Apache-2.0
// Profile V1.3 records for the export tests: every valid V1.3 example of the profile, read with the
// strict parser, and invented records of the same registry that the examples refer to. Every
// invented record is a V1.3 payload of namespace example.org.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { keccak256, type Hex } from "viem";
import { jcsOfValue, parseProfileJson, type JsonValue } from "../src/jcs.js";
import { profileSubjectId } from "../src/subjectId.js";

export const V13_REGISTRY = "eip155:11155111:0x1111111111111111111111111111111111111111";
const VALID = join(import.meta.dirname, "..", "profile", "examples", "valid");

type Json = Record<string, unknown>;

/** One version: its envelope facts and its payload, as every export takes them. */
export interface V13Version {
  file: string;
  registry: string;
  subjectId: Hex;
  version: number;
  digest: Hex;
  payload: Json;
}

const digestOf = (payload: unknown): Hex => keccak256(jcsOfValue(payload as JsonValue));

/** Every valid V1.3 example of the profile. */
export function v13Examples(): V13Version[] {
  return readdirSync(VALID)
    .filter((f) => f.endsWith(".v1-3.json"))
    .sort()
    .map((file) => {
      const doc = parseProfileJson(readFileSync(join(VALID, file), "utf8")) as {
        envelope: { registry: string; subjectId: Hex; version: number };
        payload: Json;
      };
      return {
        file,
        registry: doc.envelope.registry,
        subjectId: doc.envelope.subjectId,
        version: doc.envelope.version,
        digest: digestOf(doc.payload),
        payload: doc.payload,
      };
    });
}

/** The payload of one example, by its file name without `.v1-3.json`. */
export function v13Example(name: string): V13Version {
  const hit = v13Examples().find((e) => e.file === `${name}.v1-3.json`);
  if (!hit) throw new Error(`no example ${name}`);
  return hit;
}

const ref = (localId: string): Json => ({ ns: "example.org", record_type: "PRV_ENTITY", local_id: localId });

/** A V1.3 record of namespace example.org, version 1. */
export function v13Record(
  recordType: string,
  localId: string,
  kind: string,
  body: Json,
  top: Json = {},
): V13Version {
  const payload: Json = {
    profile: "PRV_PROFILE_V1.3",
    record_type: recordType,
    kind,
    subject: { ns: "example.org", local_id: localId },
    effective_at: "2026-12-03T00:00:00Z",
    revision: { reason: "initial" },
    status: "active",
    assertion: { mode: "asserted", asserted_by: [{ agent: ref("EX-I-0001"), role: "registrar" }] },
    lang: "en",
    visibility: "public",
    ...top,
    body,
  };
  return {
    file: `invented ${localId}`,
    registry: V13_REGISTRY,
    subjectId: profileSubjectId("example.org", recordType, localId),
    version: 1,
    digest: digestOf(payload),
    payload,
  };
}

const entity = (localId: string, kind: string, body: Json): V13Version =>
  v13Record("PRV_ENTITY", localId, kind, body);

/** An image a V1.3 work shows, by a made-up raw CID. */
export const IMAGE = {
  cid: "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku",
  sha256: "0xe3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  bytes: 1,
  media_type: "image/png",
  canonicalization: "RAW_BYTES",
};

/**
 * The entities the examples refer to, and invented V1.3 records that use what V1.3 adds: a dated
 * image work, a sale with a price, an object that carries a Counterparty asset, and an institution
 * that holds accounts on Ethereum and Tezos.
 */
export function v13Supporting(): V13Version[] {
  return [
    entity("EX-W-0001", "work", {
      label: { en: "Example work" },
      date: "1938-33",
      date_as_recorded: { en: "First quarter of 1938", fr: "premier trimestre 1938" },
      media: [{ role: "component", content: IMAGE }],
    }),
    entity("EX-W-0002", "work", { label: { en: "A gift of 1938" } }),
    entity("EX-W-0003", "object", { label: { en: "A painting sold in 1938" } }),
    entity("EX-W-0004", "work", {
      label: { en: "A basket" },
      media: [{ role: "component", content: IMAGE }],
    }),
    entity("EX-OBJ-0099", "object", {
      label: { en: "RAREPEPE card" },
      identifiers: [{ scheme: "counterparty", value: "RAREPEPE" }],
    }),
    entity("EX-T-0005", "token", {
      label: { en: "Token 5" },
      identifiers: [
        { scheme: "caip19", value: "eip155:1/erc721:0x7777777777777777777777777777777777777777/5" },
      ],
    }),
    entity("EX-A-0001", "agent", { label: { en: "An author" } }),
    entity("EX-A-0002", "agent", { label: { en: "A printmaker" } }),
    entity("EX-A-0005", "agent", { label: { en: "An artist" } }),
    entity("EX-A-0006", "agent", { label: { en: "An essayist" } }),
    entity("EX-I-0001", "group", {
      label: { en: "An institution" },
      identifiers: [
        { scheme: "caip10", value: "eip155:1:0x2222222222222222222222222222222222222222" },
        { scheme: "caip10", value: "tezos:NetXdQprcVkpaWU:tz1gSWiJFwBFap91L6cXVfVvSS5rUcRmuQKs" },
      ],
    }),
    entity("EX-G-0001", "group", { label: { en: "An acquisitions committee" } }),
    entity("EX-G-0002", "group", { label: { en: "A community" } }),
    entity("EX-P-0001", "place", { label: { en: "Sao Paulo", "pt-BR": "São Paulo" } }),
    v13Record(
      "PRV_EVENT",
      "EX-EV-1938-0013",
      "transfer",
      {
        when: "1938-35",
        when_as_recorded: { "pt-BR": "terceiro trimestre de 1938" },
        objects: [ref("EX-W-0003")],
        participants: [
          { agent: ref("EX-A-0001"), role: "from" },
          { agent: "tezos:NetXdQprcVkpaWU:tz1gSWiJFwBFap91L6cXVfVvSS5rUcRmuQKs", role: "to" },
        ],
      },
      { evidence: [{ class: "D", ref: "https://example.org/archive/ledger", label: "A ledger" }] },
    ),
    v13Record(
      "PRV_EVENT",
      "EX-EV-1938-0014",
      "sale",
      {
        when: "1938-12-01",
        objects: [ref("EX-W-0003")],
        participants: [
          { agent: ref("EX-I-0001"), role: "seller" },
          { agent: ref("EX-A-0001"), role: "buyer" },
        ],
        price: { amount: "1500.00", currency: "USD", amount_as_recorded: { "pt-BR": "1:500$000" } },
      },
      { evidence: [{ class: "D", ref: "https://example.org/archive/ledger", label: "A ledger" }] },
    ),
    v13Record(
      "PRV_EVENT",
      "EX-EV-2026-0016",
      "transfer",
      {
        when: "2026-12-04",
        objects: [{ record_type: "PRV_ENTITY", local_id: "EX-T-0005" }],
        participants: [
          { agent: ref("EX-I-0001"), role: "from" },
          { agent: ref("EX-A-0005"), role: "to" },
        ],
        price: { amount: "0.123456789012345678", currency: "eip155:1/slip44:60" },
      },
      { evidence: [{ class: "A", ref: "https://example.org/tx/1", label: "The transfer" }] },
    ),
  ];
}

/**
 * Every V1.3 example of the example.org registry, with the records they refer to. Some examples
 * show two forms of one subject's version, such as a sale dated by a season or by a month; the
 * first by file name is kept, so each version is one record.
 */
export function v13Catalog(): V13Version[] {
  const seen = new Set<string>();
  const examples = v13Examples().filter((e) => {
    const key = `${e.subjectId}/${e.version}`;
    if (e.registry !== V13_REGISTRY || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...examples, ...v13Supporting()];
}
