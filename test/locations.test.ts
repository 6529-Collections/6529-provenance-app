// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import type { Hex } from "viem";
import { parseLocations, spreadSample } from "../src/locations.js";
import vectors from "./fixtures/museum-vectors.json" with { type: "json" };

const v = vectors.records[0]!;
const target = { subjectId: v.subjectId as Hex, digest: v.keccak256 as Hex, cid: v.cid as Hex, version: 1 };

describe("locations files", () => {
  it("fills a template", () => {
    const { resolve } = parseLocations(
      JSON.stringify({
        template: "https://h.example/{subjectId}/{version}/{cid}?d={digest}",
        pointer: "/payload",
      }),
    );
    expect(resolve(target)).toEqual({
      url: `https://h.example/${v.subjectId}/1/${v.cidText}?d=${v.keccak256}`,
      pointer: "/payload",
    });
  });

  it("looks up entries by digest first, then subject ID, against a base", () => {
    const { resolve, count } = parseLocations(
      JSON.stringify({
        base: "https://raw.githubusercontent.com/org/repo/abc/",
        pointer: "/payload",
        entries: {
          [v.subjectId]: "records/by-subject.json",
          [v.keccak256.toUpperCase().replace("0X", "0x")]: { url: "records/by-digest.json", pointer: "" },
        },
      }),
    );
    expect(count).toBe(2);
    expect(resolve(target)).toEqual({
      url: "https://raw.githubusercontent.com/org/repo/abc/records/by-digest.json",
      pointer: "",
    });
    expect(resolve({ ...target, digest: `0x${"00".repeat(32)}` })).toEqual({
      url: "https://raw.githubusercontent.com/org/repo/abc/records/by-subject.json",
      pointer: "/payload",
    });
    expect(
      resolve({ ...target, subjectId: `0x${"11".repeat(32)}`, digest: `0x${"00".repeat(32)}` }),
    ).toBeUndefined();
  });

  it.each([
    ["not json", /not JSON/],
    ["[]", /JSON object/],
    ["{}", /"template" or "entries"/],
    ['{"template":"file:///x"}', /http or https/],
    ['{"entries":{"0x12":"https://a"}}', /32-byte hex/],
    [`{"entries":{"${v.subjectId}":"relative"}}`, /does not resolve/],
    [`{"entries":{"${v.subjectId}":5}}`, /URL or an object/],
    [`{"entries":{"${v.subjectId}":{"url":"https://a","pointer":5}}}`, /"pointer" is a JSON Pointer string/],
  ])("rejects %s", (text, message) => {
    expect(() => parseLocations(text)).toThrow(message);
  });
});

describe("spreadSample", () => {
  it("spreads evenly and keeps both ends", () => {
    const xs = Array.from({ length: 402 }, (_, i) => i);
    const s = spreadSample(xs, 5);
    expect(s).toEqual([0, 100, 201, 301, 401]);
    expect(spreadSample(xs, 1)).toEqual([0]);
    expect(spreadSample([1, 2], 5)).toEqual([1, 2]);
    expect(spreadSample(xs, 0)).toEqual([]);
  });
});
