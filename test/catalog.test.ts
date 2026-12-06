// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hexToBytes, type Hex } from "viem";
import { DEFAULT_IPFS_GATEWAYS, fetchContent, parseIpfsGateways } from "../src/fetchContent.js";
import { catalogVersions, type CatalogVersionFields } from "../src/registry.js";
import vectors from "./fixtures/museum-vectors.json" with { type: "json" };

const id = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;

// A registry shaped like a community tester's on Sepolia: 17 records in release 1, a correction of
// one work in release 2 and an image update of the same work in release 3.
const WORK = id(8);
const registry: CatalogVersionFields[] = [
  ...Array.from({ length: 17 }, (_, i) => ({
    subjectId: id(i + 1),
    version: 1,
    sequence: i + 1,
    releaseId: 1,
    deleted: false,
  })),
  { subjectId: WORK, version: 2, sequence: 18, releaseId: 2, deleted: false },
  { subjectId: WORK, version: 3, sequence: 19, releaseId: 3, deleted: false },
];
const shown = (vs: CatalogVersionFields[]) => vs.map((v) => `${Number(v.subjectId)}/${v.version}`);

describe("catalogVersions", () => {
  it("takes each subject's newest version across every release, in sequence order", () => {
    const catalog = catalogVersions([...registry].reverse());
    expect(catalog).toHaveLength(17);
    expect(shown(catalog)).toEqual([
      ...Array.from({ length: 17 }, (_, i) => `${i + 1}/1`).filter((s) => s !== "8/1"),
      "8/3",
    ]);
  });

  it("keeps the records the correction refers to, which an export of its release alone lacks", () => {
    expect(shown(catalogVersions(registry, { releaseId: 3 }))).toEqual(["8/3"]);
    expect(shown(catalogVersions(registry, { releaseId: 2 }))).toEqual(["8/2"]);
    expect(catalogVersions(registry, { releaseId: 1 })).toHaveLength(17);
    expect(catalogVersions(registry, { releaseId: 4 })).toEqual([]);
  });

  it("takes the newest version not deleted, as the registry's current does, and no deleted subject", () => {
    const withDeletions = registry.map((v) =>
      (v.subjectId === WORK && v.version === 3) || v.subjectId === id(2) ? { ...v, deleted: true } : v,
    );
    const catalog = shown(catalogVersions(withDeletions));
    expect(catalog).toContain("8/2");
    expect(catalog).not.toContain("8/3");
    expect(catalog.some((s) => s.startsWith("2/"))).toBe(false);
    // A release read alone keeps its deleted versions, for an export to report.
    expect(catalogVersions(withDeletions, { releaseId: 3 })[0]?.deleted).toBe(true);
  });

  it("refuses a release number that is not a whole number from 1", () => {
    for (const releaseId of [0, -1, 1.5, Number.NaN])
      expect(() => catalogVersions(registry, { releaseId })).toThrow(RangeError);
  });
});

describe("parseIpfsGateways", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads a comma-separated list in order, and leaves the defaults to a missing or blank one", () => {
    expect(parseIpfsGateways(undefined)).toBeUndefined();
    expect(parseIpfsGateways("  ")).toBeUndefined();
    expect(
      parseIpfsGateways("http://127.0.0.1:8080, https://gw.example.org/ipfs/ ,https://x.example/a/"),
    ).toEqual(["http://127.0.0.1:8080", "https://gw.example.org", "https://x.example/a"]);
  });

  it("refuses an entry that is not a plain http or https URL", () => {
    expect(() => parseIpfsGateways("127.0.0.1:8080")).toThrow("is not a URL");
    expect(() => parseIpfsGateways("localhost:8080")).toThrow("is not an http or https URL");
    expect(() => parseIpfsGateways("ftp://gw.example.org")).toThrow("is not an http or https URL");
    expect(() => parseIpfsGateways("https://a.example,")).toThrow("is not a URL");
    expect(() => parseIpfsGateways("https://user:pw@gw.example.org")).toThrow("user name, password");
    expect(() => parseIpfsGateways("https://gw.example.org/?key=1")).toThrow("query or fragment");
  });

  it("makes fetchContent ask only the gateways given, in order", async () => {
    const record = vectors.records[0]!;
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      seen.push(url);
      return url.startsWith("http://127.0.0.1:8080/")
        ? new Response(new Uint8Array(hexToBytes(record.payloadJcs as Hex)))
        : new Response("", { status: 504 });
    });
    const ipfsGateways = parseIpfsGateways("https://down.example,http://127.0.0.1:8080/ipfs/");
    const got = await fetchContent({ cid: record.cid as Hex }, { ipfsGateways });
    expect(got.cidChecked).toBe(true);
    expect(seen.map((u) => new URL(u).origin)).toEqual(["https://down.example", "http://127.0.0.1:8080"]);
    expect(seen.some((u) => DEFAULT_IPFS_GATEWAYS.some((g) => u.startsWith(g)))).toBe(false);
  });
});

describe("the examples", () => {
  const dir = new URL("../examples/", import.meta.url);
  const examples = readdirSync(dir)
    .filter((f) => f.endsWith(".mjs"))
    .map((f) => ({ file: f, text: readFileSync(new URL(f, dir), "utf8") }));

  // The argument text of each call of `name`, up to its closing parenthesis.
  const callsOf = (text: string, name: string): string[] => {
    const out: string[] = [];
    for (let at = text.indexOf(`${name}(`); at !== -1; at = text.indexOf(`${name}(`, at + 1)) {
      let depth = 0;
      let end = at + name.length;
      for (; end < text.length; end++) {
        if (text[end] === "(") depth++;
        if (text[end] === ")" && --depth === 0) break;
      }
      out.push(text.slice(at, end + 1));
    }
    return out;
  };

  it("fetch every record, index and file through the IPFS_GATEWAYS setting", () => {
    const fetching = examples.filter((e) => /fetchContent\(|fetchFileIndex\(/.test(e.text));
    expect(fetching.map((e) => e.file).sort()).toEqual([
      "export-iiif.mjs",
      "export-linked-art.mjs",
      "read-records.mjs",
      "verify-release.mjs",
    ]);
    for (const { file, text } of fetching) {
      expect(text, file).toContain("parseIpfsGateways(process.env.IPFS_GATEWAYS)");
      for (const call of [...callsOf(text, "fetchContent"), ...callsOf(text, "fetchFileIndex")])
        expect(call, `${file}: ${call}`).toContain("ipfsGateways");
    }
  });

  it("export the current catalog unless RELEASE names one release", () => {
    for (const file of ["export-iiif.mjs", "export-linked-art.mjs", "read-records.mjs"]) {
      const text = examples.find((e) => e.file === file)!.text;
      expect(text, file).toContain("catalogVersions(");
      expect(text, file).toContain("process.env.RELEASE ? Number(process.env.RELEASE) : undefined");
    }
  });

  it("link files through the first IPFS_GATEWAYS entry unless GATEWAY names a prefix", () => {
    // Without IPFS_GATEWAYS the prefix is the one the examples always had.
    expect(`${DEFAULT_IPFS_GATEWAYS[0]}/ipfs/`).toBe("https://media.6529.io/ipfs/");
    for (const file of ["export-iiif.mjs", "export-linked-art.mjs", "export-lido.mjs"]) {
      const text = examples.find((e) => e.file === file)!.text;
      expect(text, file).not.toContain('"https://media.6529.io/ipfs/"');
      expect(text, file).toMatch(
        /process\.env\.GATEWAY \?\?\s+`\$\{\((ipfsGateways|parseIpfsGateways\(process\.env\.IPFS_GATEWAYS\)) \?\? DEFAULT_IPFS_GATEWAYS\)\[0\]\}\/ipfs\/`/,
      );
      expect(text, file).toMatch(/console\.log\(`(image|file) links: \$\{gateway\}/);
    }
  });

  it("verify every release unless RELEASE names one, and end by saying which were checked", () => {
    const text = examples.find((e) => e.file === "verify-release.mjs")!.text;
    expect(text).toContain("process.env.RELEASE ? Number(process.env.RELEASE) : undefined");
    expect(text).not.toMatch(/RELEASE \?\? 1/);
    expect(text).toContain('console.log(`${good ? "OK" : "NOT OK"}: ${scope}`);');
    expect(text).toContain("of the registry's ${releaseCount}");
  });

  it("count a deleted version without fetching it, and end NOT OK on a build the package does not know", () => {
    const text = examples.find((e) => e.file === "verify-release.mjs")!.text;
    // A deletion clears the version's CID and Arweave ID, so only live versions are fetched, and a
    // release with a deleted version can still end OK, as reconcileRelease accepts its row.
    expect(text).toContain("const live = versions.filter((v) => !v.deleted);");
    expect(text).toContain("await eachLimited(live, 8,");
    expect(text).toContain("matches === live.length &&");
    expect(text).toContain("const good = knownBuild && checked.length > 0");
    // When every location fails, the reason each gave is kept.
    expect(text).toContain("e.attempts?.length");
    expect(text).not.toMatch(/issues\.push\([^)]*\$\{e\.message\}/);
  });
});
