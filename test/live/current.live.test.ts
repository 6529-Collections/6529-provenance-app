// SPDX-License-Identifier: Apache-2.0
// Runs against Sepolia when LIVE=1: pnpm test:live. Reads only.
import { describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import { legacyGetReleaseAbi } from "../../src/abi/legacy.js";
import { provenanceRegistryAbi as abi } from "../../src/abi/provenanceRegistry.js";
import { makeClient } from "../../src/client.js";
import { readCurrentVersion } from "../../src/current.js";
import { readReleaseLabel, readVersionLabel } from "../../src/labels.js";
import { readBuild } from "../../src/registry.js";
import { canonicalizationAliasesFor } from "../../src/config/registries.js";
import { fetchContent } from "../../src/fetchContent.js";
import { acceptVerified, canonicalizationKindFor, verifyBytes } from "../../src/verify.js";
import museum from "../fixtures/museum-vectors.json" with { type: "json" };

const live = process.env["LIVE"] === "1" ? describe : describe.skip;
const RPC = process.env["SEPOLIA_RPC_URL"] || "https://ethereum-sepolia-rpc.publicnode.com";
const BETA1: Address = "0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03"; // v1.0.0-beta.1
const CATALOG: Address = "0xee91c45A1893fbb45ce8EeA170eF05d8d85bb850"; // test build 1
const PROFILE: Address = "0xFF4d580292E85A9532E7653fadFD53F97cdA6B5e"; // test build 2
// The profile entity of 6529NM-W-0029 on the beta.1 registry: keccak256 of
// "6529networkmuseum.subject.prv_entity.v1:6529NM-W-0029".
const W0029: Hex = "0x31319b05e3ca5dfcb48fcf40eb1ccfd8bdb74de165cb83869021e9e93ad71290";

live("current version and labels on Sepolia", () => {
  const client = makeClient(11155111, RPC);

  it("reads a beta.1 Museum record's current version with findCurrent", async () => {
    expect((await readBuild(client, BETA1))?.findCurrent).toBe(true);
    const r = await readCurrentVersion(client, BETA1, W0029);
    expect(r).toMatchObject({ method: "findCurrent", status: "found" });
    const current = await client.readContract({
      address: BETA1,
      abi,
      functionName: "current",
      args: [W0029],
      blockNumber: r.block,
    });
    expect(r.status === "found" && r.version).toEqual(current);
  }, 60_000);

  it("reads a Museum record's current version with current on the catalog registry, whose build has no findCurrent", async () => {
    expect((await readBuild(client, CATALOG))?.findCurrent).toBe(false);
    const subjectId = museum.records[0]!.subjectId as Hex;
    const r = await readCurrentVersion(client, CATALOG, subjectId);
    expect(r).toMatchObject({ method: "current", status: "found", calls: 1 });
    const current = await client.readContract({
      address: CATALOG,
      abi,
      functionName: "current",
      args: [subjectId],
      blockNumber: r.block,
    });
    expect(r.status === "found" && r.version).toEqual(current);
    const label = await readVersionLabel(client, CATALOG, subjectId, current.version, r.block);
    expect(label).toMatchObject({ text: current.label, validUtf8: true });
    // The catalog registry registered RFC8785_JCS with no spec CID, so only its alias says what it is.
    const registration = await client.readContract({
      address: CATALOG,
      abi,
      functionName: "canonicalization",
      args: [current.contentHash.canonicalizationId],
      blockNumber: r.block,
    });
    expect(canonicalizationKindFor(registration)).toBe("unknown");
    expect(canonicalizationKindFor(registration, canonicalizationAliasesFor(11155111, CATALOG))).toBe("jcs");
  }, 60_000);

  it("runs the README's fetch-then-verify example against the beta.1 registry", async () => {
    const registry = BETA1;
    // The README's example from here, with the package's source imports.
    const subjectId = "0x31319b05e3ca5dfcb48fcf40eb1ccfd8bdb74de165cb83869021e9e93ad71290";
    const read = await readCurrentVersion(client, registry, subjectId);
    if (read.status !== "found") throw new Error(`No current version: ${read.status}`);
    const { contentHash, cid, arweaveId } = read.version;
    const registration = await client.readContract({
      address: registry,
      abi,
      functionName: "canonicalization",
      args: [contentHash.canonicalizationId],
      blockNumber: read.block,
    });
    const kind = canonicalizationKindFor(registration, canonicalizationAliasesFor(11155111, registry));
    const accept = acceptVerified(
      { algorithm: contentHash.algorithm, digest: contentHash.digest, cid },
      { kind },
    );
    const { bytes, url } = await fetchContent({ cid, arweaveId }, { accept });
    // To here.
    expect(subjectId).toBe(W0029);
    expect(kind).toBe("jcs");
    expect(url.startsWith("https://media.6529.io/")).toBe(true);
    const r = verifyBytes(bytes, { ...contentHash, cid }, { kind });
    expect(r).toMatchObject({ verified: true, verdict: "match" });
    // The beta.1 registry registered RFC8785_JCS with the profile's spec CID, so it needs no alias.
    expect(canonicalizationKindFor(registration)).toBe("jcs");
  }, 60_000);

  it("reads the profile registry's release 1 label with the test build 2 getRelease", async () => {
    const block = await client.getBlockNumber({ cacheTime: 0 });
    const release = (await client.readContract({
      address: PROFILE,
      abi: legacyGetReleaseAbi,
      functionName: "getRelease",
      args: [1],
      blockNumber: block,
    })) as { label: string };
    expect(await readReleaseLabel(client, PROFILE, 1, block)).toMatchObject({
      text: release.label,
      validUtf8: true,
    });
  }, 60_000);
});
