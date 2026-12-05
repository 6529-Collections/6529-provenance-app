// SPDX-License-Identifier: Apache-2.0
// A Safe batch estimated before the registry it calls is deployed: FORK=1 pnpm test:fork
// On an Anvil fork of Sepolia, the test Safe batches the registrations a new registry needs and a
// publisher key, for a registry an Anvil dev account has not deployed yet. eth_estimateGas then
// prices calls to an address with no code. After the deployment, the batch reverts at that estimate
// plus 30%, as a community tester's batch did on Sepolia, and executes at the limit
// safeExecutionGas gives. The Safe's owners are impersonated on the fork only. Nothing reaches
// Sepolia.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bytesToHex,
  concat,
  createWalletClient,
  getContractAddress,
  http,
  keccak256,
  pad,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { provenanceRegistryAbi as abi } from "../../src/abi/provenanceRegistry.js";
import { literalId, type Action } from "../../src/actions.js";
import { rawCidV1 } from "../../src/cid.js";
import { makeClient } from "../../src/client.js";
import { anvil } from "../../src/config/chains.js";
import { SEPOLIA_TEST_SAFE } from "../../src/config/registries.js";
import { buildGovernanceSafeTxs } from "../../src/governance.js";
import { encodeExecTransaction, safeAbi } from "../../src/safe.js";
import { safeExecutionGas, SafeGasError } from "../../src/safeGas.js";
import { PROFILE_CANONICALIZATIONS } from "../../src/verify.js";
import { startFork, type Fork } from "../fork-helpers.js";

const run = process.env["FORK"] === "1" ? describe : describe.skip;
const DEPLOYER: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"; // Anvil dev account 2, unlocked
const KEY: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906"; // Anvil dev account 3
const fixture = JSON.parse(
  readFileSync(join(__dirname, "..", "fixtures", "ProvenanceRegistry.v1.0.0-beta.3.creation.json"), "utf8"),
) as { creationCode: Hex };
const schemaDoc = new TextEncoder().encode("{}");

run("Safe execution gas around a registry's deployment, on a fork", () => {
  let fork: Fork;
  let client: PublicClient;
  const wallet = (account: Address) =>
    createWalletClient({ chain: anvil, transport: http(fork.url), account });

  beforeAll(async () => {
    fork = await startFork();
    client = makeClient(31337, fork.url, { blockTag: "latest" });
  }, 120_000);
  afterAll(async () => {
    await fork?.stop();
  });

  it("reverts at 30% over an estimate made before the deployment, and executes at safeExecutionGas's limit", async () => {
    const { testClient } = fork;
    const safe = SEPOLIA_TEST_SAFE;
    const registry = getContractAddress({
      from: DEPLOYER,
      nonce: BigInt(await client.getTransactionCount({ address: DEPLOYER })),
    });
    expect(await client.getCode({ address: registry })).toBeUndefined();

    const batch: Action[] = [
      {
        kind: "registerCanonicalization",
        literal: "RFC8785_JCS",
        specCid: PROFILE_CANONICALIZATIONS["RFC8785_JCS"]!.specCid,
      },
      { kind: "registerRecordType", literal: "PRV_ENTITY" },
      {
        kind: "registerSchema",
        literal: "PRV_ENTITY_V1.2",
        documentHash: {
          algorithm: 1,
          digest: keccak256(schemaDoc),
          canonicalizationId: literalId("RFC8785_JCS"),
        },
        cid: bytesToHex(rawCidV1(schemaDoc)),
        document: "0x",
      },
      { kind: "setPublisher", publisher: KEY, authorized: true },
    ];
    const safeNonce = (await client.readContract({
      address: safe,
      abi: safeAbi,
      functionName: "nonce",
    })) as bigint;
    const [g] = buildGovernanceSafeTxs(
      { chainId: 31337, registry, safe, name: "a registry not deployed yet" },
      batch,
      safeNonce,
    );

    // The signers approve the SafeTx's hash, as executeOnFork does.
    const owners = (await client.readContract({
      address: safe,
      abi: safeAbi,
      functionName: "getOwners",
    })) as Address[];
    const threshold = Number(
      await client.readContract({ address: safe, abi: safeAbi, functionName: "getThreshold" }),
    );
    const signers = owners.slice(0, threshold);
    const approveAbi = parseAbi(["function approveHash(bytes32 hashToApprove)"]);
    try {
      for (const owner of signers) {
        await testClient.impersonateAccount({ address: owner });
        await testClient.setBalance({ address: owner, value: 10n ** 19n });
        const h = await wallet(owner).writeContract({
          address: safe,
          abi: approveAbi,
          functionName: "approveHash",
          args: [g!.hash],
          chain: anvil,
        });
        expect((await client.waitForTransactionReceipt({ hash: h })).status).toBe("success");
      }
      const sorted = [...signers].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
      const data = encodeExecTransaction(
        g!.tx,
        concat(sorted.map((o) => concat([pad(o, { size: 32 }), pad("0x00", { size: 32 }), "0x01"]))),
      );
      const sender = signers[0]!;

      // Before the deployment, every call goes to an address with no code, and costs almost nothing.
      const early = await client.estimateGas({ account: sender, to: safe, data });
      const early30 = (early * 130n) / 100n;
      const refused = await safeExecutionGas(client, safe, g!.tx).catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(SafeGasError);
      expect((refused as SafeGasError).problem).toBe("no-code");

      const deploy = await wallet(DEPLOYER).deployContract({
        abi,
        bytecode: fixture.creationCode,
        args: [safe],
        chain: anvil,
      });
      const deployed = await client.waitForTransactionReceipt({ hash: deploy });
      expect(deployed.contractAddress?.toLowerCase()).toBe(registry.toLowerCase());

      // The estimate from before the deployment, plus 30%, is too little now.
      const low = await wallet(sender).sendTransaction({ to: safe, data, gas: early30, chain: anvil });
      expect((await client.waitForTransactionReceipt({ hash: low })).status).toBe("reverted");

      const r = await safeExecutionGas(client, safe, g!.tx, { minBlock: deployed.blockNumber });
      expect(r.threshold).toBe(BigInt(threshold));
      expect(r.gasLimit).toBeGreaterThan(early30);
      const ok = await wallet(sender).sendTransaction({ to: safe, data, gas: r.gasLimit, chain: anvil });
      const receipt = await client.waitForTransactionReceipt({ hash: ok });
      expect(receipt.status).toBe("success");
      expect(receipt.gasUsed).toBeLessThanOrEqual(r.gasLimit);
      expect(
        await client.readContract({ address: registry, abi, functionName: "isPublisher", args: [KEY] }),
      ).toBe(true);
      // Printed so a run records the figures; Anvil runs Foundry's Osaka rules, not Glamsterdam.
      console.log(
        `estimate before the deployment ${early}, plus 30% ${early30}: reverted; ` +
          `safeExecutionGas ${r.gasLimit} (estimate ${r.estimate}): used ${receipt.gasUsed}`,
      );
    } finally {
      for (const owner of signers) await testClient.stopImpersonatingAccount({ address: owner });
    }
  }, 180_000);
});
