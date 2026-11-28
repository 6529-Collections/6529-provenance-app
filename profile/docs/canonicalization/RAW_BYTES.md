# RAW_BYTES

The canonicalization for binary content: images, video, audio, archives, PDF.

| | |
| --- | --- |
| Literal | `RAW_BYTES` |
| ID | `keccak256("RAW_BYTES")` |
| Hash algorithm | 2, SHA-256 |

## The bytes

The canonical bytes are the file's bytes exactly as stored. Nothing is decoded, re-encoded or
stripped: two encodings of the same image are two contents with two hashes.

## The hash and the location

The content hash is SHA-256 of the bytes, algorithm 2. Up to 1 MiB, the raw CIDv1 of the file is
`0x01551220` followed by that SHA-256. A larger file is chunked when added to IPFS, and its CID
is not derived from its hash. A reader finds it by the release's file index
([file-index.md](../file-index.md)), then checks the SHA-256 of the bytes it fetches.

On the 6529 IPFS service, a file is added with raw leaves and 1 MiB chunks: `cid-version=1`,
`raw-leaves=true`, `chunker=size-1048576`. The same bytes added with other settings get another
CID, while their SHA-256 stays the same.
