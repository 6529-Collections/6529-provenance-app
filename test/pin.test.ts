import { describe, expect, it } from "vitest";
import { pinMatchesDigest } from "../src/pin.js";

const DIGEST = `0x${"ab".repeat(32)}`;

describe("pinMatchesDigest", () => {
  it("matches a pin written as the schema writes it, and checks its algorithm", () => {
    expect(pinMatchesDigest(`keccak256:${DIGEST}`, DIGEST, 1)).toBe(true);
    expect(pinMatchesDigest(`sha256:${DIGEST}`, DIGEST, 2)).toBe(true);
    expect(pinMatchesDigest(`sha256:${DIGEST}`, DIGEST, 1)).toBe(false);
    expect(pinMatchesDigest(`keccak256:${DIGEST}`, DIGEST, 2)).toBe(false);
  });

  it("matches by bytes alone when the version's algorithm is not known", () => {
    expect(pinMatchesDigest(`keccak256:${DIGEST}`, DIGEST)).toBe(true);
    expect(pinMatchesDigest(`sha256:${DIGEST}`, DIGEST)).toBe(true);
  });

  it("still matches a bare digest, ignoring case", () => {
    expect(pinMatchesDigest(DIGEST.toUpperCase().replace("0X", "0x"), DIGEST, 1)).toBe(true);
    expect(pinMatchesDigest(`KECCAK256:${DIGEST}`, DIGEST, 1)).toBe(true);
  });

  it("refuses an unknown algorithm name and a different digest", () => {
    expect(pinMatchesDigest(`md5:${DIGEST}`, DIGEST)).toBe(false);
    expect(pinMatchesDigest(`keccak256:0x${"cd".repeat(32)}`, DIGEST, 1)).toBe(false);
    expect(pinMatchesDigest(":" + DIGEST, DIGEST)).toBe(false);
  });

  it("reads a prefix an object inherits, such as constructor, as an unknown algorithm", () => {
    for (const name of ["constructor", "__proto__", "toString", "valueOf"])
      expect(pinMatchesDigest(`${name}:${DIGEST}`, DIGEST)).toBe(false);
  });
});
