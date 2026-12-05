# JSON-LD

[`context/prv-v1.2-r2.context.jsonld`](../context/prv-v1.2-r2.context.jsonld) lets a JSON-LD
processor read a V1.2 payload, unchanged, as linked data, and
[`context/prv-v1.1-r2.context.jsonld`](../context/prv-v1.1-r2.context.jsonld) a V1.1 payload.
[`context/prv-v1.3.context.jsonld`](../context/prv-v1.3.context.jsonld) reads a payload under the
proposed V1.3 schemas. A
label becomes an `rdfs:label` in its language, an identifier a CIDOC CRM identifier, each member
of a set a Linked Art member of it, a date an EDTF date. A reference given as a Getty or Wikidata
URI becomes a link to that record. The context is optional. No registry registers it, no schema or
payload names it, and it changes no record's bytes, hash or CID.

## Two editions

V1.1 and V1.2 each have two context files. They differ in one term, a set's `members`:

| File | `members` becomes |
| --- | --- |
| `prv-v1.1-r2.context.jsonld`, `prv-v1.2-r2.context.jsonld` | One `la:has_member` triple from the set to each member, as Linked Art's own context gives |
| `prv-v1.1.context.jsonld`, `prv-v1.2.context.jsonld` | One `la:has_member` triple from the set to an RDF list that holds the members in order |

The V1.3 context has one edition, the `-r2` form: each member of a set is its own `la:has_member`
triple, and the order is `member_order`.

A reader that joins the graph with Linked Art data, or asks which sets hold a work, uses the
`-r2` files. The earlier two keep their bytes, so a graph made with them can be made again. The
self-test fails if either changes. A new edition of a context gets a new file.

The `-r2` contexts carry a set's order in its own term, `member_order`, as `prv:member_order`, an RDF
list. No payload field has that name. A context maps each field to one property, so `members`
cannot give both the membership triples and the list. A reader that wants the order in the graph
too copies `members` to `member_order` in its own copy of the set's body before expansion, as it
adds `@context`. Each member is a subject reference, which
expands to a blank node ([What expands well, and what does not](#what-expands-well-and-what-does-not)).
The list's nodes are the membership triples' nodes only when the reader first gives each member an
`@id`. The package's [Linked Art export](../../docs/standards/linked-art.md) keeps the
order as a sort value on each member instead.

## Apply it

A reader applies the context at read time. It gives it to the processor as the expansion context,
the option jsonld.js and pyld call `expandContext`, or adds `"@context"` to its own copy of the
payload. The bytes the registry's digest covers stay as published. The context needs a JSON-LD 1.1
processor: it uses `@json` values and contexts scoped to a property.

## What each field becomes

| Field | Term | From |
| --- | --- | --- |
| `label` | `rdfs:label`, one value per language | RDF Schema, Linked Art's `_label` |
| `description` | `dcterms:description`, per language | Dublin Core |
| `title` | `dcterms:title`, per language | Dublin Core |
| `name` | `sdo:name`, per language | schema.org |
| `lang`, `content_lang` | `dcterms:language` | Dublin Core |
| `date` | `dcterms:date`, typed as an EDTF date | Dublin Core, with the Library of Congress datatype `http://id.loc.gov/datatypes/edtf/EDTF` |
| `media_type` | `dcterms:format` | Dublin Core |
| `licence` | `dcterms:license`, whose node is the licence's `uri`, named by its `name` | Dublin Core |
| `protocol` (V1.3) | `prv:protocol`, whose node is the protocol's `uri`, named by its `name` | |
| `date_as_recorded`, `when_as_recorded`, `valid_as_recorded`, `amount_as_recorded` (V1.3) | profile terms, one value per language | |
| `labels` (V1.3) | `prv:labels`, one value per label | |
| `identifiers` | `crm:P1_is_identified_by`, each `value` as `crm:P190_has_symbolic_content` | CIDOC CRM, Linked Art's `identified_by` and `content` |
| `members` | `la:has_member`, one triple to each member; in the earlier contexts, one triple to an ordered list | Linked Art's set membership |
| `member_order` (`-r2` contexts) | `prv:member_order`, an ordered list; no payload field has this name | |
| `classified_as` (V1.2) | `crm:P2_has_type`, each term an IRI | CIDOC CRM, Linked Art's `classified_as` |
| `materials` (V1.2) | `crm:P45_consists_of`, each term an IRI | CIDOC CRM, Linked Art's `made_of` |
| `techniques` (V1.2) | `crm:P32_used_general_technique`, each term an IRI | CIDOC CRM, Linked Art's `technique` |
| `role_classified_as` (V1.2) | `crm:P14.1_in_the_role_of`, each term an IRI | CIDOC CRM |
| `where` | `crm:P7_took_place_at` | CIDOC CRM, Linked Art's `took_place_at` |
| `superseded_by` | `dcterms:isReplacedBy` | Dublin Core |
| `record_type` | the node's type, such as `prv:PRV_ENTITY` | |
| `when`, `valid` | profile terms, typed as EDTF dates | |
| `effective_at`, `observed_from`, `observed_to`, `observed_at`, `issued_at`, `resolved_at` (V1.3) | profile terms, typed `xsd:dateTime` | |
| `agent`, `ref`, `source`, `target`, `objects`, `registry`, `predecessor`, `successor`, `signer`, `key`, `authority`, `key_id` | profile terms whose URI values become IRIs | |
| `ext`, `result`, `qualifier`, `environment`, `aliases`, `canonicalization_aliases` | profile terms holding the JSON as written, as `@json` | |
| every other field | `prv:` and the field's name | |

In the V1.3 context, `prv:` stands for `https://6529.io/provenance/terms/json-ld.md#`, so a profile
term resolves to the JSON-LD page that 6529.io serves under its term base. On 3 December 2026 that
page answered with status 200, and a page name the site does not serve under the base with 404. A
field that matches no standard term keeps its own name under it, and the field's meaning is the
one the [family pages](families) and [core.md](core.md) give. The context also sets `@vocab` to the
same IRI.

The V1.1 and V1.2 contexts keep the base they were published with,
`https://github.com/6529-Collections/6529-provenance-app/blob/main/profile/docs/json-ld.md#`, so a
graph made with them can be made again. An IRI under that base names the same term as the IRI with
the same path under `https://6529.io/provenance/terms/`. The toolkit's
[Linked Art export](../../docs/standards/linked-art.md) uses the same base and the same rule for the
profile's kinds and roles.

The standard terms come from published definitions, read on 28 November 2026: Linked Art's
context, `https://linked.art/ns/v1/linked-art.json`, for `identified_by`, `content`,
`took_place_at`, `_label` and a set's `member`; and the Library of Congress record for the EDTF
datatype.

## What expands well, and what does not

These come through as linked data a reader can join with others:

- names, descriptions and titles in each language;
- identifiers, with the scheme and value of each;
- creation dates and event times, as EDTF;
- licences, as the licence's own URI;
- references given as URIs: a ULAN URI as a creator, a TGN URI as an event's place.

These do not:

- The record itself has no IRI. A payload holds no `@id`, and its subject ID is derived from
  it, not written in it ([subject-ids.md](subject-ids.md)), so each record expands to a blank
  node. A reader that wants one IRI per record assigns it when it loads the record, for example
  from the registry and the subject ID.
- References inside the registry stay blank nodes. A subject reference
  `{record_type, local_id}` or a pinned record reference `{registry, subject, version, digest}`
  expands to a node holding those fields, not to the referenced record's IRI.
- Tokens stay strings. `kind`, `role`, `status`, `reason`, `scope` and `outcome` expand to
  their text under profile terms, not to AAT concepts. A V1.2 record that also gives
  `classified_as` or `role_classified_as` carries the AAT concept itself, as an IRI. A
  [vocabulary policy](vocabularies.md) maps each role to its AAT concept for the checker; the
  context does not.
- `techniques` and `role_classified_as` sit where the record puts them, not where CIDOC CRM does.
  CRM has a technique on the production (`E12 Production` `P32 used general technique`), and a role
  on the property that links the agent to it (`P14.1 in the role of`), which JSON-LD cannot write.
  The context gives them those properties' names on the entity and on the `{agent, role}` pair; the
  [Linked Art export](../../docs/standards/linked-art.md) moves them.
- Creators and participants are `{agent, role}` pairs. `created_by`, `participants`, `authors`,
  `holders` and `decided_by` hold them. CIDOC CRM and Linked Art put the agent on an activity, as
  in `E12 Production` carried out by the artist. A context only renames fields. The package's
  [Linked Art export](../../docs/standards/linked-art.md) does that restructuring.
- Opaque JSON stays opaque. `ext`, `result`, `qualifier`, `environment` and the declaration's
  alias maps hold keys chosen by the institution, so they expand as JSON literals.
- `record_type` types reference objects too. A subject reference carries `record_type`, so the
  node it expands to has that family as its type, as the record does.

## What the self-test checks

`python profile/tools/check.py` checks the five context files' syntax and coverage, with the
standard library only:

- the document is one `@context`, of `@version` 1.1;
- every term definition uses JSON-LD keywords, containers and types only;
- every compact IRI uses a prefix the context defines, and no term shadows a prefix;
- every field name in the nine V1.1 schemas, 106 in all, has a term in each V1.1 context;
- every one in the nine V1.2 schemas, 110, has a term in each V1.2 context, and every one in the
  nine V1.3 schemas, 124, in the V1.3 context;
- the V1.3 context's `prv` and `@vocab` are `https://6529.io/provenance/terms/json-ld.md#`;
- in the `-r2` contexts and the V1.3 one, `members` has the `@set` container and `member_order`
  the `@list` one;
- the earlier two files keep the SHA-256 of their bytes.

It does not expand a payload with a JSON-LD processor, or check the RDF one would produce. No
processor is among the repository's dependencies, and adding one, such as pyld, would be a new
dependency. The triples above for `@set` and `@list` are what JSON-LD 1.1 defines for those
containers; no processor was run on the `-r2` contexts.
