# Token index

A release manifest can map each token its records name to the subjects of those records. A reader
holding a token, such as an NFT's contract and token ID or a Counterparty asset, then finds the
records about it by reading one manifest per release, and fetches those records alone. The release
header commits to the manifest's bytes, so the map is as fixed as the release.

The map is part of the proposed V1.3 ([V1.3](README.md#v13-proposed)). No release carries one yet,
and the toolkit's `reconcileRelease` reads a manifest that has one as it reads any other.

## The `tokens` member

`tokens` is a member of the release manifest ([release manifest, version 1](../../docs/release-manifest.md)).
Version 1 allows members it does not define, and a reader of that version ignores them, so a
manifest with `tokens` keeps the kind `6529-provenance release manifest v1`.

A manifest of four of the examples, shown indented. The committed bytes of a manifest are its
RFC 8785 form:

```json
{
  "kind": "6529-provenance release manifest v1",
  "records": [
    {
      "digest": "0x56f657d09549c195f19045827c61a72e1fc4bae509aed41056d44bba4ce47e55",
      "subject_id": "0x90e892d13f5747eb14ae26ddc8d7142c8c250f507b2451df6fdd5292f084e6e4",
      "version": 1
    },
    {
      "digest": "0xacd75ea821f728d5cf77ed71855a6150b94670aa2f6fa6bddccdd6fe3a9aab29",
      "subject_id": "0xb25a1cc855730270e37183b76c9185462d655a0ecea9ddae005060c8a6dece94",
      "version": 1
    },
    {
      "digest": "0xc084c18b8baa9e9b50d520383fff054b33a538b597929844c62931572c1cc918",
      "subject_id": "0xca2d2a9343ca8ae989c46aabbbf4cd3783944214cb65cf7307bf388a0b37d2da",
      "version": 1
    },
    {
      "digest": "0x73f09ba3880a4af90f4312b506c084a32882ba283876b5876696c0ff3cb6e68f",
      "subject_id": "0x65f6e356201026107f8b2dfe7f70c13bcab8c66ffd2dd9521951202f1099d8c4",
      "version": 1
    }
  ],
  "tokens": {
    "counterparty:RAREPEPE": [
      "0x65f6e356201026107f8b2dfe7f70c13bcab8c66ffd2dd9521951202f1099d8c4",
      "0x90e892d13f5747eb14ae26ddc8d7142c8c250f507b2451df6fdd5292f084e6e4"
    ],
    "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031": [
      "0xca2d2a9343ca8ae989c46aabbbf4cd3783944214cb65cf7307bf388a0b37d2da"
    ]
  }
}
```

The rows are the Bitcoin attestation, the 1938 accession, CENTURY #31 and the RAREPEPE entity, all
V1.3 examples. The accession names no token, and the other three name the two tokens of the map.

| Part | Form |
| --- | --- |
| `tokens` | A JSON object |
| A key | A token: a CAIP-19 asset ID, which ends in a token ID, such as `eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031`, or a Counterparty asset as `counterparty:` and its name, such as `counterparty:RAREPEPE` ([core.md](core.md#tokens-and-accounts)) |
| A value | An array of one or more subject IDs, each `0x` and 64 lower-case hex digits, distinct and in ascending order |

Each subject ID is the `subject_id` of a row of the same manifest. A CAIP-19 asset type with no
token ID, such as a whole ERC-721 contract, is no key: the map indexes tokens.

The member is optional. A manifest that carries it lists every token the release's records name.
A manifest without it gives no index, and a reader looking for a token reads the release's
records. Whether V1.3 requires the member is a question for review
([V1.3](README.md#questions-for-review)).

## The tokens a record names

The tokens a version names are read from its payload, with the schema its `profile` names:

- each value the schema types as a URI reference that is a token in one of the two forms. These
  are an `about` entry, an evidence item's `ref`, an event's `objects` and `where`, a relation's
  `source` and `target`, a signed statement's `about`, and every other reference;
- in a `PRV_ENTITY`, each identifier of scheme `caip19` whose value is a CAIP-19 asset ID, and each
  of scheme `counterparty`, as `counterparty:` and its value.

Values under `ext`, and inside objects the schema leaves free, are not read, as for every rule of
the core ([core.md](core.md#extensions)). A sealed stub names only what it publishes. Tokens compare
as strings, exactly as written. A V1.3 schema takes an ERC-721 or ERC-1155 token's address in
lower case and its token ID in decimal, so one such token has one key. An ERC-20 has no token IDs,
and V1.3 refuses one. A record of an earlier
version that writes a token in another form is indexed under that form.

A subject is listed under a token when any version of it that the release holds names the token.

## A reader's check

1. Check the manifest against the release with `reconcileRelease`: its bytes against the header's
   `manifestHash`, its rows against the release's versions
   ([verifying.md](../../docs/verifying.md#releases-and-their-manifests)).
2. Check the form of `tokens`: each key a token in one of the two forms, each value a non-empty
   array of lower-case subject IDs in ascending order, each the `subject_id` of one of the rows.
3. To look a token up, fetch the versions of each subject the map lists under it, from the rows
   of that subject, and check each version's bytes against its row's digest. At least one of those
   versions names the token. A listed subject none of whose versions in the release names the
   token makes the map wrong, and the reader uses none of it.
4. A token's current records are the listed subjects whose current version names it. A subject can
   have a newer version in a later release, which that release's map lists or leaves out.

The map can still leave out a record that names a token. Only the release's every record shows
that it does not: for each row, each token the payload names lists that row's subject, and the map
has no other entry. An indexer that reads a whole release runs that check once.

The checker's `token_ids`, `token_map` and `token_map_errors` functions in
[`tools/check.py`](../tools/check.py) implement the rules above, and its self-test compares them with
[`vectors/tokens.json`](../vectors/tokens.json). The file gives the tokens of every valid example,
and eight manifests built from four examples. Two maps are right. Six are wrong: a token no record
names, a subject left out, subject IDs out of order, a subject that is no row's, an upper-case
subject ID and a contract in place of a token.
