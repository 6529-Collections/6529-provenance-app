// SPDX-License-Identifier: Apache-2.0
//
// PREMIS 3 export: preservation metadata for the versions of a registry's records and the files a
// release's file index lists. Import it from `@6529-collections/provenance-core/premis`; the main
// entry point does not include it. docs/standards/premis.md gives the field mapping.
import type { Address, Hex } from "viem";
import { decodeCidBytes, parseCidV1 } from "./cid.js";
import {
  type CatalogRecord,
  type ContentRef,
  HASH_ALGORITHM_NAMES,
  RecordCatalog,
  edtfRange,
  isoTime,
  pickText,
} from "./recordCatalog.js";
import { type XmlElement, el, textEl, xmlDocument } from "./xml.js";

/** The PREMIS 3 namespace. */
export const PREMIS_NAMESPACE = "http://www.loc.gov/premis/v3";

/** The PREMIS 3.0 schema, for `xsi:schemaLocation`. */
export const PREMIS_SCHEMA_LOCATION = "https://www.loc.gov/standards/premis/v3/premis-v3-0.xsd";

/** A release's file index, in the format profile/docs/file-index.md gives. */
export interface FileIndex {
  kind?: string;
  catalog?: string;
  files: Readonly<Record<string, { sha256: string; bytes: number; cid: string }>>;
}

export interface PremisOptions {
  /** The registry the records come from, as a CAIP-10 account ID: `eip155:11155111:0x10e1…`. */
  registry: string;
  /** The registry's owner account, an agent of every publication. */
  owner?: Address;
  /** The file index of the release, to describe each file it lists. */
  fileIndex?: FileIndex;
  /** The release the file index belongs to. With `sealedAt`, its sealing becomes an event. */
  release?: { id: number; rootCid?: string; sealedAt?: number; transactionHash?: Hex };
  /** The language for text taken from language maps; `en` by default. */
  lang?: string;
}

export interface PremisExport {
  /** The PREMIS document: one `premis:premis`. */
  xml: string;
  objects: number;
  events: number;
  agents: number;
  rightsStatements: number;
}

const premis = (name: string): string => `premis:${name}`;

/** Identifier element pairs: PREMIS names them `<x>IdentifierType` and `<x>IdentifierValue`. */
function idPair(prefix: string, type: string, value: string, extra?: XmlElement): XmlElement[] {
  return [
    el(premis(`${prefix}Type`), undefined, type),
    el(premis(`${prefix}Value`), undefined, value),
    ...(extra === undefined ? [] : [extra]),
  ];
}

interface Ident {
  type: string;
  value: string;
}

const EXTENSION_TYPES: Readonly<Record<string, string>> = {
  json: "application/json",
  md: "text/markdown",
  txt: "text/plain",
  html: "text/html",
  csv: "text/csv",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  mp4: "video/mp4",
};

/** The media type of a file from its extension, or `application/octet-stream`. */
export function mediaTypeOfPath(path: string): string {
  const ext = /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase();
  return (ext !== undefined ? EXTENSION_TYPES[ext] : undefined) ?? "application/octet-stream";
}

/** The SHA-256 a raw CID carries in its multihash, as hex without `0x`, or `undefined`. */
export function sha256OfRawCid(cid: string): string | undefined {
  try {
    const d = decodeCidBytes(parseCidV1(cid));
    if (d.codec !== 0x55 || d.hashCode !== 0x12) return undefined;
    return [...d.digest].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return undefined;
  }
}

const strip0x = (h: string): string => h.replace(/^0x/, "").toLowerCase();

interface FileObject {
  ids: Ident[];
  sha256: string;
  bytes: number;
  format: string;
  name?: string;
  events: Ident[];
  rights: Ident[];
}

/**
 * Writes PREMIS 3 for record versions and files. Every version given becomes a file object with
 * its CID and registry identifiers and its fixity: the registry's digest and, for a raw CID, the
 * SHA-256 the CID carries. Each publication with a known time becomes an `ingestion` event, and each
 * deletion with a known time a `deletion` event. Each file the file index lists, and each file a
 * current entity names in `body.media`, becomes a file object with its SHA-256. The publishers and
 * the owner become agents, and each current `PRV_RIGHTS` record a rights statement linked to the
 * objects of the records it is about. The caller checks each payload against the registry's digest
 * first; this function reads no chain and fetches nothing.
 */
export function toPremis(records: readonly CatalogRecord[], options: PremisOptions): PremisExport {
  if (records.length === 0) throw new Error("PREMIS needs at least one object: no records were given");
  const catalog = new RecordCatalog(records, options.registry);
  const registry = catalog.registry;
  const chain = registry.split(":").slice(0, 2).join(":");
  const lang = options.lang ?? "en";
  const account = (a: Address): Ident => ({ type: "CAIP-10", value: `${chain}:${a.toLowerCase()}` });
  const versionId = (r: CatalogRecord): Ident => ({
    type: "ProvenanceRegistry version",
    value: `${registry}/${r.subjectId}/${r.version}`,
  });
  const objectId = (r: CatalogRecord): Ident =>
    r.cid !== undefined ? { type: "IPFS CID", value: r.cid } : versionId(r);

  // Rights statements, and the subjects each one covers.
  const rightsBySubject = new Map<string, Ident[]>();
  const rightsRecords = catalog.ofType("PRV_RIGHTS");
  const rightsId = (r: CatalogRecord): Ident => ({
    type: "ProvenanceRegistry subject",
    value: `${registry}/${r.subjectId}`,
  });
  const mediaRights = new Map<string, Ident[]>();
  // The subjects a rights record is about, deleted or not: a rights statement still covers the
  // versions of a subject whose versions are all deleted.
  const coveredBy = (r: CatalogRecord): CatalogRecord[] => {
    const out = new Map<string, CatalogRecord>();
    for (const a of r.payload.about ?? []) {
      const hit = catalog.resolveAny(a.ref, r);
      if (hit !== undefined) out.set(hit.subjectId.toLowerCase(), hit);
    }
    return [...out.values()];
  };
  for (const r of rightsRecords) {
    for (const t of coveredBy(r)) {
      const key = t.subjectId.toLowerCase();
      rightsBySubject.set(key, [...(rightsBySubject.get(key) ?? []), rightsId(r)]);
      for (const m of (t.payload.body["media"] as { content: ContentRef }[] | undefined) ?? [])
        mediaRights.set(m.content.cid, [...(mediaRights.get(m.content.cid) ?? []), rightsId(r)]);
    }
  }

  // Events and agents.
  const events: XmlElement[] = [];
  const agents = new Map<string, { id: Ident; names: Set<string> }>();
  const addAgent = (a: Address, name: string): Ident => {
    const id = account(a);
    const seen = agents.get(id.value) ?? { id, names: new Set<string>() };
    seen.names.add(name);
    agents.set(id.value, seen);
    return id;
  };
  const owner = options.owner === undefined ? undefined : addAgent(options.owner, "Registry owner");
  const event = (
    id: Ident,
    type: string,
    seconds: number,
    detail: string,
    linked: { agent: Ident; role: string }[],
    objects: Ident[],
  ): void => {
    events.push(
      el(
        premis("event"),
        undefined,
        el(premis("eventIdentifier"), undefined, idPair("eventIdentifier", id.type, id.value)),
        el(premis("eventType"), undefined, type),
        el(premis("eventDateTime"), undefined, isoTime(seconds)),
        el(premis("eventDetailInformation"), undefined, el(premis("eventDetail"), undefined, detail)),
        el(premis("eventOutcomeInformation"), undefined, el(premis("eventOutcome"), undefined, "success")),
        linked.map((l) =>
          el(
            premis("linkingAgentIdentifier"),
            undefined,
            idPair(
              "linkingAgentIdentifier",
              l.agent.type,
              l.agent.value,
              el(premis("linkingAgentRole"), undefined, l.role),
            ),
          ),
        ),
        objects.map((o) =>
          el(
            premis("linkingObjectIdentifier"),
            undefined,
            idPair("linkingObjectIdentifier", o.type, o.value),
          ),
        ),
      ),
    );
  };

  // Record versions.
  const recordObjects: XmlElement[] = [];
  for (const r of records) {
    const ids = r.cid !== undefined ? [objectId(r), versionId(r)] : [versionId(r)];
    const linkedEvents: Ident[] = [];
    const tx = (hash: Hex | undefined): string => (hash === undefined ? "" : ` in transaction ${hash}`);
    if (r.publishedAt !== undefined) {
      const id = { type: "ProvenanceRegistry event", value: `${versionId(r).value}/RecordPublished` };
      const linked: { agent: Ident; role: string }[] = [];
      if (r.publisher !== undefined)
        linked.push({ agent: addAgent(r.publisher, "Publisher"), role: "implementer" });
      if (owner !== undefined) linked.push({ agent: owner, role: "authorizer" });
      event(
        id,
        "ingestion",
        r.publishedAt,
        `RecordPublished on ${registry}${tx(r.transactionHash)}`,
        linked,
        [ids[0]!],
      );
      linkedEvents.push(id);
    }
    if (r.deleted && r.deletedAt !== undefined) {
      const id = { type: "ProvenanceRegistry event", value: `${versionId(r).value}/deleted` };
      event(
        id,
        "deletion",
        r.deletedAt,
        `The registry ${registry} cleared the version's CID, Arweave ID and label${tx(r.deletionTransactionHash)}; its hash stays`,
        owner === undefined ? [] : [{ agent: owner, role: "authorizer" }],
        [ids[0]!],
      );
      linkedEvents.push(id);
    }
    const fixity: XmlElement[] = [];
    if (r.contentHash !== undefined)
      fixity.push(
        el(
          premis("fixity"),
          undefined,
          el(
            premis("messageDigestAlgorithm"),
            undefined,
            HASH_ALGORITHM_NAMES[r.contentHash.algorithm] ?? `registry algorithm ${r.contentHash.algorithm}`,
          ),
          el(premis("messageDigest"), undefined, strip0x(r.contentHash.digest)),
          el(premis("messageDigestOriginator"), undefined, registry),
        ),
      );
    const cidSha = r.cid === undefined ? undefined : sha256OfRawCid(r.cid);
    if (cidSha !== undefined && r.contentHash?.algorithm !== 2)
      fixity.push(
        el(
          premis("fixity"),
          undefined,
          el(premis("messageDigestAlgorithm"), undefined, "SHA-256"),
          el(premis("messageDigest"), undefined, cidSha),
          el(premis("messageDigestOriginator"), undefined, "IPFS CID"),
        ),
      );
    recordObjects.push(
      el(
        premis("object"),
        { "xsi:type": "premis:file" },
        ids.map((i) =>
          el(premis("objectIdentifier"), undefined, idPair("objectIdentifier", i.type, i.value)),
        ),
        el(
          premis("objectCharacteristics"),
          undefined,
          el(premis("compositionLevel"), undefined, "0"),
          fixity,
          textEl(premis("size"), r.size),
          el(
            premis("format"),
            undefined,
            el(
              premis("formatDesignation"),
              undefined,
              el(premis("formatName"), undefined, "application/json"),
            ),
          ),
        ),
        el(premis("originalName"), undefined, r.payload.subject.local_id),
        linkedEvents.map((e) =>
          el(premis("linkingEventIdentifier"), undefined, idPair("linkingEventIdentifier", e.type, e.value)),
        ),
        (rightsBySubject.get(r.subjectId.toLowerCase()) ?? []).map((ri) =>
          el(
            premis("linkingRightsStatementIdentifier"),
            undefined,
            idPair("linkingRightsStatementIdentifier", ri.type, ri.value),
          ),
        ),
      ),
    );
  }

  // Files: the file index first, by path; then files entities name that the index does not list.
  const files = new Map<string, FileObject>();
  const mediaTypes = new Map<string, string>();
  const named: ContentRef[] = [];
  for (const e of catalog.ofType("PRV_ENTITY"))
    for (const m of (e.payload.body["media"] as { content: ContentRef }[] | undefined) ?? []) {
      mediaTypes.set(m.content.cid, m.content.media_type);
      named.push(m.content);
    }
  const releaseEvent: Ident | undefined =
    options.release?.sealedAt === undefined
      ? undefined
      : {
          type: "ProvenanceRegistry event",
          value: `${registry}/release/${options.release.id}/ReleaseSealed`,
        };
  const indexEntries = Object.entries(options.fileIndex?.files ?? {}).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  // One object per CID: identical content at two paths is one file, identified by both paths.
  for (const [path, f] of indexEntries) {
    const seen = files.get(f.cid);
    if (seen !== undefined) {
      seen.ids.push({ type: "file index path", value: path });
      continue;
    }
    files.set(f.cid, {
      ids: [
        { type: "IPFS CID", value: f.cid },
        { type: "file index path", value: path },
      ],
      sha256: strip0x(f.sha256),
      bytes: f.bytes,
      format: mediaTypes.get(f.cid) ?? mediaTypeOfPath(path),
      name: path,
      events: releaseEvent === undefined ? [] : [releaseEvent],
      rights: mediaRights.get(f.cid) ?? [],
    });
  }
  for (const c of named)
    if (!files.has(c.cid))
      files.set(c.cid, {
        ids: [{ type: "IPFS CID", value: c.cid }],
        sha256: strip0x(c.sha256),
        bytes: c.bytes,
        format: c.media_type,
        events: [],
        rights: mediaRights.get(c.cid) ?? [],
      });
  if (releaseEvent !== undefined && options.release?.sealedAt !== undefined) {
    const root =
      options.release.rootCid === undefined ? "" : ` names the file index ${options.release.rootCid}, which`;
    event(
      releaseEvent,
      "ingestion",
      options.release.sealedAt,
      `Release ${options.release.id} of ${registry} was sealed${options.release.transactionHash === undefined ? "" : ` in transaction ${options.release.transactionHash}`}; the release${root} lists the file`,
      owner === undefined ? [] : [{ agent: owner, role: "authorizer" }],
      [...new Set(indexEntries.map(([, f]) => f.cid))].map((cid) => ({ type: "IPFS CID", value: cid })),
    );
  }
  const fileObjects = [...files.values()].map((f) =>
    el(
      premis("object"),
      { "xsi:type": "premis:file" },
      f.ids.map((i) =>
        el(premis("objectIdentifier"), undefined, idPair("objectIdentifier", i.type, i.value)),
      ),
      el(
        premis("objectCharacteristics"),
        undefined,
        el(premis("compositionLevel"), undefined, "0"),
        el(
          premis("fixity"),
          undefined,
          el(premis("messageDigestAlgorithm"), undefined, "SHA-256"),
          el(premis("messageDigest"), undefined, f.sha256),
        ),
        el(premis("size"), undefined, String(f.bytes)),
        el(
          premis("format"),
          undefined,
          el(premis("formatDesignation"), undefined, el(premis("formatName"), undefined, f.format)),
        ),
      ),
      textEl(premis("originalName"), f.name),
      f.events.map((e) =>
        el(premis("linkingEventIdentifier"), undefined, idPair("linkingEventIdentifier", e.type, e.value)),
      ),
      f.rights.map((ri) =>
        el(
          premis("linkingRightsStatementIdentifier"),
          undefined,
          idPair("linkingRightsStatementIdentifier", ri.type, ri.value),
        ),
      ),
    ),
  );

  // Rights statements.
  const rights = rightsRecords.map((r) => {
    const b = r.payload.body;
    const licence = b["licence"] as { name: string; uri?: string } | undefined;
    const status = String(b["status"]);
    const jurisdiction = b["jurisdiction"] as string | undefined;
    const terms = pickText(b["terms"], r.payload.lang ?? lang);
    const valid = b["valid"] as string | undefined;
    const range = valid === undefined ? undefined : edtfRange(valid);
    // PREMIS needs a start date; an interval open at its start gets none.
    const dates =
      range?.earliest === undefined
        ? undefined
        : [el(premis("startDate"), undefined, range.earliest), textEl(premis("endDate"), range.latest)];
    let basis: string;
    let info: XmlElement;
    if (licence !== undefined || status === "licensed") {
      basis = "license";
      info = el(
        premis("licenseInformation"),
        undefined,
        licence?.uri !== undefined &&
          el(
            premis("licenseDocumentationIdentifier"),
            undefined,
            idPair("licenseDocumentationIdentifier", "URI", licence.uri),
          ),
        textEl(premis("licenseTerms"), terms),
        textEl(premis("licenseNote"), licence?.name),
        dates !== undefined && el(premis("licenseApplicableDates"), undefined, dates),
      );
    } else if ((status === "in_copyright" || status === "public_domain") && jurisdiction !== undefined) {
      basis = "copyright";
      info = el(
        premis("copyrightInformation"),
        undefined,
        el(premis("copyrightStatus"), undefined, status === "in_copyright" ? "copyrighted" : "publicdomain"),
        el(premis("copyrightJurisdiction"), undefined, jurisdiction.toLowerCase()),
        textEl(premis("copyrightNote"), terms),
        dates !== undefined && el(premis("copyrightApplicableDates"), undefined, dates),
      );
    } else {
      basis = "other";
      info = el(
        premis("otherRightsInformation"),
        undefined,
        el(premis("otherRightsBasis"), undefined, status),
        dates !== undefined && el(premis("otherRightsApplicableDates"), undefined, dates),
        textEl(premis("otherRightsNote"), terms),
      );
    }
    const linked = new Map<string, Ident>();
    for (const t of coveredBy(r)) {
      for (const v of records)
        if (v.subjectId.toLowerCase() === t.subjectId.toLowerCase())
          linked.set(objectId(v).value, objectId(v));
      for (const m of (t.payload.body["media"] as { content: ContentRef }[] | undefined) ?? [])
        linked.set(m.content.cid, { type: "IPFS CID", value: m.content.cid });
    }
    const id = rightsId(r);
    return el(
      premis("rights"),
      undefined,
      el(
        premis("rightsStatement"),
        undefined,
        el(
          premis("rightsStatementIdentifier"),
          undefined,
          idPair("rightsStatementIdentifier", id.type, id.value),
        ),
        el(premis("rightsBasis"), undefined, basis),
        info,
        [...linked.values()].map((o) =>
          el(
            premis("linkingObjectIdentifier"),
            undefined,
            idPair("linkingObjectIdentifier", o.type, o.value),
          ),
        ),
      ),
    );
  });

  const agentEls = [...agents.values()].map((a) =>
    el(
      premis("agent"),
      undefined,
      el(premis("agentIdentifier"), undefined, idPair("agentIdentifier", a.id.type, a.id.value)),
      [...a.names].map((n) => el(premis("agentName"), undefined, n)),
      el(premis("agentNote"), undefined, "An Ethereum account."),
    ),
  );

  const root = el(
    premis("premis"),
    {
      "xmlns:premis": PREMIS_NAMESPACE,
      "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
      "xsi:schemaLocation": `${PREMIS_NAMESPACE} ${PREMIS_SCHEMA_LOCATION}`,
      version: "3.0",
    },
    recordObjects,
    fileObjects,
    events,
    agentEls,
    rights,
  );
  return {
    xml: xmlDocument(root),
    objects: recordObjects.length + fileObjects.length,
    events: events.length,
    agents: agentEls.length,
    rightsStatements: rights.length,
  };
}

export type { CatalogRecord, ContentRef, LangMap, ProfileRecord, ProfileRef } from "./recordCatalog.js";
