# PRV_REGISTRY

A `PRV_REGISTRY` record is the registry declaration: who runs the registry and how to read it. The
schema is `PRV_REGISTRY_V1.2`. The Sepolia Museum registry's declaration follows
`PRV_REGISTRY_V1.1`, and the earlier Sepolia Museum profile registry's follows `PRV_REGISTRY_V1.0`.
The proposed `PRV_REGISTRY_V1.3` recognizes signers on any chain ([V1.3](../README.md#v13-proposed)),
as [`registry-declaration.example-signers.v1-3.json`](../../examples/valid/registry-declaration.example-signers.v1-3.json)
shows.

The only kind is `declaration`.

Each registry has one subject, with local ID `declaration`. A new version replaces the declaration.

`effective_at` is when this version of the declaration takes effect.

## Body

| Field | Required | Meaning |
| --- | --- | --- |
| `name` | yes | The registry's name, as a language map |
| `registry` | yes | This registry, as a CAIP-10 account ID. The checker compares it with the registry the version is read from. Under V1.3, an `eip155` account ([core.md](../core.md#tokens-and-accounts)). |
| `ns` | yes | The subject namespace. Equals `subject.ns`. |
| `subject_derivation` | yes | `v1` ([subject-ids.md](../subject-ids.md)) |
| `profile_version` | yes | `PRV_PROFILE_V1.2`, the version the declaration follows (`PRV_PROFILE_V1.1` and `PRV_PROFILE_V1.0` under the earlier schemas, `PRV_PROFILE_V1.3` under the proposed ones) |
| `label_lang` | yes | The language of the registry's on-chain labels, which carry no language tag |
| `keys` | no | Which owner and publisher keys belong to which agents |
| `aliases` | no | The institution's own record types, each mapped to a family, a kind and its subject prefix |
| `canonicalization_aliases` | no | Canonicalization literals the registry used before the profile, each mapped to a profile canonicalization |
| `recognized_signers` | no | External keys the institution accepts for attestations, with the kinds each signs for. Under V1.3, a signer is a CAIP-10 account on any chain, or a `did:web` or `did:key` DID. |
| `predecessor`, `successor` | no | The registries before and after this one |

A key's role is `owner` or `publisher`. A Safe that owns the registry is its owner key; the Safe's
signers are its own state, which a `PRV_OBSERVATION` records
([recording.md](../recording.md#a-safes-signers)).

## Aliases

An alias tells a generic reader how to read subjects under an institution's own record types. A
subject's record type is fixed by its first version, so a registry that already holds such
subjects cannot move them to profile families.
[`registry-declaration.sepolia-museum.json`](../../examples/valid/registry-declaration.sepolia-museum.json)
maps the Sepolia Museum registry's 11 record types to families and its `LF_NORMALIZED`
canonicalization to `RAW_BYTES_LF`. An aliased payload keeps its own schema. The alias gives its
family and kind; the payload does not become a conforming profile payload.

## Who may set trust policy

`keys`, `aliases`, `canonicalization_aliases`, `recognized_signers`, `predecessor` and `successor`
tell a reader whom to trust and how to read the registry. They count only when the registry's
owner published the declaration version. A publisher key can publish any registered record type, a
declaration included, so without this rule a key the owner gave for cataloguing could name new
trusted signers.

"The owner" means the owner in effect at the declaration version's `RecordPublished` event, with
events ordered by block number, then transaction index, then log index. An `OwnerChanged` event
earlier in that order has taken effect; one later has not. A block number alone does not decide
it: an ownership change and a declaration can share a block, and the registry's owner log records
only the block's timestamp, which they share. The ordered logs decide it, as the registry's
[integrator guide](https://github.com/6529-Collections/6529-provenance/blob/main/docs/integrators.md#what-needs-the-logs)
says for owner actions in the block of an ownership change.

The declaration in effect for a record is the latest declaration version whose `RecordPublished`
event comes before the record's own event in the same order. A version that the owner did not
publish still counts for its descriptive fields, such as `name` and `label_lang`. Its trust-policy
fields are ignored: the trust policy in effect is that of the latest earlier version the owner did
publish, or none if no such version exists.

### Example

The owner Safe A hands the registry to Safe B. Three things happen in block 1,000:

| Transaction index | Log index | Event |
| --- | --- | --- |
| 4 | 11 | `RecordPublished`: declaration version 3, publisher A |
| 7 | 2 | `OwnerChanged`: A to B, as B calls `acceptOwnership` |
| 7 | 5 | `RecordPublished`: declaration version 4, publisher B, in the same Safe transaction |
| 9 | 0 | `RecordPublished`: declaration version 5, publisher K, a publisher key |

- Version 3 counts: A was the owner at (1,000, 4, 11).
- Version 4 counts: the change to B at (1,000, 7, 2) comes before (1,000, 7, 5), so B was the owner.
- Version 5's trust policy does not count: K was never the owner. A record published after it is
  read with version 5's name and labels and version 4's trust policy.

A reader that compared the publisher with the owner at the end of block 1,000 would wrongly reject
version 3, since by then the owner was B.

The registry's own state comes first. The owner the registry reports, the publisher keys it
authorizes (`isPublisher`) and the successor it records (`declareSuccessor`) hold over what a
declaration says about them. The declaration names who holds them and supplies what the registry
cannot hold, such as aliases.

The checker compares the envelope's `publisher` and `owner` and reports `DECLARATION_AUTHORITY`
when they differ. It reads no chain, so it lists the owner at the event position among the facts
it cannot establish, and without `publisher` and `owner` it reports the authority as not checked
([conformance.md](../conformance.md#checking-against-the-chain)).
