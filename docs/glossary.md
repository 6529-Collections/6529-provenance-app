# Glossary

Each idea in this repository has one name, the term in the first column below. Pages, JSDoc,
comments, error messages and the profile use that name, and [WRITING.md](WRITING.md) gives the
reason. Terms for the registry follow the contract repository's
[glossary](https://github.com/6529-Collections/6529-provenance/blob/main/docs/glossary.md).

## The registry

| Term             | Meaning                                                                                                                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registry         | One deployed `ProvenanceRegistry` contract. Each institution has its own.                                                                                                                                             |
| Institution      | The museum, collection or archive that deploys a registry and publishes to it.                                                                                                                                        |
| Owner            | The account that controls a registry, normally the institution's Safe. One at a time.                                                                                                                                 |
| Safe             | The multisig wallet that owns a registry. Its signers approve each owner action.                                                                                                                                      |
| Publisher key    | An account the owner authorizes to open releases, publish and seal. It cannot delete, register or manage keys.                                                                                                        |
| Subject          | The thing a record is about, named by a 32-byte subject ID.                                                                                                                                                           |
| Record           | What the institution says about a subject. On-chain it is a sequence of versions.                                                                                                                                     |
| Version          | One published state of a record: content hash, schema, locations, label, publisher and times. Numbered from 1 per subject.                                                                                            |
| Release          | A numbered batch of versions, opened, filled and sealed, with a manifest.                                                                                                                                             |
| Record type      | The kind of record, such as `PRV_ENTITY`. Fixed for a subject by its first version.                                                                                                                                   |
| Schema           | The JSON Schema a record's content follows, named by a literal such as `PRV_ENTITY_V1.0`.                                                                                                                             |
| Canonicalization | The rule that turns content into the exact bytes that are hashed, such as `RFC8785_JCS`.                                                                                                                              |
| Literal          | The printable ASCII name of a schema, record type or canonicalization. Its ID is `keccak256` of the literal.                                                                                                          |
| Content hash     | The algorithm, digest and canonicalization of a version's content.                                                                                                                                                    |
| Location         | Where the content can be fetched: an IPFS CID, an Arweave transaction ID, or both.                                                                                                                                    |
| CID              | An IPFS content identifier. The registry stores it in binary CIDv1 form. A raw CID covers the bytes themselves.                                                                                                       |
| Label            | An optional title of up to the build's limit, 128 bytes on every known build, readable without fetching the content. The contract does not check that it is UTF-8; the declaration's `label_lang` gives its language. |
| Deletion         | The owner's removal of a version's CID, Arweave ID and label from state. The version's hashes and lineage stay, marked deleted.                                                                                       |

## The package

| Term              | Meaning                                                                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Match             | Verdict `match`: the fetched bytes hash to the digest the registry holds, are in canonical form, and the version's CID addresses them or is absent. It says nothing about whether the content is true. |
| Content match     | `contentVerified`: the fetched bytes hash to the digest and are in canonical form, whatever the CID. Verdicts `match`, `cid-unchecked` and `cid-mismatch`.                                             |
| Current version   | A subject's newest version that is not deleted, as `current`, `findCurrent` and `readCurrentVersion` find it.                                                                                          |
| Member match      | Verdict `member-match`: the canonical form of one JSON member hashes to the digest. The rest of the file is unchecked.                                                                                 |
| Scope             | What a check covers: `whole`, the fetched bytes, or `member`, the JSON value at one pointer.                                                                                                           |
| Envelope          | The wrapper some institutions serve around a payload, with fields that repeat the version. A member match leaves it unchecked.                                                                         |
| SafeTx            | A Safe transaction: the call, the nonce and the gas fields the signers sign under EIP-712.                                                                                                             |
| Governance SafeTx | A SafeTx to the registry from its owner Safe: a registration, a key change, a deletion, a freeze, a successor or an ownership change.                                                                  |
| Sender            | The code a caller injects to send a publisher key's transactions. The package holds no key.                                                                                                            |
| Plan              | The transactions a release is split into, each within the calldata limit and the gas limit.                                                                                                            |
| Vector            | A JSON input and output in `vectors/` that a second implementation checks itself against.                                                                                                              |
| Locations file    | A JSON file that says where to fetch content that is not on IPFS. It decides where bytes come from, never whether they match.                                                                          |
| Export            | An optional module that writes profile records in a museum or archive standard: Linked Art, IIIF, LIDO or PREMIS. It reads payloads the caller has already checked.                                    |
| Entry point       | A path the package can be imported from. The main one is `@6529-collections/provenance-core`; each export has its own, such as `/linked-art`.                                                          |

## The profile

| Term              | Meaning                                                                                                                                             |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Profile           | The draft set of record types, schemas, canonicalizations and rules in `profile/`.                                                                  |
| Family            | One of the profile's nine record types, such as `PRV_ENTITY`, with its schema and its list of kinds.                                                |
| Kind              | A value from a family's list, such as `work` or `condition`. A subject's kind does not change.                                                      |
| Payload           | The JSON a profile record hashes and publishes.                                                                                                     |
| Namespace, `ns`   | The institution's prefix in every subject-ID preimage, such as `6529networkmuseum`.                                                                 |
| Preimage          | The string a subject ID is the Keccak-256 of: `ns`, `.subject.`, the lowercased record type, `.v1:` and the local ID.                               |
| Local ID          | The institution's own identifier for a subject, such as an accession number. Never reused.                                                          |
| Sealed record     | A record whose body is held off-chain. It has a full payload and a stub.                                                                            |
| Full payload      | A sealed record's complete payload, with its body and a secret salt. It stays off-chain.                                                            |
| Stub              | The public payload of a sealed record. It carries `sealed.digest`, the SHA-256 of the full payload, and no salt.                                    |
| Salt              | 16 random bytes inside a payload, so that its digest cannot be confirmed by guessing the rest.                                                      |
| Disclosure        | The institution showing a sealed record's full payload to someone, who checks it against `sealed.digest`.                                           |
| Vocabulary term   | A URI from a controlled vocabulary, such as a Getty AAT concept, in a V1.2 `classified_as`, `materials`, `techniques` or `role_classified_as` list. |
| Vocabulary policy | The JSON file the optional vocabulary checks measure records against: which authorities, roles and licences the institution uses.                   |
| JSON-LD context   | An optional file that lets a JSON-LD processor read a payload as linked data, without changing its bytes.                                           |

## Words we do not use

| Instead of                           | Write                                                             | Why                                                                              |
| ------------------------------------ | ----------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| verified, on its own                 | a match, or a member match with its pointer                       | A member match leaves the rest of the file unchecked                             |
| immutable record, permanently stored | what stays and where                                              | The owner can delete a version's locations; the claim needs its limit            |
| retract, retraction                  | delete, deletion                                                  | The registry has one removal operation                                           |
| erase                                | delete, and say what remains                                      | A blockchain keeps its history; nothing is erased                                |
| tombstoned                           | deleted                                                           | One word for one state                                                           |
| trustless                            | name what a reader does not have to trust, and what they still do | Readers still trust the RPC endpoint and the owner's keys                        |
| private, for a sealed body           | sealed, and who can read it                                       | The institution can disclose the full payload, and each recipient can pass it on |
| NFT registry                         | registry                                                          | The registry holds records about works; it holds no tokens                       |
