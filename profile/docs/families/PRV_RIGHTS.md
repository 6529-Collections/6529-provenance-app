# PRV_RIGHTS

A `PRV_RIGHTS` record states the institution's rights position on a thing. The schema is
`PRV_RIGHTS_V1.2`.
Records under `PRV_RIGHTS_V1.1` and `PRV_RIGHTS_V1.0` follow the earlier schemas ([V1.2](../README.md#v12), [V1.1](../README.md#v11)).
`PRV_RIGHTS_V1.3` adds moral rights, cultural protocols and subdivision jurisdictions
([V1.3](../README.md#v13)).

The kinds are `copyright_status`, `licence`, `permission`, `consent`, `restriction` and
`takedown`. V1.3 adds two:

- `moral_rights`: the author's rights in the work apart from its economic use, such as the right
  to be named with it and to object to its distortion. The Berne Convention's article 6bis sets
  them out, and national laws define them.
- `cultural_protocol`: conditions a community sets for how a thing is shown, used or shared, such
  as a Local Contexts Traditional Knowledge or Biocultural label. The record cites the protocol in
  `body.protocol`, which the V1.3 schema requires for this kind.

Each pair of a thing and a rights scope is one subject, for example `EX-W-0001/image_reproduction`.
New versions track changes to the position.

`effective_at` is when this position takes effect.

## Body

| Field | Required | Meaning |
| --- | --- | --- |
| `scope` | yes | The use the position covers: `image_reproduction`, `display`, `commercial_use`, `attribution`, `access` |
| `status` | yes | A lowercase word: `licensed`, `public_domain`, `in_copyright`, `restricted`, `asserted`, `community_protocol` |
| `holders` | no | Rights holders, with roles |
| `licence` | no | `{name, uri}` |
| `protocol` | for `cultural_protocol` | `{name, uri, labels}`: the protocol's name, where it is published, such as a Local Contexts Hub project page, and the labels applied ([Labels](#labels)). From V1.3. |
| `valid` | no | An EDTF interval |
| `valid_as_recorded` | no, and only with `valid` | The interval as the source wrote it, as a language map ([core.md](../core.md#dates-as-recorded)). From V1.3. |
| `terms` | no | A language map |
| `jurisdiction` | no | An ISO 3166 country code, or `international`. V1.3 adds ISO 3166-2 subdivisions, and documents `EU`, which the V1.2 pattern already took. |

A rights record states a position. It has legal effect as a license only when the document it
cites is a license. A cultural protocol is the community's: the record says the institution
follows it, and the label's own page says what it asks.

A `moral_rights` or `cultural_protocol` record limits no use by itself. The toolkit's IIIF module
never sets or withholds a manifest's `rights` from either kind. A use that a protocol withholds
limits `rights` only when the institution also records it as a `restriction` or a `takedown`
([iiif.md](../../../docs/standards/iiif.md)). The LIDO, Linked Art and PREMIS exports write each kind
as its own rights statement: see [lido.md](../../../docs/standards/lido.md) and
[linked-art.md](../../../docs/standards/linked-art.md). PREMIS writes it as another rights basis
([premis.md](../../../docs/standards/premis.md)).

## Labels

Each item of `protocol.labels` is 1 to 64 characters: a letter or digit, then letters, digits,
spaces, `.`, `_` and `-`. For a Local Contexts protocol, a label is the abbreviation the Local
Contexts Hub gives it, written as the Hub writes it, with its space: `TK A` for TK Attribution. <!-- writing: allow residue: TK is Local Contexts' own prefix for its Traditional Knowledge labels -->
The protocol's `uri` names the Hub project, which holds the community's own text of each label.
Another protocol's labels are its own codes, as it writes them. Two institutions that apply one
Local Contexts label then write it the same way.

## Jurisdiction

Under V1.2, `jurisdiction` is two capital letters or `international`. The V1.3 pattern
is `^([A-Z]{2}(-[A-Z0-9]{1,3})?|international)$`:

- an ISO 3166-1 alpha-2 country code, such as `BR`;
- an ISO 3166-2 subdivision code, the country code, a hyphen and one to three letters or digits,
  such as `BR-SP` for the state of São Paulo or `GB-ENG` for England;
- `EU`, the European Union, which ISO 3166-1 reserves for it and the V1.2 pattern already takes;
- `international`.

Run against the V1.3 schema, `BR`, `BR-SP`, `EU`, `GB-ENG`, `US-CA` and `international` are
accepted, and `br-sp`, `BR-SPXX`, `BR_SP` and `International` refused. The pattern checks the form
and does not look a code up in ISO 3166, so `ZZ` and `EU-XX` pass it as well.

## Examples

[`rights.example-licence.json`](../../examples/valid/rights.example-licence.json) and its
correction [`rights.example-licence.v2.json`](../../examples/valid/rights.example-licence.v2.json),
which names version 1 by digest in `revision.corrects`.
[`rights.example-moral-rights.v1-3.json`](../../examples/valid/rights.example-moral-rights.v1-3.json)
is an author's right of attribution under French law, valid from 1938 with no end.
[`rights.example-cultural-protocol.v1-3.json`](../../examples/valid/rights.example-cultural-protocol.v1-3.json)
is a Local Contexts TK Attribution label, `TK A`, applied to a work, with jurisdiction `AU-NT`. <!-- writing: allow residue: TK is Local Contexts' own prefix for its Traditional Knowledge labels -->
