# PRV_ENTITY

A `PRV_ENTITY` record says what a thing is: a work, an object, a person, a place, a set. The schema
is `PRV_ENTITY_V1.2`.
Records under `PRV_ENTITY_V1.1` and `PRV_ENTITY_V1.0` follow the earlier schemas ([V1.2](../README.md#v12), [V1.1](../README.md#v11)).
The proposed `PRV_ENTITY_V1.3` adds the date as recorded, a Counterparty identifier and a form for
each token identifier ([V1.3](../README.md#v13-proposed)).

The kinds are `work`, `object`, `edition`, `token`, `agent`, `group`, `place`, `collection`, `set`,
`program`, `exhibition`, `publication`, `digital_object`, `component`, `environment` and
`physical_tag`.

Each thing is one subject, under a minted local ID. A new version revises the description.

`effective_at` is when this revision of the description is adopted.

## Body

| Field | Required | Meaning |
| --- | --- | --- |
| `label` | yes | The preferred name, as a language map. A reader shows it as the record's label; the version's on-chain label, which no hash covers, is at most a hint before the payload is fetched |
| `description` | no | A language map |
| `identifiers` | no | `{scheme, value}` items: a CAIP-19 token, an accession number, a ULAN or Wikidata ID. Under V1.3, a `caip19` value is a CAIP-19 ID and a `counterparty` value a Counterparty asset name ([core.md](../core.md#tokens-and-accounts)). |
| `classified_as` | no | What the thing is, as vocabulary terms ([core.md](../core.md#vocabulary-terms)): `http://vocab.getty.edu/aat/300033618` for a painting. From V1.2. |
| `materials` | no | What it is made of, as vocabulary terms. From V1.2. |
| `techniques` | no | How it was made, as vocabulary terms. From V1.2. |
| `created_by` | no | Creators, each an agent with a role |
| `date` | no | An EDTF date for the thing's creation or existence |
| `date_as_recorded` | no, and only with `date` | The date as the source wrote it, as a language map ([core.md](../core.md#dates-as-recorded)). From V1.3. |
| `media` | no | Files, each with a role: `component` (part of the work), `manifestation`, `documentation` or `derivative`. A reader never treats a documentation image as the work. |
| `members` | for `set` only | The ordered members of a set authored as one act: an exhibition checklist, an accession lot, a collection at a date |

A creator, a member or an identifier is a reference embedded in the entity. An edge with evidence,
an author or a dispute of its own is a [PRV_RELATION](PRV_RELATION.md).

## Example

[`entity.century-31.json`](../../examples/valid/entity.century-31.json) is CENTURY #31 by Casey
Reas, a work in the 6529 Network Museum's collection, with its token as an identifier and the
Museum's Sepolia `WORK_DESCRIPTION` record pinned by digest as evidence.
[`entity.example-recorded-date.v1-3.json`](../../examples/valid/entity.example-recorded-date.v1-3.json)
dates an invented print `1938`, with the Japanese era date its inscription gives.
[`entity.example-counterparty.v1-3.json`](../../examples/valid/entity.example-counterparty.v1-3.json)
names the Counterparty asset `RAREPEPE` as an identifier and as a reference.
