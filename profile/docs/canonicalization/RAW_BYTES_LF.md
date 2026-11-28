# RAW_BYTES_LF

The canonicalization for text: Markdown, plain text, HTML and other `text/*` content.

| | |
| --- | --- |
| Literal | `RAW_BYTES_LF` |
| ID | `keccak256("RAW_BYTES_LF")` |
| Hash algorithm | 2, SHA-256 |

## The bytes

The canonical bytes are the text's UTF-8 bytes as stored, with these rules:

- every line ends with LF (`0x0A`), and no byte is CR (`0x0D`);
- the bytes do not start with a byte-order mark;
- nothing else changes: no trimming, no Unicode normalization, no final newline added or removed.

A publisher whose source has CRLF line endings converts each CRLF to LF before hashing and before
adding the bytes to IPFS, so the stored bytes are the converted bytes. A reader hashes the bytes
it fetches as they are, and rejects them if they contain CR or start with a byte-order mark.

## The hash and the location

The content hash is SHA-256 of the canonical bytes, algorithm 2. Up to 1 MiB, the raw CIDv1 of
the bytes is `0x01551220` followed by that same SHA-256, so the CID and the hash check each other.

## The Sepolia test's `LF_NORMALIZED`

Release 2 of the Sepolia Museum catalog registry registered this rule under the literal
`LF_NORMALIZED`, with no spec CID, before this page existed. The bytes and the hashes are the same:
the Museum text in [`examples/sepolia/policies-README.md`](../../examples/sepolia/policies-README.md)
hashes to the digest that registry holds. The literals differ, so the IDs differ, and a
registration cannot change. A registry that used `LF_NORMALIZED` maps it to `RAW_BYTES_LF` in its
declaration's `canonicalization_aliases`, as
[`examples/valid/registry-declaration.sepolia-museum.json`](../../examples/valid/registry-declaration.sepolia-museum.json)
does.
