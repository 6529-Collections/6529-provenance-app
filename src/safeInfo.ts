// SPDX-License-Identifier: Apache-2.0
import {
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  type Address,
  type PublicClient,
} from "viem";
import { safeAbi } from "./safe.js";

export interface SafeInfo {
  address: Address;
  version?: string | undefined;
  owners: Address[];
  threshold: number;
  nonce: bigint;
}

/**
 * Reads a Safe's owners, threshold and nonce, all at one block: `blockNumber`, or the latest block,
 * read with no cache. Returns undefined when the address is not a Safe: it holds no code, or the
 * Safe's read functions revert. A transport error (a dropped request, a rate limit) throws, so the
 * caller retries instead of treating a Safe as an ordinary account.
 */
export async function readSafe(
  client: PublicClient,
  address: Address,
  blockNumber?: bigint,
): Promise<SafeInfo | undefined> {
  // Separate "latest" reads can land on different blocks, giving owners and a nonce that never
  // held together.
  const block = blockNumber ?? (await client.getBlockNumber({ cacheTime: 0 }));
  const code = await client.getCode({ address, blockNumber: block });
  if (!code || code === "0x") return undefined;
  try {
    const [owners, threshold, nonce] = await Promise.all([
      client.readContract({ address, abi: safeAbi, functionName: "getOwners", blockNumber: block }),
      client.readContract({ address, abi: safeAbi, functionName: "getThreshold", blockNumber: block }),
      client.readContract({ address, abi: safeAbi, functionName: "nonce", blockNumber: block }),
    ]);
    let version: string | undefined;
    try {
      version = await client.readContract({
        address,
        abi: safeAbi,
        functionName: "VERSION",
        blockNumber: block,
      });
    } catch {
      version = undefined;
    }
    return { address, version, owners: [...owners], threshold: Number(threshold), nonce };
  } catch (e) {
    // A revert or an empty return means the contract is not a Safe; anything else is retried.
    if (
      e instanceof ContractFunctionExecutionError &&
      (e.cause instanceof ContractFunctionRevertedError || e.cause instanceof ContractFunctionZeroDataError)
    )
      return undefined;
    throw e;
  }
}
