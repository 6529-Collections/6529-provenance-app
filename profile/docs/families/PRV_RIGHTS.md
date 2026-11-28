# PRV_RIGHTS

A `PRV_RIGHTS` record states the institution's rights position on a thing. The schema is
`PRV_RIGHTS_V1.2`.
Records under `PRV_RIGHTS_V1.1` and `PRV_RIGHTS_V1.0` follow the earlier schemas ([V1.2](../README.md#v12), [V1.1](../README.md#v11)).

The kinds are `copyright_status`, `licence`, `permission`, `consent`, `restriction` and
`takedown`.

Each pair of a thing and a rights scope is one subject, for example `EX-W-0001/image_reproduction`.
New versions track changes to the position.

`effective_at` is when this position takes effect.

## Body

| Field | Required | Meaning |
| --- | --- | --- |
| `scope` | yes | The use the position covers: `image_reproduction`, `display`, `commercial_use` |
| `status` | yes | A lowercase word: `licensed`, `public_domain`, `in_copyright`, `restricted` |
| `holders` | no | Rights holders, with roles |
| `licence` | no | `{name, uri}` |
| `valid` | no | An EDTF interval |
| `terms` | no | A language map |
| `jurisdiction` | no | An ISO 3166 country code, or `international` |

A rights record states a position. It has legal effect as a license only when the document it
cites is a license.

## Examples

[`rights.example-licence.json`](../../examples/valid/rights.example-licence.json) and its
correction [`rights.example-licence.v2.json`](../../examples/valid/rights.example-licence.v2.json),
which names version 1 by digest in `revision.corrects`.
