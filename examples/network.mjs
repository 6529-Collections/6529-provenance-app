// SPDX-License-Identifier: Apache-2.0
// The network settings the examples share, read from the environment.
//
// CHAIN_ID picks the network. Without it, the examples use the network of the registry REGISTRY
// names, when the package pins or lists that registry, and otherwise Ethereum mainnet (1).
// REGISTRY defaults to the package's first registry pin on that network: on mainnet the 6529
// Network Museum's registry, and on Sepolia (CHAIN_ID=11155111) the Sepolia Museum registry.
// RPC_URL defaults to PublicNode's public endpoint for a network the package carries (publicRpc);
// on Sepolia, SEPOLIA_RPC_URL is read first. For a registry on any other EVM chain, set CHAIN_ID,
// RPC_URL and REGISTRY.
import { legacyRegistries, publicRpc, registryPins } from "../dist/index.js";

// The block that deployed each registry the examples read by default: the first block worth
// searching for the registry's events.
const deployBlocks = new Map([
  ["0x03412407fb9b9c38ffba1046712a6d8cd9d52707", 26609074n],
  ["0xd21b24ae64d82685b0752db11fe6af473999a55c", 12271232n],
]);

const stop = (message) => {
  console.error(message);
  process.exit(2);
};

/**
 * The chain ID, RPC URL and registry the examples read, and `deployBlock`, the block that deployed
 * the registry when it is the network's default one (otherwise undefined).
 */
export function networkSettings(env = process.env) {
  const named = env.REGISTRY?.toLowerCase();
  const listed = named && [...registryPins, ...legacyRegistries].find((p) => p.registry.toLowerCase() === named);
  const chainId = Number(env.CHAIN_ID ?? listed?.chainId ?? 1);
  if (!(Number.isSafeInteger(chainId) && chainId >= 1))
    stop(`CHAIN_ID=${env.CHAIN_ID}: a chain ID is a whole number from 1`);
  const rpc = env.RPC_URL ?? (chainId === 11155111 ? env.SEPOLIA_RPC_URL : undefined) ?? publicRpc[chainId];
  if (!rpc) stop(`The package has no public endpoint for chain ${chainId}; set RPC_URL`);
  const pinned = registryPins.find((p) => p.chainId === chainId)?.registry;
  const registry = env.REGISTRY ?? pinned;
  if (!registry) stop(`The package pins no registry on chain ${chainId}; set REGISTRY`);
  const deployBlock = env.REGISTRY ? undefined : deployBlocks.get(registry.toLowerCase());
  return { chainId, rpc, registry, deployBlock };
}
