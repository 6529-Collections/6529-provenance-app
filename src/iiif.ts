// SPDX-License-Identifier: Apache-2.0
//
// Optional entry point `@6529-collections/provenance-core/iiif`: IIIF Presentation API 3.0 manifests
// and collections built from profile V1.1 and V1.2 records. Nothing here fetches or checks bytes; the caller
// passes payloads whose bytes already matched their registry digest, and the pixel size of each
// image it wants painted. docs/standards/iiif.md gives the mapping field by field.
export { imageSize, type ImageSize } from "./imageSize.js";

export const IIIF_PRESENTATION_3_CONTEXT = "http://iiif.io/api/presentation/3/context.json";

/** A profile reference to a subject in the same registry; `ns` defaults to the referring record's. */
export interface ProfileSubjectRef {
  ns?: string;
  record_type: string;
  local_id: string;
}
/** A profile reference to a subject in any registry, by CAIP-10 registry and subject ID. */
export interface ProfileRecordRef {
  registry: string;
  subject: string;
  version?: number;
  digest?: string;
}
/** A profile reference: a URI or chain identifier, a record reference or a subject reference. */
export type ProfileRef = string | ProfileSubjectRef | ProfileRecordRef;

/** The core fields of a profile payload this module reads. `body` is read field by field. */
export interface ProfilePayload {
  profile: string;
  record_type: string;
  kind: string;
  subject: { ns: string; local_id: string };
  about?: { role: string; ref: ProfileRef }[];
  status: string;
  visibility: string;
  body?: Record<string, unknown>;
}

/** One version of a subject: its parsed payload and the chain facts the caller already holds. */
export interface IiifSourceRecord {
  /** The payload of a version whose bytes matched the registry's digest. */
  payload: ProfilePayload;
  /** The version's subject ID, from the registry. */
  subjectId: string;
  /** The version number, from the registry. */
  version: number;
  /** The version's CID as text, where the payload can be fetched; linked from `seeAlso`. */
  cid?: string | undefined;
}

export interface IiifOptions {
  /** Where the output will be served, an http(s) URI ending in "/". Every id starts with it. */
  baseUri: string;
  /** The registry the records come from, as a CAIP-10 account ID. */
  registry: string;
  /** Width and height of each image to paint, by the file's CID as the record gives it. */
  imageSizes: ReadonlyMap<string, { width: number; height: number }>;
  /** The IPFS gateway image and record URLs use, ending in "/". Default `https://media.6529.io/ipfs/`. */
  gateway?: string | undefined;
  /** The language of the field names this module writes, such as "Creator". Default `en`. */
  fieldLanguage?: string | undefined;
  /** A web page about the publishing institution, added as the provider's homepage. */
  providerHomepage?: string | undefined;
}

/** A IIIF language map: values per BCP 47 tag, or under `none`. */
export type LanguageMap = Record<string, string[]>;
export interface IiifLabelValue {
  label: LanguageMap;
  value: LanguageMap;
}
export interface IiifImage {
  id: string;
  type: "Image";
  format: string;
  width: number;
  height: number;
}
export interface IiifAnnotation {
  id: string;
  type: "Annotation";
  motivation: "painting";
  body: IiifImage;
  target: string;
}
export interface IiifAnnotationPage {
  id: string;
  type: "AnnotationPage";
  items: IiifAnnotation[];
}
export interface IiifCanvas {
  id: string;
  type: "Canvas";
  label: LanguageMap;
  width: number;
  height: number;
  items: IiifAnnotationPage[];
}
/** A linked resource: a record, a documentation image, a web page or a containing Collection. */
export interface IiifLink {
  id: string;
  type: string;
  label?: LanguageMap;
  format?: string;
}
export interface IiifAgent {
  id: string;
  type: "Agent";
  label: LanguageMap;
  homepage?: IiifLink[];
}
interface IiifDescriptive {
  "@context": typeof IIIF_PRESENTATION_3_CONTEXT;
  id: string;
  label: LanguageMap;
  summary?: LanguageMap;
  metadata: IiifLabelValue[];
  requiredStatement?: IiifLabelValue;
  rights?: string;
  provider?: IiifAgent[];
  thumbnail?: IiifImage[];
  seeAlso?: IiifLink[];
  partOf?: IiifLink[];
}
export interface IiifManifest extends IiifDescriptive {
  type: "Manifest";
  items: IiifCanvas[];
}
export interface IiifReference {
  id: string;
  type: "Manifest" | "Collection";
  label: LanguageMap;
}
export interface IiifCollection extends IiifDescriptive {
  type: "Collection";
  items: IiifReference[];
}

/** A document to write: `path` is relative to `baseUri`, so `baseUri + path` is its `id`. */
export interface IiifFile<T> {
  path: string;
  localId: string;
  subjectId: string;
  json: T;
}
/** Something the mapping left out, and why. */
export interface IiifSkip {
  localId: string;
  cid?: string;
  reason: string;
}
export interface IiifBuild {
  manifests: IiifFile<IiifManifest>[];
  collections: IiifFile<IiifCollection>[];
  /** The top Collection: every non-empty Collection, then every Manifest. */
  index: { path: string; json: IiifCollection };
  skipped: IiifSkip[];
}

/** An image the build would paint, which needs its pixel size first. */
export interface IiifImageNeed {
  localId: string;
  cid: string;
  sha256: string;
  bytes: number;
  mediaType: string;
}

// Media roles. A component or a manifestation is the work or a carrier of it, and a derivative is a
// copy made from it, such as an access image: these are painted. A documentation image shows the
// work in a setting, and the profile says a reader never treats it as the work: it is linked, never
// painted (profile/docs/families/PRV_ENTITY.md).
const PAINTED_ROLES = new Set(["component", "manifestation", "derivative"]);
const DOCUMENTATION_ROLE = "documentation";
// The profile versions the manifests read. V1.2 adds vocabulary terms, listed in the metadata.
const PROFILES = new Set(["PRV_PROFILE_V1.1", "PRV_PROFILE_V1.2"]);

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);

function langMap(v: unknown): Record<string, string> | undefined {
  if (!isRec(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, s] of Object.entries(v)) if (typeof s === "string" && s.length > 0) out[k] = s;
  return Object.keys(out).length > 0 ? out : undefined;
}

const toIiif = (m: Record<string, string>): LanguageMap =>
  Object.fromEntries(Object.entries(m).map(([k, s]) => [k, [s]]));

function addTo(target: LanguageMap, m: LanguageMap): void {
  for (const [k, values] of Object.entries(m)) (target[k] ??= []).push(...values);
}

interface ContentRef {
  cid: string;
  sha256: string;
  bytes: number;
  mediaType: string;
}
function contentRef(v: unknown): ContentRef | undefined {
  if (!isRec(v)) return undefined;
  const cid = str(v["cid"]);
  const sha256 = str(v["sha256"]);
  const mediaType = str(v["media_type"]);
  const bytes = v["bytes"];
  if (!cid || !sha256 || !mediaType || typeof bytes !== "number") return undefined;
  return { cid, sha256, bytes, mediaType };
}

interface Media {
  role: string;
  content: ContentRef;
}
function mediaOf(body: Rec): Media[] {
  const list = body["media"];
  if (!Array.isArray(list)) return [];
  const out: Media[] = [];
  for (const m of list) {
    if (!isRec(m)) continue;
    const role = str(m["role"]);
    const content = contentRef(m["content"]);
    if (role && content) out.push({ role, content });
  }
  return out;
}

const keyOf = (ns: string, recordType: string, localId: string): string =>
  `${ns}\u0000${recordType}\u0000${localId}`;

function refKey(ref: unknown, ns: string): string | undefined {
  if (!isRec(ref)) return undefined;
  const recordType = str(ref["record_type"]);
  const localId = str(ref["local_id"]);
  if (!recordType || !localId) return undefined;
  return keyOf(str(ref["ns"]) ?? ns, recordType, localId);
}

interface Entry {
  rec: IiifSourceRecord;
  key: string;
  body: Rec;
}

function normalize(records: readonly IiifSourceRecord[]): Map<string, Entry> {
  // The latest public V1.1 or V1.2 version of each subject; a reader gives older versions no say here.
  const out = new Map<string, Entry>();
  for (const rec of records) {
    const p = rec.payload;
    if (!PROFILES.has(p.profile) || p.visibility !== "public" || !isRec(p.body)) continue;
    const key = keyOf(p.subject.ns, p.record_type, p.subject.local_id);
    const seen = out.get(key);
    if (!seen || rec.version > seen.rec.version) out.set(key, { rec, key, body: p.body });
  }
  return out;
}

const active = (e: Entry): boolean => e.rec.payload.status === "active";

function endsInSlash(uri: string, what: string): string {
  // No whitespace, control characters, query or fragment: every id is this prefix plus a path.
  const control = [...uri].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f);
  if (control || !/^https?:\/\/[^\s?#]+\/$/.test(uri))
    throw new Error(`${what} must be an http(s) URI ending in "/", got "${uri}"`);
  return uri;
}

/** The IIIF type of a linked file, from its media type. */
function linkType(mediaType: string): string {
  if (mediaType.startsWith("image/")) return "Image";
  if (mediaType.startsWith("video/")) return "Video";
  if (mediaType.startsWith("audio/")) return "Sound";
  if (mediaType.startsWith("text/") || mediaType === "application/pdf") return "Text";
  return "Dataset";
}

/** Creative Commons and RightsStatements.org URIs, written as the http URIs those specifications define. */
function rightsUri(uri: string): string | undefined {
  const m = /^https?:\/\/(creativecommons\.org|rightsstatements\.org)(\/.*)$/.exec(uri);
  return m ? `http://${m[1]}${m[2]}` : undefined;
}

/**
 * The images a build over these records would paint, so a caller can fetch and measure them first
 * (with `imageSize`) and pass their sizes as `imageSizes`.
 */
export function iiifImageNeeds(records: readonly IiifSourceRecord[]): IiifImageNeed[] {
  const out: IiifImageNeed[] = [];
  for (const e of normalize(records).values()) {
    if (e.rec.payload.record_type !== "PRV_ENTITY" || !active(e)) continue;
    for (const m of mediaOf(e.body))
      if (PAINTED_ROLES.has(m.role) && m.content.mediaType.startsWith("image/"))
        out.push({ localId: e.rec.payload.subject.local_id, ...m.content });
  }
  return out;
}

/**
 * Builds IIIF Presentation 3.0 Manifests and Collections from profile V1.1 and V1.2 records:
 *
 * - a Manifest for each active `PRV_ENTITY` whose own `media` holds an image to paint (role
 *   `component`, `manifestation` or `derivative`), one Canvas per image;
 * - a Collection for each active entity with members, from `body.members` and from active
 *   `member_of` relations that point to it, listing its members' Manifests and Collections and the
 *   Manifests of entities that `documents` it or a member;
 * - one top Collection listing every non-empty Collection and every Manifest.
 *
 * Only the latest public version of each subject counts, and only active records. The result is
 * plain JSON, ready to write at each file's `path`. It never fetches and never throws on a field
 * it cannot read: it leaves the field out, and `skipped` lists what was left out and why.
 */
export function buildIiif(records: readonly IiifSourceRecord[], options: IiifOptions): IiifBuild {
  const base = endsInSlash(options.baseUri, "baseUri");
  const gateway = endsInSlash(options.gateway ?? "https://media.6529.io/ipfs/", "gateway");
  const fl = options.fieldLanguage ?? "en";
  const field = (s: string): LanguageMap => ({ [fl]: [s] });
  const plain = (s: string): LanguageMap => ({ none: [s] });

  const entries = normalize(records);
  const all = [...entries.values()].filter(active);
  const declaration = all.find((e) => e.rec.payload.record_type === "PRV_REGISTRY");
  const institution = declaration ? langMap(declaration.body["name"]) : undefined;

  const labelOf = (key: string | undefined): LanguageMap | undefined => {
    const e = key ? entries.get(key) : undefined;
    const label = e ? langMap(e.body["label"]) : undefined;
    return label ? toIiif(label) : undefined;
  };
  const refLabel = (ref: unknown, ns: string): LanguageMap | undefined => {
    if (typeof ref === "string") return plain(ref);
    const key = refKey(ref, ns);
    if (key) return labelOf(key) ?? plain(key.split("\u0000")[2] ?? "");
    if (isRec(ref) && str(ref["registry"]) && str(ref["subject"]))
      return plain(`${String(ref["registry"])} ${String(ref["subject"])}`);
    return undefined;
  };

  // Relations: who documents whom, and who is a member of what. Rights by the subject they are about.
  const documents = new Map<string, string[]>(); // source -> targets
  const documentedBy = new Map<string, string[]>(); // target -> sources
  const memberOf = new Map<string, string[]>(); // container -> members, in record order
  const rightsFor = new Map<string, Rec[]>();
  const push = (m: Map<string, string[]>, k: string, v: string): void => {
    const list = m.get(k) ?? [];
    if (!list.includes(v)) list.push(v);
    m.set(k, list);
  };
  for (const e of all) {
    const p = e.rec.payload;
    if (p.record_type === "PRV_RELATION") {
      const source = refKey(e.body["source"], p.subject.ns);
      const target = refKey(e.body["target"], p.subject.ns);
      if (!source || !target) continue;
      if (p.kind === "documents") {
        push(documents, source, target);
        push(documentedBy, target, source);
      } else if (p.kind === "member_of") push(memberOf, target, source);
    } else if (p.record_type === "PRV_RIGHTS") {
      for (const a of p.about ?? []) {
        if (a.role !== "primary") continue;
        const key = refKey(a.ref, p.subject.ns);
        if (key) rightsFor.set(key, [...(rightsFor.get(key) ?? []), e.body]);
      }
    }
  }

  const indexPath = "collection/index.json";
  const indexId = base + indexPath;
  const skipped: IiifSkip[] = [];
  const provider: IiifAgent[] | undefined = institution
    ? [
        {
          id: options.registry,
          type: "Agent",
          label: toIiif(institution),
          ...(options.providerHomepage
            ? {
                homepage: [
                  {
                    id: options.providerHomepage,
                    type: "Text",
                    label: toIiif(institution),
                    format: "text/html",
                  },
                ],
              }
            : {}),
        },
      ]
    : undefined;
  const requiredStatement: IiifLabelValue | undefined = institution
    ? { label: field("Published by"), value: toIiif(institution) }
    : undefined;

  const recordLink = (e: Entry): IiifLink[] =>
    e.rec.cid
      ? [
          {
            id: gateway + e.rec.cid,
            type: "Dataset",
            format: "application/json",
            label: field(`${e.rec.payload.record_type} record, version ${e.rec.version}`),
          },
        ]
      : [];

  const commonMetadata = (e: Entry): IiifLabelValue[] => {
    const p = e.rec.payload;
    const md: IiifLabelValue[] = [{ label: field("Kind"), value: plain(p.kind) }];
    const creators: LanguageMap = {};
    const createdBy = e.body["created_by"];
    if (Array.isArray(createdBy))
      for (const c of createdBy) {
        if (!isRec(c)) continue;
        const name = refLabel(c["agent"], p.subject.ns);
        const role = str(c["role"]);
        if (!name) continue;
        addTo(
          creators,
          Object.fromEntries(
            Object.entries(name).map(([k, v]) => [k, v.map((s) => (role ? `${s} (${role})` : s))]),
          ),
        );
      }
    if (Object.keys(creators).length > 0) md.push({ label: field("Creator"), value: creators });
    const date = str(e.body["date"]);
    if (date) md.push({ label: field("Date"), value: plain(date) });
    const ids = e.body["identifiers"];
    if (Array.isArray(ids)) {
      const values = ids
        .filter(isRec)
        .map((i) =>
          str(i["scheme"]) && str(i["value"]) ? `${String(i["scheme"])}: ${String(i["value"])}` : undefined,
        )
        .filter((s): s is string => s !== undefined);
      if (values.length > 0) md.push({ label: field("Identifier"), value: { none: values } });
    }
    // V1.2: the institution's classification, materials and techniques, as their vocabulary URIs.
    for (const [key, name] of [
      ["classified_as", "Classification"],
      ["materials", "Material"],
      ["techniques", "Technique"],
    ] as const) {
      const list = e.body[key];
      const uris = Array.isArray(list) ? list.filter((t): t is string => typeof t === "string") : [];
      if (uris.length > 0) md.push({ label: field(name), value: { none: uris } });
    }
    const documented: LanguageMap = {};
    for (const t of documents.get(e.key) ?? [])
      addTo(documented, labelOf(t) ?? plain(t.split("\u0000")[2] ?? ""));
    if (Object.keys(documented).length > 0) md.push({ label: field("Documents"), value: documented });
    const licences = (rightsFor.get(e.key) ?? [])
      .map((r) => {
        const licence = isRec(r["licence"]) ? r["licence"] : undefined;
        const name = licence ? str(licence["name"]) : undefined;
        const status = str(r["status"]);
        return name ? (status ? `${name} (${status})` : name) : undefined;
      })
      .filter((s): s is string => s !== undefined);
    if (licences.length > 0) md.push({ label: field("Licence"), value: { none: licences } });
    md.push({ label: field("Record"), value: plain(`${p.subject.local_id}, version ${e.rec.version}`) });
    md.push({ label: field("Registry"), value: plain(options.registry) });
    return md;
  };

  const rightsOf = (e: Entry): string | undefined => {
    for (const r of rightsFor.get(e.key) ?? []) {
      const licence = isRec(r["licence"]) ? r["licence"] : undefined;
      const uri = licence ? str(licence["uri"]) : undefined;
      const mapped = uri ? rightsUri(uri) : undefined;
      if (mapped) return mapped;
    }
    return undefined;
  };

  const describe = <T extends "Manifest" | "Collection">(
    e: Entry,
    id: string,
    type: T,
  ): Omit<IiifDescriptive, "metadata"> & { type: T } => {
    const label = langMap(e.body["label"]);
    const summary = langMap(e.body["description"]);
    const rights = rightsOf(e);
    return {
      "@context": IIIF_PRESENTATION_3_CONTEXT,
      id,
      type,
      label: label ? toIiif(label) : plain(e.rec.payload.subject.local_id),
      ...(summary ? { summary: toIiif(summary) } : {}),
      ...(requiredStatement ? { requiredStatement } : {}),
      ...(rights ? { rights } : {}),
      ...(provider ? { provider } : {}),
    };
  };

  // Manifests.
  const manifestByKey = new Map<string, IiifFile<IiifManifest>>();
  for (const e of all) {
    const p = e.rec.payload;
    if (p.record_type !== "PRV_ENTITY") continue;
    const localId = p.subject.local_id;
    const media = mediaOf(e.body);
    if (media.length === 0) continue;
    const subjectId = e.rec.subjectId.toLowerCase();
    const path = `manifest/${subjectId}.json`;
    const manifestId = base + path;
    const canvases: IiifCanvas[] = [];
    const documentation: IiifLink[] = [];
    for (const m of media) {
      const url = gateway + m.content.cid;
      if (m.role === DOCUMENTATION_ROLE) {
        documentation.push({
          id: url,
          type: linkType(m.content.mediaType),
          format: m.content.mediaType,
          label: field("Documentation"),
        });
        continue;
      }
      if (!PAINTED_ROLES.has(m.role)) {
        skipped.push({
          localId,
          cid: m.content.cid,
          reason: `media role "${m.role}" is not one this mapping paints`,
        });
        continue;
      }
      if (!m.content.mediaType.startsWith("image/")) {
        skipped.push({ localId, cid: m.content.cid, reason: `${m.content.mediaType} is not an image` });
        continue;
      }
      const size = options.imageSizes.get(m.content.cid);
      if (!size || !(size.width > 0) || !(size.height > 0)) {
        skipped.push({ localId, cid: m.content.cid, reason: "no width and height given for this image" });
        continue;
      }
      const n = canvases.length + 1;
      const canvasId = `${base}manifest/${subjectId}/canvas/${n}`;
      const body: IiifImage = {
        id: url,
        type: "Image",
        format: m.content.mediaType,
        width: size.width,
        height: size.height,
      };
      canvases.push({
        id: canvasId,
        type: "Canvas",
        label: field(`Image ${n} (${m.role})`),
        width: size.width,
        height: size.height,
        items: [
          {
            id: `${canvasId}/page`,
            type: "AnnotationPage",
            items: [
              {
                id: `${canvasId}/page/painting`,
                type: "Annotation",
                motivation: "painting",
                body,
                target: canvasId,
              },
            ],
          },
        ],
      });
    }
    if (canvases.length === 0) {
      skipped.push({ localId, reason: "no image to paint, so no Manifest (a Manifest needs a Canvas)" });
      continue;
    }
    const first = canvases[0]?.items[0]?.items[0]?.body;
    const seeAlso = [...recordLink(e), ...documentation];
    const manifest: IiifManifest = {
      ...describe(e, manifestId, "Manifest"),
      metadata: commonMetadata(e),
      ...(first ? { thumbnail: [first] } : {}),
      ...(seeAlso.length > 0 ? { seeAlso } : {}),
      partOf: [{ id: indexId, type: "Collection" }],
      items: canvases,
    };
    manifestByKey.set(e.key, { path, localId, subjectId, json: manifest });
  }

  // Collections: any entity with members, nested where a member has members of its own.
  const containers = new Map<string, string[]>();
  for (const e of all) {
    if (e.rec.payload.record_type !== "PRV_ENTITY") continue;
    const members: string[] = [];
    const listed = e.body["members"];
    if (Array.isArray(listed))
      for (const m of listed) {
        const k = refKey(m, e.rec.payload.subject.ns);
        if (k && !members.includes(k)) members.push(k);
      }
    for (const k of memberOf.get(e.key) ?? []) if (!members.includes(k)) members.push(k);
    if (members.length > 0) containers.set(e.key, members);
  }
  const collectionByKey = new Map<string, IiifFile<IiifCollection> | null>();
  const building = new Set<string>();
  const ref = (f: IiifFile<IiifManifest> | IiifFile<IiifCollection>): IiifReference => ({
    id: f.json.id,
    type: f.json.type,
    label: f.json.label,
  });
  const collectionFor = (key: string): IiifFile<IiifCollection> | null => {
    if (collectionByKey.has(key)) return collectionByKey.get(key) ?? null;
    const e = entries.get(key);
    const members = containers.get(key);
    if (!e || !members || building.has(key)) return null; // a cycle lists the container once, at its first visit
    building.add(key);
    const items: IiifReference[] = [];
    const add = (r: IiifReference | undefined): void => {
      if (r && !items.some((i) => i.id === r.id)) items.push(r);
    };
    for (const m of members) {
      const own = manifestByKey.get(m);
      if (own) add(ref(own));
      // A member with members of its own is listed as its Collection, which already lists the
      // Manifests that document it.
      const nested = containers.has(m) ? collectionFor(m) : null;
      if (nested) add(ref(nested));
      else
        for (const d of documentedBy.get(m) ?? []) {
          const doc = manifestByKey.get(d);
          if (doc) add(ref(doc));
        }
    }
    for (const d of documentedBy.get(key) ?? []) {
      const doc = manifestByKey.get(d);
      if (doc) add(ref(doc));
    }
    building.delete(key);
    const localId = e.rec.payload.subject.local_id;
    if (items.length === 0) {
      skipped.push({
        localId,
        reason: "no member, and no record documenting it or a member, has a Manifest",
      });
      collectionByKey.set(key, null);
      return null;
    }
    const subjectId = e.rec.subjectId.toLowerCase();
    const path = `collection/${subjectId}.json`;
    // The first item's thumbnail, whether that item is a Manifest or a nested Collection.
    const firstId = items[0]?.id;
    const thumbnail = [...manifestByKey.values(), ...collectionByKey.values()].find(
      (f) => f?.json.id === firstId,
    )?.json.thumbnail;
    const seeAlso = recordLink(e);
    const file: IiifFile<IiifCollection> = {
      path,
      localId,
      subjectId,
      json: {
        ...describe(e, base + path, "Collection"),
        metadata: commonMetadata(e),
        ...(thumbnail ? { thumbnail } : {}),
        ...(seeAlso.length > 0 ? { seeAlso } : {}),
        partOf: [{ id: indexId, type: "Collection" }],
        items,
      },
    };
    collectionByKey.set(key, file);
    return file;
  };
  for (const key of containers.keys()) collectionFor(key);

  const byLocalId = <T extends { localId: string }>(a: T, b: T): number =>
    a.localId < b.localId ? -1 : a.localId > b.localId ? 1 : 0;
  const manifests = [...manifestByKey.values()].sort(byLocalId);
  const collections = [...collectionByKey.values()]
    .filter((c): c is IiifFile<IiifCollection> => c !== null)
    .sort(byLocalId);
  const index: IiifCollection = {
    "@context": IIIF_PRESENTATION_3_CONTEXT,
    id: indexId,
    type: "Collection",
    label: institution ? toIiif(institution) : field("Collections and manifests"),
    metadata: [{ label: field("Registry"), value: plain(options.registry) }],
    ...(requiredStatement ? { requiredStatement } : {}),
    ...(provider ? { provider } : {}),
    items: [...collections.map(ref), ...manifests.map(ref)],
  };
  return { manifests, collections, index: { path: indexPath, json: index }, skipped };
}
