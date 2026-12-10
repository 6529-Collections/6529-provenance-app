// SPDX-License-Identifier: Apache-2.0
// A pinned schema file's fallback from its publisher to its mirror, with a stub fetch: nothing here
// reaches the network. The pinned SHA-256 decides which bytes are taken.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { fetchPinnedBytes, PINNED, type Pin } from "../scripts/standards-schemas.mjs";

const bytes = new TextEncoder().encode('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>');
const other = new TextEncoder().encode(
  '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"> </xs:schema>',
);
const hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const pin: Pin = {
  url: "https://publisher.example/schema/v1/schema.xsd",
  sha256: hex(bytes),
  mirror:
    "https://raw.githubusercontent.com/example/schemas/0123456789abcdef0123456789abcdef01234567/schema.xsd",
};
const mirror = pin.mirror!;

// A fetch that answers each URL from `answers` and throws fetch's network error for any other, and
// collects what the fallback reports. "stall" accepts the request and answers only by failing when
// the try's signal aborts it.
function stub(answers: Record<string, (() => Response) | "stall">) {
  const calls: string[] = [];
  const warnings: string[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push(url);
    const answer = answers[url];
    if (!answer) throw new TypeError("fetch failed");
    if (answer === "stall") {
      const signal = init?.signal;
      if (!signal) throw new Error("the try has no signal, so it would never end");
      return new Promise<Response>((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason as Error));
      });
    }
    return answer();
  }) as unknown as typeof globalThis.fetch;
  return {
    calls,
    warnings,
    options: { fetch, retryDelayMs: 0, tryTimeoutMs: 20, warn: (m: string) => warnings.push(m) },
  };
}

describe("fetchPinnedBytes", () => {
  it("takes the publisher's bytes and does not ask the mirror", async () => {
    const s = stub({ [pin.url]: () => new Response(bytes) });
    expect(await fetchPinnedBytes(pin, s.options)).toEqual(bytes);
    expect(s.calls).toEqual([pin.url]);
    expect(s.warnings).toEqual([]);
  });

  it("takes the mirror's bytes when the publisher does not answer, and says so", async () => {
    const s = stub({ [mirror]: () => new Response(bytes) });
    expect(await fetchPinnedBytes(pin, s.options)).toEqual(bytes);
    expect(s.calls).toEqual([pin.url, pin.url, pin.url, mirror]);
    expect(s.warnings).toEqual([
      `${pin.url} failed (fetch failed); its pinned bytes came from the mirror ${mirror}`,
    ]);
  });

  it("takes the mirror's bytes when the publisher answers with an HTTP error", async () => {
    const s = stub({
      [pin.url]: () => new Response("", { status: 503 }),
      [mirror]: () => new Response(bytes),
    });
    expect(await fetchPinnedBytes(pin, s.options)).toEqual(bytes);
    expect(s.calls).toEqual([pin.url, pin.url, pin.url, mirror]);
    expect(s.warnings).toEqual([
      `${pin.url} failed (${pin.url}: HTTP 503); its pinned bytes came from the mirror ${mirror}`,
    ]);
  });

  it("takes the mirror's bytes when the publisher accepts and then stalls on every try", async () => {
    const s = stub({ [pin.url]: "stall", [mirror]: () => new Response(bytes) });
    expect(await fetchPinnedBytes(pin, s.options)).toEqual(bytes);
    expect(s.calls).toEqual([pin.url, pin.url, pin.url, mirror]);
    expect(s.warnings).toHaveLength(1);
    expect(s.warnings[0]).toMatch(
      /^https:\/\/publisher\.example\/schema\/v1\/schema\.xsd failed \(.*time.*\); its pinned bytes came from the mirror /,
    );
  });

  it("refuses mirror bytes that are not the pinned ones, naming the mirror", async () => {
    const s = stub({ [mirror]: () => new Response(other) });
    await expect(fetchPinnedBytes(pin, s.options)).rejects.toThrow(
      `${mirror}: SHA-256 ${hex(other)}, pinned ${pin.sha256}`,
    );
    expect(s.warnings).toEqual([]);
  });

  it("still fails after 3 tries when the publisher fails and the pin names no mirror", async () => {
    const { mirror: _, ...noMirror } = pin;
    const s = stub({});
    await expect(fetchPinnedBytes(noMirror, s.options)).rejects.toThrow("fetch failed");
    expect(s.calls).toEqual([pin.url, pin.url, pin.url]);
  });

  it("refuses wrong bytes from the publisher without asking the mirror", async () => {
    const s = stub({ [pin.url]: () => new Response(other), [mirror]: () => new Response(bytes) });
    await expect(fetchPinnedBytes(pin, s.options)).rejects.toThrow(
      `${pin.url}: SHA-256 ${hex(other)}, pinned ${pin.sha256}`,
    );
    expect(s.calls).toEqual([pin.url]);
  });

  it("names both failures when the mirror fails too", async () => {
    const s = stub({ [mirror]: () => new Response("", { status: 404 }) });
    await expect(fetchPinnedBytes(pin, s.options)).rejects.toThrow(
      `${pin.url} failed (fetch failed), and so did its mirror (${mirror}: HTTP 404)`,
    );
    // The mirror gets three tries, as the publisher does.
    expect(s.calls).toEqual([pin.url, pin.url, pin.url, mirror, mirror, mirror]);
  });
});

describe("the pinned files' mirrors", () => {
  it("name the LIDO schema's only, at a full commit on GitHub", () => {
    const mirrored = Object.entries(PINNED).filter(([, p]) => p.mirror !== undefined);
    expect(mirrored.map(([name]) => name)).toEqual(["lido"]);
    expect(PINNED["lido"]?.mirror).toMatch(
      /^https:\/\/raw\.githubusercontent\.com\/6529-Collections\/6529seize-backend\/[0-9a-f]{40}\/.+\/lido-v1\.1\.xsd$/,
    );
  });
});
