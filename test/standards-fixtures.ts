// SPDX-License-Identifier: Apache-2.0
// Fixtures for the LIDO and PREMIS tests: 15 record payloads of the Sepolia Museum registry, byte for
// byte, with the chain facts read with them (test/fixtures/standards/NOTICE.md).
import { readFileSync, writeFileSync } from "node:fs";
import type { Address, Hex } from "viem";
import type { CatalogRecord, ProfileRecord } from "../src/recordCatalog.js";

const DIR = new URL("./fixtures/standards/", import.meta.url);

interface ChainRow {
  file: string;
  subjectId: Hex;
  version: number;
  algorithm: number;
  digest: Hex;
  cid: string;
  size: number;
  publisher: Address;
  publishedAt: number;
  transactionHash: Hex;
}

export interface Chain {
  registry: string;
  owner: Address;
  blockNumber: number;
  release: { id: number; rootCid: string };
  fileIndex: {
    kind: string;
    catalog: string;
    files: Record<string, { sha256: string; bytes: number; cid: string }>;
  };
  records: ChainRow[];
}

export const chain = JSON.parse(readFileSync(new URL("chain.json", DIR), "utf8")) as Chain;

/** The fixture records as the exports take them, and each payload's bytes by subject ID. */
export function loadRecords(): { records: CatalogRecord[]; bytes: Map<string, Uint8Array> } {
  const bytes = new Map<string, Uint8Array>();
  const records = chain.records.map((row): CatalogRecord => {
    const raw = new Uint8Array(readFileSync(new URL(row.file, DIR)));
    bytes.set(row.subjectId, raw);
    return {
      subjectId: row.subjectId,
      version: row.version,
      payload: JSON.parse(new TextDecoder().decode(raw)) as ProfileRecord,
      contentHash: { algorithm: row.algorithm, digest: row.digest },
      cid: row.cid,
      size: row.size,
      publisher: row.publisher,
      publishedAt: row.publishedAt,
      transactionHash: row.transactionHash,
    };
  });
  return { records, bytes };
}

/** The expected export in a fixture file; `WRITE_GOLDEN=1` writes `actual` there first. */
export function golden(name: string, actual: string): string {
  const url = new URL(name, DIR);
  if (process.env["WRITE_GOLDEN"] === "1") writeFileSync(url, actual);
  return readFileSync(url, "utf8");
}

const ENTITY = /&(amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/g;
const NAME = "[A-Za-z_][A-Za-z0-9_.:-]*";

/**
 * Why a document is not well-formed XML, or `undefined`. It checks what the exports could get
 * wrong: tags that open and close in order, quoted and unique attributes, `<` and `&` only as markup
 * or entity references, characters XML 1.0 allows, and namespace prefixes the root declares.
 */
export function wellFormedProblem(xml: string): string | undefined {
  if (!xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')) return "no XML declaration";
  if (/[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/u.test(xml)) return "a character XML 1.0 does not allow";
  const body = xml.slice(xml.indexOf("\n") + 1);
  const tag = new RegExp(`<(/?)(${NAME})((?:\\s+${NAME}="[^"<]*")*)\\s*(/?)>`, "y");
  const stack: string[] = [];
  const prefixes = new Set(["xml"]);
  let i = 0;
  let roots = 0;
  while (i < body.length) {
    const lt = body.indexOf("<", i);
    const text = body.slice(i, lt < 0 ? body.length : lt);
    if (text.replace(ENTITY, "").includes("&"))
      return `a bare & in text near ${JSON.stringify(text.slice(0, 40))}`;
    if (stack.length === 0 && text.trim() !== "") return "text outside the root element";
    if (lt < 0) break;
    tag.lastIndex = lt;
    const m = tag.exec(body);
    if (m === null) return `a malformed tag at ${JSON.stringify(body.slice(lt, lt + 60))}`;
    const [, close, name, attrText, selfClose] = m as unknown as [string, string, string, string, string];
    const attrs = [...attrText.matchAll(new RegExp(`(${NAME})="([^"]*)"`, "g"))];
    const names = attrs.map((a) => a[1]!);
    if (new Set(names).size !== names.length) return `a repeated attribute on <${name}>`;
    for (const a of attrs) {
      if (a[2]!.replace(ENTITY, "").includes("&")) return `a bare & in an attribute of <${name}>`;
      if (a[1]!.startsWith("xmlns:")) prefixes.add(a[1]!.slice(6));
    }
    for (const n of [name, ...names.filter((x) => !x.startsWith("xmlns"))]) {
      const prefix = n.includes(":") ? n.slice(0, n.indexOf(":")) : undefined;
      if (prefix !== undefined && !prefixes.has(prefix)) return `the prefix ${prefix} is not declared`;
    }
    if (close === "/") {
      if (stack.pop() !== name) return `</${name}> closes the wrong element`;
    } else if (selfClose !== "/") {
      if (stack.length === 0) roots++;
      stack.push(name);
    } else if (stack.length === 0) roots++;
    i = tag.lastIndex;
  }
  if (stack.length > 0) return `<${stack.at(-1)}> is never closed`;
  if (roots !== 1) return `${roots} root elements`;
  return undefined;
}
