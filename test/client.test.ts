// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { makeClient } from "../src/client.js";

describe("makeClient", () => {
  it("turns CCIP-Read off, so a revert cannot make the reader fetch a URL", () => {
    const client = makeClient(11155111, "http://127.0.0.1:8545");
    expect(client.ccipRead).toBe(false);
    expect(client.chain?.id).toBe(11155111);
  });
});
