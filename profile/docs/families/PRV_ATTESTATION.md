# PRV_ATTESTATION

A `PRV_ATTESTATION` record carries a third party's signed statement, which the institution holds and
has verified. The schema is `PRV_ATTESTATION_V1.2`, which keeps V1.1's statements; `PRV_ATTESTATION_V1.0` statements are
described in [attestations.md](../attestations.md#v10-statements).
`PRV_ATTESTATION_V1.3` keeps the statement and adds signature schemes for keys on
Tezos, Bitcoin and Solana and for DIDs ([signature-schemes.md](../signature-schemes.md)).

The kinds are `artist_statement`, `authentication`, `rights_grant`, `lender_confirmation`, `claim`
and `co_signature`.

Each statement is one subject. A withdrawal is a new version with `status: withdrawn` and the
signer's signed withdrawal as evidence.

`effective_at` is when the institution publishes the statement.

`assertion.mode` is `reported`. The institution says it holds the statement and verified the
signature. It does not say the statement is true. Endorsing it is a separate
[PRV_DECISION](PRV_DECISION.md).

## Body

| Field | Required | Meaning |
| --- | --- | --- |
| `statement` | yes | `{format, claim, text, about, issued_at}`: what the third party signed, naming each referent by registry and subject ID or by URI |
| `statement_digest` | yes | `keccak256:` and the Keccak-256 of the RFC 8785 bytes of `statement` |
| `signature` | yes | `{scheme, signer, value, at_block}`. Under V1.3 also `public_key`, `key_id`, `authenticator_data` and `client_data_json`, each for the schemes that use it ([signature-schemes.md](../signature-schemes.md)). |
| `verification` | yes | `{result, method, at_block}`: what the institution checked. Under V1.3 also `resolved_at`, when it resolved a `did:web` signer's DID document, a UTC time on a real month and day from 00:00:00 to 23:59:59, required for such a signer and refused otherwise ([signature-schemes.md](../signature-schemes.md#dids-jws-cose-and-webauthn)) |

[attestations.md](../attestations.md) defines the signed message and the schemes.

## Example

[`attestation.example-artist-statement.v1-1.json`](../../examples/valid/attestation.example-artist-statement.v1-1.json)
is an invented `PRV_STATEMENT_V2` statement signed by the first Foundry and Anvil test account, whose
private key is published with those tools. The checker recomputes the digest, recovers the signer
and compares the signed claim with the record's kind.
[`attestation.example-artist-statement.json`](../../examples/valid/attestation.example-artist-statement.json)
is the same text as a V1.0 statement.
