// SPDX-License-Identifier: Apache-2.0
// The examples' network rules (examples/network.mjs), with the package's tables from src/, so the
// test needs no build.
import { describe, expect, it } from "vitest";
import { deployBlocks, networkSettings } from "../examples/network.mjs";
import { publicRpc } from "../src/config/chains.js";
import { legacyRegistries, registryPins } from "../src/config/registries.js";

const tables = { registryPins, legacyRegistries, publicRpc };
const MAINNET_MUSEUM = "0x03412407fB9B9c38fFBA1046712a6d8cd9D52707";
const SEPOLIA_MUSEUM = "0xD21b24aE64D82685B0752db11Fe6af473999A55C";
const OWN_NODE = "https://node.example.org/sepolia";

describe("the examples' network settings", () => {
  it("read the Museum's mainnet registry through PublicNode with no settings", () => {
    expect(networkSettings({}, tables)).toEqual({
      chainId: 1,
      rpc: "https://ethereum-rpc.publicnode.com",
      host: "ethereum-rpc.publicnode.com",
      registry: MAINNET_MUSEUM,
      deployBlock: 26609074n,
      warnings: [],
    });
  });

  it("read the Sepolia Museum registry with CHAIN_ID=11155111, through SEPOLIA_RPC_URL when it is set", () => {
    expect(networkSettings({ CHAIN_ID: "11155111" }, tables)).toEqual({
      chainId: 11155111,
      rpc: "https://ethereum-sepolia-rpc.publicnode.com",
      host: "ethereum-sepolia-rpc.publicnode.com",
      registry: SEPOLIA_MUSEUM,
      deployBlock: 12271232n,
      warnings: [],
    });
    const own = networkSettings({ CHAIN_ID: "11155111", SEPOLIA_RPC_URL: OWN_NODE }, tables);
    expect(own).toMatchObject({ rpc: OWN_NODE, host: "node.example.org", warnings: [] });
    // RPC_URL comes before SEPOLIA_RPC_URL.
    const both = networkSettings(
      { CHAIN_ID: "11155111", SEPOLIA_RPC_URL: OWN_NODE, RPC_URL: "http://127.0.0.1:8545" },
      tables,
    );
    expect(both).toMatchObject({ rpc: "http://127.0.0.1:8545", host: "127.0.0.1:8545" });
  });

  it("say so when SEPOLIA_RPC_URL is set on another chain, and do not use it", () => {
    const s = networkSettings({ SEPOLIA_RPC_URL: OWN_NODE }, tables);
    expect(s).toMatchObject({ chainId: 1, rpc: "https://ethereum-rpc.publicnode.com" });
    expect(s.warnings).toEqual([
      "SEPOLIA_RPC_URL is set but not used: this run reads chain 1. Set CHAIN_ID=11155111 to read Sepolia through it.",
    ]);
  });

  it("take a pinned or listed REGISTRY's chain when CHAIN_ID is not set, with no deploy block", () => {
    expect(networkSettings({ REGISTRY: SEPOLIA_MUSEUM.toLowerCase() }, tables)).toMatchObject({
      chainId: 11155111,
      registry: SEPOLIA_MUSEUM.toLowerCase(),
      deployBlock: undefined,
    });
    expect(networkSettings({ REGISTRY: legacyRegistries[0]!.registry }, tables)).toMatchObject({
      chainId: 11155111,
      deployBlock: undefined,
    });
    expect(networkSettings({ REGISTRY: MAINNET_MUSEUM }, tables)).toMatchObject({
      chainId: 1,
      deployBlock: undefined,
    });
    // A registry the package does not know is read on mainnet unless CHAIN_ID says otherwise.
    const other = "0x1111111111111111111111111111111111111111";
    expect(networkSettings({ REGISTRY: other }, tables)).toMatchObject({ chainId: 1, registry: other });
  });

  it("count a setting set to the empty string as not set", () => {
    expect(networkSettings({ CHAIN_ID: "", RPC_URL: "", REGISTRY: "", SEPOLIA_RPC_URL: "" }, tables)).toEqual(
      networkSettings({}, tables),
    );
  });

  it("refuse a bad CHAIN_ID, a chain with no endpoint or pin, and an endpoint that is not a URL", () => {
    for (const CHAIN_ID of ["abc", "0", "-1", "1.5"])
      expect(() => networkSettings({ CHAIN_ID }, tables)).toThrow(
        `CHAIN_ID=${CHAIN_ID}: a chain ID is a whole number from 1`,
      );
    expect(() => networkSettings({ CHAIN_ID: "10" }, tables)).toThrow(
      "The package has no public endpoint for chain 10; set RPC_URL",
    );
    expect(() =>
      networkSettings({ CHAIN_ID: "10", RPC_URL: "https://optimism.example.org" }, tables),
    ).toThrow("The package pins no registry on chain 10; set REGISTRY");
    expect(() => networkSettings({ RPC_URL: "not a url" }, tables)).toThrow(
      "The RPC endpoint is not a URL: check RPC_URL, or SEPOLIA_RPC_URL on Sepolia",
    );
  });

  it("give the deploy block of each registry the examples read by default", () => {
    expect([...deployBlocks]).toEqual([
      [MAINNET_MUSEUM.toLowerCase(), 26609074n],
      [SEPOLIA_MUSEUM.toLowerCase(), 12271232n],
    ]);
    // Each is the default registry of a pinned network.
    for (const chainId of [1, 11155111]) {
      const pin = registryPins.find((p) => p.chainId === chainId)!;
      expect(deployBlocks.has(pin.registry.toLowerCase())).toBe(true);
    }
  });
});
