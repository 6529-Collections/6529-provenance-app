# PUBLIC_DOCUMENT and PRV_DOCUMENT

Release 2 of an earlier Sepolia test registry, the Museum catalog registry
`0xee91c45A1893fbb45ce8EeA170eF05d8d85bb850`, published the Museum's 186 Markdown texts as
records of a draft type, `PUBLIC_DOCUMENT`, to test what texts look like as records. The profile
replaces that draft with [PRV_DOCUMENT](families/PRV_DOCUMENT.md). The Sepolia records stay as
they are, because a subject's record type cannot change.

## The draft schema as registered

`PUBLIC_DOCUMENT_V1` is registered on that registry with its 1,069-byte document stored on-chain.
A copy is in [`schemas/legacy/PUBLIC_DOCUMENT_V1.schema.json`](../schemas/legacy/PUBLIC_DOCUMENT_V1.schema.json).
The checker recomputes its Keccak-256 over the RFC 8785 bytes and compares it with the hash in
[`examples/sepolia/onchain.json`](../examples/sepolia/onchain.json),
`0x15aa424c34d8c2cb1aaf886db8e0c143d6b3828a037eb7faf711cc384eed6999`. The schema says what the
bytes are and how the IDs derive. It constrains nothing, so no payload can fail it.

| | `PUBLIC_DOCUMENT` (Sepolia test) | `PRV_DOCUMENT` (profile) |
| --- | --- | --- |
| Record content | The Markdown bytes | A JSON payload naming the bytes |
| Content hash | SHA-256 of the text, algorithm 2 | Keccak-256 of the payload, algorithm 1; the text's SHA-256 is in the payload |
| Canonicalization | `LF_NORMALIZED`, registered without a spec | `RFC8785_JCS` for the payload, `RAW_BYTES_LF` for the text |
| Subject ID | From the repository path | From a minted document ID |
| `effective_at` | The last commit that changed the file | When this revision is adopted |
| Title, authors, language, translation | Only the label, from the first heading | Fields of the payload |

## What carries over and what changes

- `LF_NORMALIZED` is `RAW_BYTES_LF`: the same bytes and hashes under another literal, and so
  another ID ([RAW_BYTES_LF.md](canonicalization/RAW_BYTES_LF.md#the-sepolia-tests-lf_normalized)).
  The registry's [SCOPE.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/history/SCOPE.md)
  names the rule `RAW_BYTES_LF`; the test registered `LF_NORMALIZED`.
- A profile document's subject comes from a minted ID. Under `PUBLIC_DOCUMENT`, a renamed file
  would have started a new subject. The profile example gives `policies/README.md` the minted ID
  `6529NM-DOC-0001`, which survives a rename.
- The texts' digests stay reachable. Each `PUBLIC_DOCUMENT` version's digest is the catalog's
  `sha256` for the text, so a profile document's `body.content.sha256` equals it. The profile
  example cites the Sepolia version as evidence, and the checker confirms the two agree.

## Moving a subject to the profile

A subject under `PUBLIC_DOCUMENT` cannot become a `PRV_DOCUMENT`. To move it:

1. Publish the `PRV_DOCUMENT` subject. Its evidence pins the old subject's last version by
   digest.
2. Mark the old subject superseded. Where the old payload can carry `status`, that is a last
   version with `status: superseded`. A `PUBLIC_DOCUMENT` version is raw text and cannot carry `status`, so for
   these subjects the registry declaration's alias,
   plus a [PRV_RELATION](families/PRV_RELATION.md) `same_as` from the new subject to the old, is
   the record of the move.
