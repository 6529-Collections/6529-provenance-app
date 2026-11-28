// SPDX-License-Identifier: Apache-2.0
import { createPublicClient, http, type PublicClient } from "viem";
import { chainById } from "./config/chains.js";

/** A read client with retries: the public Sepolia endpoint drops some requests under load. */
export function makeClient(chainId: number, rpcUrl: string): PublicClient {
  const chain = chainById(chainId);
  return createPublicClient({
    chain,
    transport: http(rpcUrl, { retryCount: 4, retryDelay: 600, timeout: 60_000 }),
    batch: { multicall: false },
  }) as PublicClient;
}
