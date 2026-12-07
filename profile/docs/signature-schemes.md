# Signature schemes

Under the V1.3 schemas, a third party signs an attestation's statement with an Ethereum
account or with a key on Tezos, Bitcoin or Solana. It can also sign with a key it publishes through
a DID. Each scheme fixes the bytes its signer signs, the steps that check them
and the standard they follow, so two readers give one record the same verdict. Rare Pepe holders,
for example, sign in the format their Counterparty wallets already write.

The Museum's `v1.0.0-beta.3` Sepolia registry registered the V1.3 schemas at block 12,277,164
([V1.3](README.md#v13)).
The statement and the `eip712`, `eip191` and `erc1271` schemes are those of
[attestations.md](attestations.md), and V1.3 keeps them, with `c2pa` and `document_scan`.

## The bytes a signer signs

The statement bytes are the RFC 8785 serialization of `body.statement`, in UTF-8: the bytes
`statement_digest` hashes. They hold the statement's format, claim, text, referents and issue time,
so a wallet that shows a message as text shows the signer the whole statement. Every scheme below
signs them, wrapped as its standard requires. The statement of the
[Solana example](../examples/valid/attestation.example-solana.v1-3.json) is 368 bytes:

```text
{"about":[{"registry":"eip155:11155111:0x1111111111111111111111111111111111111111","subject":"0x7ae15422ffa3c300e7b0e208a88afc51c5b3e72e23bd6ffb502f9574b2345e09"}],"claim":"artist_statement","format":"PRV_STATEMENT_V2","issued_at":"2026-12-03T00:00:00Z","text":{"en":"A test statement that shows the solana attestation format. It makes no claim about any real work."}}
```

## The schemes

| `scheme` | `signer` | Signed bytes | Standard |
| --- | --- | --- | --- |
| `tezos` | A Tezos CAIP-10 account, `tz1`, `tz2` or `tz3` | BLAKE2b-256 of the statement as a packed Micheline string | The Micheline signing payload of Tezos wallets |
| `bip137` | A Bitcoin CAIP-10 account | Double SHA-256 of the Bitcoin signed message | [BIP 137](https://github.com/bitcoin/bips/blob/master/bip-0137.mediawiki) |
| `bip322` | A Bitcoin CAIP-10 account | The `to_sign` transaction over the statement bytes | [BIP 322](https://github.com/bitcoin/bips/blob/master/bip-0322.mediawiki) |
| `solana` | A Solana CAIP-10 account | The statement bytes, or a version 1 off-chain message of them | [RFC 8032](https://www.rfc-editor.org/rfc/rfc8032) Ed25519 |
| `jws` | A `did:web` or `did:key` DID | The JWS signing input over the statement bytes | [RFC 7515](https://www.rfc-editor.org/rfc/rfc7515) |
| `cose` | A `did:web` or `did:key` DID | The COSE `Sig_structure` over the statement bytes | [RFC 9052](https://www.rfc-editor.org/rfc/rfc9052) |
| `webauthn` | A `did:web` or `did:key` DID | Authenticator data and the hash of client data whose challenge is `statement_digest` | [Web Authentication](https://www.w3.org/TR/webauthn-2/) |

A CAIP-10 account is `namespace:reference:address` ([CAIP-10](https://standards.chainagnostic.org/CAIPs/caip-10)).
The schema takes the namespace, reference and address forms CAIP-10 gives, and an `eip155` account
in lower case. The `eip155` CAIP-10 namespace page asks for EIP-55 checksum case, which wallets
write; the profile keeps one lower-case form per account from V1.2 on, and a reader lower-cases a
wallet's account before comparing ([core.md](core.md#tokens-and-accounts)). Each scheme's schema rule names the namespace its signer uses. The fields a scheme
does not use are refused:

- `public_key` outside `tezos` and a `did:web` signer's `jws`, `cose` or `webauthn` signature;
- `key_id` outside `jws`, `cose` and `webauthn`;
- `authenticator_data` and `client_data_json` outside `webauthn`;
- `verification.resolved_at` outside a `did:web` signature.

V1.3 defines no scheme for keys on other chains, such as Cardano, Flow, Aptos, Sui, NEAR or the
Cosmos chains. A declaration can name such an account as a recognized signer, and no attestation
can carry its signature until a later version adds the chain's scheme.

`verification.result` is `valid` when the institution's check passed. The checker verifies `tezos`
with a `tz1` key, `bip137`, `solana`, and `jws`, `cose` and `webauthn` with an Ed25519 key, a
`did:key` or a `did:web` key the record carries, and compares `verification.result` with its own
verdict. It reports the other schemes and forms as not checked, under `SIGNATURE_SCHEME` with the
reason ([conformance.md](conformance.md#not-checked-codes)).
Eleven V1.3 examples sign under these schemes, with published test keys, through
`@noble/curves` 1.9.1, a second implementation. The checker verifies each one.

## Ed25519

RFC 8032 lets a verifier use the cofactored or the cofactorless equation, and implementations
differ on encodings and points of small order. Two readers that follow RFC 8032 alone can give one
crafted signature different verdicts. The `solana`, `tezos`, `jws`, `cose` and `webauthn`
schemes verify Ed25519 under one rule. A signature `R || S` by the key `A` over a message `m`
verifies when:

1. `A` and `R` are canonical encodings: `y` below `p = 2^255 - 19`, and `x = 0` only with the sign
   bit 0.
2. `S` is below the group order `L = 2^252 + 27742317777372353535851937790883648493`.
3. `A` is not of small order: `[8]A` is not the identity. No secret key stands behind such a key,
   and the equation below holds for a signature of it with `S = 0` over any message. An `R` of small
   order passes.
4. The cofactored equation of RFC 8032, section 5.1.7, holds: `[8][S]B = [8]R + [8][k]A`, with
   `k = SHA-512(R || A || m)` read little-endian, modulo `L`.

The rule differs from [ZIP 215](https://zips.z.cash/zip-0215), which accepts non-canonical
encodings of `A` and `R`. On the twelve cases of
[ed25519-speccheck](https://github.com/novifinancial/ed25519-speccheck) it accepts cases 2 to 5
and refuses 0, 1 and 6 to 11, and the checker's self-test holds it to that table.

## Tezos

| Field | Value |
| --- | --- |
| `signer` | `tezos:` and the chain ID, `NetXdQprcVkpaWU` on mainnet, then a `tz1` (Ed25519), `tz2` (secp256k1) or `tz3` (P-256) address ([Tezos CAIP-10](https://namespaces.chainagnostic.org/tezos/caip10)) |
| `public_key` | The signer's key in Base58Check: `edpk` for `tz1`, `sppk` for `tz2`, `p2pk` for `tz3` |
| `value` | The 64-byte signature in Base58Check: `edsig`, `spsig1` or `p2sig`, matching the address |

A Tezos address is the BLAKE2b-160 hash of its key, so the record carries the key. The signer signs
the packed Micheline string `M`:

```text
M = 0x05 || 0x01 || uint32_be(len(T)) || T
T = "Tezos Signed Message: " || the statement bytes, with each character above U+007E written as a JSON \u escape
```

A Michelson string holds printable ASCII only, so the escapes write each character above U+007E as
`\u` and four lowercase hex digits, and a character outside the Basic Multilingual Plane as its
UTF-16 surrogate pair. `T` still parses to the statement. `M` is the `MICHELINE` payload of the
Tezos wallet connection's [signing guide](https://octez-connect.tezos.com/guides/sign-payload).
Only the `"Tezos Signed Message: "` prefix comes from [Taquito](https://taquito.io/docs/25.2.0/signing).
Taquito's recipe also adds the dApp's URL and an ISO 8601 time, and keeps the input's own UTF-8
bytes. The profile adds no URL and no time, and the `\u` escapes are the profile's. No TZIP
standardizes off-chain messages yet: TZIP-31 and TZIP-32 are drafts. A TZIP-32 message starts with
TZIP-31's magic byte `0x80`, so a later version can accept it beside `M`.

To check a signature:

1. Decode `public_key`, with the prefix the address's type names.
2. Compare the address with the Base58Check of the address prefix and the BLAKE2b-160 of the key.
3. Build `M` from the statement bytes and hash it: `h = BLAKE2b-256(M)`.
4. Verify `value` over `h`: Ed25519 ([RFC 8032](https://www.rfc-editor.org/rfc/rfc8032)) for `tz1`,
   ECDSA over secp256k1 for `tz2`, ECDSA over P-256 for `tz3`, each signature `r || s`.

The [Tezos example](../examples/valid/attestation.example-tezos.v1-3.json) states its text in English
and Japanese, with one character outside the Basic Multilingual Plane. The checker verifies `tz1`
signatures. For `tz2` and `tz3` it runs steps 1 and 2, and reports the signature as not checked.

V1.3 takes no `tz4` account. A `tz4` address holds a BLS12-381 key, whose `BLpk` key and `BLsig`
signature the patterns above do not take, so a `tz4` account cannot sign under V1.3. A later version
can add it.

## Bitcoin: BIP 137

`bip137` is BIP 137's signed-message format. BIP 137 extends the format of Bitcoin Core's
`signmessage`, which writes the headers 27 to 34 for P2PKH addresses, with headers for segwit
addresses. Counterparty wallets write it for their addresses. It is the scheme for the holders of
Counterparty assets such as the Rare Pepes.

| Field | Value |
| --- | --- |
| `signer` | `bip122:` and the first 32 hex digits of the genesis block hash, `000000000019d6689c085ae165831e93` on mainnet, then a P2PKH (`1`), P2SH-P2WPKH (`3`) or P2WPKH (`bc1q`) address |
| `value` | Base64 of 65 bytes: a header byte, then `r` and `s` |

The signer signs the double SHA-256 of the length-prefixed magic text and the length-prefixed
statement, each length a Bitcoin CompactSize:

```text
digest = SHA-256(SHA-256(0x18 || "Bitcoin Signed Message:\n" || CompactSize(len(S)) || S))
```

The header byte says how to rebuild the address: 27 to 30 a P2PKH address of the uncompressed key,
31 to 34 of the compressed key, 35 to 38 P2SH-P2WPKH, 39 to 42 P2WPKH. The recovery ID is the
header minus 27, modulo 4. To check a signature:

1. Recover the public key from `r`, `s` and the recovery ID over `digest`.
2. Build the address the header names from that key, on the network the chain reference names.
   Electrum, and wallets such as Sparrow that offer its format, sign for a P2SH-P2WPKH or P2WPKH
   address with the compressed-key headers 31 to 34. With one of those headers and a signer whose
   address is P2SH or version 0 Bech32, build that P2SH-P2WPKH or P2WPKH address from the
   compressed key. The key is the one recovered, so this admits no other signer.
3. Compare it with the signer's address.

The checker verifies `bip137` on mainnet and testnet3. Four examples sign from the same key: with
a P2PKH, a P2SH-P2WPKH and a P2WPKH address, and with Electrum's header for the P2WPKH address.

The signer can be a P2PKH address. The `bip122` CAIP-10 namespace page, a draft, leaves legacy
addresses out because they do not derive from extended keys. CAIP-10 itself, which is final, gives
a P2PKH address as its Bitcoin example, and Counterparty assets, the Rare Pepes among them, sit
mostly at P2PKH addresses.

## Bitcoin: BIP 322

| Field | Value |
| --- | --- |
| `signer` | A Bitcoin CAIP-10 account, as for `bip137` |
| `value` | A BIP-322 signature, simple or full, in the BIP's Base64 encoding |

The message is the statement bytes. BIP 322 hashes it as a tagged hash, with the tag
`BIP0322-signed-message`, puts the hash in a virtual `to_spend` transaction whose output pays the
signer's address, and signs a `to_sign` transaction that spends it. A reader checks a signature by
running the address's script, as the BIP sets out. For a P2PKH address, BIP 322 allows the legacy
format, and a record uses `bip137` for it. The checker has no Bitcoin script interpreter and reports
`bip322` as not checked.

## Solana

| Field | Value |
| --- | --- |
| `signer` | `solana:` and the genesis hash's first 32 characters, `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` on mainnet, then the address ([Solana CAIP-10](https://namespaces.chainagnostic.org/solana/caip10)) |
| `value` | The 64-byte Ed25519 signature, in Base58 |

A Solana address is the Base58 of a 32-byte Ed25519 public key. The signer signs one of two byte
strings, and a reader accepts either:

- the statement bytes as they are, which a wallet's `signMessage` signs;
- a version 1 off-chain message ([Anza, off-chain message signing](https://docs.anza.xyz/proposals/off-chain-message-signing)),
  which wallets with `solana:signOffchainMessage` sign:

```text
O = 0xff || "solana offchain" || 0x01 || 0x01 || the signer's 32-byte key || the statement bytes
```

`O` is the 16-byte signing domain, version 1, a signer count of 1, the one signer and the content,
which fills the rest. The two strings cannot be the same bytes: `O` starts with `0xff`, a statement
with `{`. A reader verifies `value` over each with the address as the key, under the
[Ed25519 rule](#ed25519), and the signature verifies when either holds. Version 0 of the off-chain
format, with an application domain and a length, is not accepted. The checker verifies both forms,
and an [example](../examples/valid/attestation.example-solana-offchain.v1-3.json) signs `O`.

## The 6529 chain

V1.3 has no scheme for the 6529 chain. A later profile version can add one once the chain
publishes its signing and grant format: the bytes a chain key signs, and how a wallet authorizes
that key. Until then a record carries no 6529 chain signature.

## DIDs: JWS, COSE and WebAuthn

These schemes check a signature against a key the signer publishes. `signer` is a `did:web` or
`did:key` DID, and `key_id` is the DID URL of the verification method that holds the key.

- A `did:key` holds its key in the identifier ([did:key](https://w3c-ccg.github.io/did-key-spec/)).
  For an Ed25519 key, the identifier is `z` and the Base58 of the bytes `0xed 0x01` and the
  32-byte key, and `key_id` is the DID, `#` and the same identifier.
- A `did:web` names a domain whose web server publishes the DID document
  ([did:web](https://w3c-ccg.github.io/did-method-web/)). The domain can change the document after
  a signature, and a reader that resolves it later can find another key. The institution resolves
  it once and takes the verification method `key_id` names, one of the document's
  `assertionMethod` keys. It writes that key in `public_key`, in did:key's multibase form: `z` and
  the Base58 of the multicodec prefix and the key, `0xed 0x01` for Ed25519. It writes the time
  it resolved the document in `verification.resolved_at`, a UTC time whose pattern takes a real
  month and day and a time from 00:00:00 to 23:59:59. Both are required for a
  `did:web` signer and refused for a `did:key` one. A reader verifies the signature against
  `public_key`, so the verdict does not change when the document does. That the document named the
  key at `resolved_at` is the institution's word, as an `erc1271` result is at its block.

Each Base64url value in these schemes is unpadded and in its canonical form. Text whose unused last
bits are not zero decodes to the same bytes as the canonical text.
[RFC 4648, section 3.5](https://www.rfc-editor.org/rfc/rfc4648#section-3.5) lets a decoder refuse
it, and a reader that refuses it and one that accepts it give one signature two verdicts. Here
such text makes the signature invalid. In
a COSE value, a CBOR argument written in more bytes than it needs, which the preferred
serialization of [RFC 8949, section 4.1](https://www.rfc-editor.org/rfc/rfc8949#section-4.1) never
writes, makes the signature invalid too. The order of map keys is not checked, since RFC 9052 does
not fix it.

### JWS

`value` is a JWS with a detached payload, `BASE64URL(header)..BASE64URL(signature)`, as
[RFC 7515, appendix F](https://www.rfc-editor.org/rfc/rfc7515#appendix-F) sets out. The payload is
the statement bytes. The protected header names `alg` and `kid`, which equals `key_id`, and has
neither `b64` nor `crit`: [RFC 7797](https://www.rfc-editor.org/rfc/rfc7797) requires `crit` to
list `b64` wherever `b64` appears, and the scheme defines no critical parameter. `alg` is one of:

- `Ed25519`, the fully specified Ed25519 of [RFC 9864](https://www.rfc-editor.org/rfc/rfc9864),
  or `EdDSA` ([RFC 8037](https://www.rfc-editor.org/rfc/rfc8037)), which RFC 9864 deprecates and
  which libraries still write. Both verify under the [Ed25519 rule](#ed25519).
- `ES256` ([RFC 7518](https://www.rfc-editor.org/rfc/rfc7518)) or `ES256K`
  ([RFC 8812](https://www.rfc-editor.org/rfc/rfc8812)).

A header with another `alg`, or none, makes the signature invalid. So does an `alg` that cannot
verify with the signer's key, such as `ES256` from an Ed25519 `did:key`. The header is a JSON object
in UTF-8 that names each member once. RFC 7515, section 4, lets a parser refuse a repeated name or
keep its last value, and two readers that choose differently give one record two verdicts. Here a
repeated name makes the signature invalid. The signed bytes are the ASCII of
`BASE64URL(header) || "." || BASE64URL(statement bytes)`.

### COSE

`value` is the unpadded Base64url of a CBOR `COSE_Sign1`, tagged 18 or untagged, whose payload is
`nil` ([RFC 9052, section 4.2](https://www.rfc-editor.org/rfc/rfc9052#section-4.2)). The protected
header holds `alg` (label 1), one of:

| `alg` | Algorithm |
| --- | --- |
| -19 | Ed25519, fully specified by RFC 9864 |
| -8 | EdDSA, which RFC 9864 deprecates; read as Ed25519 |
| -9 | ESP256, ECDSA over P-256 with SHA-256, fully specified by RFC 9864 |
| -7 | ES256, read here as ECDSA over P-256 with SHA-256, as Web Authentication uses it |
| -47 | ES256K, ECDSA over secp256k1 with SHA-256 |

`kid` (label 4) is the UTF-8 bytes of `key_id`, in the protected or the unprotected header. A label
in both headers makes the signature invalid, as RFC 9052, section 3, forbids it. A label is an
integer or a text string, as RFC 9052 defines labels, and a header with any other key makes the
signature invalid. The CBOR value `true` is such a key: it is not label 1, though some languages
compare it equal to 1. The scheme defines
no critical parameters, so a header with `crit` (label 2) makes the signature invalid, as does a
missing protected `alg`, another value, or an `alg` that cannot verify with the signer's key. The
signed bytes are the CBOR encoding of the `Sig_structure` `["Signature1", protected, h'', statement
bytes]`.

### WebAuthn

A passkey signs an assertion whose challenge is the 32 bytes of `statement_digest`.

A passkey prompt shows the site, never the challenge, so the signer does not see the statement as a
wallet that shows text does. A WebAuthn signature shows that the authenticator, after it verified
its user, signed the statement's digest at the origin the client data names. It does not show that
the holder read the statement. The institution relies on the page at that origin to have shown it,
and for a `did:key` signer the origin binds no one.

| Field | Value |
| --- | --- |
| `authenticator_data` | The authenticator data, in unpadded Base64url |
| `client_data_json` | The client data JSON, as the browser returned it, in unpadded Base64url |
| `value` | The assertion signature, in unpadded Base64url: 64 bytes for EdDSA, ASN.1 DER for ES256 |

The signed bytes are `authenticatorData || SHA-256(clientDataJSON)`, as
[Web Authentication, section 7.2](https://www.w3.org/TR/webauthn-2/#sctn-verifying-assertion)
defines. To check a signature:

1. Parse the client data, a JSON object in UTF-8 that names each member once; a repeated name makes
   the signature invalid, as it does in a JWS header. `type` is `webauthn.get`, `challenge` is the unpadded Base64url of
   `statement_digest`'s 32 bytes, and `origin` is an `https` origin. `crossOrigin`, when present,
   is `false`, and `topOrigin` is absent: an assertion from a frame under another top-level site
   ([Web Authentication level 3, section 7.2](https://www.w3.org/TR/webauthn-3/#sctn-verifying-assertion))
   is refused.
2. The first 32 bytes of the authenticator data, the RP ID hash, are the SHA-256 of the origin's
   host or of a parent domain of it. The user-present and user-verified flags are set and the
   attested-credential flag clear, and the extension flag is set when extension data follows the
   first 37 bytes, and only then.
3. For a `did:web` signer, the origin's host is the DID's domain.
4. Verify `value` over the signed bytes with the key `key_id` names: the `did:key`'s own key, or a
   `did:web` signer's `public_key`.

The checker runs every step for an Ed25519 key, from a `did:key` or a `did:web` signer's
`public_key`.
