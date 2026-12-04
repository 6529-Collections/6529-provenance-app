// SPDX-License-Identifier: Apache-2.0
// A model of the registry's current and findCurrent (contract rules DEL-8 and DEL-9), and a stub
// client that answers readCurrentVersion's calls from it.
import {
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  encodeErrorResult,
  type Hex,
  type PublicClient,
} from "viem";
import { provenanceRegistryAbi as abi } from "../src/abi/provenanceRegistry.js";

/** A subject's versions, 1 first: true where the version is deleted. No versions: an unknown subject. */
export interface SubjectState {
  deleted: boolean[];
  subjectDeleted?: boolean | undefined;
}

export type Revert = {
  revert: "UnknownSubject" | "SubjectIsDeleted" | "NoCurrentVersion" | "UnknownVersion";
};

function precheck(s: SubjectState): Revert | undefined {
  if (s.deleted.length === 0) return { revert: "UnknownSubject" };
  if (s.subjectDeleted) return { revert: "SubjectIsDeleted" };
  if (s.deleted.every(Boolean)) return { revert: "NoCurrentVersion" };
  return undefined;
}

export function findCurrentModel(s: SubjectState, from: number, max: number): [number, number] | Revert {
  const bad = precheck(s);
  if (bad) return bad;
  const count = s.deleted.length;
  if (from > count) return { revert: "UnknownVersion" };
  let v = from === 0 ? count : from;
  for (let read = 0; read < max; read++) {
    if (!s.deleted[v - 1]) return [v, 0];
    if (v === 1) return [0, 0];
    v--;
  }
  return [0, v];
}

export function currentModel(s: SubjectState): number | Revert {
  const bad = precheck(s);
  if (bad) return bad;
  for (let v = s.deleted.length; v >= 1; v--) if (!s.deleted[v - 1]) return v;
  return { revert: "NoCurrentVersion" };
}

export function revertError(functionName: string, r: Revert, subjectId: Hex) {
  const args = r.revert === "UnknownVersion" ? [subjectId, 0] : [subjectId];
  return new ContractFunctionExecutionError(
    new ContractFunctionRevertedError({
      abi,
      functionName,
      data: encodeErrorResult({ abi, errorName: r.revert, args } as never),
    }),
    { abi, functionName, args: functionName === "current" ? [subjectId] : [subjectId, 0, 1] },
  );
}

export interface Call {
  functionName: string;
  args: readonly unknown[];
  blockNumber?: bigint | undefined;
}

/**
 * A client whose registry holds one subject in state `s`. `code` is what getCode returns: its hash
 * picks the build. Every contract call is recorded in `calls`.
 */
export function modelClient(s: SubjectState, code: Hex = "0x6001", block = 42n) {
  const calls: Call[] = [];
  const client = {
    getBlockNumber: async () => block,
    // Reads with no block number take the finalized block.
    getBlock: async ({ blockTag }: { blockTag?: string } = {}) => {
      if (blockTag !== "finalized") throw new Error(`getBlock for ${blockTag}, not the finalized block`);
      return { number: block };
    },
    getCode: async () => code,
    readContract: async ({ functionName, args, blockNumber }: Call) => {
      calls.push({ functionName, args, blockNumber });
      const subjectId = args[0] as Hex;
      if (functionName === "findCurrent") {
        const r = findCurrentModel(s, args[1] as number, args[2] as number);
        if ("revert" in r) throw revertError(functionName, r, subjectId);
        return r;
      }
      if (functionName === "current") {
        const r = currentModel(s);
        if (typeof r !== "number") throw revertError(functionName, r, subjectId);
        return { version: r, deleted: false };
      }
      if (functionName === "getVersion") {
        const v = args[1] as number;
        return { version: v, deleted: s.deleted[v - 1] };
      }
      throw new Error(`unexpected call ${functionName}`);
    },
  } as unknown as PublicClient;
  return { client, calls };
}
