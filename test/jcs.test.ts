// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { canonicalizeValue, jcsBytes, parseStrictJson, resolvePointer } from "../src/jcs.js";
import rfc from "./fixtures/rfc8785.json" with { type: "json" };

const enc = new TextEncoder();
const dec = new TextDecoder();
const jcs = (s: string) => dec.decode(jcsBytes(enc.encode(s)));

describe("RFC 8785", () => {
  // RFC 8785 section 3.2.4 (the sample) and 3.2.3 (member order by UTF-16 code units, so a
  // surrogate pair sorts before U+FB33). The inputs are in a fixture file because they are
  // mostly escape sequences.
  it.each(Object.entries(rfc))("canonicalizes the %s example", (_name, c) => {
    expect(jcs(c.input)).toBe(c.output);
  });

  // Appendix B: IEEE 754 values and their ECMAScript serialization.
  it.each([
    [0, "0"],
    [-0, "0"],
    [5e-324, "5e-324"],
    [1.7976931348623157e308, "1.7976931348623157e+308"],
    [9007199254740992, "9007199254740992"],
    [295147905179352830000, "295147905179352830000"],
    [1e21, "1e+21"],
    [1e-7, "1e-7"],
    [0.000001, "0.000001"],
    [333333333.3333332, "333333333.3333332"],
  ])("serializes %s as %s", (n, s) => {
    expect(canonicalizeValue(n)).toBe(s);
  });

  it("rounds a literal a double cannot hold", () => {
    expect(jcs("9007199254740993")).toBe("9007199254740992");
  });

  it("removes whitespace and keeps array order", () => {
    expect(jcs(' [ 3 , {"b":1, "a":[2,1]} ] ')).toBe('[3,{"a":[2,1],"b":1}]');
  });
});

describe("strict parsing", () => {
  it.each([
    ['{"a":1,"a":2}', /duplicate member name "a"/],
    [String.raw`"\ud800"`, /lone surrogate/],
    [String.raw`"\udc00x"`, /lone surrogate/],
    ["[1,]", /bad number|expected/],
    ["01", /unexpected text/],
    ['{"a":1} x', /unexpected text/],
    ["NaN", /bad number/],
    ["1e999", /out of range/],
    ['"a\nb"', /control character/],
  ])("rejects %s", (text, message) => {
    expect(() => parseStrictJson(text)).toThrow(message);
  });

  it("rejects a byte order mark and invalid UTF-8", () => {
    expect(() => jcsBytes(Uint8Array.from([0xef, 0xbb, 0xbf, 0x31]))).toThrow(/byte order mark/);
    expect(() => jcsBytes(Uint8Array.from([0x22, 0xff, 0x22]))).toThrow(/not valid UTF-8/);
  });

  it("keeps __proto__ as an ordinary member", () => {
    const v = parseStrictJson('{"__proto__":{"x":1}}') as Record<string, unknown>;
    expect(Object.keys(v)).toEqual(["__proto__"]);
    expect(canonicalizeValue(v as never)).toBe('{"__proto__":{"x":1}}');
  });
});

describe("JSON Pointer", () => {
  const doc = parseStrictJson('{"a/b":{"~k":[10,20]},"payload":{"x":1}}');
  it("resolves members, escapes and array indexes", () => {
    expect(resolvePointer(doc, "/payload")).toEqual({ x: 1 });
    expect(resolvePointer(doc, "/a~1b/~0k/1")).toBe(20);
    expect(resolvePointer(doc, "")).toBe(doc);
  });
  it("names what is missing", () => {
    expect(() => resolvePointer(doc, "/nope")).toThrow(/no member "nope"/);
    expect(() => resolvePointer(doc, "/a~1b/~0k/2")).toThrow(/no element 2/);
    expect(() => resolvePointer(doc, "payload")).toThrow(/starts with/);
  });
});
