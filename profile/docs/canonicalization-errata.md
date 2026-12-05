# Canonicalization errata

A canonicalization means its literal together with the spec CID a registry registered it with: the
raw CIDv1 of the page in [canonicalization/](canonicalization). The three pages are frozen, so
those CIDs keep naming the bytes a registry's signers read. `tools/build.py` pins the SHA-256 of
each page, and `tools/check.py` fails when a page's bytes change.

| Literal | Hash algorithm the page names | Spec CID | SHA-256 of the page |
| --- | --- | --- | --- |
| `RFC8785_JCS` | 1, Keccak-256 | `bafkreicj75uebephjum7hpmaso3p55edtq6zllsl2fo2ic46xhxkj63tvi` | `0x49ff6840…73aa` |
| `RAW_BYTES_LF` | 2, SHA-256 | `bafkreib727tbsykfnn5ncpzqtdqojxrxnmfz3ifc6dwmenah5o76vxxdm4` | `0x3fd7e619…e367` |
| `RAW_BYTES` | 2, SHA-256 | `bafkreigs4ewwcqjysidey2hxbakw7nk7hlezyeas6dknb3tz3uec2m63uy` | `0xd2e12d61…dba6` |

[`profile.json`](../profile.json) gives the full hashes, the CIDs in hex and the algorithms, which
`tools/build.py` reads from each page's `Hash algorithm` row.

## How a correction is made

A correction to a page's wording, a link or an example is listed under the page's literal in
[Corrections](#corrections), with its date and the sentence it corrects. The page itself keeps its
bytes. A correction never changes which bytes are canonical, which hash algorithm the page names,
or how a reader checks content. Such a change is a new canonicalization: a new literal with a new
page, which a registry registers beside the old one.

## Corrections

No page has a correction.
