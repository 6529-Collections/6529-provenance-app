# RFC8785_JCS

The canonicalization for JSON content: record payloads, schema documents and file indexes.

| | |
| --- | --- |
| Literal | `RFC8785_JCS` |
| ID | `keccak256("RFC8785_JCS")` = `0x886c7c89c308c459ca8a626e0ef36a5ea9f4c7a7b56aaf86c71a2ddf3b4f9044` |
| Hash algorithm | 1, Keccak-256 |

## The bytes

The canonical bytes of a JSON value are its serialization under
[RFC 8785](https://www.rfc-editor.org/rfc/rfc8785), the JSON Canonicalization Scheme. Object
members are sorted by the UTF-16 code units of their names, with no whitespace, strings escaped as
the RFC specifies, and UTF-8 output.

The profile adds two input rules, which the checker enforces on every payload:

- **Integers only.** A payload holds no number with a fraction or an exponent. RFC 8785 serializes
  such numbers by the ECMAScript rules, and implementations that parse into binary floating point
  disagree on some values. A quantity with a fraction is a string with its unit, as in `"12.5 cm"`.
- **No duplicate member names,** as I-JSON ([RFC 7493](https://www.rfc-editor.org/rfc/rfc7493))
  requires.

## The hash and the location

- The content hash is Keccak-256 of the canonical bytes, algorithm 1.
- The bytes stored at the record's CID are the canonical bytes themselves. A reader hashes what it
  fetches and compares with the digest, then checks that parsing and re-serializing the bytes gives
  the same bytes.
- Up to 1 MiB, the CID is the raw CIDv1 of the bytes: `0x01551220` followed by their SHA-256. A
  larger document is chunked when added to IPFS, and its CID is not derived from its hash.

## Examples on Sepolia

Releases 1 and 3 of the Sepolia Museum catalog registry use this canonicalization. The checker
recomputes two of the release 1 digests and the release 3 file index's CID from copies in
[`examples/sepolia`](../../examples/sepolia).
