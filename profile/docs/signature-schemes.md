# Signature schemes

Under the proposed V1.3 schemas, a third party signs an attestation's statement with an Ethereum
account or with a key on Tezos, Bitcoin, Solana or the 6529 chain. It can also sign with a key it
publishes through a DID. Each scheme fixes the bytes its signer signs, the steps that check them
and the standard they follow, so two readers give one record the same verdict. Rare Pepe holders,
for example, sign in the format their Counterparty wallets already write.

The V1.3 schemas are a proposal that no registry has registered ([V1.3](README.md#v13-proposed)).
The statement and the `eip712`, `eip191` and `erc1271` schemes are those of
[attestations.md](attestations.md), and V1.3 keeps them, with `c2pa` and `document_scan`.

## The bytes a signer signs

The statement bytes are the RFC 8785 serialization of `body.statement`, in UTF-8: the bytes
`statement_digest` hashes. They hold the statement's format, claim, text, referents and issue time,
so a wallet that shows a message as text shows the signer the whole statement. Every scheme below
signs them, wrapped as its standard requires, except `6529chain`, which signs the statement's
32-byte EIP-712 hash, the one the `eip712` scheme signs. The statement of the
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
| `solana` | A Solana CAIP-10 account | The statement bytes | [RFC 8032](https://www.rfc-editor.org/rfc/rfc8032) Ed25519 |
| `6529chain` | The Ethereum account whose grant authorized the key | The statement's EIP-712 hash | SEC 1 ECDSA, Ed25519 under ZIP-215, or BLS12-381, with an [EIP-712](https://eips.ethereum.org/EIPS/eip-712) grant |
| `jws` | A `did:web` or `did:key` DID | The JWS signing input over the statement bytes | [RFC 7515](https://www.rfc-editor.org/rfc/rfc7515) |
| `cose` | A `did:web` or `did:key` DID | The COSE `Sig_structure` over the statement bytes | [RFC 9052](https://www.rfc-editor.org/rfc/rfc9052) |
| `webauthn` | A `did:web` or `did:key` DID | Authenticator data and the hash of client data whose challenge is `statement_digest` | [Web Authentication](https://www.w3.org/TR/webauthn-2/) |

A CAIP-10 account is `namespace:reference:address` ([CAIP-10](https://standards.chainagnostic.org/CAIPs/caip-10)).
The schema takes the namespace, reference and address forms CAIP-10 gives, and an `eip155` account
in lower case. Each scheme's schema rule names the namespace its signer uses. The fields a scheme
does not use are refused: `public_key` outside `tezos` and `6529chain`, `key_type` and `grant`
outside `6529chain`, `key_id` outside `jws`, `cose` and `webauthn`, and `authenticator_data` and
`client_data_json` outside `webauthn`.

V1.3 defines no scheme for keys on other chains, such as Cardano, Flow, Aptos, Sui, NEAR or the
Cosmos chains. A declaration can name such an account as a recognized signer, and no attestation
can carry its signature until a later version adds the chain's scheme.

`verification.result` is `valid` when the institution's check passed. The checker verifies `tezos`
with a `tz1` key, `bip137`, `solana`, and `jws`, `cose` and `webauthn` with an Ed25519 `did:key`,
and compares `verification.result` with its own verdict. It reports the other schemes and forms as
not checked, under `SIGNATURE_SCHEME` with the reason ([conformance.md](conformance.md#not-checked-codes)).
Eight V1.3 examples sign under these schemes, with published test keys, through
`@noble/curves` 1.9.1, a second implementation. The checker verifies each one.

Ed25519 here is RFC 8032's verification, with one more rule: a public key of small order, whose
multiple by 8 is the identity, is refused. No secret key stands behind such a key, and the
cofactored equation of RFC 8032 accepts a signature of it over any message. The rule applies to
the `solana`, `tezos`, `jws`, `cose` and `webauthn` schemes.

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
Tezos wallet connection's [signing guide](https://octez-connect.tezos.com/guides/sign-payload), and
the `"Tezos Signed Message: "` prefix is the convention [Taquito](https://taquito.io/docs/25.2.0/signing)
gives. No TZIP standardizes off-chain messages yet: TZIP-31 and TZIP-32 are drafts.

To check a signature:

1. Decode `public_key`, with the prefix the address's type names.
2. Compare the address with the Base58Check of the address prefix and the BLAKE2b-160 of the key.
3. Build `M` from the statement bytes and hash it: `h = BLAKE2b-256(M)`.
4. Verify `value` over `h`: Ed25519 ([RFC 8032](https://www.rfc-editor.org/rfc/rfc8032)) for `tz1`,
   ECDSA over secp256k1 for `tz2`, ECDSA over P-256 for `tz3`, each signature `r || s`.

The [Tezos example](../examples/valid/attestation.example-tezos.v1-3.json) states its text in English
and Japanese, with one character outside the Basic Multilingual Plane. The checker verifies `tz1`
signatures. For `tz2` and `tz3` it runs steps 1 and 2, and reports the signature as not checked.

## Bitcoin: BIP 137

`bip137` is the signed-message format of Bitcoin Core's `signmessage`, which Counterparty wallets
write for their addresses. It is the scheme for the holders of Counterparty assets such as the Rare
Pepes.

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
3. Compare it with the signer's address.

The checker verifies `bip137` on mainnet and testnet3. Three examples sign from the same key with
a P2PKH, a P2SH-P2WPKH and a P2WPKH address.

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

A Solana address is the Base58 of a 32-byte Ed25519 public key. The signer signs the statement
bytes as they are, which is what a wallet's message signing does with the bytes it receives. A
reader verifies `value` over the statement bytes with the address as the key, under RFC 8032. The
checker verifies it.

## The 6529 chain

A 6529 chain key signs on behalf of the Ethereum wallet whose EIP-712 grant authorized it. The
signer is that wallet, and the record carries the key and the grant.

| Field | Value |
| --- | --- |
| `signer` | The wallet, as an `eip155` CAIP-10 account |
| `key_type` | `secp256k1` or `ed25519` for a user key, `bls12_381` for a validator key |
| `public_key` | The key as `0x` and hex: 33 bytes compressed for secp256k1, 32 bytes for Ed25519, 48 bytes compressed G1 for BLS12-381 |
| `value` | The signature as `0x` and hex: 64 bytes `r \|\| s` with low `s` for secp256k1, 64 bytes `R \|\| S` for Ed25519, 96 bytes compressed G2 for BLS12-381 |
| `grant.typed_data` | The EIP-712 typed data the wallet signed to grant the key: `types`, `primaryType`, `domain` and `message`, in the form `eth_signTypedData_v4` takes |
| `grant.value` | The wallet's 65-byte signature over the grant, as `0x` and hex |
| `grant.at_block` | For a contract wallet, the block at which its ERC-1271 check holds |

The key signs the statement's EIP-712 hash, the 32 bytes the `eip712` scheme signs. To check a
signature:

1. Hash `grant.typed_data` under EIP-712, and check that `grant.value` is the wallet's signature of
   that hash: by recovery for an account with a key, by ERC-1271's `isValidSignature` at
   `grant.at_block` for a contract wallet.
2. Check that the grant's message names `public_key` and `key_type`.
3. Verify `value` over the statement's EIP-712 hash with `public_key`, by the key's type:
   - `secp256k1`: ECDSA ([SEC 1](https://www.secg.org/sec1-v2.pdf)), with low `s`;
   - `ed25519`: Ed25519 under the [ZIP 215](https://zips.z.cash/zip-0215) validation rules;
   - `bls12_381`: BLS with the ciphersuite `BLS_SIG_BLS12381G2_XMD:SHA-256_SSWU_RO_POP_` of the
     [IETF BLS signature draft](https://datatracker.ietf.org/doc/draft-irtf-cfrg-bls-signature/).

The 6529 chain's grant type is not published, so the member of the grant's message that holds the
key is an open question, and step 2 is not yet defined to the byte. The checker reports
`6529chain` as not checked.

## DIDs: JWS, COSE and WebAuthn

These schemes check a signature against a key the signer publishes. `signer` is a `did:web` or
`did:key` DID, and `key_id` is the DID URL of the verification method that holds the key.

- A `did:key` holds its key in the identifier ([did:key](https://w3c-ccg.github.io/did-key-spec/)).
  For an Ed25519 key, the identifier is `z` and the Base58 of the bytes `0xed 0x01` and the
  32-byte key, and `key_id` is the DID, `#` and the same identifier.
- A `did:web` names a domain whose web server publishes the DID document
  ([did:web](https://w3c-ccg.github.io/did-method-web/)). The reader fetches it and takes the
  verification method `key_id` names. The domain can change the document later, so a reader states
  when it resolved the key.

### JWS

`value` is a JWS with a detached payload, `BASE64URL(header)..BASE64URL(signature)`, as
[RFC 7515, appendix F](https://www.rfc-editor.org/rfc/rfc7515#appendix-F) sets out. The payload is
the statement bytes. The protected header names `alg` and `kid`, which equals `key_id`, and sets
neither `b64` to false nor `crit`. `alg` is `EdDSA` ([RFC 8037](https://www.rfc-editor.org/rfc/rfc8037))
or `ES256` ([RFC 7518](https://www.rfc-editor.org/rfc/rfc7518)). It can also be `ES256K`
([RFC 8812](https://www.rfc-editor.org/rfc/rfc8812)). A header with another `alg`, or none, makes
the signature invalid. The signed bytes are the
ASCII of `BASE64URL(header) || "." || BASE64URL(statement bytes)`.

### COSE

`value` is the unpadded Base64url of a CBOR `COSE_Sign1`, tagged 18 or untagged, whose payload is
`nil` ([RFC 9052, section 4.2](https://www.rfc-editor.org/rfc/rfc9052#section-4.2)). The protected
header holds `alg` (label 1): -8 for EdDSA, -7 for ES256 or -47 for ES256K. `kid` (label 4) is the
UTF-8 bytes of `key_id`, in the protected or the unprotected header. The scheme defines no
critical parameters, so a header with `crit` (label 2) makes the signature invalid, as does a
missing protected `alg` or another value. The signed bytes are the CBOR encoding of the
`Sig_structure` `["Signature1", protected, h'', statement bytes]`.

### WebAuthn

A passkey signs an assertion whose challenge is the 32 bytes of `statement_digest`.

| Field | Value |
| --- | --- |
| `authenticator_data` | The authenticator data, in unpadded Base64url |
| `client_data_json` | The client data JSON, as the browser returned it, in unpadded Base64url |
| `value` | The assertion signature, in unpadded Base64url: 64 bytes for EdDSA, ASN.1 DER for ES256 |

The signed bytes are `authenticatorData || SHA-256(clientDataJSON)`, as
[Web Authentication, section 7.2](https://www.w3.org/TR/webauthn-2/#sctn-verifying-assertion)
defines. To check a signature:

1. Parse the client data. `type` is `webauthn.get`, `challenge` is the unpadded Base64url of
   `statement_digest`'s 32 bytes, and `origin` is an `https` origin.
2. The first 32 bytes of the authenticator data, the RP ID hash, are the SHA-256 of the origin's
   host or of a parent domain of it. The user-present flag is set and the attested-credential flag
   clear, and the extension flag is set when extension data follows the first 37 bytes, and only
   then.
3. For a `did:web` signer, the origin's host is the DID's domain.
4. Verify `value` over the signed bytes with the key `key_id` names.

The checker runs every step for a `did:key` Ed25519 key. For a `did:web` signer it checks the
fields, the client data and the origin, and reports the signature as not checked, because the key
is on the network.
