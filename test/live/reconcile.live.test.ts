// SPDX-License-Identifier: Apache-2.0
// Runs against Sepolia when LIVE=1: pnpm test:live. Reads only; fetches the manifest by CID.
import { describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import { legacyGetReleaseAbi } from "../../src/abi/legacy.js";
import { provenanceRegistryAbi as abi } from "../../src/abi/provenanceRegistry.js";
import { cidToString } from "../../src/cid.js";
import { makeClient } from "../../src/client.js";
import { reconcileRelease } from "../../src/reconcile.js";

const live = process.env["LIVE"] === "1" ? describe : describe.skip;
const RPC = process.env["SEPOLIA_RPC_URL"] || "https://ethereum-sepolia-rpc.publicnode.com";
// The earlier Sepolia Museum profile registry (test build 2); release 1 holds the catalog as 589
// profile V1.0 records.
const PROFILE_REGISTRY: Address = "0xFF4d580292E85A9532E7653fadFD53F97cdA6B5e";
// The Sepolia Museum registry (beta.1); release 1 holds the catalog as 589 profile V1.1 records.
const MUSEUM_REGISTRY: Address = "0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03";
const MUSEUM_MANIFEST_CID = "bafkreify54kj6vsc2c4kediv4ryl2orwu24zxywr7mu3qddm7nt7jxdqxe";

live("release reconciliation on Sepolia", () => {
  it("reconciles the Museum profile registry's release 1 with its manifest", async () => {
    const client = makeClient(11155111, RPC);
    // The registry runs test build 2, so its release has that build's shape.
    const header = (await client.readContract({
      address: PROFILE_REGISTRY,
      abi: legacyGetReleaseAbi,
      functionName: "getRelease",
      args: [1],
    })) as { manifestCid: Hex };
    const res = await fetch(`https://media.6529.io/ipfs/${cidToString(header.manifestCid)}`);
    const manifest = new Uint8Array(await res.arrayBuffer());
    const r = await reconcileRelease(client, PROFILE_REGISTRY, 1, manifest);
    expect(r.manifest.verified).toBe(true);
    expect(r.sealed).toBe(true);
    expect(r.recordCount).toBe(589);
    expect(r.problems).toEqual([]);
    expect(r.reconciled).toBe(true);
    expect(r.rows.every((x) => x.ok)).toBe(true);
  }, 180_000);

  it("reconciles the beta.1 Museum registry's release 1 with its manifest", async () => {
    const client = makeClient(11155111, RPC);
    const header = (await client.readContract({
      address: MUSEUM_REGISTRY,
      abi,
      functionName: "getRelease",
      args: [1],
    })) as { manifestCid: Hex };
    expect(cidToString(header.manifestCid)).toBe(MUSEUM_MANIFEST_CID);
    const res = await fetch(`https://media.6529.io/ipfs/${MUSEUM_MANIFEST_CID}`);
    const manifest = new Uint8Array(await res.arrayBuffer());
    const r = await reconcileRelease(client, MUSEUM_REGISTRY, 1, manifest);
    expect(r.manifest.verified).toBe(true);
    expect(r.sealed).toBe(true);
    expect(r.recordCount).toBe(589);
    expect(r.problems).toEqual([]);
    expect(r.reconciled).toBe(true);
    expect(r.rows.every((x) => x.ok)).toBe(true);
  }, 180_000);
});
