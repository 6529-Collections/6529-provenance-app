// SPDX-License-Identifier: Apache-2.0
// One-off: builds test/fixtures/sepolia-safe-tx.json from a Safe transaction on Sepolia.
// node scripts/dev/make-safe-vector.mjs TXHASH
import { createPublicClient, http, decodeFunctionData, parseAbi, parseEventLogs, hashTypedData } from "viem";
import { sepolia } from "viem/chains";
import { writeFileSync } from "node:fs";
const client = createPublicClient({
  chain: sepolia,
  transport: http("https://ethereum-sepolia-rpc.publicnode.com", { retryCount: 5 }),
});
const abi = parseAbi([
  "function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures)",
  "event ExecutionSuccess(bytes32 indexed txHash, uint256 payment)",
]);
const hash = process.argv[2];
const tx = await client.getTransaction({ hash });
const receipt = await client.getTransactionReceipt({ hash });
const { args } = decodeFunctionData({ abi, data: tx.input });
const [to, value, data, operation, safeTxGas, baseGas, gasPrice, gasToken, refundReceiver] = args;
const ev = parseEventLogs({ abi, logs: receipt.logs, eventName: "ExecutionSuccess" })[0];
const types = {
  SafeTx: [
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "data", type: "bytes" },
    { name: "operation", type: "uint8" },
    { name: "safeTxGas", type: "uint256" },
    { name: "baseGas", type: "uint256" },
    { name: "gasPrice", type: "uint256" },
    { name: "gasToken", type: "address" },
    { name: "refundReceiver", type: "address" },
    { name: "nonce", type: "uint256" },
  ],
};
let nonce;
for (let n = 0n; n < 100n; n++) {
  const h = hashTypedData({
    domain: { chainId: 11155111, verifyingContract: tx.to },
    types,
    primaryType: "SafeTx",
    message: { to, value, data, operation, safeTxGas, baseGas, gasPrice, gasToken, refundReceiver, nonce: n },
  });
  if (h === ev.args.txHash) {
    nonce = n;
    break;
  }
}
if (nonce === undefined) throw new Error("nonce not found");
writeFileSync(
  "test/fixtures/sepolia-safe-tx.json",
  JSON.stringify(
    {
      source: `Sepolia transaction ${hash}, block ${receipt.blockNumber}`,
      safe: tx.to,
      chainId: 11155111,
      to,
      value: value.toString(),
      data,
      operation,
      safeTxGas: safeTxGas.toString(),
      nonce: nonce.toString(),
      safeTxHash: ev.args.txHash,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  "nonce",
  nonce,
  "operation",
  operation,
  "safeTxGas",
  safeTxGas,
  "data bytes",
  (data.length - 2) / 2,
);
