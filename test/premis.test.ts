// SPDX-License-Identifier: Apache-2.0
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { mediaTypeOfPath, sha256OfRawCid, toPremis } from "../src/premis.js";
import type { CatalogRecord } from "../src/recordCatalog.js";
import { chain, golden, loadRecords, wellFormedProblem } from "./standards-fixtures.js";

const { records, bytes } = loadRecords();
const options = {
  registry: chain.registry,
  owner: chain.owner,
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

  it("describes indexed files by path, SHA-256, size and media type", () => {
    const [path, f] = Object.entries(chain.fileIndex.files).find(([p]) => p.endsWith(".webp"))!;
    const x = objectOf(premis.xml, f.cid);
    expect(x).toContain(`<premis:objectIdentifierValue>${path}</premis:objectIdentifierValue>`);
    expect(x).toContain(`<premis:messageDigest>${f.sha256}</premis:messageDigest>`);
    expect(x).toContain(`<premis:size>${f.bytes}</premis:size>`);
    expect(x).toContain("<premis:formatName>image/webp</premis:formatName>");
    expect(x).toContain(`<premis:originalName>${path}</premis:originalName>`);
  });

  it("states a licence as a license basis linked to the object the record is about", () => {
    const x = premis.xml.slice(premis.xml.indexOf("<premis:rights>"));
    expect(x).toContain("<premis:rightsBasis>license</premis:rightsBasis>");
    expect(x).toContain(
      "<premis:licenseDocumentationIdentifierValue>https://creativecommons.org/licenses/by-nc/4.0/</premis:licenseDocumentationIdentifierValue>",
    );
    expect(x).toContain("<premis:licenseNote>CC BY-NC 4.0</premis:licenseNote>");
    const object = chain.records.find((r) => r.file.endsWith("6529NM.2026.001.01.json"))!;
    expect(x).toContain(
      `<premis:linkingObjectIdentifierValue>${object.cid}</premis:linkingObjectIdentifierValue>`,
    );
    expect(objectOf(premis.xml, object.cid)).toContain(
      `<premis:linkingRightsStatementIdentifierValue>${chain.registry}/${rights.subjectId}</premis:linkingRightsStatementIdentifierValue>`,
    );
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
      release: { ...chain.release, sealedAt: 1795868424, transactionHash: chain.records[0]!.transactionHash },
    });
    expect(wellFormedProblem(out.xml)).toBeUndefined();
    expect(out.xml).toContain("<premis:eventType>deletion</premis:eventType>");
    expect(out.xml).toContain(`/release/1/ReleaseSealed</premis:eventIdentifierValue>`);
    expect(out.xml).toContain(`names the file index ${chain.release.rootCid}, which lists the file`);
    // 15 publications, the second version's publication and its deletion, and the release.
    expect(out.events).toBe(18);
  });

  it("describes a file an entity names that the index does not list", () => {
    const out = toPremis(records, { registry: chain.registry });
    expect(out.objects).toBe(16);
    expect(out.xml).toContain("<premis:formatName>image/webp</premis:formatName>");
  });

  it("keeps a rights statement's links to a subject whose versions are all deleted", () => {
    const object = chain.records.find((r) => r.file.endsWith("6529NM.2026.001.01.json"))!;
    const out = toPremis(
      records.map((r) => (r.subjectId === object.subjectId ? { ...r, deleted: true } : r)),
      { registry: chain.registry },
    );
    const x = out.xml.slice(out.xml.indexOf("<premis:rights>"));
    expect(x).toContain(
      `<premis:linkingObjectIdentifierValue>${object.cid}</premis:linkingObjectIdentifierValue>`,
    );
    expect(objectOf(out.xml, object.cid)).toContain("<premis:linkingRightsStatementIdentifierValue>");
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
    ["a/b.webp", "image/webp"],
    ["README.md", "text/markdown"],
    ["x.JSON", "application/json"],
    ["noext", "application/octet-stream"],
  ])("media type of %s", (path, type) => {
    expect(mediaTypeOfPath(path)).toBe(type);
  });
});
