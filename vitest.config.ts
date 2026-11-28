// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    // Each fork test file starts its own Anvil, or snapshots and reverts a shared one; one file at a
    // time keeps one file's revert from undoing another's transactions.
    fileParallelism: process.env["FORK"] !== "1",
  },
});
