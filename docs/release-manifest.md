# Release manifest, version 1

A release manifest lists the records a release holds, one row per record, in sequence order. The
release header commits to it: `manifestHash` is the digest of its bytes and `manifestCid` names
where they are pinned. The registry never reads the manifest, and sealing checks only the record
count (the contract's rule REL-6), so the manifest is what says which records a sealed release
holds. The format below, version 1, has one definition. The package's `reconcileRelease` reads it
([verifying.md](verifying.md#releases-and-their-manifests)), and the contract repository's
[integrator guide](https://github.com/6529-Collections/6529-provenance/blob/main/docs/integrators.md#check-a-release-against-its-manifest)
links to it.

## The bytes

- The manifest is UTF-8 JSON that is I-JSON (RFC 7493), with no duplicate member names and no
  lone surrogates ([verifying.md](verifying.md#json-parsing)).
- Its bytes are in the canonical form of the canonicalization the header's `manifestHash` names.
  For `RFC8785_JCS`, that is the RFC 8785 serialization: no whitespace, members in RFC 8785 order.
- `manifestHash.digest` is the hash of those bytes, as written, by `manifestHash.algorithm`.

## The object

| Member    | Required | Value                                                                                                                               |
| --------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `kind`    | Yes      | The string `"6529-provenance release manifest v1"`                                                                                  |
| `records` | Yes      | An array with one row per record of the release, in sequence order, no gaps                                                         |
| `tokens`  | No       | A map from each token the release's records name to the subject IDs that name it ([token-index.md](../profile/docs/token-index.md)) |

The array holds exactly the release's `recordCount` rows. Row `i`, counting from 0, is the record
at the release's `firstSequence` plus `i`.

`tokens` is optional. A manifest that has it follows the profile's
[token index](../profile/docs/token-index.md), and a producer gives no other member that name.
`reconcileRelease` does not read it. Its subject IDs are in lower case, and each matches a row
after the row's `subject_id` is lower-cased, since a row can write its hex in either case.

Other members are allowed, and a reader of this version ignores them. The manifest of the Sepolia
Museum registry's release 1 adds `catalog`, `museum_commit`, `profile`, `registry` and
`root_cid`.

## A row

A row is a JSON object.

| Member       | Required | Value                                                                                      |
| ------------ | -------- | ------------------------------------------------------------------------------------------ |
| `subject_id` | Yes      | The subject ID, `0x` and 64 hex digits, in either case                                     |
| `digest`     | Yes      | The digest of the version's content hash, `0x` and 64 hex digits, in either case           |
| `version`    | No       | The version number, a JSON integer from 1 to 4,294,967,295                                 |
| `cid`        | No       | The version's CID as text: CIDv1 in base32 (`b…`), CIDv0 in base58btc (`Qm…`), or `0x` hex |

A member of this table that is present with a value of another type or syntax makes the row
invalid; a reader does not skip it. Other members are allowed and ignored. The release 1 manifest
adds `local_id` and `record_type` to each row.

A valid `cid` is text of at most 130 characters with no spaces around it. Its form matches its
version: base32 text decodes to a CIDv1 and `Qm` text to a CIDv0, while `0x` hex can hold either. It
decodes to a complete CID: version 1 with a codec and a multihash whose length is its digest's, or a
CIDv0. Read as a CIDv1 (a CIDv0 becomes the dag-pb CIDv1 with the same multihash), it is also a CID
the registry accepts: 34 to 64 bytes, starting with `0x01` (the contract's rule CID-1). Empty text
is not a CID. A row with an invalid `cid` is invalid even when its version is deleted and there is
no CID in state to compare it with. A CIDv0 and the CIDv1 it reads as name the same location. The
package's `parseCidV1` applies this rule, and `vectors/cid.json` lists valid and invalid texts.

A row states two things, which a reader checks apart:

- **Membership.** The version at the row's sequence is a version of `subject_id`, published in
  this release, whose content hash has the digest `digest`, and whose number is `version` when the
  row gives one. A deleted version keeps its subject, number and digest in state, so membership
  holds for it too.
- **Location.** When the row gives `cid`, the version was published with that CID. A deletion
  removes a version's CID from state, so for a deleted version the row's CID cannot be compared
  from current state.

## An example

A manifest of a release with one record, the first row of release 1 of the Sepolia Museum profile
registry. It is shown indented; the committed bytes are its RFC 8785 form, on one line.

```json
{
  "kind": "6529-provenance release manifest v1",
  "records": [
    {
      "cid": "bafkreicacunonqxawismem6cblpxfxg5gtpet6efno6qqryh5zg3wvapui",
      "digest": "0xd91c95e9d8935c6d883acdf188d3a50965a1c3760d58ce2891e3e20681e432ae",
      "subject_id": "0x7c4f3fef02861d9e5d0e4d4508e2a08905d8e69161b4eb511b27301ff2598964"
    }
  ]
}
```

## A new version

A change to what a member means, or a new required member, makes a new format with its own `kind`.
`reconcileRelease` refuses a manifest of any other `kind`.
