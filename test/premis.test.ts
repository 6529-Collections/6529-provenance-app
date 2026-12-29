// SPDX-License-Identifier: Apache-2.0
import { createHash } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { loadStandardsChecks } from "../scripts/standards-schemas.mjs";
import { mediaTypeOfPath, sha256OfRawCid, toPremis as writePremis } from "../src/premis.js";
import type { CatalogRecord, ProfileRef } from "../src/recordCatalog.js";
import { profileSubjectId } from "../src/subjectId.js";
import { chain, golden, loadRecords, wellFormedProblem } from "./standards-fixtures.js";

// Every document the tests in this file write, with the test that wrote it. The last test checks
// each one against the PREMIS 3.0 XML Schema.
const written = new Map<string, string>();
const toPremis: typeof writePremis = (...args) => {
  const out = writePremis(...args);
  if (!written.has(out.xml)) written.set(out.xml, expect.getState().currentTestName ?? "outside a test");
  return out;
};

const { records, bytes } = loadRecords();
// The Safe owned the registry before the first fixture record was published.
const SINCE = Math.min(...chain.records.map((r) => r.publishedAt)) - 3600;
const options = {
  registry: chain.registry,
  owners: [{ owner: chain.owner, since: SINCE }],
  fileIndex: chain.fileIndex,
  release: chain.release,
};
const premis = toPremis(records, options);

/** The `premis:object` whose first identifier is a CID, as text. */
function objectOf(xml: string, cid: string): string {
  const at = xml.indexOf(`<premis:objectIdentifierValue>${cid}</premis:objectIdentifierValue>`);
  expect(at).toBeGreaterThan(0);
  return xml.slice(xml.lastIndexOf("<premis:object ", at), xml.indexOf("</premis:object>", at));
}

const rights = records.find((r) => r.payload.record_type === "PRV_RIGHTS")!;

describe("toPremis", () => {
  it("writes the expected document for the fixture records", () => {
    expect(premis.xml).toBe(golden("premis.xml", premis.xml));
  });

  it("writes well-formed XML in the PREMIS 3 namespace", () => {
    expect(wellFormedProblem(premis.xml)).toBeUndefined();
    expect(premis.xml).toContain('xmlns:premis="http://www.loc.gov/premis/v3"');
    expect(premis.xml).toContain('version="3.0"');
  });

  it("describes each version, each indexed file, each publication, the owner and the rights", () => {
    expect(premis).toMatchObject({ objects: 17, events: 15, agents: 1, rightsStatements: 1 });
  });

  it("gives a record both the registry's Keccak-256 and the SHA-256 its raw CID carries", () => {
    const row = chain.records[0]!;
    const x = objectOf(premis.xml, row.cid);
    const sha = createHash("sha256").update(bytes.get(row.subjectId)!).digest("hex");
    expect(x.replace(/\n\s*/g, "")).toContain(
      `<premis:messageDigestAlgorithm>Keccak-256</premis:messageDigestAlgorithm><premis:messageDigest>${row.digest.slice(2)}</premis:messageDigest><premis:messageDigestOriginator>${chain.registry}</premis:messageDigestOriginator>`,
    );
    expect(x).toContain(`<premis:messageDigest>${sha}</premis:messageDigest>`);
    expect(x).toContain(`<premis:size>${row.size}</premis:size>`);
    expect(x).toContain(
      `<premis:objectIdentifierValue>${chain.registry}/${row.subjectId}/1</premis:objectIdentifierValue>`,
    );
  });

  it("records each publication as an ingestion by the owner Safe, with its transaction", () => {
    const row = chain.records[0]!;
    expect(premis.xml).toContain(
      `<premis:eventDetail>RecordPublished on ${chain.registry} in transaction ${row.transactionHash}</premis:eventDetail>`,
    );
    expect(premis.xml.split("<premis:eventType>ingestion</premis:eventType>").length - 1).toBe(15);
    const agent = `eip155:11155111:${chain.owner.toLowerCase()}`;
    expect(premis.xml).toContain(`<premis:agentIdentifierValue>${agent}</premis:agentIdentifierValue>`);
    expect(premis.xml).toContain("<premis:agentName>Registry owner</premis:agentName>");
    expect(premis.xml).toContain("<premis:agentName>Publisher</premis:agentName>");
    expect(premis.xml).toContain("<premis:linkingAgentRole>implementer</premis:linkingAgentRole>");
    expect(premis.xml).toContain("<premis:linkingAgentRole>authorizer</premis:linkingAgentRole>");
  });

  it("credits each event to the owner at its time, and no owner without one", () => {
    const authorizers = (xml: string): string[] =>
      [...xml.matchAll(/<premis:event>[\s\S]*?<\/premis:event>/g)].map((m) => {
        const block = m[0];
        const at = block.indexOf("<premis:linkingAgentRole>authorizer</premis:linkingAgentRole>");
        if (at < 0) return "none";
        const before = block.slice(0, at);
        return before.slice(
          before.lastIndexOf("<premis:linkingAgentIdentifierValue>") + 36,
          before.lastIndexOf("</premis:linkingAgentIdentifierValue>"),
        );
      });
    const safe = `eip155:11155111:${chain.owner.toLowerCase()}`;
    expect(new Set(authorizers(premis.xml))).toEqual(new Set([safe]));
    // An owner read at one block authorizes nothing: it says nothing about earlier events.
    const snapshot = toPremis(records, { registry: chain.registry, owner: chain.owner });
    expect(new Set(authorizers(snapshot.xml))).toEqual(new Set(["none"]));
    expect(snapshot.xml).toContain(
      "<premis:agentName>Registry owner when the export was read</premis:agentName>",
    );
    // An ownership change between the publications splits them; one in the same second names neither.
    const next = "0x2222222222222222222222222222222222222222";
    const split = toPremis(records, {
      registry: chain.registry,
      owners: [
        { owner: chain.owner, since: SINCE },
        { owner: next, since: 1795868300 },
      ],
    });
    const who = authorizers(split.xml);
    expect(who).toContain(safe);
    expect(who).toContain(`eip155:11155111:${next}`);
    const tie = toPremis(records, {
      registry: chain.registry,
      owners: [
        { owner: chain.owner, since: SINCE },
        { owner: next, since: 1795868424 },
      ],
    });
    const decision = chain.records.find((r) => r.file.endsWith("6529NM-ACC-2026-001.json"))!;
    const event = tie.xml.slice(tie.xml.indexOf(`${decision.subjectId}/1/RecordPublished`));
    expect(event.slice(0, event.indexOf("</premis:event>"))).not.toContain("authorizer");
  });

  it("describes indexed files by path, SHA-256, size and media type", () => {
    const [path, f] = Object.entries(chain.fileIndex.files).find(([p]) => p.endsWith(".webp"))!;
    const x = objectOf(premis.xml, f.cid);
    expect(x).toContain(`<premis:objectIdentifierValue>${path}</premis:objectIdentifierValue>`);
    expect(x).toContain(`<premis:messageDigest>${f.sha256}</premis:messageDigest>`);
    expect(x).toContain(`<premis:size>${f.bytes}</premis:size>`);
    expect(x).toContain("<premis:formatName>image/webp</premis:formatName>");
    expect(x).toContain(`<premis:originalName>${path}</premis:originalName>`);
  });

  it("states a licence with its scope and the thing it is about, and links nothing it does not cover", () => {
    const x = premis.xml.slice(premis.xml.indexOf("<premis:rights>"));
    expect(x).toContain("<premis:rightsBasis>license</premis:rightsBasis>");
    expect(x).toContain(
      "<premis:licenseDocumentationIdentifierValue>https://creativecommons.org/licenses/by-nc/4.0/</premis:licenseDocumentationIdentifierValue>",
    );
    expect(x).toContain("<premis:licenseNote>CC BY-NC 4.0</premis:licenseNote>");
    const object = chain.records.find((r) => r.file.endsWith("6529NM.2026.001.01.json"))!;
    expect(x).toContain(
      `<premis:licenseNote>About CENTURY #31 (${chain.registry}/${object.subjectId}/1); scope all_listed_uses.</premis:licenseNote>`,
    );
    expect(x).toContain("<premis:act>all_listed_uses</premis:act>");
    expect(x).toContain(
      `<premis:rightsStatementIdentifierValue>${chain.registry}/${rights.subjectId}/1</premis:rightsStatementIdentifierValue>`,
    );
    // "All listed uses" does not say which files it covers, and a statement about a thing grants
    // nothing over the record that describes it.
    expect(x).not.toContain("premis:linkingObjectIdentifier");
    expect(premis.xml).not.toContain("premis:linkingRightsStatementIdentifier");
  });

  it("links an image-reproduction licence to the thing's own images only", () => {
    const media = records.find((r) => r.payload.subject.local_id === "6529NM-MED-0034")!;
    const image = (media.payload.body!["media"] as { content: { cid: string } }[])[0]!.content.cid;
    const about = (scope: string, kind = "licence"): CatalogRecord => ({
      ...rights,
      payload: {
        ...rights.payload,
        kind,
        about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: "6529NM-MED-0034" } }],
        body: { ...rights.payload.body, scope },
      },
    });
    const covered = toPremis([...records.filter((r) => r !== rights), about("image_reproduction")], options);
    expect(wellFormedProblem(covered.xml)).toBeUndefined();
    const x = covered.xml.slice(covered.xml.indexOf("<premis:rights>"));
    expect(x).toContain(
      `<premis:linkingObjectIdentifierValue>${image}</premis:linkingObjectIdentifierValue>`,
    );
    expect(x.split("<premis:linkingObjectIdentifierValue>").length - 1).toBe(1);
    expect(objectOf(covered.xml, image)).toContain("<premis:linkingRightsStatementIdentifierValue>");
    expect(objectOf(covered.xml, media.cid!)).not.toContain("premis:linkingRightsStatementIdentifier");
    // A display licence covers no file; the image is a derivative, so a documentation role would not either.
    const display = toPremis([...records.filter((r) => r !== rights), about("display")], options);
    expect(display.xml.slice(display.xml.indexOf("<premis:rights>"))).not.toContain(
      "premis:linkingObjectIdentifier",
    );
    const restriction = toPremis(
      [...records.filter((r) => r !== rights), about("image_reproduction", "restriction")],
      options,
    );
    expect(restriction.xml).toContain("<premis:restriction>restriction</premis:restriction>");
  });

  it("states copyright with a jurisdiction, and other positions as other rights", () => {
    const copyright: CatalogRecord = {
      ...rights,
      payload: {
        ...rights.payload,
        body: {
          scope: "display",
          status: "in_copyright",
          jurisdiction: "US",
          valid: "2020/2090",
          terms: { en: "T" },
        },
      },
    };
    const out = toPremis([copyright], { registry: chain.registry });
    expect(wellFormedProblem(out.xml)).toBeUndefined();
    expect(out.xml).toContain("<premis:copyrightStatus>copyrighted</premis:copyrightStatus>");
    expect(out.xml).toContain("<premis:copyrightJurisdiction>us</premis:copyrightJurisdiction>");
    expect(out.xml).toContain("<premis:startDate>2020</premis:startDate>");
    expect(out.xml).toContain("<premis:endDate>2090</premis:endDate>");
    const other: CatalogRecord = {
      ...rights,
      payload: { ...rights.payload, body: { scope: "display", status: "restricted", valid: "../2030" } },
    };
    const o = toPremis([other], { registry: chain.registry }).xml;
    expect(o).toContain("<premis:otherRightsBasis>restricted</premis:otherRightsBasis>");
    expect(o).not.toContain("premis:otherRightsApplicableDates");
  });

  it("records a deletion and a sealed release when their times are known", () => {
    const first = records[0]!;
    const deleted: CatalogRecord = { ...first, version: 2, deleted: true, deletedAt: 1795900000 };
    const out = toPremis([...records, deleted], {
      ...options,
      release: {
        ...chain.release,
        sealedAt: 1795868424,
        sealedBy: chain.owner,
        transactionHash: chain.records[0]!.transactionHash,
      },
    });
    expect(wellFormedProblem(out.xml)).toBeUndefined();
    expect(out.xml).toContain("<premis:eventType>deletion</premis:eventType>");
    expect(out.xml).toContain(`/release/1/ReleaseSealed</premis:eventIdentifierValue>`);
    expect(out.xml).toContain(`names the file index ${chain.release.rootCid}, which lists the file`);
    // 15 publications, the second version's publication and its deletion, and the release.
    expect(out.events).toBe(18);
    const seal = out.xml.slice(out.xml.indexOf("/release/1/ReleaseSealed</premis:eventIdentifierValue>"));
    expect(seal.slice(0, seal.indexOf("</premis:event>"))).toContain(
      "<premis:linkingAgentRole>implementer</premis:linkingAgentRole>",
    );
    expect(out.xml).toContain("<premis:agentName>Sealer</premis:agentName>");
  });

  it("describes a file an entity names that the index does not list", () => {
    const out = toPremis(records, { registry: chain.registry });
    expect(out.objects).toBe(16);
    expect(out.xml).toContain("<premis:formatName>image/webp</premis:formatName>");
  });

  it("grants an act only for a permission, and dates a restriction as a restriction", () => {
    const variant = (kind: string, body: Record<string, unknown>): string => {
      const r: CatalogRecord = {
        ...rights,
        payload: { ...rights.payload, kind, body: { ...rights.payload.body, ...body } },
      };
      const xml = toPremis([...records.filter((x) => x !== rights), r], options).xml;
      expect(wellFormedProblem(xml)).toBeUndefined();
      return xml.slice(xml.indexOf("<premis:rights>"));
    };
    const licensed = variant("licence", { valid: "2020/2030" });
    expect(licensed).toContain("<premis:act>all_listed_uses</premis:act>");
    expect(licensed).toContain("<premis:termOfGrant>");
    expect(licensed).not.toContain("premis:restriction>");
    for (const kind of ["permission", "consent"]) {
      const grant = variant(kind, { status: "licensed", valid: "2020/2030", licence: undefined });
      expect(grant).toContain("<premis:termOfGrant>");
      expect(grant).not.toContain("<premis:restriction>");
    }
    // A copyright status states a position and grants nothing.
    const status = variant("copyright_status", {
      status: "in_copyright",
      jurisdiction: "US",
      licence: undefined,
    });
    expect(status).not.toContain("premis:rightsGranted");
  });

  it.each([
    ["licence", "restricted"],
    ["permission", "restricted"],
    ["consent", "restricted"],
    ["copyright_status", "restricted"],
    ["moral_rights", "restricted"],
    ["cultural_protocol", "restricted"],
    ["restriction", "restriction"],
    ["takedown", "takedown"],
  ] as const)("writes the limitation on a restricted %s in the restriction field", (kind, limitation) => {
    const body = {
      scope: "display",
      status: "restricted",
      valid: "2020/2030",
      ...(kind === "cultural_protocol" && { protocol: { name: "A protocol", uri: "https://example.org/p" } }),
    };
    const payload = { ...rights.payload, profile: "PRV_PROFILE_V1.3", kind, body };
    const { xml } = toPremis([{ ...rights, payload }], { registry: chain.registry });
    expect(xml).toContain("<premis:act>display</premis:act>");
    expect(xml).toContain(`<premis:restriction>${limitation}</premis:restriction>`);
    expect(xml).toContain(`<premis:rightsGrantedNote>${kind}, status restricted</premis:rightsGrantedNote>`);
    expect(xml).toContain("<premis:termOfRestriction>");
    expect(xml).not.toContain("<premis:termOfGrant>");
  });

  it("leaves a missing status or scope out of a rights statement's text", () => {
    // Every PRV_RIGHTS schema requires both; a payload that breaks its schema can still match its digest.
    const body: Record<string, unknown> = { ...rights.payload.body };
    delete body["status"];
    delete body["scope"];
    for (const [kind, licence] of [
      ["licence", body["licence"]],
      ["restriction", body["licence"]],
      ["copyright_status", undefined],
    ] as const) {
      const r: CatalogRecord = {
        ...rights,
        payload: { ...rights.payload, kind, body: { ...body, licence } },
      };
      const xml = toPremis([...records.filter((x) => x !== rights), r], options).xml;
      expect(wellFormedProblem(xml)).toBeUndefined();
      const x = xml.slice(xml.indexOf("<premis:rights>"));
      expect(x, kind).not.toContain("undefined");
      expect(x, kind).not.toContain("; scope");
      // PREMIS requires rightsGranted's act, and with no scope there is no act to name. The basis
      // still says a restriction restricts, so it does not read as the licence it cites.
      expect(x, kind).not.toContain("premis:act");
      if (kind === "restriction")
        expect(x).toContain("A restriction statement, which restricts a use it does not name.");
      else expect(x, kind).not.toContain("a use it does not name");
    }
  });

  it("names a takedown with no scope in its copyright basis", () => {
    const body: Record<string, unknown> = {
      ...rights.payload.body,
      status: "in_copyright",
      jurisdiction: "US",
      licence: undefined,
    };
    delete body["scope"];
    const r: CatalogRecord = { ...rights, payload: { ...rights.payload, kind: "takedown", body } };
    const xml = toPremis([...records.filter((x) => x !== rights), r], options).xml;
    expect(wellFormedProblem(xml)).toBeUndefined();
    const x = xml.slice(xml.indexOf("<premis:rights>"));
    expect(x).toContain("<premis:copyrightStatus>copyrighted</premis:copyrightStatus>");
    expect(x).toContain(
      "<premis:copyrightNote>A takedown statement, status in copyright, which restricts a use it does not name.</premis:copyrightNote>",
    );
    expect(x).not.toContain("premis:rightsGranted");
  });

  it("names a statement with no scope in an own basis and in an other basis", () => {
    const body: Record<string, unknown> = { ...rights.payload.body, licence: undefined };
    delete body["scope"];
    delete body["jurisdiction"];
    for (const [kind, status, note] of [
      [
        "moral_rights",
        "restricted",
        "A moral rights statement, status restricted, which restricts a use it does not name.",
      ],
      [
        "permission",
        "public_domain",
        "A permission statement, status public domain, which permits a use it does not name.",
      ],
    ] as const) {
      const r: CatalogRecord = {
        ...rights,
        payload: { ...rights.payload, kind, body: { ...body, status } },
      };
      const xml = toPremis([...records.filter((x) => x !== rights), r], options).xml;
      expect(wellFormedProblem(xml)).toBeUndefined();
      const x = xml.slice(xml.indexOf("<premis:rights>"));
      expect(x, kind).toContain(`<premis:otherRightsNote>${note}</premis:otherRightsNote>`);
      expect(x, kind).not.toContain("premis:rightsGranted");
    }
  });

  it("still names a subject whose versions are all deleted in its rights statement", () => {
    const object = chain.records.find((r) => r.file.endsWith("6529NM.2026.001.01.json"))!;
    const out = toPremis(
      records.map((r) => (r.subjectId === object.subjectId ? { ...r, deleted: true } : r)),
      { registry: chain.registry },
    );
    const x = out.xml.slice(out.xml.indexOf("<premis:rights>"));
    expect(x).toContain(`About CENTURY #31 (${chain.registry}/${object.subjectId}/1)`);
    expect(out.omitted).toEqual([
      { subjectId: object.subjectId, version: 1, reason: "the version is deleted" },
    ]);
  });

  it("reads a reference's record type in any case, and resolves none to a subject outside the rules", () => {
    const object = records.find(
      (r) => r.subjectId === chain.records.find((c) => c.file.endsWith("6529NM.2026.001.01.json"))!.subjectId,
    )!;
    const about = (ref: Record<string, unknown>): CatalogRecord => ({
      ...rights,
      payload: { ...rights.payload, about: [{ role: "primary", ref: ref as unknown as ProfileRef }] },
    });
    const others = records.filter((r) => r !== rights);
    const typed = toPremis(
      [...others, about({ record_type: "PRV_Entity", local_id: object.payload.subject.local_id })],
      options,
    );
    expect(typed.xml).toContain(`About CENTURY #31 (${chain.registry}/${object.subjectId}/`);
    // A copy of the work under a local ID with a space hashes to its own subject ID, but breaks the
    // subject rules, so a reference to it by subject ID names a thing the export does not hold.
    const outsideId = profileSubjectId(object.payload.subject.ns, "PRV_ENTITY", "CENTURY 31");
    const outside: CatalogRecord = {
      ...object,
      subjectId: outsideId,
      payload: { ...object.payload, subject: { ...object.payload.subject, local_id: "CENTURY 31" } },
    };
    const miss = toPremis(
      [...others, outside, about({ registry: chain.registry, subject: outsideId })],
      options,
    );
    expect(miss.xml).toContain("About a thing this export does not hold");
  });

  it("names only the pinned version of what a statement is about, and only when its digest matches", () => {
    const object = chain.records.find((r) => r.file.endsWith("6529NM.2026.001.01.json"))!;
    const pinned = (version: number, digest: string): CatalogRecord => ({
      ...rights,
      payload: {
        ...rights.payload,
        about: [
          { role: "primary", ref: { registry: chain.registry, subject: object.subjectId, version, digest } },
        ],
      },
    });
    const others = records.filter((r) => r !== rights);
    // The schema writes a pin's digest with its algorithm; a bare digest still resolves.
    for (const digest of [`keccak256:${object.digest}`, object.digest]) {
      const hit = toPremis([...others, pinned(1, digest)], options);
      expect(hit.xml).toContain(`About CENTURY #31 (${chain.registry}/${object.subjectId}/1)`);
      expect(hit.unresolvedPins).toEqual([]);
    }
    for (const digest of [`0x${"ab".repeat(32)}`, `sha256:${object.digest}`]) {
      const miss = toPremis([...others, pinned(1, digest)], options);
      expect(miss.xml).toContain("About a thing this export does not hold");
      expect(miss.unresolvedPins).toEqual([
        {
          pin: `${object.subjectId}/1`,
          reason: "the version's digest or hash algorithm differs from the pin's",
        },
      ]);
    }
    const absent = toPremis([...others, pinned(2, object.digest)], options);
    expect(absent.unresolvedPins).toEqual([
      { pin: `${object.subjectId}/2`, reason: "the export does not hold that version" },
    ]);
  });

  it("keeps a sealed stub's identity and fixity, maps nothing from it, and says why", () => {
    const entity = records.find((r) => r.payload.subject.local_id === "6529NM-MED-0034")!;
    const { body: _hidden, ...rest } = entity.payload;
    const stub: CatalogRecord = { ...entity, payload: { ...rest, visibility: "sealed" } };
    const out = toPremis([...records.filter((r) => r !== entity), stub], options);
    expect(wellFormedProblem(out.xml)).toBeUndefined();
    expect(objectOf(out.xml, entity.cid!)).toContain(
      "<premis:messageDigestAlgorithm>Keccak-256</premis:messageDigestAlgorithm>",
    );
    expect(out.omitted).toEqual([
      { subjectId: entity.subjectId, version: entity.version, reason: "visibility sealed: no public body" },
    ]);
    // Its image comes only from the file index now.
    expect(out.objects).toBe(premis.objects);
    const withdrawn = toPremis(
      records.map((r) => (r === rights ? { ...r, payload: { ...r.payload, status: "withdrawn" } } : r)),
      options,
    );
    expect(withdrawn.rightsStatements).toBe(0);
    expect(withdrawn.omitted).toContainEqual(expect.objectContaining({ subjectId: rights.subjectId }));
  });

  it("describes content listed at two paths as one object with both paths", () => {
    const [path, f] = Object.entries(chain.fileIndex.files)[0]!;
    const fileIndex = { ...chain.fileIndex, files: { ...chain.fileIndex.files, [`copy/${path}`]: f } };
    const out = toPremis(records, {
      registry: chain.registry,
      fileIndex,
      release: { ...chain.release, sealedAt: 1795868424 },
    });
    expect(wellFormedProblem(out.xml)).toBeUndefined();
    expect(out.objects).toBe(premis.objects);
    const x = objectOf(out.xml, f.cid);
    expect(x).toContain(`<premis:objectIdentifierValue>${path}</premis:objectIdentifierValue>`);
    expect(x).toContain(`<premis:objectIdentifierValue>copy/${path}</premis:objectIdentifierValue>`);
    const seal = out.xml.slice(out.xml.indexOf("/ReleaseSealed</premis:eventIdentifierValue>"));
    const links = seal.slice(0, seal.indexOf("</premis:event>")).split(`>${f.cid}<`).length - 1;
    expect(links).toBe(1);
  });

  it("needs at least one record", () => {
    expect(() => toPremis([], { registry: chain.registry })).toThrow(/at least one object/);
  });

  it("writes no object for a version whose payload lacks the profile's types, and says why", () => {
    const forged = { name: "premis:evil", attrs: [], children: ["injected"] };
    const r: CatalogRecord = {
      ...rights,
      payload: { ...rights.payload, body: { ...rights.payload.body, terms: { en: forged } } },
    };
    const out = toPremis([...records.filter((x) => x !== rights), r], options);
    expect(out.xml).not.toContain("premis:evil");
    expect(out.xml).not.toContain("injected");
    expect(out.objects).toBe(premis.objects - 1);
    expect(out.rightsStatements).toBe(premis.rightsStatements - 1);
    expect(out.omitted).toContainEqual({
      subjectId: rights.subjectId,
      version: rights.version,
      reason: "the payload does not have the profile's shape: body.terms.en is not a string",
    });
    expect(wellFormedProblem(out.xml)).toBeUndefined();
    expect(() => toPremis([r], options)).toThrow(/no payload given has the profile's types/);
  });
});

describe("helpers", () => {
  it("reads the SHA-256 of a raw CID and nothing from another CID", () => {
    const row = chain.records[0]!;
    expect(sha256OfRawCid(row.cid)).toBe(
      createHash("sha256").update(bytes.get(row.subjectId)!).digest("hex"),
    );
    expect(sha256OfRawCid("QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG")).toBeUndefined();
    expect(sha256OfRawCid("not a cid")).toBeUndefined();
  });

  it.each([
    // An extension an object inherits names no media type.
    ["a.constructor", "application/octet-stream"],
    ["a.__proto__", "application/octet-stream"],
    ["a.toString", "application/octet-stream"],
    ["a/b.webp", "image/webp"],
    ["README.md", "text/markdown"],
    ["x.JSON", "application/json"],
    ["noext", "application/octet-stream"],
  ])("media type of %s", (path, type) => {
    expect(mediaTypeOfPath(path)).toBe(type);
  });
});

// Runs after every test in this file, whichever of them ran, so a filtered run (`-t`) checks the
// documents its tests wrote and a full run checks them all. A failure here fails the file.
afterAll(async () => {
  const checks = await loadStandardsChecks();
  const failures: { test: string; problems: string[] }[] = [];
  for (const [xml, test] of written) {
    const problems = await checks.checkPremis(xml);
    if (problems.length) failures.push({ test, problems: problems.slice(0, 3) });
  }
  expect(failures, "documents that leave the PREMIS 3.0 XML Schema").toEqual([]);
}, 120_000);

describe("the PREMIS 3.0 XML Schema", () => {
  it("has the documents of every test in a full run to check", () => {
    // The module-level export above is always written; a full run adds the other tests' documents.
    expect(written.size).toBeGreaterThan(0);
  });
});
