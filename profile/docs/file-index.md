# File index

A release's `rootCid` names a file index: a JSON document that maps each file a release refers to,
media included, to its SHA-256, size and IPFS CID. With it, a reader holding one CID from the
registry can fetch every file of a release and check each against its hash. The format below is the
one release 1 of the Sepolia Museum registry `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03` names in
its `rootCid`, `bafkreigocjegxscyuusqjsk53nfo6ae4ngiwucukgvhg2dnaiabe2pj2rm`. That index, 153,071
bytes listing 702 files, is byte for byte the one release 3 of the earlier Sepolia catalog registry
`0xee91c45A1893fbb45ce8EeA170eF05d8d85bb850` names, since both releases carry the same Museum
catalog. This repository's checker tests the copy taken from that earlier registry. The registry's
[publishing guide](https://github.com/6529-Collections/6529-provenance/blob/main/docs/publishing.md)
describes the convention of naming an index in `rootCid`.

## Format

```json
{
  "catalog": "6529NM-PUBCAT-92966f2836ebf2af06edfe0fe2cff25041307c92",
  "files": {
    "policies/README.md": {
      "bytes": 681,
      "cid": "bafkreicmyazcjgtev2n4t6ym72itild4irasfqf5llssnqprddp6jtznva",
      "sha256": "4cc032249a64ae9bc9fb0cfe91342c7c444122c0bd5ae526c1f118dfe4cf2da8"
    }
  },
  "kind": "6529-provenance file index v1"
}
```

| Field | Meaning |
| --- | --- |
| `kind` | `6529-provenance file index v1` |
| `catalog` | Optional: a string, the ID of the catalog or manifest the files belong to |
| `files` | An object mapping each path to an entry with exactly `sha256`, `bytes` and `cid` |
| `sha256` | 64 lowercase hex digits, without `0x` |
| `bytes` | The file's size, an integer from 0 to 2^53 - 1 |
| `cid` | The lowercase base32 CIDv1 the file was added under, with the multibase prefix `b`: text that decodes to whole bytes and to a CIDv1 of 34 to 64 bytes ([`vectors/file-index-cid.json`](../vectors/file-index-cid.json)) |

The index has no other field, and no entry has another field. A path is relative, with `/`
between its segments:

- it does not start with `/`;
- every segment is non-empty, so a path has no `//` and does not end with `/`;
- no segment is `.` or `..`;
- it holds no backslash and no control character, U+0000 to U+001F or U+007F.

The `sha256` values carry no `0x` prefix, unlike the profile's payload fields. Release 3 of the
earlier catalog registry `0xee91…` was anchored in this form first, so the format keeps it.

## The bytes and the CID

The index is serialized under [RFC8785_JCS](canonicalization/RFC8785_JCS.md), with no duplicate
member name, and added to IPFS as those bytes. Up to 1 MiB it is one raw block, and `rootCid` is
its raw CIDv1, so the SHA-256 of the fetched bytes checks it. The Museum catalog's index is
153,071 bytes, one block.

An index over 1 MiB is added like a large file: CIDv1, raw leaves, 1 MiB chunks and the balanced
layout, the settings of `ipfs add --cid-version=1 --raw-leaves --chunker=size-1048576`. Its
`rootCid` is then a dag-pb root, and a reader rebuilds that root from the index bytes a gateway
serves and compares the two CIDs. Bytes that do not rebuild the root fail the check. The same
bytes added with other settings give another root, so a reader cannot tell such an index from other
bytes and reports it as a mismatch. A root the reader cannot check, such as one over a hash
function it does not compute, leaves the index unsupported, and the reader does not read it.

Each file is added with raw leaves and 1 MiB chunks. A file up to 1 MiB is one raw block, and its
`cid` is the raw CIDv1 of its `sha256`; the checker tests every such entry. A larger file is
chunked, and its CID does not derive from its hash, so a reader finds it through the index.

## A reader's check

1. Read `rootCid` from the release header and fetch the index by it.
2. Check the index bytes against the CID before reading them: a raw CIDv1 by the SHA-256 of the
   bytes, a dag-pb root by rebuilding it as above.
3. Parse the bytes as UTF-8 JSON with no duplicate member name, and check that re-serializing them
   under RFC 8785 gives the same bytes.
4. Check the fields and paths against the format above, and that each entry of at most 1 MiB has
   the raw CIDv1 of its `sha256` as its `cid`.
5. Fetch any file by its `cid`, and compare its SHA-256 and size with the entry.

A reader uses no entry of an index that fails step 2, 3 or 4. The package's `verifyFileIndex`
runs steps 2 to 4 ([verifying.md](../../docs/verifying.md#file-indexes)).

The checker runs steps 2 to 5 on [`examples/sepolia/file-index-release-3.json`](../examples/sepolia/file-index-release-3.json)
with the one file copied beside it, and compares the index's CID with the `rootCid` that release 3
of the earlier catalog registry `0xee91…` holds. That CID is also the `rootCid` of release 1 of the
Sepolia Museum registry `0x10e1…`.
