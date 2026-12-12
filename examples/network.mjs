// SPDX-License-Identifier: Apache-2.0
// The network settings the examples share, read from the environment.
//
// CHAIN_ID picks the network. Without it, the examples use the network of the registry REGISTRY
// names, when the package pins or lists that registry, and otherwise Ethereum mainnet (1).
// REGISTRY defaults to the package's first registry pin on that network: on mainnet the 6529
// Network Museum's registry, and on Sepolia (CHAIN_ID=11155111) the Sepolia Museum registry.
// RPC_URL defaults to PublicNode's public endpoint for a network the package carries (publicRpc);
// on Sepolia, SEPOLIA_RPC_URL comes between the two. SEPOLIA_RPC_URL set on another network is
// not used, and the examples say so on stderr. For a registry on any other EVM chain, set
// CHAIN_ID, RPC_URL and REGISTRY. A setting set to the empty string counts as not set.
//
// This file imports nothing, so the tests can load it without a build: the examples pass in the
// package's registryPins, legacyRegistries and publicRpc.

const SEPOLIA = 11155111;

// The block that deployed each registry the examples read by default: the first block worth
// searching for the registry's events.
export const deployBlocks = new Map([
  ["0x03412407fb9b9c38ffba1046712a6d8cd9d52707", 26609074n],
  ["0xd21b24ae64d82685b0752db11fe6af473999a55c", 12271232n],
]);

/**
 * The chain ID, RPC URL, the URL's host and the registry the examples read; `deployBlock`, the
 * block that deployed the registry when it is the network's default one (otherwise undefined); and
 * `warnings` for stderr. Throws an Error that names the setting to fix.
 */
export function networkSettings(env, { registryPins, legacyRegistries, publicRpc }) {
  const get = (name) => (env[name] === "" ? undefined : env[name]);
  const named = get("REGISTRY")?.toLowerCase();
  const listed =
    named && [...registryPins, ...legacyRegistries].find((p) => p.registry.toLowerCase() === named);
  const chainId = Number(get("CHAIN_ID") ?? listed?.chainId ?? 1);
  if (!(Number.isSafeInteger(chainId) && chainId >= 1))
    throw new Error(`CHAIN_ID=${env.CHAIN_ID}: a chain ID is a whole number from 1`);
  const warnings = [];
  const sepoliaRpc = get("SEPOLIA_RPC_URL");
  if (sepoliaRpc && chainId !== SEPOLIA)
    warnings.push(
      `SEPOLIA_RPC_URL is set but not used: this run reads chain ${chainId}. ` +
        `Set CHAIN_ID=${SEPOLIA} to read Sepolia through it.`,
    );
  const rpc = get("RPC_URL") ?? (chainId === SEPOLIA ? sepoliaRpc : undefined) ?? publicRpc[chainId];
  if (!rpc) throw new Error(`The package has no public endpoint for chain ${chainId}; set RPC_URL`);
  let host;
  try {
    host = new URL(rpc).host;
  } catch {
    throw new Error("The RPC endpoint is not a URL: check RPC_URL, or SEPOLIA_RPC_URL on Sepolia");
  }
  const registry = get("REGISTRY") ?? registryPins.find((p) => p.chainId === chainId)?.registry;
  if (!registry) throw new Error(`The package pins no registry on chain ${chainId}; set REGISTRY`);
  const deployBlock = get("REGISTRY") ? undefined : deployBlocks.get(registry.toLowerCase());
  return { chainId, rpc, host, registry, deployBlock, warnings };
}

/**
 * networkSettings for an example: prints each warning to stderr, and on an error prints it and
 * exits with status 2.
 */
export function networkSettingsOrExit(env, tables) {
  try {
    const settings = networkSettings(env, tables);
    for (const w of settings.warnings) console.error(w);
    return settings;
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
}
