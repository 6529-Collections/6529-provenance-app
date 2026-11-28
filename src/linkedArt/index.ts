// SPDX-License-Identifier: Apache-2.0
/**
 * Linked Art export of profile V1.1 records. Optional: import it from
 * `@6529-collections/provenance-core/linked-art`; the main entry point does not load it.
 *
 * `exportLinkedArt` maps the records of a release, or any set of verified versions, to Linked Art
 * JSON-LD documents (https://linked.art/), one per subject. It works on the set rather than one
 * record at a time because Linked Art puts some facts on the other end of an edge from the profile:
 * a set's members say `member_of`, a relation becomes a property of its source, a rights record a
 * `subject_to` of the thing it is about. The mapper reads no network and checks no digest; the
 * caller verifies each payload first.
 */
import { keccak256, toBytes, type Hex } from "viem";
import { edtfToTimeSpan, instantTimeSpan } from "./edtf.js";
import type {
  AgentRole,
  ContentRef,
  LangMap,
  LinkedArtExport,
  LinkedArtNode,
  LinkedArtNote,
  LinkedArtOptions,
  LinkedArtSkip,
  ProfileRef,
  ProfileVersion,
} from "./types.js";
import { AAT, DEFAULT_TERM_BASE, language, statementType, type LinkedArtType } from "./vocab.js";

export * from "./types.js";
export { edtfToTimeSpan, instantTimeSpan, type LinkedArtTimeSpan } from "./edtf.js";
export { AAT, DEFAULT_TERM_BASE, language, type LinkedArtLanguage, type LinkedArtType } from "./vocab.js";

export const LINKED_ART_CONTEXT = "https://linked.art/ns/v1/linked-art.json";
/** The profile versions the export maps. V1.2 adds vocabulary terms, which it carries. */
export const LINKED_ART_PROFILES: readonly string[] = ["PRV_PROFILE_V1.1", "PRV_PROFILE_V1.2"];

export type LinkedArtClass =
  | "HumanMadeObject"
  | "DigitalObject"
  | "VisualItem"
  | "LinguisticObject"
  | "PropositionalObject"
  | "Person"
  | "Group"
  | "Place"
  | "Set"
  | "Activity";

// The path segment of each class's documents, after the Linked Art API's endpoint names.
const SEGMENT: Readonly<Record<LinkedArtClass, string>> = {
  HumanMadeObject: "object",
  DigitalObject: "digital",
  VisualItem: "visual",
  LinguisticObject: "text",
  PropositionalObject: "work",
  Person: "person",
  Group: "group",
  Place: "place",
  Set: "set",
  Activity: "event",
};

/** The subject ID of a profile subject: keccak256 of `<ns>.subject.<record type>.v1:<local ID>`. */
export function profileSubjectId(ns: string, recordType: string, localId: string): Hex {
  return keccak256(toBytes(`${ns}.subject.${recordType.toLowerCase()}.v1:${localId}`));
}

/**
 * The Linked Art class a `PRV_ENTITY` kind maps to. A `work` is the artwork as visual content, a
 * VisualItem, whatever carries it. An `object`, `edition`, `component` or `token` that carries a
 * CAIP-19 token identifier is a DigitalObject; without one it is a HumanMadeObject.
 */
export function entityClass(kind: string, hasToken: boolean): LinkedArtClass | undefined {
  switch (kind) {
    case "work":
      return "VisualItem";
    case "object":
    case "edition":
    case "component":
      return hasToken ? "DigitalObject" : "HumanMadeObject";
    case "token":
    case "digital_object":
    case "environment":
      return "DigitalObject";
    case "physical_tag":
      return "HumanMadeObject";
    case "agent":
      return "Person";
    case "group":
      return "Group";
    case "place":
      return "Place";
    case "collection":
    case "set":
    case "program":
      return "Set";
    case "exhibition":
      return "PropositionalObject";
    case "publication":
      return "LinguisticObject";
    default:
      return undefined;
  }
}

// Decision and event kinds that change who holds title: Linked Art's Provenance Activity.
const TITLE_DECISIONS = new Set(["accession", "deaccession"]);
const TITLE_EVENTS = new Set(["sale", "transfer"]);
// Roles that name the maker of a thing; any other role becomes a classified part of the creation.
const MAKER_ROLES = new Set(["artist", "creator", "author", "originator", "maker"]);
const FROM_ROLES = new Set(["seller", "from", "donor", "transferor", "previous_owner"]);
const TO_ROLES = new Set(["buyer", "to", "recipient", "transferee", "new_owner"]);
// Classes that have a creation activity, and whether it is a Production or a Creation.
const CREATED: Partial<Record<LinkedArtClass, "Production" | "Creation">> = {
  HumanMadeObject: "Production",
  DigitalObject: "Creation",
  VisualItem: "Creation",
  LinguisticObject: "Creation",
  PropositionalObject: "Creation",
  Set: "Creation",
};
const CARRIERS = new Set<LinkedArtClass>(["HumanMadeObject", "DigitalObject"]);

interface Entry {
  v: ProfileVersion;
  cls: LinkedArtClass;
  doc: LinkedArtNode;
  /** Versions whose statements this document carries, in addition to its own. */
  cited: ProfileVersion[];
}

const keyOf = (registry: string, subjectId: string): string =>
  `${registry.toLowerCase()}|${subjectId.toLowerCase()}`;
const words = (token: string): string => token.replace(/_/g, " ");

/** A V1.2 list of vocabulary term URIs, such as `classified_as`; empty when absent or not a list. */
const terms = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((t): t is string => typeof t === "string") : [];
const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
const asLangMap = (x: unknown): LangMap | undefined => (isObject(x) ? (x as LangMap) : undefined);
const asArray = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);

/** Maps verified profile V1.1 versions to Linked Art. See the module comment. */
export function exportLinkedArt(
  versions: readonly ProfileVersion[],
  options: LinkedArtOptions,
): LinkedArtExport {
  return new Exporter(options).run(versions);
}

class Exporter {
  private readonly base: string;
  private readonly termBase: string;
  private readonly url: (cid: string) => string;
  private readonly entries = new Map<string, Entry>();
  private readonly skipped: LinkedArtSkip[] = [];
  private readonly notes: LinkedArtNote[] = [];

  constructor(options: LinkedArtOptions) {
    this.base = options.baseUri;
    this.termBase = options.termBase ?? DEFAULT_TERM_BASE;
    this.url = options.contentUrl ?? ((cid) => `ipfs://${cid}`);
  }

  run(input: readonly ProfileVersion[]): LinkedArtExport {
    const versions = [...input].sort(
      (a, b) =>
        a.registry.toLowerCase().localeCompare(b.registry.toLowerCase()) ||
        a.subjectId.toLowerCase().localeCompare(b.subjectId.toLowerCase()) ||
        a.version - b.version,
    );
    // The latest version of each subject speaks for it.
    const latest = new Map<string, ProfileVersion>();
    for (const v of versions) {
      const k = keyOf(v.registry, v.subjectId);
      const prev = latest.get(k);
      if (prev) this.skip(prev, `version ${v.version} of the same subject is in the export`);
      latest.set(k, v);
    }
    const applied: ProfileVersion[] = [];
    for (const v of latest.values()) {
      const why = this.unusable(v);
      if (why) {
        this.skip(v, why);
        continue;
      }
      const family = v.payload.record_type;
      if (family === "PRV_RELATION" || family === "PRV_RIGHTS" || family === "PRV_OBSERVATION")
        applied.push(v);
      else this.create(v);
    }
    for (const e of this.entries.values()) this.fill(e);
    for (const e of this.entries.values()) this.linkMembers(e);
    this.linkCarriers();
    for (const v of applied) this.apply(v);
    return this.finish();
  }

  // --- Which versions can be mapped ---------------------------------------------------------

  private unusable(v: ProfileVersion): string | undefined {
    const p = v.payload;
    if (!isObject(p) || !isObject(p.subject) || typeof p.record_type !== "string")
      return "the payload is not a profile record";
    if (!LINKED_ART_PROFILES.includes(String(p.profile)))
      return `profile ${String(p.profile)} is not mapped; only ${LINKED_ART_PROFILES.join(" and ")} are`;
    if (p.visibility !== "public" || !isObject(p.body)) return "a sealed record has no public body to map";
    if (p.status !== "active") return `status ${p.status}: the institution no longer states it as current`;
    const mode = isObject(p["assertion"]) ? p["assertion"]["mode"] : undefined;
    if (mode === "disputed")
      return "assertion mode disputed: the institution records the claim and disputes it";
    const derived = profileSubjectId(p.subject.ns, p.record_type, p.subject.local_id);
    if (derived.toLowerCase() !== v.subjectId.toLowerCase())
      return `the payload's subject derives ${derived}, not the version's subject ID`;
    if (p.record_type === "PRV_REGISTRY")
      return "a registry declaration describes the registry, not a collection";
    if (p.record_type === "PRV_ATTESTATION") return "signed attestations are not mapped";
    return undefined;
  }

  private skip(v: ProfileVersion, reason: string): void {
    this.skipped.push({ registry: v.registry, subjectId: v.subjectId, version: v.version, reason });
  }

  private note(v: ProfileVersion, note: string): void {
    this.notes.push({ subjectId: v.subjectId, version: v.version, note });
  }

  // --- Terms, names, statements and references ----------------------------------------------

  private term(path: string, label: string): LinkedArtType {
    return { id: `${this.termBase}${path}`, type: "Type", _label: label };
  }

  private kindTerm(family: string, kind: string): LinkedArtType {
    return this.term(`families/${family}.md#kind-${kind}`, words(kind));
  }

  private roleTerm(family: string, role: string): LinkedArtType {
    return this.term(`families/${family}.md#role-${role}`, words(role));
  }

  private label(map: LangMap | undefined, lang: string, fallback: string): string {
    if (!map) return fallback;
    return map[lang] ?? Object.values(map)[0] ?? fallback;
  }

  private names(map: LangMap | undefined): LinkedArtNode[] {
    return Object.entries(map ?? {}).map(([tag, content]) => ({
      type: "Name",
      classified_as: [AAT.primaryName],
      content,
      language: [language(tag)],
    }));
  }

  private statements(map: LangMap | undefined, type: LinkedArtType): LinkedArtNode[] {
    return Object.entries(map ?? {}).map(([tag, content]) => ({
      type: "LinguisticObject",
      classified_as: [statementType(type)],
      content,
      language: [language(tag)],
    }));
  }

  private refTo(e: Entry): LinkedArtNode {
    return { id: e.doc["id"], type: e.cls, _label: e.doc["_label"] };
  }

  private entryFor(ref: ProfileRef, from: ProfileVersion): Entry | undefined {
    if (typeof ref === "string") return undefined;
    if ("local_id" in ref) {
      const ns = ref.ns ?? from.payload.subject.ns;
      return this.entries.get(keyOf(from.registry, profileSubjectId(ns, ref.record_type, ref.local_id)));
    }
    return this.entries.get(keyOf(ref.registry, ref.subject));
  }

  private resolve(ref: ProfileRef, from: ProfileVersion, field: string): Entry | undefined {
    const e = this.entryFor(ref, from);
    if (!e) this.note(from, `${field}: ${describe(ref)} is not a record in the export`);
    return e;
  }

  private content(c: ContentRef): LinkedArtNode {
    return {
      type: "DigitalObject",
      format: c.media_type,
      access_point: [{ id: this.url(c.cid), type: "DigitalObject" }],
    };
  }

  // --- Documents ----------------------------------------------------------------------------

  private create(v: ProfileVersion): void {
    const p = v.payload;
    const body = p.body ?? {};
    let cls: LinkedArtClass | undefined;
    let segment: string | undefined;
    if (p.record_type === "PRV_ENTITY") {
      const hasToken = asArray<{ scheme: string }>(body["identifiers"]).some((i) => i.scheme === "caip19");
      cls = entityClass(p.kind, hasToken);
    } else if (p.record_type === "PRV_DOCUMENT") cls = "LinguisticObject";
    else if (p.record_type === "PRV_DECISION" || p.record_type === "PRV_EVENT") {
      cls = "Activity";
      const title = p.record_type === "PRV_DECISION" ? TITLE_DECISIONS.has(p.kind) : TITLE_EVENTS.has(p.kind);
      if (title) segment = "provenance";
    }
    if (!cls) {
      this.skip(v, `${p.record_type} kind ${p.kind} has no Linked Art class here`);
      return;
    }
    const titleMap = asLangMap(body["label"]) ?? asLangMap(body["title"]);
    const doc: LinkedArtNode = {
      "@context": LINKED_ART_CONTEXT,
      id: `${this.base}${segment ?? SEGMENT[cls]}/${v.subjectId.toLowerCase()}`,
      type: cls,
      _label: this.label(titleMap, p.lang, `${words(p.kind)} ${p.subject.local_id}`),
    };
    this.entries.set(keyOf(v.registry, v.subjectId), { v, cls, doc, cited: [] });
  }

  private fill(e: Entry): void {
    const family = e.v.payload.record_type;
    if (family === "PRV_ENTITY") this.fillEntity(e);
    else if (family === "PRV_DOCUMENT") this.fillDocument(e);
    else if (family === "PRV_DECISION") this.fillDecision(e);
    else if (family === "PRV_EVENT") this.fillEvent(e);
  }

  /** The creation activity of a thing, made on first use. Undefined for agents, places and activities. */
  private creation(e: Entry): LinkedArtNode | undefined {
    const kind = CREATED[e.cls];
    if (!kind) return undefined;
    const prop = kind === "Production" ? "produced_by" : "created_by";
    const existing = e.doc[prop];
    if (isObject(existing)) return existing;
    const node: LinkedArtNode = { type: kind };
    e.doc[prop] = node;
    return node;
  }

  /**
   * Adds an agent to a thing's creation: as its maker, as its publisher, or as a part with the role.
   * A role with V1.2 vocabulary terms always becomes a part, classified by the role and its terms.
   */
  private addCreator(
    e: Entry,
    agent: Entry,
    role: string,
    family: string,
    from: ProfileVersion,
    roleTerms: string[] = [],
  ): void {
    const ref = this.refTo(agent);
    if (role === "publisher") {
      push(e.doc, "used_for", { type: "Activity", classified_as: [AAT.publishing], carried_out_by: [ref] });
      return;
    }
    const c = this.creation(e);
    if (!c) {
      this.note(
        from,
        `${e.cls} has no creation in Linked Art; creator ${String(agent.doc["_label"])} not carried`,
      );
      return;
    }
    if (MAKER_ROLES.has(role) && roleTerms.length === 0) push(c, "carried_out_by", ref);
    else
      push(c, "part", {
        type: c["type"],
        classified_as: [this.roleTerm(family, role), ...roleTerms.map((id) => ({ id, type: "Type" }))],
        carried_out_by: [ref],
      });
  }

  private fillEntity(e: Entry): void {
    const v = e.v;
    const p = v.payload;
    const b = p.body ?? {};
    const doc = e.doc;
    const types: LinkedArtType[] = [];
    if (p.kind === "collection") types.push(AAT.collection);
    if (p.kind === "exhibition") types.push(AAT.exhibition);
    types.push(this.kindTerm("PRV_ENTITY", p.kind));
    // V1.2: the institution's own classification, as the vocabulary terms it gives.
    doc["classified_as"] = [...types, ...terms(b["classified_as"]).map((id) => ({ id, type: "Type" }))];
    doc["identified_by"] = this.names(asLangMap(b["label"]));
    for (const id of asArray<{ scheme: string; value: string }>(b["identifiers"]))
      this.identifier(e, id.scheme, id.value);
    const description = this.statements(asLangMap(b["description"]), AAT.description);
    if (description.length) doc["referred_to_by"] = description;
    for (const c of asArray<AgentRole>(b["created_by"])) {
      const agent = this.resolve(c.agent, v, "created_by");
      if (agent) this.addCreator(e, agent, c.role, "PRV_ENTITY", v, terms(c.role_classified_as));
    }
    const materials = terms(b["materials"]);
    if (materials.length && e.cls === "HumanMadeObject")
      doc["made_of"] = materials.map((id) => ({ id, type: "Material" }));
    else if (materials.length) this.note(v, `materials: a ${e.cls} is not made of materials in Linked Art`);
    const techniques = terms(b["techniques"]);
    if (techniques.length) {
      const c = this.creation(e);
      if (c) c["technique"] = techniques.map((id) => ({ id, type: "Type" }));
      else this.note(v, `techniques: a ${e.cls} has no creation in Linked Art`);
    }
    if (typeof b["date"] === "string") {
      const span = edtfToTimeSpan(b["date"]);
      const c = this.creation(e);
      if (!span) this.note(v, `date ${b["date"]} is not an EDTF date the export reads`);
      else if (!c) this.note(v, `date ${b["date"]}: a ${e.cls} has no creation in Linked Art`);
      else c["timespan"] = span;
    }
    this.media(e, asArray<{ role: string; content: ContentRef }>(b["media"]));
  }

  private identifier(e: Entry, scheme: string, value: string): void {
    const doc = e.doc;
    const equivalent = (id: string): void => {
      push(doc, "equivalent", { id, type: e.cls, _label: doc["_label"] });
    };
    if (scheme === "accession_number") {
      push(doc, "identified_by", {
        type: "Identifier",
        classified_as: [AAT.accessionNumber],
        content: value,
      });
    } else if (scheme === "ulan" || scheme === "aat" || scheme === "tgn") {
      equivalent(/^\d+$/.test(value) ? `http://vocab.getty.edu/${scheme}/${value}` : value);
    } else if (scheme === "wikidata") {
      equivalent(/^Q\d+$/.test(value) ? `http://www.wikidata.org/entity/${value}` : value);
    } else {
      const label = scheme === "caip19" ? "CAIP-19 asset ID" : words(scheme);
      push(doc, "identified_by", {
        type: "Identifier",
        classified_as: [this.term(`core.md#identifier-${scheme}`, label)],
        content: value,
      });
    }
  }

  private media(e: Entry, items: { role: string; content: ContentRef }[]): void {
    const own: ContentRef[] = [];
    for (const m of items) {
      const file = this.content(m.content);
      const image = m.content.media_type.startsWith("image/");
      const isOwnFile = m.role === "component" || m.role === "manifestation";
      if (isOwnFile && e.cls === "DigitalObject") own.push(m.content);
      else if (isOwnFile && e.cls === "VisualItem") push(e.doc, "digitally_shown_by", file);
      else if (image) {
        file["classified_as"] = [AAT.digitalImage];
        push(e.doc, "representation", { type: "VisualItem", digitally_shown_by: [file] });
      } else push(e.doc, "subject_of", { type: "LinguisticObject", digitally_carried_by: [file] });
    }
    if (own.length) {
      e.doc["access_point"] = own.map((c) => ({ id: this.url(c.cid), type: "DigitalObject" }));
      const formats = new Set(own.map((c) => c.media_type));
      if (formats.size === 1) e.doc["format"] = own[0]!.media_type;
      else
        this.note(e.v, `files of ${formats.size} media types; Linked Art gives a DigitalObject one format`);
    }
  }

  private fillDocument(e: Entry): void {
    const v = e.v;
    const p = v.payload;
    const b = p.body ?? {};
    const doc = e.doc;
    doc["classified_as"] = [this.kindTerm("PRV_DOCUMENT", p.kind)];
    doc["identified_by"] = this.names(asLangMap(b["title"]));
    if (typeof b["content_lang"] === "string") doc["language"] = [language(b["content_lang"])];
    for (const a of asArray<AgentRole>(b["authors"])) {
      const agent = this.resolve(a.agent, v, "authors");
      if (agent) this.addCreator(e, agent, a.role, "PRV_DOCUMENT", v, terms(a.role_classified_as));
    }
    if (isObject(b["content"]))
      doc["digitally_carried_by"] = [this.content(b["content"] as unknown as ContentRef)];
    for (const a of p.about ?? []) {
      const target = this.resolve(a.ref, v, "about");
      if (target) push(doc, "about", this.refTo(target));
    }
    if (b["translation_of"] !== undefined) this.note(v, "translation_of is not mapped");
  }

  private objects(v: ProfileVersion, refs: ProfileRef[], field: string): Entry[] {
    const out: Entry[] = [];
    for (const r of refs) {
      const e = this.resolve(r, v, field);
      if (e) out.push(e);
    }
    return out;
  }

  /** The Provenance Activity's Acquisition: title of the carriers, from and to the given agents. */
  private acquisition(e: Entry, things: Entry[], from: Entry[], to: Entry[]): void {
    const carriers = things.filter((t) => CARRIERS.has(t.cls));
    for (const t of things)
      if (!CARRIERS.has(t.cls))
        this.note(e.v, `${String(t.doc["_label"])} is a ${t.cls}; only an object's title transfers`);
    const part: LinkedArtNode = {
      type: "Acquisition",
      transferred_title_of: carriers.map((t) => this.refTo(t)),
    };
    if (from.length) part["transferred_title_from"] = from.map((a) => this.refTo(a));
    if (to.length) part["transferred_title_to"] = to.map((a) => this.refTo(a));
    e.doc["part"] = [part];
  }

  private fillDecision(e: Entry): void {
    const v = e.v;
    const p = v.payload;
    const b = p.body ?? {};
    const doc = e.doc;
    const title = TITLE_DECISIONS.has(p.kind);
    const types = [this.kindTerm("PRV_DECISION", p.kind)];
    if (typeof b["outcome"] === "string")
      types.push(this.term(`families/PRV_DECISION.md#outcome-${b["outcome"]}`, words(b["outcome"])));
    doc["classified_as"] = title ? [AAT.provenanceActivity, ...types] : types;
    const text = this.statements(asLangMap(b["text"]), AAT.description);
    if (text.length) doc["referred_to_by"] = text;
    doc["timespan"] = instantTimeSpan(p.effective_at);
    const agents: Entry[] = [];
    for (const d of asArray<AgentRole>(b["decided_by"])) {
      const a = this.resolve(d.agent, v, "decided_by");
      if (a) agents.push(a);
    }
    if (agents.length) doc["carried_out_by"] = agents.map((a) => this.refTo(a));
    const about = p.about ?? [];
    const named = about.filter((a) => a.role === "object");
    const things = this.objects(
      v,
      (named.length ? named : about.filter((a) => a.role === "primary")).map((a) => a.ref),
      "about",
    );
    if (title) {
      if (p.kind === "accession") this.acquisition(e, things, [], agents);
      else this.acquisition(e, things, agents, []);
    } else if (things.length) doc["used_specific_object"] = things.map((t) => this.refTo(t));
    if (b["authority"] !== undefined) this.note(v, "authority is not mapped");
    if (b["vote"] !== undefined) this.note(v, "vote is not mapped");
  }

  private fillEvent(e: Entry): void {
    const v = e.v;
    const p = v.payload;
    const b = p.body ?? {};
    const doc = e.doc;
    const title = TITLE_EVENTS.has(p.kind);
    const types = [this.kindTerm("PRV_EVENT", p.kind)];
    doc["classified_as"] = title
      ? [AAT.provenanceActivity, ...types]
      : p.kind === "exhibition_showing"
        ? [AAT.exhibiting, ...types]
        : types;
    const summary = this.statements(asLangMap(b["summary"]), AAT.description);
    if (summary.length) doc["referred_to_by"] = summary;
    if (typeof b["when"] === "string") {
      const span = edtfToTimeSpan(b["when"]);
      if (span) doc["timespan"] = span;
      else this.note(v, `when ${b["when"]} is not an EDTF date the export reads`);
    }
    if (b["where"] !== undefined) {
      const place = this.resolve(b["where"] as ProfileRef, v, "where");
      if (place?.cls === "Place") doc["took_place_at"] = [this.refTo(place)];
      else if (place) this.note(v, `where: ${String(place.doc["_label"])} is a ${place.cls}, not a Place`);
    }
    const from: Entry[] = [];
    const to: Entry[] = [];
    const others: Entry[] = [];
    for (const r of asArray<AgentRole>(b["participants"])) {
      const a = this.resolve(r.agent, v, "participants");
      if (!a) continue;
      if (title && FROM_ROLES.has(r.role)) from.push(a);
      else if (title && TO_ROLES.has(r.role)) to.push(a);
      else others.push(a);
    }
    if (others.length) doc["carried_out_by"] = others.map((a) => this.refTo(a));
    const things = this.objects(v, asArray<ProfileRef>(b["objects"]), "objects");
    if (title) this.acquisition(e, things, from, to);
    else if (things.length) doc["used_specific_object"] = things.map((t) => this.refTo(t));
  }

  // --- Links between documents --------------------------------------------------------------

  /** A set's members say `member_of`, with a Sort Value that keeps the set's order. */
  private linkMembers(set: Entry): void {
    if (set.cls !== "Set") return;
    asArray<ProfileRef>(set.v.payload.body?.["members"]).forEach((ref, i) => {
      const m = this.resolve(ref, set.v, "members");
      if (m) this.addMember(m, set, sortValue(i + 1));
    });
  }

  private addMember(member: Entry, set: Entry, sortValue?: string): void {
    const ref = this.refTo(set);
    push(member.doc, "member_of", ref);
    if (sortValue !== undefined)
      push(member.doc, "identified_by", {
        type: "Identifier",
        classified_as: [AAT.sortValue],
        content: sortValue,
        assigned_by: [{ type: "AttributeAssignment", influenced_by: [ref] }],
      });
  }

  /** An object and a work that name the same token: the object shows the work. */
  private linkCarriers(): void {
    const works = new Map<string, Entry[]>();
    const carriers: [Entry, string][] = [];
    for (const e of this.entries.values()) {
      if (e.v.payload.record_type !== "PRV_ENTITY") continue;
      for (const id of asArray<{ scheme: string; value: string }>(e.v.payload.body?.["identifiers"])) {
        if (id.scheme !== "caip19") continue;
        if (e.cls === "VisualItem") works.set(id.value, [...(works.get(id.value) ?? []), e]);
        else if (CARRIERS.has(e.cls)) carriers.push([e, id.value]);
      }
    }
    for (const [c, token] of carriers) {
      const w = works.get(token);
      if (w?.length !== 1) continue;
      push(c.doc, c.cls === "DigitalObject" ? "digitally_shows" : "shows", this.refTo(w[0]!));
    }
  }

  // --- Records that add to other documents --------------------------------------------------

  private apply(v: ProfileVersion): void {
    const family = v.payload.record_type;
    if (family === "PRV_RELATION") this.applyRelation(v);
    else if (family === "PRV_RIGHTS") this.applyRights(v);
    else this.applyObservation(v);
  }

  private target(v: ProfileVersion, explicit: unknown): Entry | undefined {
    const ref =
      (explicit as ProfileRef | undefined) ?? v.payload.about?.find((a) => a.role === "primary")?.ref;
    return ref === undefined ? undefined : this.entryFor(ref, v);
  }

  private applyRelation(v: ProfileVersion): void {
    const p = v.payload;
    const b = p.body ?? {};
    const source = this.entryFor(b["source"] as ProfileRef, v);
    if (!source)
      return this.skip(v, `its source, ${describe(b["source"] as ProfileRef)}, is not in the export`);
    const qualifier = isObject(b["qualifier"]) ? b["qualifier"] : {};
    const targetRef = b["target"] as ProfileRef;
    // `same_as` points out of the registry: a URI becomes `equivalent`.
    if (p.kind === "same_as") {
      if (typeof targetRef !== "string")
        return this.skip(v, "same_as to a record reference has no Linked Art URI");
      push(source.doc, "equivalent", { id: targetRef, type: source.cls, _label: source.doc["_label"] });
      source.cited.push(v);
      return;
    }
    const target = this.entryFor(targetRef, v);
    if (!target) return this.skip(v, `its target, ${describe(targetRef)}, is not in the export`);
    const tref = this.refTo(target);
    let host = source;
    switch (p.kind) {
      case "created_by": {
        const role = typeof qualifier["role"] === "string" ? qualifier["role"] : "creator";
        this.addCreator(source, target, role, "PRV_RELATION", v);
        break;
      }
      case "member_of": {
        if (
          target.cls === "Set" ||
          (target.cls === "Group" && (source.cls === "Person" || source.cls === "Group"))
        ) {
          const order = qualifier["display_order"];
          this.addMember(source, target, typeof order === "number" ? sortValue(order) : undefined);
        } else return this.skip(v, `member_of a ${target.cls} has no Linked Art property`);
        break;
      }
      case "component_of": {
        if (source.cls !== target.cls)
          return this.skip(v, `component_of from a ${source.cls} to a ${target.cls}`);
        push(source.doc, "part_of", tref);
        break;
      }
      case "documents": {
        if (source.cls === "LinguisticObject" || source.cls === "PropositionalObject")
          push(source.doc, "about", tref);
        else if (source.cls === "DigitalObject") {
          // An image file: its own format, or every file the record lists, is an image.
          const files = asArray<{ content: ContentRef }>(source.v.payload.body?.["media"]);
          const image =
            String(source.doc["format"] ?? "").startsWith("image/") ||
            (files.length > 0 && files.every((m) => m.content.media_type.startsWith("image/")));
          push(
            target.doc,
            image ? "representation" : "subject_of",
            image
              ? { type: "VisualItem", digitally_shown_by: [this.refTo(source)] }
              : { type: "LinguisticObject", digitally_carried_by: [this.refTo(source)] },
          );
          host = target;
        } else return this.skip(v, `documents from a ${source.cls} has no Linked Art property`);
        break;
      }
      case "held_by": {
        if (source.cls === "Set")
          push(source.doc, "used_for", {
            type: "Activity",
            classified_as: [AAT.curating],
            carried_out_by: [tref],
          });
        else if (source.cls === "HumanMadeObject") push(source.doc, "current_custodian", tref);
        else
          return this.skip(v, `held_by from a ${source.cls}: Linked Art keeps custody for physical objects`);
        break;
      }
      default:
        return this.skip(v, `relation kind ${p.kind} is not mapped`);
    }
    for (const [k, val] of Object.entries(qualifier))
      if (!(k === "role" && p.kind === "created_by") && !(k === "display_order" && p.kind === "member_of"))
        this.note(v, `qualifier ${k}=${String(val)} is not mapped`);
    host.cited.push(v);
  }

  private applyRights(v: ProfileVersion): void {
    const b = v.payload.body ?? {};
    const target = this.target(v, undefined);
    if (!target) return this.skip(v, "the thing it is about is not in the export");
    const raw = isObject(b["licence"]) ? b["licence"] : undefined;
    const licence =
      raw && typeof raw["name"] === "string"
        ? { name: raw["name"], uri: typeof raw["uri"] === "string" ? raw["uri"] : undefined }
        : undefined;
    if (raw && !licence) this.note(v, "licence has no name and is not mapped");
    const types: LinkedArtType[] = [];
    if (licence?.uri) types.push({ id: licence.uri, type: "Type", _label: licence.name });
    types.push(this.term(`families/PRV_RIGHTS.md#status-${String(b["status"])}`, words(String(b["status"]))));
    types.push(this.term(`families/PRV_RIGHTS.md#scope-${String(b["scope"])}`, words(String(b["scope"]))));
    const right: LinkedArtNode = {
      type: "Right",
      _label: licence?.name ?? words(String(b["status"])),
      classified_as: types,
    };
    if (licence) right["identified_by"] = [{ type: "Name", content: licence.name }];
    const terms = this.statements(asLangMap(b["terms"]), AAT.licenseStatement);
    if (terms.length) right["referred_to_by"] = terms;
    const holders: LinkedArtNode[] = [];
    for (const h of asArray<AgentRole>(b["holders"])) {
      const a = this.resolve(h.agent, v, "holders");
      if (a) holders.push(this.refTo(a));
    }
    if (holders.length) right["possessed_by"] = holders;
    if (typeof b["valid"] === "string") {
      const span = edtfToTimeSpan(b["valid"]);
      if (span) right["timespan"] = span;
      else this.note(v, `valid ${b["valid"]} is not an EDTF date the export reads`);
    }
    if (b["jurisdiction"] !== undefined) this.note(v, "jurisdiction is not mapped");
    push(target.doc, "subject_to", right);
    target.cited.push(v);
  }

  private applyObservation(v: ProfileVersion): void {
    const target = this.target(v, v.payload.body?.["target"]);
    if (!target) return this.skip(v, "the thing it observed is not in the export");
    this.note(v, "an observation's method and result are not mapped; its record is cited on the target");
    target.cited.push(v);
  }

  // --- Output -------------------------------------------------------------------------------

  /** A registry record cited as a text about the thing: where its payload is and who published it. */
  private citation(v: ProfileVersion): LinkedArtNode {
    const p = v.payload;
    const ids: LinkedArtNode[] = [
      {
        type: "Identifier",
        classified_as: [this.term("core.md#registry-record", "registry record")],
        content: `${v.registry}/${v.subjectId.toLowerCase()}/${v.version}`,
      },
    ];
    if (v.publisher) {
      const chain = v.registry.split(":").slice(0, 2).join(":");
      ids.push({
        type: "Identifier",
        classified_as: [this.term("core.md#publisher", "publisher account")],
        content: `${chain}:${v.publisher.toLowerCase()}`,
      });
    }
    const node: LinkedArtNode = {
      type: "LinguisticObject",
      _label: `${p.record_type} ${p.subject.ns}/${p.subject.local_id}, version ${v.version}`,
      classified_as: [this.term("core.md#registry-record", "registry record")],
      identified_by: ids,
    };
    if (v.cid)
      node["digitally_carried_by"] = [
        {
          type: "DigitalObject",
          format: "application/json",
          access_point: [{ id: this.url(v.cid), type: "DigitalObject" }],
        },
      ];
    if (v.publishedAt !== undefined)
      node["created_by"] = {
        type: "Creation",
        // Block times are whole seconds; any fraction is dropped.
        timespan: instantTimeSpan(
          new Date(Math.trunc(v.publishedAt) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
        ),
      };
    return node;
  }

  private finish(): LinkedArtExport {
    const documents: LinkedArtNode[] = [];
    for (const e of this.entries.values()) {
      for (const v of [e.v, ...e.cited]) push(e.doc, "subject_of", this.citation(v));
      for (const [k, val] of Object.entries(e.doc))
        if (Array.isArray(val) && val.length === 0) delete e.doc[k];
      documents.push(e.doc);
    }
    documents.sort((a, b) => String(a["id"]).localeCompare(String(b["id"])));
    return { documents, skipped: this.skipped, notes: this.notes };
  }
}

/** A Sort Value: a position as six digits, so that values sort as text, as Linked Art's examples write them. */
function sortValue(position: number): string {
  return String(position).padStart(6, "0");
}

/** Appends to an array property, once: an equal value already there is not added again. */
function push(node: LinkedArtNode, prop: string, value: LinkedArtNode): void {
  const list = Array.isArray(node[prop]) ? (node[prop] as LinkedArtNode[]) : [];
  const json = JSON.stringify(value);
  if (!list.some((x) => JSON.stringify(x) === json)) list.push(value);
  node[prop] = list;
}

function describe(ref: ProfileRef | undefined): string {
  if (ref === undefined) return "(none)";
  if (typeof ref === "string") return ref;
  if ("local_id" in ref) return `${ref.record_type} ${ref.ns ? `${ref.ns}/` : ""}${ref.local_id}`;
  return `${ref.registry} ${ref.subject}`;
}
