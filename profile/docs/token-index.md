# Token index

A release manifest can map each token its records name to the subjects of those records. A reader
holding a token, such as an NFT's contract and token ID or a Counterparty asset, then finds the
records about it by reading one manifest per release, and fetches those records alone. The release
header commits to the manifest's bytes, so the map is as fixed as the release.

The map is part of V1.3 ([V1.3](README.md#v13)). No release carries one yet,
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
| A key | A token in its one key form ([Keys](#keys)): a CAIP-19 asset ID, which ends in a token ID, such as `eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031`, or a Counterparty asset as `counterparty:` and its name, such as `counterparty:RAREPEPE` ([core.md](core.md#tokens-and-accounts)) |
| A value | An array of one or more subject IDs, each `0x` and 64 lower-case hex digits, distinct and in ascending order |

Each subject ID is the `subject_id` of a row of the same manifest. A row can write its
`subject_id`'s hex in either case ([release manifest](../../docs/release-manifest.md#a-row)), and a
map value is in lower case, so a value matches a row after the row's `subject_id` is lower-cased.
A CAIP-19 asset type with no token ID, such as a whole ERC-721 contract, is no key: the map indexes
tokens.

The member is optional, and stays so under V1.3. Manifest version 1 cannot gain a required member
without a new `kind` ([a new version](../../docs/release-manifest.md#a-new-version)), and one
release can hold records of V1.1, V1.2 and V1.3. A manifest that carries the member lists every
token the release's records name, and a publisher includes it in every release whose records name
a token. A manifest without it gives no index, and a reader looking for a token reads the
release's records.

## Keys

The map keys each token on one form, whatever profile version the record follows:

- An `eip155` ERC-721 or ERC-1155 token is its CAIP-19 ID with the address in lower case, and the
  chain ID and the token ID in decimal without leading zeros. The token ID is at most 2^256 - 1,
  the largest `uint256`. A V1.2 record can write the address in EIP-55 mixed case, and its token
  is keyed in lower case, so one token has one key across versions. A value that writes an ERC
  token ID another way, an ID above 2^256 - 1, and an ERC-20 with a token ID name no token.
- A Counterparty asset is `counterparty:` and its name. A record names a subasset by its long name,
  such as `RAREPEPE.card_1`, never by the numeric `A` name the protocol also assigns it, and the map
  keys on the long name. If a CAIP-19 namespace for Counterparty is registered later, a later
  profile version can accept that form in records, and the map still keys the asset as
  `counterparty:` and its name.
- A token in any other CAIP-19 namespace is keyed as written. The V1.3 schemas give such a token
  no one form, so two spellings of one token are two keys: `eip155:1/erc6909:0x…/01` and
  `eip155:1/erc6909:0x…/1`, or a Tezos FA2 token ID `0042` and `42`.

## The tokens a record names

The tokens a version names are read from its payload, with the schema its `profile` names:

- each value the schema types as a URI reference that is a token in one of the two forms. These
  are an `about` entry, an evidence item's `ref`, an event's `objects` and `where`, a relation's
  `source` and `target`, a signed statement's `about`, and every other reference;
- in a `PRV_ENTITY`, each identifier of scheme `caip19` whose value is a CAIP-19 asset ID, and each
  of scheme `counterparty`, as `counterparty:` and its value.

Values under `ext`, and inside objects the schema leaves free, are not read, as for every rule of
the core ([core.md](core.md#extensions)). A sealed stub names only what it publishes. Each value is
reduced to its key ([Keys](#keys)), and keys compare as strings. A reference that looks like an ERC
token in another form, such as `eip155:1/ERC721:0x…/1`, passes the V1.3 schema as a URI reference
and names no token. The checker notes such a value and still passes the record
([conformance.md](conformance.md#validating-your-records)). A V1.3 schema takes an ERC-721 or
ERC-1155 token's address in lower case and its token ID in decimal, so a V1.3 record writes each
such token in its key form. An ERC-20 has no token IDs, and V1.3 refuses one.

A subject is listed under a token when any version of it that the release holds names the token.

## A reader's check

1. Check the manifest against the release with `reconcileRelease`: its bytes against the header's
   `manifestHash`, its rows against the release's versions
   ([verifying.md](../../docs/verifying.md#releases-and-their-manifests)).
2. Check the form of `tokens`. Each key is a token in its key form, with an ERC token ID of at most
   2^256 - 1. Each value is a non-empty array of lower-case subject IDs in ascending order, each the
   `subject_id` of one of the rows once that `subject_id` is lower-cased.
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
and eleven manifests built from four examples and a V1.2 payload that writes its token's address in
mixed case, which the file holds. Three maps are right: the one the records give, the same map
beside rows that write their subject IDs in upper-case hex, and a manifest with no map. Eight are
wrong:

- a token no record names;
- a subject left out;
- subject IDs out of order;
- a subject that is no row's;
- an upper-case subject ID;
- a contract in place of a token;
- a token keyed as the V1.2 payload writes it;
- a token ID above 2^256 - 1.
