// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  decodeFunctionResult,
  encodeAbiParameters,
  encodeErrorResult,
  encodeEventTopics,
  parseEventLogs,
  toEventSelector,
  toFunctionSelector,
  type Hex,
} from "viem";
import {
  legacyErrorsAbi,
  legacyReleaseEventsAbi,
  legacyGetReleaseAbi,
  legacyIndexEventsAbi,
} from "../src/abi/legacy.js";
import { provenanceRegistryAbi as abi } from "../src/abi/provenanceRegistry.js";
import {
  buildForCodeHash,
  DEFAULT_MAX_LABEL_BYTES,
  knownBuilds,
  maxLabelBytesFor,
} from "../src/config/builds.js";
import { releaseHasSealedBy } from "../src/registry.js";
import { decodeRevert } from "../src/simulate.js";

describe("known builds", () => {
  it("lists the three test builds and the releases, and only test builds 1 and 2 lack sealedBy", () => {
    expect(knownBuilds.map((b) => [b.name, b.sealedBy])).toEqual([
      ["test build 1", false],
      ["test build 2", false],
      ["test build 3", true],
      ["v1.0.0-beta.1", true],
      ["v1.0.0-beta.2", true],
      ["v1.0.0", true],
    ]);
    // The pinned snapshot is v1.0.0's, the same bytes as v1.0.0-beta.3's.
    expect(buildForCodeHash("0x8db79d74b0818f766048928187d7d186a7688f0e1c3494bc6db122830207b958")?.name).toBe(
      "v1.0.0",
    );
    const testBuild2 = buildForCodeHash("0xcda6420e706dcdcea09342b20168921b35f50ca3d87413665b700370f9fc50a9");
    const testBuild3 = buildForCodeHash("0x289d0f912d04c9f31bc285e1a8683dd03a4de46e4ab649d906309722aa78e957");
    expect(releaseHasSealedBy(testBuild2)).toBe(false);
    expect(releaseHasSealedBy(testBuild3)).toBe(true);
    // Unknown code is read with the pinned ABI.
    expect(releaseHasSealedBy(undefined)).toBe(true);
  });

  it("keeps the getRelease selector, so only the decoding differs", () => {
    const pinned = abi.find((x) => x.type === "function" && x.name === "getRelease")!;
    expect(toFunctionSelector(legacyGetReleaseAbi[0] as never)).toBe(toFunctionSelector(pinned as never));
  });

  it("decodes a test build 2 release with the legacy fragment", () => {
    const release = {
      releaseId: 1,
      isSealed: true,
      openedAt: 1795427556,
      sealedAt: 1795427904,
      firstSequence: 1,
      recordCount: 589,
      openedBy: "0x87BD1Be4FbDEf9251C318b4870542217AA2AdB68",
      manifestCid: "0x01551220ecedb7e186abe32a39b198db891448a4db765773d95cb7b5ed3162a20edb2e36",
      manifestHash: {
        algorithm: 1,
        digest: "0x242a30c5c54b77b0f75eac5ee80215e2419d2c6a8b2388a8938178879273ef25",
        canonicalizationId: "0x886c7c89c308c459ca8a626e0ef36a5ea9f4c7a7b56aaf86c71a2ddf3b4f9044",
      },
      rootCid: "0x",
      arweaveId: `0x${"00".repeat(32)}`,
      sourceCommit: "0x92966f2836ebf2af06edfe0fe2cff25041307c92",
      label: "release 1",
    } as const;
    const data = encodeAbiParameters(legacyGetReleaseAbi[0].outputs, [release]) as Hex;
    const decoded = decodeFunctionResult({ abi: legacyGetReleaseAbi, functionName: "getRelease", data });
    expect(decoded.recordCount).toBe(589);
    expect(decoded.label).toBe("release 1");
    // The pinned ABI cannot read the same bytes as the same release.
    expect(() => decodeFunctionResult({ abi, functionName: "getRelease", data })).toThrow();
  });

  it("holds the events of test builds 1 and 2 under their own topics", () => {
    expect(legacyReleaseEventsAbi.map((e) => e.signature)).toEqual([
      "ReleaseSealed(uint32,uint32,uint40)",
      "SuccessorDeclared(address)",
    ]);
  });

  it("parses the owner and publisher logs of test builds 1 to 3, whose topics differ from beta.1's", () => {
    expect(legacyIndexEventsAbi.map((e) => e.signature)).toEqual([
      "OwnerChanged(address,address,uint32,uint40)",
      "PublisherSet(address,bool,uint32,uint40)",
    ]);
    const pinned = abi.find((x) => x.type === "event" && x.name === "PublisherSet")!;
    expect(toEventSelector(pinned as never)).not.toBe(toEventSelector(legacyIndexEventsAbi[1] as never));
    const publisher = "0x87BD1Be4FbDEf9251C318b4870542217AA2AdB68";
    const topics = encodeEventTopics({
      abi: legacyIndexEventsAbi,
      eventName: "PublisherSet",
      args: { publisher },
    });
    const data = encodeAbiParameters(legacyIndexEventsAbi[1].inputs.slice(1), [true, 4, 1795427556]) as Hex;
    const log = {
      address: publisher,
      topics,
      data,
      blockHash: null,
      blockNumber: null,
      logIndex: null,
      transactionHash: null,
      transactionIndex: null,
      removed: false,
    } as never;
    const parsed = parseEventLogs({ abi: [...abi, ...legacyIndexEventsAbi], logs: [log], strict: false });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.eventName).toBe("PublisherSet");
    expect((parsed[0]!.args as { changeIndex: number }).changeIndex).toBe(4);
  });
});

describe("label limits", () => {
  it("gives each known build its own limit: 128 bytes up to beta.1, 256 from beta.2", () => {
    expect(knownBuilds.map((b) => [b.name, b.maxLabelBytes])).toEqual([
      ["test build 1", 128],
      ["test build 2", 128],
      ["test build 3", 128],
      ["v1.0.0-beta.1", 128],
      ["v1.0.0-beta.2", 256],
      ["v1.0.0", 256],
    ]);
    // Code that matches no known build gets the smallest limit, which fits every build.
    expect(DEFAULT_MAX_LABEL_BYTES).toBe(128);
    expect(maxLabelBytesFor(undefined)).toBe(DEFAULT_MAX_LABEL_BYTES);
    expect(maxLabelBytesFor(knownBuilds.at(-1))).toBe(256);
  });
});

describe("revert decoding across builds", () => {
  it("names InvalidEffectiveAt as beta.1 and as beta.2 and later revert with it", () => {
    const beta1 = encodeErrorResult({ abi: legacyErrorsAbi, errorName: "InvalidEffectiveAt" });
    const beta3 = encodeErrorResult({ abi, errorName: "InvalidEffectiveAt", args: [1n << 40n] });
    expect(beta1.slice(0, 10)).toBe("0xb9fb57e8");
    expect(beta3.slice(0, 10)).toBe("0x8fa3c40b");
    expect(decodeRevert(beta1)).toBe("InvalidEffectiveAt()");
    expect(decodeRevert(beta3)).toBe("InvalidEffectiveAt(1099511627776)");
  });

  it("names a Safe's GS code and keeps any other revert reason as it is", () => {
    const reason = (message: string) =>
      encodeErrorResult({
        abi: [{ type: "error", name: "Error", inputs: [{ type: "string", name: "message" }] }],
        errorName: "Error",
        args: [message],
      });
    expect(decodeRevert(reason("GS013"))).toBe("GS013: a call in the Safe transaction reverted");
    expect(decodeRevert(reason("GS010"))).toBe("GS010: not enough gas to execute the Safe transaction");
    expect(decodeRevert(reason("constructor"))).toBe("constructor");
  });

  it("keeps no legacy error whose selector the pinned ABI also has", () => {
    const pinned = new Set(abi.filter((x) => x.type === "error").map((x) => toFunctionSelector(x as never)));
    for (const e of legacyErrorsAbi) expect(pinned.has(toFunctionSelector(e as never))).toBe(false);
  });
});
