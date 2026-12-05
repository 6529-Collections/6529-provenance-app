// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import { bytesToHex, hexToBytes, sha256, type Hex } from "viem";
import {
  DEFAULT_IPFS_GATEWAYS,
  fetchBytes,
  fetchContent,
  fetchFirst,
  MAX_FETCH_BYTES,
  MAX_REDIRECTS,
  redirectAllowed,
} from "../src/fetchContent.js";
import { arweaveIdToString, cidToString, encodeCidV1, unixfsFileCidV1 } from "../src/cid.js";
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
    const seen = stub((u) => (u === "https://example.org/x" ? PAYLOAD : undefined));
    const f = await fetchContent({ cid: CID, arweaveId: AR }, { fallbackUrl: "https://example.org/x" });
    expect(f.url).toBe("https://example.org/x");
    expect(f.cidChecked).toBe(true);
    expect(seen.slice(-2)).toEqual([`https://arweave.net/${arweaveIdToString(AR)}`, "https://example.org/x"]);
    expect(f.attempts.filter((a) => !a.ok)).toHaveLength(DEFAULT_IPFS_GATEWAYS.length + 1);
  });

  it("checks Arweave and fallback bodies against the CID too", async () => {
    stub((u) =>
      u.startsWith("https://arweave.net/")
        ? new Uint8Array([1, 2, 3])
        : u === "https://example.org/x"
          ? PAYLOAD
          : undefined,
    );
    const f = await fetchContent({ cid: CID, arweaveId: AR }, { fallbackUrl: "https://example.org/x" });
    expect(f.url).toBe("https://example.org/x");
    expect(f.attempts.at(-2)).toMatchObject({
      url: `https://arweave.net/${arweaveIdToString(AR)}`,
      ok: false,
      status: 200,
      error: "the bytes do not match the CID",
    });
    stub(() => new Uint8Array([1, 2, 3]));
    await expect(
      fetchContent({ cid: CID, arweaveId: AR }, { fallbackUrl: "https://example.org/x" }),
    ).rejects.toThrow(/No location returned the content/);
  });

  it("checks a dag-pb CID by rebuilding it from the bytes, as fetchFileIndex does", async () => {
    const big = new Uint8Array(1_500_000).map((_, i) => (i * 7) % 251);
    const cid = bytesToHex(unixfsFileCidV1(big));
    const other = big.slice();
    other[1_200_000] = other[1_200_000]! ^ 1;
    const seen = stub((u) => (u.startsWith("https://media.6529.io") ? other : big));
    const f = await fetchContent({ cid });
    expect(f.url).toBe(`https://ipfs.6529.io/ipfs/${cidToString(hexToBytes(cid))}`);
    expect(f.cidChecked).toBe(true);
    expect(f.attempts[0]!.error).toMatch(/do not rebuild the dag-pb CID .*other import settings/);
    expect(seen).toHaveLength(2);
    // A dag-pb CID from other import settings: no body rebuilds it, so none is returned.
    stub(() => big);
    const elsewhere = bytesToHex(encodeCidV1(0x70, 0x12, hexToBytes(sha256(big))));
    await expect(fetchContent({ cid: elsewhere })).rejects.toThrow(/No location returned the content/);
  });

  it("returns a body unchecked, and says so, for a CID the package cannot check", async () => {
    stub(() => PAYLOAD);
    const blake3 = bytesToHex(encodeCidV1(0x55, 0x1e, new Uint8Array(32)));
    expect(await fetchContent({ cid: blake3 })).toMatchObject({ cidChecked: false });
    // JSON bytes under a dag-cbor CID whose multihash names them: every location serves them, and
    // they do not decode as dag-cbor.
    const cbor = bytesToHex(encodeCidV1(0x71, 0x12, hexToBytes(sha256(PAYLOAD))));
    expect(await fetchContent({ cid: cbor })).toMatchObject({ bytes: PAYLOAD, cidChecked: false });
    expect(await fetchContent({ arweaveId: AR })).toMatchObject({ cidChecked: false });
    expect(await fetchFirst(["https://example.org/x"])).toMatchObject({ cidChecked: false });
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
    // A body whose digest does not match is refused on its hash, before anything parses it.
    expect(f.attempts[0]).toMatchObject({
      ok: false,
      error: "verdict mismatch: the bytes do not hash to the version's digest",
    });
    expect(seen).toHaveLength(2);
  });

  it("with acceptVerified, never reads a body whose digest does not match", () => {
    const expected = { algorithm: 1, digest: vectors.records[0]!.keccak256 as Hex, cid: CID };
    const accept = acceptVerified(expected, { kind: "jcs" });
    // Bytes that are not UTF-8, and JSON nested past any limit: reading either would fail with its
    // own error, so the plain mismatch shows that neither was read.
    const notUtf8 = new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]);
    const deep = new TextEncoder().encode("[".repeat(100_000) + "]".repeat(100_000));
    for (const body of [notUtf8, deep])
      expect(accept(body, "https://example.org/x")).toBe(
        "verdict mismatch: the bytes do not hash to the version's digest",
      );
    expect(accept(PAYLOAD, "https://example.org/x")).toBeUndefined();
  });
});

describe("redirects", () => {
  // Answers each URL from `routes`: a body, or a redirect to the Location given.
  function route(routes: Record<string, Uint8Array<ArrayBuffer> | { location: string; status?: number }>) {
    const seen: { url: string; redirect: string | undefined }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      seen.push({ url, redirect: init?.redirect });
      const r = routes[url];
      if (r === undefined) return new Response("", { status: 404 });
      if (r instanceof Uint8Array) return new Response(new Uint8Array(r));
      return new Response(null, { status: r.status ?? 302, headers: { location: r.location } });
    });
    return seen;
  }

  it("follows a redirect on the same host, or to a subdomain of it, without following it blindly", async () => {
    const seen = route({
      "https://arweave.net/abc": { location: "//sandbox.arweave.net/abc" },
      "https://sandbox.arweave.net/abc": { location: "/abc?x=1", status: 307 },
      "https://sandbox.arweave.net/abc?x=1": PAYLOAD,
    });
    expect(await fetchBytes("https://arweave.net/abc")).toEqual(PAYLOAD);
    expect(seen.map((s) => s.redirect)).toEqual(["manual", "manual", "manual"]);
  });

  it("refuses a redirect to another host, a lookalike, a downgrade or another port", async () => {
    for (const location of [
      "http://169.254.169.254/latest/meta-data/",
      "https://evilarweave.net/abc",
      "https://arweave.net.example.org/abc",
      "http://arweave.net/abc",
      "https://arweave.net:8443/abc",
      "https://user:pass@arweave.net/abc",
    ]) {
      const seen = route({ "https://arweave.net/abc": { location }, [location]: PAYLOAD });
      await expect(fetchBytes("https://arweave.net/abc")).rejects.toThrow(/another host than arweave\.net/);
      expect(seen).toHaveLength(1);
    }
  });

  it("checks every hop against the URL first asked for", async () => {
    route({
      "https://a.example/0": { location: "https://x.a.example/1" },
      "https://x.a.example/1": { location: "https://a.example/2" },
      "https://a.example/2": PAYLOAD,
    });
    expect(await fetchBytes("https://a.example/0")).toEqual(PAYLOAD);
    // A chain that starts on a subdomain cannot climb to its parent: b.example is neither
    // x.b.example nor one of its subdomains.
    route({
      "https://x.b.example/0": { location: "https://b.example/1" },
      "https://b.example/1": PAYLOAD,
    });
    await expect(fetchBytes("https://x.b.example/0")).rejects.toThrow(/another host than x\.b\.example/);
  });

  it("stops after MAX_REDIRECTS redirects", async () => {
    const routes: Record<string, { location: string }> = {};
    for (let i = 0; i <= MAX_REDIRECTS + 1; i++)
      routes[`https://a.example/${i}`] = { location: `https://a.example/${i + 1}` };
    route(routes);
    await expect(fetchBytes("https://a.example/0")).rejects.toThrow(`more than ${MAX_REDIRECTS} redirects`);
  });

  it("counts a refused redirect as a failed attempt and goes on to the next location", async () => {
    route({
      [`https://media.6529.io/ipfs/${cidToString(CID)}`]: { location: "https://elsewhere.example/x" },
      [`https://ipfs.6529.io/ipfs/${cidToString(CID)}`]: PAYLOAD,
    });
    const f = await fetchContent({ cid: CID });
    expect(f.url).toBe(`https://ipfs.6529.io/ipfs/${cidToString(CID)}`);
    expect(f.attempts[0]).toMatchObject({
      ok: false,
      error: expect.stringMatching(/redirected to https:\/\/elsewhere/),
    });
  });

  it("in a browser, which hides the target, checks the URL the redirect ended at", async () => {
    const answer = (finalUrl: string) =>
      vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) =>
        init?.redirect === "manual"
          ? ({
              type: "opaqueredirect",
              status: 0,
              ok: false,
              headers: new Headers(),
              body: null,
            } as unknown as Response)
          : Object.defineProperty(new Response(new Uint8Array(PAYLOAD)), "url", { value: finalUrl }),
      );
    answer("https://x.dweb.link/ipfs/abc");
    expect(await fetchBytes("https://dweb.link/ipfs/abc")).toEqual(PAYLOAD);
    answer("https://elsewhere.example/abc");
    await expect(fetchBytes("https://dweb.link/ipfs/abc")).rejects.toThrow(/another host than dweb\.link/);
    // A browser that gives no final URL fails the fetch: the host it ended on is unknown.
    answer("");
    await expect(fetchBytes("https://dweb.link/ipfs/abc")).rejects.toThrow(/host it ended on is unknown/);
  });

  it("decides each redirect by scheme, port, user information and host", () => {
    expect(redirectAllowed("https://media.6529.io/a", "https://media.6529.io/b")).toBe(true);
    expect(redirectAllowed("https://arweave.net/a", "https://x.y.arweave.net/a")).toBe(true);
    expect(redirectAllowed("https://arweave.net/a", "https://arweave.net.example/a")).toBe(false);
    expect(redirectAllowed("https://ipfs.io/a", "https://dweb.link/a")).toBe(false);
    expect(redirectAllowed("http://127.0.0.1:8080/a", "http://127.0.0.1:8080/b")).toBe(true);
    expect(redirectAllowed("http://127.0.0.1:8080/a", "http://127.0.0.1:9090/b")).toBe(false);
    expect(redirectAllowed("https://media.6529.io/a", "http://media.6529.io/a")).toBe(false);
  });
});
