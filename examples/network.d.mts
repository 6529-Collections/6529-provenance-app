// SPDX-License-Identifier: Apache-2.0
// Types for network.mjs, so the tests can import it.
import type { RegistryPin } from "../src/config/registries.js";

export interface NetworkTables {
  registryPins: readonly RegistryPin[];
  legacyRegistries: readonly RegistryPin[];
  publicRpc: Readonly<Record<number, string>>;
}

export interface NetworkSettings {
  chainId: number;
  rpc: string;
  /** The RPC URL's host, which the examples print. */
  host: string;
  registry: string;
  /** The block that deployed the registry, when it is the network's default one. */
  deployBlock: bigint | undefined;
  /** Notes for stderr, such as a SEPOLIA_RPC_URL that this run does not use. */
  warnings: string[];
}

export const deployBlocks: ReadonlyMap<string, bigint>;

export function networkSettings(env: Record<string, string | undefined>, tables: NetworkTables): NetworkSettings;

export function networkSettingsOrExit(
  env: Record<string, string | undefined>,
  tables: NetworkTables,
): NetworkSettings;
