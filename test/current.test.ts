// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from "vitest";
import {
  bytesToHex,
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  decodeFunctionResult,
  encodeAbiParameters,
  keccak256,
  type Abi,
  type Hex,
  type PublicClient,
} from "viem";
import { provenanceRegistryAbi } from "../src/abi/provenanceRegistry.js";
import { knownBuilds } from "../src/config/builds.js";
import { readCurrentVersion } from "../src/current.js";
import { decodeLabel, labelHint, readVersionLabel } from "../src/labels.js";
import { currentModel, modelClient, type SubjectState } from "./current-model.js";

// Code "0x02" counts as test build 2, which has no findCurrent, and "0x04" as v1.0.0-beta.1.
vi.mock("../src/config/builds.js", async (original) => {
  const m = await original<typeof import("../src/config/builds.js")>();
  const byHash = new Map([
    [keccak256("0x02"), m.knownBuilds.find((b) => b.name === "test build 2")],
    [keccak256("0x04"), m.knownBuilds.find((b) => b.name === "v1.0.0-beta.1")],
  ]);
  return { ...m, buildForCodeHash: (h: Hex | undefined) => (h ? byHash.get(h) : undefined) };
});

const S = `0x${"5a".repeat(32)}` as Hex;
const state = (pattern: string, subjectDeleted = false): SubjectState => ({
  deleted: [...pattern].map((c) => c === "x"),
  subjectDeleted,
});

describe("readCurrentVersion", () => {
  it("knows which builds have findCurrent", () => {
    expect(knownBuilds.map((b) => [b.name, b.findCurrent])).toEqual([
      ["test build 1", false],
      ["test build 2", false],
      ["test build 3", false],
      ["v1.0.0-beta.1", true],
      ["v1.0.0-beta.2", true],
      ["v1.0.0-beta.3", true],
    ]);
  });

  it("pages findCurrent down through deleted versions, every call at one block", async () => {
    // Version 1 is live; versions 2 to 5 are deleted.
    const { client, calls } = modelClient(state(".xxxx"), "0x04");
    const r = await readCurrentVersion(client, S, S, { window: 2 });
    expect(r).toMatchObject({ method: "findCurrent", status: "found", block: 42n, calls: 4 });
    expect(r.status === "found" && r.version.version).toBe(1);
    expect(calls.map((c) => [c.functionName, ...c.args.slice(1)])).toEqual([
      ["findCurrent", 0, 2],
      ["findCurrent", 3, 2],
      ["findCurrent", 1, 2],
      ["getVersion", 1],
    ]);
    expect(calls.every((c) => c.blockNumber === 42n)).toBe(true);
  });

  it("reads the given block, not the latest", async () => {
    const { client, calls } = modelClient(state(".."), "0x04");
    await readCurrentVersion(client, S, S, { blockNumber: 7n });
    expect(calls.every((c) => c.blockNumber === 7n)).toBe(true);
  });

  it("stops after maxCalls with the version to resume at, and resumes from it", async () => {
    const s = state(".xxxxxx");
    const first = await readCurrentVersion(modelClient(s, "0x04").client, S, S, { window: 2, maxCalls: 2 });
    expect(first).toMatchObject({ status: "incomplete", resumeAt: 3, calls: 2 });
    const resumeAt = first.status === "incomplete" ? first.resumeAt : 0;
    const rest = await readCurrentVersion(modelClient(s, "0x04").client, S, S, {
      window: 2,
      fromVersion: resumeAt,
    });
    expect(rest.status === "found" && rest.version.version).toBe(1);
  });

  it("gives the registry's reason when there is no current version", async () => {
    for (const [s, reason] of [
      [state(""), "UnknownSubject"],
      [state("x.", true), "SubjectIsDeleted"],
      [state("xxx"), "NoCurrentVersion"],
    ] as const) {
      for (const code of ["0x04", "0x02", "0x6001"] as const) {
        const r = await readCurrentVersion(modelClient(s, code).client, S, S);
        expect(r).toMatchObject({ status: "none", reason, calls: 1 });
      }
    }
  });

  it("reads (0, 0) as no current version at or below the start", async () => {
    // Started at version 2 of three where only version 3 is live: versions 2 and 1 are deleted.
    const r = await readCurrentVersion(modelClient(state("xx."), "0x04").client, S, S, { fromVersion: 2 });
    expect(r).toMatchObject({ status: "none", reason: "NoCurrentVersion", calls: 1 });
  });

  it("calls current, once, on a build without findCurrent", async () => {
    const { client, calls } = modelClient(state(".xx"), "0x02");
    const r = await readCurrentVersion(client, S, S, { window: 1 });
    expect(r).toMatchObject({ method: "current", status: "found", calls: 1 });
    expect(r.status === "found" && r.version.version).toBe(1);
    expect(calls.map((c) => c.functionName)).toEqual(["current"]);
  });

  it("uses findCurrent on code that matches no known build", async () => {
    const { client, calls } = modelClient(state("."), "0x6001");
    expect((await readCurrentVersion(client, S, S)).method).toBe("findCurrent");
    expect(calls[0]!.functionName).toBe("findCurrent");
  });

  it("agrees with current on every pattern of up to 7 versions, for windows 1 to 8", async () => {
    for (let n = 1; n <= 7; n++) {
      for (let mask = 0; mask < 2 ** n; mask++) {
        const s: SubjectState = { deleted: Array.from({ length: n }, (_, k) => ((mask >> k) & 1) === 1) };
        const want = currentModel(s);
        for (let window = 1; window <= 8; window++) {
          const r = await readCurrentVersion(modelClient(s, "0x04").client, S, S, { window, maxCalls: 8 });
          if (typeof want === "number") expect(r.status === "found" && r.version.version).toBe(want);
          else expect(r).toMatchObject({ status: "none", reason: want.revert });
        }
      }
    }
  });

  it("says so when unknown code reverts findCurrent without a named error", async () => {
    const client = {
      getBlock: async () => ({ number: 1n }),
      getCode: async () => "0x6001",
      readContract: async () =>
        Promise.reject(
          new ContractFunctionExecutionError(
            new ContractFunctionRevertedError({ abi: provenanceRegistryAbi, functionName: "findCurrent" }),
            { abi: provenanceRegistryAbi, functionName: "findCurrent", args: [S, 0, 1000] },
          ),
        ),
    } as unknown as PublicClient;
    await expect(readCurrentVersion(client, S, S)).rejects.toThrow(/matches no known build/);
    // On a known build the same revert is passed on as it came.
    const known = { ...client, getCode: async () => "0x04" } as unknown as PublicClient;
    await expect(readCurrentVersion(known, S, S)).rejects.toThrow(ContractFunctionExecutionError);
  });

  it("throws a failure that is not a no-current revert", async () => {
    const client = {
      getBlock: async () => ({ number: 1n }),
      getCode: async () => "0x04",
      readContract: async () => Promise.reject(new Error("fetch failed")),
    } as unknown as PublicClient;
    await expect(readCurrentVersion(client, S, S)).rejects.toThrow(/fetch failed/);
  });

  it("refuses a window or maxCalls it cannot send", async () => {
    const { client } = modelClient(state("."), "0x04");
    await expect(readCurrentVersion(client, S, S, { window: 0 })).rejects.toThrow(/window 0/);
    await expect(readCurrentVersion(client, S, S, { window: 2 ** 32 })).rejects.toThrow(/window/);
    await expect(readCurrentVersion(client, S, S, { maxCalls: 0 })).rejects.toThrow(/maxCalls 0/);
  });
});

describe("labels", () => {
  it("keeps the bytes and says whether they are UTF-8", () => {
    expect(decodeLabel(bytesToHex(new TextEncoder().encode("Fork release")))).toEqual({
      bytes: "0x466f726b2072656c65617365",
      text: "Fork release",
      validUtf8: true,
    });
    const bad = decodeLabel("0x41ff42");
    expect(bad).toEqual({ bytes: "0x41ff42", text: "A�B", validUtf8: false });
    // A label that holds U+FFFD itself is valid UTF-8; only the bytes tell it from a bad sequence.
    expect(decodeLabel("0x41efbfbd42")).toMatchObject({ text: "A�B", validUtf8: true });
    expect(decodeLabel("0xefbbbf41").text).toBe("﻿A");
  });

  it("reads a version's label as bytes", async () => {
    const versionAbi = [
      {
        type: "tuple",
        components: [
          { name: "version", type: "uint32" },
          { name: "sequence", type: "uint32" },
          { name: "releaseId", type: "uint32" },
          { name: "schemaId", type: "bytes32" },
          {
            name: "contentHash",
            type: "tuple",
            components: [
              { name: "algorithm", type: "uint16" },
              { name: "digest", type: "bytes32" },
              { name: "canonicalizationId", type: "bytes32" },
            ],
          },
          { name: "effectiveAt", type: "uint64" },
          { name: "publishedAt", type: "uint40" },
          { name: "publisher", type: "address" },
          { name: "deleted", type: "bool" },
          { name: "deletionId", type: "uint32" },
          { name: "cid", type: "bytes" },
          { name: "arweaveId", type: "bytes32" },
          { name: "label", type: "bytes" },
        ],
      },
    ] as const;
    const Z = `0x${"00".repeat(32)}` as Hex;
    const returned = encodeAbiParameters(versionAbi, [
      {
        version: 1,
        sequence: 1,
        releaseId: 1,
        schemaId: Z,
        contentHash: { algorithm: 1, digest: Z, canonicalizationId: Z },
        effectiveAt: 1n,
        publishedAt: 1,
        publisher: "0x0000000000000000000000000000000000000001",
        deleted: false,
        deletionId: 0,
        cid: "0x",
        arweaveId: Z,
        label: "0x41ff42",
      },
    ]);
    const client = {
      getBlock: async () => ({ number: 1n }),
      readContract: async (p: { abi: { outputs: { components: { name: string; type: string }[] }[] }[] }) => {
        // The label is read as bytes, so the ABI decoder never turns it into text.
        expect(p.abi[0]!.outputs[0]!.components.at(-1)).toMatchObject({ name: "label", type: "bytes" });
        const decoded = { abi: p.abi as unknown as Abi, functionName: "getVersion", data: returned };
        return decodeFunctionResult(decoded as never);
      },
    } as unknown as PublicClient;
    expect(await readVersionLabel(client, S, S, 1)).toEqual({
      bytes: "0x41ff42",
      text: "A�B",
      validUtf8: false,
    });
  });
});

describe("labelHint", () => {
  it("gives a valid UTF-8 label in the registry's label language, and nothing else", () => {
    expect(labelHint(decodeLabel(new TextEncoder().encode("CENTURY #31")), "en")).toEqual({
      text: "CENTURY #31",
      lang: "en",
    });
    expect(labelHint(decodeLabel("0x41ff42"), "en")).toBeUndefined();
    expect(labelHint(decodeLabel("0x"), "en")).toBeUndefined();
  });
});
