# PRV_RELATION

A `PRV_RELATION` record makes a typed edge between two things a subject of its own. The schema is
`PRV_RELATION_V1.2`.
Records under `PRV_RELATION_V1.1` and `PRV_RELATION_V1.0` follow the earlier schemas ([V1.2](../README.md#v12), [V1.1](../README.md#v11)).
The proposed `PRV_RELATION_V1.3` adds the date as recorded ([V1.3](../README.md#v13-proposed)).

The kinds are `created_by`, `member_of`, `component_of`, `documents`, `derived_from`, `same_as`,
`bound_to`, `held_by`, `corroborates` and `disputes`.

Each edge is one subject, under a minted local ID.

`effective_at` is when the institution's statement of the edge takes effect. The time the edge
held in the world goes in `body.when`.

## When an edge is a subject

An edge is a subject of its own when it has its own evidence, its own author, its own lifecycle or
a dispute. Examples are an attribution a committee revises, a binding of a chip to a token that
can be broken, and a `same_as` link to another registry's record. Any other edge is a reference
embedded in the describing record. Changing it costs a new version of that record and no new
subject. The registry's
[gas.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/gas.md) measured a new
subject at 681,478 gas and a new version at 475,511, on Sepolia under Glamsterdam on 22 November
2026. The Museum's Sepolia catalog holds 233 relations as subjects. Most have no evidence of their
own and would be embedded under this rule.

## Body

| Field | Required | Meaning |
| --- | --- | --- |
| `source` | yes | A reference |
| `target` | yes | A reference |
| `qualifier` | no | Kind-specific detail, keyed by lowercase names |
| `when` | no | EDTF time the edge held |
| `when_as_recorded` | no, and only with `when` | The time as the source wrote it, as a language map ([core.md](../core.md#dates-as-recorded)). From V1.3. |

Public relations carry `evidence`.

## Example

[`relation.same-as-sepolia.json`](../../examples/valid/relation.same-as-sepolia.json) links the
profile entity for CENTURY #31 to the Museum's `PUBLIC_ENTITY` subject on Sepolia, version 1, by
digest. The checker compares that digest with the registry snapshot.
