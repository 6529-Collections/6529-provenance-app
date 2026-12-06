# Attestations

A third party, such as an artist, an estate or an authenticator, gets its statement into the record
in one of three ways. Only a registry's owner and its publisher keys write to it, so each way goes
through the institution or through a registry of the third party's own.

## 1. A signed statement the institution holds

The third party signs a statement, and the institution publishes a
[PRV_ATTESTATION](families/PRV_ATTESTATION.md) that contains it. The statement says everything the
signature vouches for, so it means the same in every registry and on every chain that holds it.

From V1.1, a statement has the format `PRV_STATEMENT_V2`:

| Field | Meaning |
| --- | --- |
| `format` | `PRV_STATEMENT_V2` |
| `claim` | What the signer asserts: `artist_statement`, `authentication`, `rights_grant`, `lender_confirmation`, `claim` or `co_signature`. It equals the record's `kind`, which the checker compares (`ATTESTATION_CLAIM`). |
| `text` | The statement's words, as a language map |
| `about` | What the statement is about, each item a record reference `{registry, subject}` with `version` and `digest` when it concerns one version, or a URI such as a CAIP-19 token |
| `issued_at` | When the signer issued it |

`about` names each referent absolutely. A reference such as `{record_type, local_id}` means a
subject only inside the registry that holds it. Read in two registries that each hold that local
ID, the same signed bytes name two different works, so the V1.1 and V1.2 schemas refuse it in a
statement. When the signature concerns what
one version says, such as a rights grant for a catalogue entry as written, the reference pins
`version` and `digest`. `claim` is signed too, so a declaration that recognizes a signer only for
some kinds ([PRV_REGISTRY](families/PRV_REGISTRY.md)) applies to what the signer signed, not to
what the institution filed it as.

`statement_digest` is `keccak256:` followed by the Keccak-256 of the RFC 8785 bytes of
`body.statement`.

Under the `eip712` scheme, the signer signs this EIP-712 typed data:

```text
domain:  EIP712Domain(string name,string version)
         name = "ProvenanceStatement", version = "2"
message: ProvenanceStatement(string format,string claim,string text,string about,string issuedAt,bytes32 statementDigest)
```

Each message field comes from `body.statement`, so a wallet shows the signer what they sign:

| Field | Value |
| --- | --- |
| `format` | `statement.format`, `PRV_STATEMENT_V2` |
| `claim` | `statement.claim`, such as `artist_statement` |
| `text` | The RFC 8785 serialization of `statement.text`, as a string, such as `{"en":"..."}` |
| `about` | The RFC 8785 serialization of `statement.about`, as a string |
| `issuedAt` | `statement.issued_at`, as written |
| `statementDigest` | The 32 bytes of `statement_digest` |

RFC 8785 leaves characters outside ASCII unescaped, so the signer reads the text in its own
script. The strings hold the whole statement, and `statementDigest` binds the same bytes as one
hash that a co-attestation matches on. A referent appears to the signer as a registry and a
subject ID, so the text names the work in words the signer recognizes.

The domain has no `chainId` and no `verifyingContract`, so one signature serves every registry
and chain that holds the statement. The statement's own references say which registry and chain
each referent is on. The signed hash is
`keccak256(0x1901 || domainSeparator || hashStruct(message))`, where `hashStruct` hashes each
string as the Keccak-256 of its UTF-8 bytes, as EIP-712 defines. `signature.value` is the 65-byte
`r || s || v` signature as hex, and `signature.signer` the signer's CAIP-10 account. `v` is 27 or
28, or 0 or 1 as some signers write it. The checker rejects a high-`s` signature and any other
`v`.

The other schemes:

| Scheme | What it signs | What `verification` means |
| --- | --- | --- |
| `eip191` | The 32-byte digest as an Ethereum personal message | ecrecover of the signer |
| `erc1271` | The EIP-712 hash above, checked by the signer contract's `isValidSignature` | Valid at `at_block` only, since a Safe's signers change. `at_block` is required. |
| `jws`, `cose`, `c2pa` | Per their own specifications; V1.3 fixes the bytes of `jws` and `cose` | Per the scheme |
| `document_scan` | Nothing machine-checkable: a scan of a wet-ink signature | Evidence without a checkable signature; the result is `not_verifiable` |

The V1.1 and V1.2 schemas require `not_verifiable` for a `document_scan`; the V1.0 schema allows any
result. The checker in this repository verifies `eip712` signatures and checks
`verification.result` against them. It reports the other schemes as not checked, and their `verification.result` with
them ([gaps.md](gaps.md#attestation-signatures)).

The V1.3 schemas let a signer hold its key on Tezos, Bitcoin or Solana, or publish it
through a `did:web` or `did:key` DID. They add the schemes `tezos`, `bip137`, `bip322`, `solana`
and `webauthn`, and fix the bytes `jws` and `cose` sign.
[signature-schemes.md](signature-schemes.md) gives each scheme's signed bytes, its checks and its
standard. For V1.3 records, the checker also verifies `tezos` with a `tz1` key, `bip137`, `solana`,
and `jws`, `cose` and `webauthn` with an Ed25519 key, from a `did:key` or from the `public_key` a
`did:web` signature carries.

The registry declaration lists the external keys the institution recognizes, and for which kinds
([PRV_REGISTRY](families/PRV_REGISTRY.md)). That list counts only in a declaration the registry's
owner published ([who may set trust policy](families/PRV_REGISTRY.md#who-may-set-trust-policy)).
A valid signature shows who signed and what they signed. A reader decides whether to trust the
signer from that list and the owner's history.

### V1.0 statements

A `PRV_ATTESTATION_V1.0` statement is `{text, about, issued_at}`, signed under domain version `"1"`
as `ProvenanceStatement(string text,string about,string issuedAt,bytes32 statementDigest)`. Its
`about` may be relative to the registry that holds it, and its signer signed no kind. Its
signature shows who signed those words, and nothing more: the referent it names relative to a
registry, and the kind the institution files it as, are the institution's statements, not the
signer's. The checker verifies the signature and reports the referent and kind as not checked. A
reader displays such a statement with that caveat and does not treat it as the signer
authenticating a particular work.

## 2. A registry of the third party's own

An estate, lab or authenticator deploys the same registry code and publishes its own records. The
institution links to them with a [PRV_RELATION](families/PRV_RELATION.md) of kind
`corroborates`, `disputes` or `same_as`, pinned by digest. A registry deployment cost 35,597,355
gas on Sepolia, which is a real barrier for one person.

## 3. Co-attestation by digest

Two parties publish attestations with the same `statement_digest`, each in a registry of its own.
A reader finds agreement by matching digests, with no coordination between the registries.
