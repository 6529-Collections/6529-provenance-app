// SPDX-License-Identifier: Apache-2.0
import { getAddress } from "viem";
import { describe, expect, it } from "vitest";
import { publicRpc } from "../src/config/chains.js";
import {
  findPin,
  legacyRegistries,
  MAINNET_MUSEUM_REGISTRY_SAFE,
  registryPins,
  SEPOLIA_TEST_SAFE,
} from "../src/config/registries.js";

const MAINNET_MUSEUM = "0x03412407fB9B9c38fFBA1046712a6d8cd9D52707";
const SEPOLIA_MUSEUM = "0xD21b24aE64D82685B0752db11Fe6af473999A55C";

describe("registry pins", () => {
  it("pins the Museum's mainnet registry first, owned by its Safe", () => {
    expect(registryPins[0]).toEqual({
      chainId: 1,
      registry: MAINNET_MUSEUM,
      safe: MAINNET_MUSEUM_REGISTRY_SAFE,
      name: "Museum registry (Ethereum mainnet)",
    });
    expect(MAINNET_MUSEUM_REGISTRY_SAFE).toBe("0x10edE0205ce1b09271a269cD562722c513CB1e6F");
  });

  it("keeps the Sepolia Museum registry as the first pin on Sepolia, and the beta.1 registry after it", () => {
    const sepolia = registryPins.filter((p) => p.chainId === 11155111);
    expect(sepolia.map((p) => p.registry)).toEqual([
      SEPOLIA_MUSEUM,
      "0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03",
    ]);
    expect(sepolia.every((p) => p.safe === SEPOLIA_TEST_SAFE)).toBe(true);
  });

  it("finds a pin by chain and address, in any case, and only on its own chain", () => {
    expect(findPin(1, MAINNET_MUSEUM.toLowerCase() as `0x${string}`)?.safe).toBe(
      MAINNET_MUSEUM_REGISTRY_SAFE,
    );
    expect(findPin(11155111, MAINNET_MUSEUM)).toBeUndefined();
    expect(findPin(1, SEPOLIA_MUSEUM)).toBeUndefined();
    expect(findPin(11155111, legacyRegistries[0]!.registry)).toBeUndefined();
  });

  it("writes every address in EIP-55 form, and has a public endpoint for each pinned chain", () => {
    for (const p of [...registryPins, ...legacyRegistries]) {
      expect(getAddress(p.registry)).toBe(p.registry);
      expect(getAddress(p.safe)).toBe(p.safe);
    }
    for (const p of registryPins) expect(publicRpc[p.chainId as keyof typeof publicRpc]).toBeDefined();
  });
});
