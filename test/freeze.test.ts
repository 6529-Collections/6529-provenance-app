// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { freezeDeep } from "../src/freeze.js";

describe("freezeDeep", () => {
  it("freezes what an object holds when the object itself is already frozen", () => {
    const inner = { label: "a" };
    const records = Object.freeze([inner]);
    const plan = freezeDeep({ records });
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan.records[0])).toBe(true);
    expect(() => {
      (inner as { label: string }).label = "b";
    }).toThrow(TypeError);
  });

  it("ends on a cycle and leaves a typed array as it is", () => {
    const a: { self?: unknown; bytes: Uint8Array } = { bytes: new Uint8Array([1]) };
    a.self = a;
    expect(freezeDeep(a)).toBe(a);
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a.bytes)).toBe(false);
  });
});
