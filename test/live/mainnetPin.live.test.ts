// SPDX-License-Identifier: Apache-2.0
// Runs against Ethereum mainnet when LIVE=1: pnpm test:live. Reads only. MAINNET_RPC_URL replaces
// PublicNode's public endpoint.
import { describe, expect, it } from "vitest";
import { provenanceRegistryAbi as abi } from "../../src/abi/provenanceRegistry.js";
import { makeClient } from "../../src/client.js";
import { publicRpc } from "../../src/config/chains.js";
import { MAINNET_MUSEUM_REGISTRY_SAFE, registryPins } from "../../src/config/registries.js";
import { checkRegistry } from "../../src/registry.js";
import { safeAbi } from "../../src/safe.js";

const live = process.env["LIVE"] === "1" ? describe : describe.skip;
const RPC = process.env["MAINNET_RPC_URL"] || publicRpc[1];

live("the mainnet registry pin", () => {
  const client = makeClient(1, RPC);
  const pin = registryPins[0]!;

  it("runs build v1.0.0 and is owned by the pinned Safe, at the finalized block", async () => {
    expect(pin.chainId).toBe(1);
    const check = await checkRegistry(client, pin.registry, { chainId: 1 });
    expect(check.hasCode).toBe(true);
    expect(check.build?.name).toBe("v1.0.0");
    const owner = await client.readContract({ address: pin.registry, abi, functionName: "owner" });
    expect(owner).toBe(MAINNET_MUSEUM_REGISTRY_SAFE);
    expect(pin.safe).toBe(MAINNET_MUSEUM_REGISTRY_SAFE);
  }, 60_000);

  it("names a 1-of-1 Safe v1.5.0, as the docs say", async () => {
    const version = await client.readContract({ address: pin.safe, abi: safeAbi, functionName: "VERSION" });
    expect(version).toBe("1.5.0");
    const threshold = await client.readContract({
      address: pin.safe,
      abi: safeAbi,
      functionName: "getThreshold",
    });
    const owners = await client.readContract({ address: pin.safe, abi: safeAbi, functionName: "getOwners" });
    expect([threshold, owners.length]).toEqual([1n, 1]);
  }, 60_000);
});
