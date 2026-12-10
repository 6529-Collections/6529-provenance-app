// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  concat,
  getAddress,
  hashTypedData,
  hexToNumber,
  keccak256,
  numberToHex,
  slice,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { literalId, type Action } from "../src/actions.js";
import { legacyRegistries } from "../src/config/registries.js";
import {
  buildGovernanceSafeTxs,
  checkGovernanceSafeTx,
  checkSafeTxSignature,
  decodeGovernanceSafeTx,
  governanceCallProblem,
  MAX_TYPED_DATA_CHARS,
  proposeToTxService,
  riskOf,
  SafeTxSignatureError,
  safeTxTypedDataJson,
  signSafeTx,
} from "../src/governance.js";
import {
  encodeMultiSend,
  MULTISEND_CALL_ONLY_141,
  safeTxFor,
  safeTypedData,
  type SafeTx,
} from "../src/safe.js";
import { encodeAction } from "../src/actions.js";

const pin = legacyRegistries[1]!;
const Z = `0x${"00".repeat(32)}` as Hex;
const rt = (l: string): Action => ({ kind: "registerRecordType", literal: l });
const schema = (l: string, document: Hex = "0x"): Action => ({
  kind: "registerSchema",
  literal: l,
  documentHash: { algorithm: 1, digest: keccak256(toHex(l)), canonicalizationId: literalId("RFC8785_JCS") },
  cid: ("0x01551220" + "ab".repeat(32)) as Hex,
  document,
});
const KEY: Address = "0x56ec02E81f5Cd36E49cA5382A5f55a00A4906F94";
const S1 = `0x${"11".repeat(32)}` as Hex;

describe("governance calls", () => {
  it("classifies risk as the Desktop schema does", () => {
    expect(riskOf(rt("A"))).toBe("normal");
    expect(riskOf({ kind: "setPublisher", publisher: KEY, authorized: false })).toBe("normal");
    expect(riskOf({ kind: "setPublisher", publisher: KEY, authorized: true })).toBe("high");
    for (const a of [
      { kind: "freeze" },
      { kind: "acceptOwnership" },
      { kind: "transferOwnership", newOwner: KEY },
      { kind: "declareSuccessor", successor: KEY },
      { kind: "deleteVersion", subjectId: S1, version: 1, reasonDigest: Z },
      { kind: "deleteVersions", subjectId: S1, fromVersion: 1, toVersion: 2, reasonDigest: Z },
      { kind: "deleteSubject", subjectId: S1, reasonDigest: Z },
    ] as Action[]) {
      expect(riskOf(a)).toBe("high");
    }
  });

  it.each([
    [{ kind: "publish", releaseId: 1, records: [] }, /publishing, not governance/],
    [{ kind: "sealRelease", releaseId: 1, expectedRecordCount: 0 }, /publishing/],
    [schema("S", "0x7b7d"), /hash and CID only/],
    [
      { ...schema("S"), documentHash: { algorithm: 3, digest: Z, canonicalizationId: Z } },
      /algorithm is 1 or 2/,
    ],
    [{ kind: "setPublisher", publisher: zeroAddress, authorized: true }, /zero address/],
    [{ ...schema("S"), cid: "0x" }, /needs its CID/],
    [{ ...schema("S"), cid: `0x02${"ab".repeat(35)}` }, /starts with byte 0x02/],
    [{ ...schema("S"), cid: `0x01${"ab".repeat(64)}` }, /65 bytes/],
    [{ kind: "registerCanonicalization", literal: "X", specCid: "0x0155" }, /2 bytes/],
    [{ kind: "registerCanonicalization", literal: "X", specCid: `0x02${"ab".repeat(99)}` }, /100 bytes/],
    [{ kind: "declareSuccessor", successor: zeroAddress }, /zero address/],
    [
      { kind: "deleteVersions", subjectId: S1, fromVersion: 3, toVersion: 2, reasonDigest: Z },
      /first version is after/,
    ],
    [rt("HAS SPACE"), /printable ASCII/],
    [{ ...schema("S"), documentHash: { algorithm: 1, digest: Z, canonicalizationId: Z } }, /digest is zero/],
    [{ kind: "deleteVersion", subjectId: Z, version: 1, reasonDigest: Z }, /subject ID is zero/],
    [
      { kind: "deleteVersion", subjectId: `0x${"11".repeat(32)}`, version: 0, reasonDigest: Z },
      /numbered from 1/,
    ],
    [
      {
        kind: "deleteVersions",
        subjectId: `0x${"11".repeat(32)}`,
        fromVersion: 0,
        toVersion: 2,
        reasonDigest: Z,
      },
      /numbered from 1/,
    ],
    [{ kind: "deleteSubject", subjectId: Z, reasonDigest: Z }, /subject ID is zero/],
  ] as [Action, RegExp][])("refuses %o", (a, message) => {
    expect(governanceCallProblem(a)).toMatch(message);
    expect(() => buildGovernanceSafeTxs(pin, [a], 0n)).toThrow(message);
  });
});

describe("ownership transfer cancel", () => {
  it("builds transferOwnership to the zero address as a high-impact cancel (AUT-2)", () => {
    const cancel: Action = { kind: "transferOwnership", newOwner: zeroAddress };
    expect(governanceCallProblem(cancel)).toBeUndefined();
    const [g] = buildGovernanceSafeTxs(pin, [cancel], 0n);
    expect(g!.risk).toBe("high");
    expect(decodeGovernanceSafeTx(pin, g!.tx)[0]!.description).toBe("Cancel the pending ownership transfer");
  });

  it("accepts a registerCanonicalization with no specification CID, or a 34-byte CIDv1", () => {
    expect(
      governanceCallProblem({ kind: "registerCanonicalization", literal: "X", specCid: "0x" }),
    ).toBeUndefined();
    expect(
      governanceCallProblem({
        kind: "registerCanonicalization",
        literal: "X",
        specCid: `0x01${"ab".repeat(33)}`,
      }),
    ).toBeUndefined();
  });
});

describe("buildGovernanceSafeTxs", () => {
  it("gives each high-impact call its own SafeTx and batches normal calls between them", () => {
    const out = buildGovernanceSafeTxs(
      pin,
      [
        rt("A"),
        rt("B"),
        { kind: "freeze" },
        { kind: "setPublisher", publisher: KEY, authorized: false },
        schema("S1"),
        schema("S2"),
      ],
      19n,
    );
    expect(out.map((g) => [g.actions.length, g.tx.operation, g.risk, g.tx.nonce])).toEqual([
      [2, 1, "normal", 19n],
      [1, 0, "high", 20n],
      [3, 1, "normal", 21n],
    ]);
    expect(out[0]!.tx.to).toBe(MULTISEND_CALL_ONLY_141);
    expect(out[1]!.tx.to).toBe(pin.registry);
    for (const g of out) expect(checkGovernanceSafeTx(pin, g.tx)).toEqual([]);
  });

  it("sends a lone normal call directly", () => {
    const [g] = buildGovernanceSafeTxs(pin, [rt("ONLY")], 0n);
    expect(g!.tx.operation).toBe(0);
    expect(g!.tx.to).toBe(pin.registry);
  });

  it("splits batches at 16 calls", () => {
    const out = buildGovernanceSafeTxs(
      pin,
      Array.from({ length: 20 }, (_, i) => rt(`T${i}`)),
      0n,
    );
    expect(out.map((g) => g.actions.length)).toEqual([16, 4]);
  });

  // 6529 Desktop's figures: 16 registerSchema calls with 24-character literals and 64-byte CIDs
  // fit one SafeTx; with 128-character literals 13 fit and 14 do not.
  const schemaOf = (literal: string): Action => ({
    kind: "registerSchema",
    literal,
    documentHash: {
      algorithm: 1,
      digest: keccak256(toHex(literal)),
      canonicalizationId: literalId("RFC8785_JCS"),
    },
    cid: `0x01${"ab".repeat(63)}` as Hex,
    document: "0x",
  });

  it("fits 16 registerSchema calls with short literals in one SafeTx, as Desktop measures", () => {
    const out = buildGovernanceSafeTxs(
      pin,
      Array.from({ length: 16 }, (_, i) => schemaOf(`SCHEMA_${String(i).padStart(17, "0")}`)),
      0n,
    );
    expect(out.map((g) => g.actions.length)).toEqual([16]);
  });

  it("splits 128-character literals at 13 calls by the 16 Ki typed-data cap", () => {
    const long = (i: number) => schemaOf(`S${String(i).padStart(3, "0")}${"X".repeat(124)}`);
    const out = buildGovernanceSafeTxs(
      pin,
      Array.from({ length: 16 }, (_, i) => long(i)),
      0n,
    );
    expect(out.map((g) => g.actions.length)).toEqual([13, 3]);
    for (const g of out)
      expect(safeTxTypedDataJson(pin.chainId, pin.safe, g.tx).length).toBeLessThanOrEqual(
        MAX_TYPED_DATA_CHARS,
      );
    const fourteen = safeTxFor(
      Array.from({ length: 14 }, (_, i) => ({ to: pin.registry, value: 0n, data: encodeAction(long(i)) })),
      0n,
    );
    expect(checkGovernanceSafeTx(pin, fourteen).join("; ")).toMatch(/typed data is \d+ characters/);
  });

  it("lets a publisher grant share a batch, marking the SafeTx high impact", () => {
    const out = buildGovernanceSafeTxs(
      pin,
      [rt("A"), { kind: "setPublisher", publisher: KEY, authorized: true }],
      0n,
    );
    expect(out.map((g) => [g.actions.length, g.tx.operation, g.risk])).toEqual([[2, 1, "high"]]);
    expect(checkGovernanceSafeTx(pin, out[0]!.tx)).toEqual([]);
  });
});

describe("checkGovernanceSafeTx", () => {
  const [batch] = buildGovernanceSafeTxs(pin, [rt("A"), rt("B")], 5n);
  const ok = batch!.tx;
  const call = (a: Action) => ({ to: pin.registry, value: 0n, data: encodeAction(a) });
  it.each([
    [{ ...ok, value: 1n }, /value/],
    [{ ...ok, safeTxGas: 1n }, /safeTxGas/],
    [{ ...ok, gasToken: KEY }, /gasToken/],
    [{ ...ok, nonce: 2n ** 53n }, /nonce/],
    [{ ...ok, to: KEY }, /MultiSendCallOnly/],
    [{ ...ok, operation: 1, data: encodeMultiSend([call(rt("A"))]) }, /2 to 16 calls/],
    [
      { ...ok, data: encodeMultiSend([call(rt("A")), call({ kind: "freeze" })]) },
      /must be a SafeTx of its own/,
    ],
    [{ ...ok, data: encodeMultiSend([call(rt("A")), { ...call(rt("B")), to: KEY }]) }, /pinned registry/],
    [{ ...ok, data: encodeMultiSend([call(rt("A")), { ...call(rt("B")), value: 1n }]) }, /sends value/],
    [{ ...safeTxFor([call(rt("A"))], 0n), to: KEY }, /pinned registry/],
    [safeTxFor([call({ kind: "publish", releaseId: 1, records: [] })], 0n), /publishing/],
  ] as [SafeTx, RegExp][])("rejects a SafeTx that breaks a rule (%#)", (tx, message) => {
    expect(checkGovernanceSafeTx(pin, tx).join("; ")).toMatch(message);
  });

  it("rejects trailing bytes after the packed transactions", () => {
    const data = encodeMultiSend([call(rt("A")), call(rt("B"))]);
    // The bytes argument is ABI-padded; one extra packed byte inside it breaks the parse.
    const bad = {
      ...ok,
      data: data.replace(
        /^(0x8d80ff0a.{64})(.{64})/,
        (_m, a: string, len: string) => a + (BigInt(`0x${len}`) + 1n).toString(16).padStart(64, "0"),
      ) as Hex,
    };
    expect(checkGovernanceSafeTx(pin, bad).length).toBeGreaterThan(0);
  });

  it("decodes a batch into named calls with arguments", () => {
    const calls = decodeGovernanceSafeTx(pin, ok);
    expect(calls.map((c) => [c.functionName, c.args[0]])).toEqual([
      ["registerRecordType", "A"],
      ["registerRecordType", "B"],
    ]);
  });
});

describe("signing", () => {
  const [g] = buildGovernanceSafeTxs(pin, [{ kind: "freeze" }], 19n);

  it("writes typed data with a numeric chainId, EIP-55 addresses and decimal strings", () => {
    const json = JSON.parse(safeTxTypedDataJson(pin.chainId, pin.safe, g!.tx));
    expect(json.domain).toEqual({ chainId: 11155111, verifyingContract: pin.safe });
    expect(json.message).toMatchObject({
      value: "0",
      safeTxGas: "0",
      baseGas: "0",
      gasPrice: "0",
      nonce: "19",
      operation: 0,
      to: pin.registry,
    });
    expect(json.types.EIP712Domain).toEqual([
      { name: "chainId", type: "uint256" },
      { name: "verifyingContract", type: "address" },
    ]);
    const { EIP712Domain: _d, ...types } = json.types;
    expect(hashTypedData({ domain: json.domain, types, primaryType: "SafeTx", message: json.message })).toBe(
      g!.hash,
    );
  });

  it("uses the SafeTx type hash Safe v1.4.1 defines", () => {
    expect(
      keccak256(
        toHex(
          "SafeTx(address to,uint256 value,bytes data,uint8 operation,uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address refundReceiver,uint256 nonce)",
        ),
      ),
    ).toBe("0xbb8310d486368db6bd6f849402fdd73ad53d316b5a4b2644ad6efe0f941286d8");
  });

  it("asks an EIP-1193 wallet for eth_signTypedData_v4", async () => {
    const calls: { method: string; params?: unknown }[] = [];
    const provider = { request: async (a: { method: string; params?: unknown }) => (calls.push(a), "0xsig") };
    expect(await signSafeTx(provider, KEY, pin.chainId, pin.safe, g!.tx)).toBe("0xsig");
    expect(calls[0]!.method).toBe("eth_signTypedData_v4");
    expect((calls[0]!.params as unknown[])[0]).toBe(KEY);
  });

  it("posts a checked proposal to the service, with the API key only as a bearer token", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const signature = await owner.signTypedData(safeTypedData(pin.chainId, pin.safe, g!.tx));
    let seen: { url: string; init: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response("", { status: 201 });
    }) as unknown as typeof fetch;
    await proposeToTxService({
      serviceUrl: "https://svc.example",
      pin,
      g: g!,
      sender: owner.address,
      signature,
      apiKey: "k",
      fetchImpl,
    });
    expect(seen!.url).toBe(`https://svc.example/api/v1/safes/${pin.safe}/multisig-transactions/`);
    expect((seen!.init.headers as Record<string, string>)["authorization"]).toBe("Bearer k");
    expect(JSON.parse(seen!.init.body as string)).toMatchObject({
      contractTransactionHash: g!.hash,
      nonce: "19",
      sender: owner.address,
      signature,
    });
  });

  it("posts nothing when the signature is not the sender's", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const other = privateKeyToAccount(generatePrivateKey());
    const signature = await other.signTypedData(safeTypedData(pin.chainId, pin.safe, g!.tx));
    let posted = false;
    const fetchImpl = (async () => {
      posted = true;
      return new Response("", { status: 201 });
    }) as unknown as typeof fetch;
    const propose = (sig: Hex) =>
      proposeToTxService({
        serviceUrl: "https://svc.example",
        pin,
        g: g!,
        sender: owner.address,
        signature: sig,
        fetchImpl,
      });
    await expect(propose(signature)).rejects.toThrow(SafeTxSignatureError);
    await expect(propose(signature)).rejects.toThrow(`by ${other.address}, not by ${owner.address}`);
    await expect(propose("0x01")).rejects.toThrow(/not a 65-byte signature/);
    expect(posted).toBe(false);
  });

  it("posts the Safe and the sender in checksum form when the caller gives them in lower case", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const signature = await owner.signTypedData(safeTypedData(pin.chainId, pin.safe, g!.tx));
    let seen: { url: string; init: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response("", { status: 201 });
    }) as unknown as typeof fetch;
    await proposeToTxService({
      serviceUrl: "https://svc.example",
      pin: { ...pin, safe: pin.safe.toLowerCase() as Address },
      g: g!,
      sender: owner.address.toLowerCase() as Address,
      signature,
      fetchImpl,
    });
    expect(seen!.url).toBe(`https://svc.example/api/v1/safes/${getAddress(pin.safe)}/multisig-transactions/`);
    expect(JSON.parse(seen!.init.body as string)).toMatchObject({
      sender: owner.address,
      to: getAddress(g!.tx.to),
    });
  });

  it("refuses a redirect, which would carry the proposal to a URL the caller did not name", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const signature = await owner.signTypedData(safeTypedData(pin.chainId, pin.safe, g!.tx));
    const inits: RequestInit[] = [];
    const answering = (res: Response) =>
      (async (_url: string, init: RequestInit) => (inits.push(init), res)) as unknown as typeof fetch;
    const propose = (fetchImpl: typeof fetch) =>
      proposeToTxService({
        serviceUrl: "https://safe-transaction-sepolia.safe.global",
        pin,
        g: g!,
        sender: owner.address,
        signature,
        apiKey: "k",
        fetchImpl,
      });
    const from = `https://safe-transaction-sepolia.safe.global/api/v1/safes/${pin.safe}/multisig-transactions/`;
    const to = `https://api.safe.global/tx-service/sep/api/v1/safes/${pin.safe}/multisig-transactions/`;
    await expect(
      propose(answering(new Response(null, { status: 308, headers: { location: to } }))),
    ).rejects.toThrow(
      `The Safe Transaction Service at ${from} answered with a redirect (HTTP 308) to ${to}. The package does not follow it, so nothing was proposed.`,
    );
    // A browser gives a manual redirect as an opaque response, with status 0 and no headers.
    const opaque = { type: "opaqueredirect", status: 0, ok: false, headers: new Headers() } as Response;
    await expect(propose(answering(opaque))).rejects.toThrow(
      `The Safe Transaction Service at ${from} answered with a redirect that does not show its target. Nothing was sent past the redirect, and nothing was proposed.`,
    );
    // A fetchImpl that follows and leaves redirected false could have sent it on, so the error says
    // only what the response shows.
    await expect(propose(answering(new Response(null, { status: 307 })))).rejects.toThrow(
      `The Safe Transaction Service at ${from} answered with a redirect (HTTP 307) that does not show its target. The fetch in use does not report following a redirect, but a fetchImpl that ignores redirect: "manual" can follow one without saying so. Pass the service's current URL as serviceUrl.`,
    );
    expect(inits.map((i) => i.redirect)).toEqual(["manual", "manual", "manual"]);
  });

  it("cancels the body of a redirect it refuses, so the connection is freed", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const signature = await owner.signTypedData(safeTypedData(pin.chainId, pin.safe, g!.tx));
    const to = `https://api.safe.global/tx-service/sep/api/v1/safes/${pin.safe}/multisig-transactions/`;
    let cancelled = 0;
    // A body that is never read to its end, as a redirect's is not.
    const body = () =>
      new ReadableStream<Uint8Array>({
        pull: (c) => c.enqueue(new TextEncoder().encode("Moved")),
        cancel: () => void cancelled++,
      });
    const followed = (): Response => {
      const res = new Response(body(), { status: 201 });
      Object.defineProperties(res, { redirected: { value: true }, url: { value: to } });
      return res;
    };
    // Each answer with a phrase only its branch's error has.
    const answers: [() => Response, string][] = [
      [() => new Response(body(), { status: 308, headers: { location: to } }), `(HTTP 308) to ${to}.`],
      [() => new Response(body(), { status: 307 }), "(HTTP 307) that does not show its target."],
      [followed, `followed a redirect to ${to}`],
    ];
    for (const [i, [answer, phrase]] of answers.entries()) {
      await expect(
        proposeToTxService({
          serviceUrl: "https://svc.example",
          pin,
          g: g!,
          sender: owner.address,
          signature,
          fetchImpl: (async () => answer()) as unknown as typeof fetch,
        }),
      ).rejects.toThrow(phrase);
      expect(cancelled).toBe(i + 1);
    }
  });

  it("keeps a refused redirect's error when its body cannot be cancelled or the cancel never ends", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const signature = await owner.signTypedData(safeTypedData(pin.chainId, pin.safe, g!.tx));
    const from = `https://svc.example/api/v1/safes/${pin.safe}/multisig-transactions/`;
    const to = `https://api.safe.global/tx-service/sep/api/v1/safes/${pin.safe}/multisig-transactions/`;
    const propose = (res: Response) =>
      proposeToTxService({
        serviceUrl: "https://svc.example",
        pin,
        g: g!,
        sender: owner.address,
        signature,
        fetchImpl: (async () => res) as unknown as typeof fetch,
      });
    // The call must reject within a second: a cancel that it waits for and that never ends fails here.
    const within1s = (p: Promise<void>) =>
      Promise.race([
        p,
        new Promise<string>((done) => setTimeout(() => done("still waiting after 1 s"), 1000)),
      ]);
    // node-fetch gives a Node Readable, which has no cancel(), and the cancel of one branch of a tee
    // waits for the other branch.
    const bodies: unknown[] = [
      {},
      {
        cancel: () => {
          throw new Error("cannot cancel");
        },
      },
      // A locked stream's cancel() rejects; left unhandled, the rejection would end the process.
      { cancel: () => Promise.reject(new Error("cannot cancel")) },
      { cancel: () => new Promise(() => undefined) },
    ];
    const respond = (body: unknown, fields: Record<string, unknown>) =>
      ({
        type: "basic",
        redirected: false,
        ok: false,
        headers: new Headers(),
        body,
        ...fields,
      }) as unknown as Response;
    for (const body of bodies) {
      await expect(
        within1s(propose(respond(body, { redirected: true, url: to, status: 201, ok: true }))),
      ).rejects.toThrow(
        `The request to the Safe Transaction Service at ${from} followed a redirect to ${to}, so the fetch in use does not honor redirect: "manual". The proposal and any API key may have reached that URL; check the queue there before proposing again.`,
      );
      await expect(within1s(propose(respond(body, { status: 307 })))).rejects.toThrow(
        `The Safe Transaction Service at ${from} answered with a redirect (HTTP 307) that does not show its target. The fetch in use does not report following a redirect, but a fetchImpl that ignores redirect: "manual" can follow one without saying so. Pass the service's current URL as serviceUrl.`,
      );
      await expect(
        within1s(propose(respond(body, { status: 308, headers: new Headers({ location: to }) }))),
      ).rejects.toThrow(
        `The Safe Transaction Service at ${from} answered with a redirect (HTTP 308) to ${to}. The package does not follow it, so nothing was proposed. Pass the service's current URL as serviceUrl.`,
      );
    }
  });

  it("throws when a fetchImpl followed a redirect despite redirect: manual", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const signature = await owner.signTypedData(safeTypedData(pin.chainId, pin.safe, g!.tx));
    const to = `https://other.example/api/v1/safes/${pin.safe}/multisig-transactions/`;
    // The service's answer after the hop: a 201, so only `redirected` shows what happened.
    const followed = {
      type: "basic",
      redirected: true,
      url: to,
      status: 201,
      ok: true,
      headers: new Headers(),
    } as Response;
    await expect(
      proposeToTxService({
        serviceUrl: "https://svc.example",
        pin,
        g: g!,
        sender: owner.address,
        signature,
        fetchImpl: (async () => followed) as unknown as typeof fetch,
      }),
    ).rejects.toThrow(
      `The request to the Safe Transaction Service at https://svc.example/api/v1/safes/${pin.safe}/multisig-transactions/ followed a redirect to ${to}, so the fetch in use does not honor redirect: "manual". The proposal and any API key may have reached that URL`,
    );
  });
});

describe("checkSafeTxSignature", () => {
  const [g] = buildGovernanceSafeTxs(pin, [{ kind: "freeze" }], 19n);
  const owner = privateKeyToAccount(generatePrivateKey());
  const check = (sig: Hex, signer: Address = owner.address) =>
    checkSafeTxSignature(pin.chainId, pin.safe, g!.tx, signer, sig);

  it("accepts the owner's typed-data signature and returns it unchanged", async () => {
    const sig = await owner.signTypedData(safeTypedData(pin.chainId, pin.safe, g!.tx));
    expect(await check(sig)).toBe(sig);
  });

  it("turns a v of 0 or 1 into 27 or 28", async () => {
    const sig = await owner.signTypedData(safeTypedData(pin.chainId, pin.safe, g!.tx));
    const v = hexToNumber(slice(sig, 64, 65));
    const low = concat([slice(sig, 0, 64), numberToHex(v - 27, { size: 1 })]);
    expect(await check(low)).toBe(sig);
  });

  it("refuses another account's signature, another SafeTx's, a bad v and a wrong length", async () => {
    const other = privateKeyToAccount(generatePrivateKey());
    const byOther = await other.signTypedData(safeTypedData(pin.chainId, pin.safe, g!.tx));
    const err = await check(byOther).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SafeTxSignatureError);
    expect((err as SafeTxSignatureError).recovered).toBe(other.address);
    expect((err as SafeTxSignatureError).expected).toBe(owner.address);
    // The same owner's signature of the SafeTx on another chain is not a signature of this one.
    const otherChain = await owner.signTypedData(safeTypedData(1, pin.safe, g!.tx));
    await expect(check(otherChain)).rejects.toThrow(SafeTxSignatureError);
    const sig = await owner.signTypedData(safeTypedData(pin.chainId, pin.safe, g!.tx));
    await expect(check(concat([slice(sig, 0, 64), "0x1f"]))).rejects.toThrow(/v is 31/);
    await expect(check(slice(sig, 0, 64))).rejects.toThrow(/not a 65-byte signature/);
    await expect(check(`0x${"zz".repeat(65)}` as Hex)).rejects.toThrow(/not a 65-byte signature/);
    // 129 hex digits round up to 65 bytes but are not 65 bytes.
    await expect(check(sig.slice(0, -1) as Hex)).rejects.toThrow(/not a 65-byte signature/);
    await expect(check(`${sig}0` as Hex)).rejects.toThrow(/not a 65-byte signature/);
  });
});
