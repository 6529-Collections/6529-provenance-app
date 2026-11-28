# PRV_DOCUMENT

A `PRV_DOCUMENT` record publishes an authored text or media publication, such as an essay, a
catalogue entry or a policy text. The schema is `PRV_DOCUMENT_V1.2`.
Records under `PRV_DOCUMENT_V1.1` and `PRV_DOCUMENT_V1.0` follow the earlier schemas ([V1.2](../README.md#v12), [V1.1](../README.md#v11)).

The kinds are `essay`, `catalogue_entry`, `policy_text`, `program_text`, `report`, `dossier`,
`finding_aid`, `translation` and `errata`.

Each document is one subject, under a minted local ID. A translation is a subject of its own, with
its own translator, review and corrections.

`effective_at` is when this revision of the document is adopted.

## Body

| Field | Required | Meaning |
| --- | --- | --- |
| `title` | yes | A language map |
| `content` | yes | The document's bytes by CID, SHA-256, size, media type and canonicalization |
| `content_lang` | yes | The language of the bytes |
| `authors` | no | Agents with roles |
| `translation_of` | for `translation` | The source document's version, pinned by digest |

## The record is a JSON payload that names the text

The record's content is a JSON payload, and the text is a file that payload names. The payload
carries `about`, authors, language and `translation_of`, which raw bytes cannot. The cost is one
extra fetch, and the registry's digest is the payload's. The text's SHA-256 is in
`body.content.sha256`, and for a text up to 1 MiB its raw CID derives from that hash.

The Sepolia test's `PUBLIC_DOCUMENT` records hash the text itself;
[public-document.md](../public-document.md) compares the two.

## Example

[`document.policies-readme.json`](../../examples/valid/document.policies-readme.json) is the Museum
text that release 2 of the Sepolia registry published as a `PUBLIC_DOCUMENT`, as a profile
document under the minted ID `6529NM-DOC-0001`. The checker hashes the local copy of the text and
compares it with the content reference.
