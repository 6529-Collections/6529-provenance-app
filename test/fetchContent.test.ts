// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import { hexToBytes, type Hex } from "viem";
import { DEFAULT_IPFS_GATEWAYS, fetchContent, fetchFirst, MAX_FETCH_BYTES } from "../src/fetchContent.js";
import { arweaveIdToString, cidToString } from "../src/cid.js";
import { acceptVerified } from "../src/verify.js";
import vectors from "./fixtures/museum-vectors.json" with { type: "json" };

const CID = vectors.records[0]!.cid as Hex;
const PAYLOAD = new Uint8Array(hexToBytes(vectors.records[0]!.payloadJcs as Hex));
const AR = `0x${"ab".repeat(32)}` as Hex;

afterEach(() => vi.unstubAllGlobals());

function stub(answer: (url: string) => Uint8Array<ArrayBuffer> | undefined) {
  const seen: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    seen.push(url);
    const body = answer(url);
    return body ? new Response(new Uint8Array(body)) : new Response("", { status: 504 });
  });
  return seen;
}

describe("fetchContent", () => {
  it("tries 6529's gateways first, by the version's own CID", async () => {
    const seen = stub(() => PAYLOAD);
    const f = await fetchContent({ cid: CID });
    expect(DEFAULT_IPFS_GATEWAYS.slice(0, 2)).toEqual(["https://media.6529.io", "https://ipfs.6529.io"]);
    expect(f.url).toBe(`https://media.6529.io/ipfs/${cidToString(CID)}`);
    expect(seen).toHaveLength(1);
  });

  it("goes on to the next gateway when a gateway's bytes do not match the raw CID", async () => {
    const seen = stub((u) => (u.startsWith("https://media.6529.io") ? new Uint8Array([1, 2, 3]) : PAYLOAD));
    const f = await fetchContent({ cid: CID });
    expect(f.url).toBe(`https://ipfs.6529.io/ipfs/${cidToString(CID)}`);
    expect(seen).toHaveLength(2);
    expect(f.attempts[0]).toMatchObject({ ok: false, status: 200, error: "the bytes do not match the CID" });
  });

  it("falls back from IPFS to Arweave to the fallback URL, keeping every attempt", async () => {
    const seen = stub((u) => (u === "https://example.org/x" ? new Uint8Array([1, 2, 3]) : undefined));
    const f = await fetchContent({ cid: CID, arweaveId: AR }, { fallbackUrl: "https://example.org/x" });
    expect(f.url).toBe("https://example.org/x");
    expect(seen.slice(-2)).toEqual([`https://arweave.net/${arweaveIdToString(AR)}`, "https://example.org/x"]);
    expect(f.attempts.filter((a) => !a.ok)).toHaveLength(DEFAULT_IPFS_GATEWAYS.length + 1);
  });

  it("applies the caller's accept check to every location", async () => {
    stub(() => new Uint8Array([1, 2, 3]));
    await expect(
      fetchContent({ arweaveId: AR }, { fallbackUrl: "https://example.org/x", accept: () => "refused" }),
    ).rejects.toThrow(/No location returned the content/);
  });

  it("needs a fallback URL for a deleted version, which has no location", async () => {
    await expect(fetchContent({ cid: "0x", arweaveId: `0x${"00".repeat(32)}` })).rejects.toThrow(
      /no CID or Arweave ID/,
    );
  });

  it("refuses a body over maxBytes and goes on to the next location", async () => {
    stub((u) => (u === "https://example.org/x" ? new Uint8Array(3) : new Uint8Array(10)));
    const f = await fetchContent({ arweaveId: AR }, { fallbackUrl: "https://example.org/x", maxBytes: 5 });
    expect(f.url).toBe("https://example.org/x");
    expect(f.attempts[0]).toMatchObject({ ok: false, error: expect.stringMatching(/over the 5-byte limit/) });
  });

  it("takes a maxBytes from 1 to MAX_FETCH_BYTES only, and fetches nothing otherwise", async () => {
    const seen = stub(() => new Uint8Array(1));
    expect(MAX_FETCH_BYTES).toBe(174 * 1024 * 1024);
    for (const maxBytes of [0, -1, 1.5, Number.NaN, MAX_FETCH_BYTES + 1]) {
      await expect(fetchContent({ arweaveId: AR }, { maxBytes })).rejects.toThrow(RangeError);
      await expect(fetchFirst(["https://example.org/x"], undefined, undefined, maxBytes)).rejects.toThrow(
        RangeError,
      );
    }
    expect(seen).toHaveLength(0);
    await expect(fetchContent({ arweaveId: AR }, { maxBytes: MAX_FETCH_BYTES })).resolves.toMatchObject({
      bytes: new Uint8Array(1),
    });
  });

  it("with acceptVerified, takes only bytes that verify and goes on past others", async () => {
    const pretty = new TextEncoder().encode(
      JSON.stringify(JSON.parse(new TextDecoder().decode(PAYLOAD)), null, 2),
    );
    const seen = stub((u) => (u === "https://example.org/x" ? PAYLOAD : pretty));
    const expected = { algorithm: 1, digest: vectors.records[0]!.keccak256 as Hex, cid: CID };
    const f = await fetchContent(
      { arweaveId: AR },
      { fallbackUrl: "https://example.org/x", accept: acceptVerified(expected, { kind: "jcs" }) },
    );
    expect(f.url).toBe("https://example.org/x");
    expect(f.attempts[0]).toMatchObject({ ok: false, error: "verdict not-canonical" });
    expect(seen).toHaveLength(2);
  });
});
