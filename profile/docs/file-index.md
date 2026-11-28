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
| `catalog` | Optional: the ID of the catalog or manifest the files belong to |
| `files` | Each relative path, with `/` separators and no `..` segment, mapped to `{sha256, bytes, cid}` |
| `sha256` | 64 lowercase hex digits, without `0x` |
| `bytes` | The file's size |
| `cid` | The base32 CIDv1 the file was added under |

The `sha256` values carry no `0x` prefix, unlike the profile's payload fields. Release 3 of the
earlier catalog registry `0xee91…` was anchored in this form first, so the format keeps it.

## The bytes and the CID

The index is serialized under [RFC8785_JCS](canonicalization/RFC8785_JCS.md) and added to IPFS as
those bytes. Up to 1 MiB it is one raw block, and `rootCid` is its raw CIDv1, so the SHA-256 of
the fetched bytes checks it. The Museum catalog's index is 153,071 bytes, one block.

Each file is added with raw leaves and 1 MiB chunks. A file up to 1 MiB is one raw block, and its
`cid` is the raw CIDv1 of its `sha256`; the checker tests every such entry. A larger file is
chunked, and its CID does not derive from its hash, so a reader finds it through the index.

## A reader's check

1. Read `rootCid` from the release header and fetch the index by it.
2. Check the index bytes against the CID, and that re-serializing them under RFC 8785 gives the
   same bytes.
3. Fetch any file by its `cid`, and compare its SHA-256 and size with the entry.

The checker runs steps 2 and 3 on [`examples/sepolia/file-index-release-3.json`](../examples/sepolia/file-index-release-3.json)
with the one file copied beside it, and compares the index's CID with the `rootCid` that release 3
of the earlier catalog registry `0xee91…` holds. That CID is also the `rootCid` of release 1 of the
Sepolia Museum registry `0x10e1…`.
