# JSON-LD

[`context/prv-v1.2-r3.context.jsonld`](../context/prv-v1.2-r3.context.jsonld) lets a JSON-LD
processor read a V1.2 payload, unchanged, as linked data, and
[`context/prv-v1.1-r3.context.jsonld`](../context/prv-v1.1-r3.context.jsonld) a V1.1 payload.
[`context/prv-v1.3.context.jsonld`](../context/prv-v1.3.context.jsonld) reads a payload under the
V1.3 schemas. The three put the profile's terms under one base, so one graph joins
records of every version under one IRI per term ([Terms](#terms)). A
label becomes an `rdfs:label` in its language, an identifier a CIDOC CRM identifier, each member
of a set a Linked Art member of it, a date an EDTF date. A reference given as a Getty or Wikidata
URI becomes a link to that record. The context is optional. No registry registers it, no schema or
payload names it, and it changes no record's bytes, hash or CID.

## Two editions

V1.1 and V1.2 each have three context files. The first two differ in one term, a set's `members`,
and the `-r3` edition is the `-r2` one with the profile's terms under the 6529.io base:

| File | `members` becomes | Profile terms under |
| --- | --- | --- |
| `prv-v1.1-r3.context.jsonld`, `prv-v1.2-r3.context.jsonld` | One `la:has_member` triple from the set to each member, as Linked Art's own context gives | `https://6529.io/provenance/terms/json-ld.md#` |
| `prv-v1.1-r2.context.jsonld`, `prv-v1.2-r2.context.jsonld` | The same | The GitHub base below |
| `prv-v1.1.context.jsonld`, `prv-v1.2.context.jsonld` | One `la:has_member` triple from the set to an RDF list that holds the members in order | The GitHub base below |

The V1.3 context has one edition, the `-r3` form: each member of a set is its own `la:has_member`
triple, the order is `member_order`, and the terms are under the 6529.io base.

A reader that joins the graph with Linked Art data, or asks which sets hold a work, uses the
`-r3` files. The earlier ones keep their bytes, so a graph made with them can be made again. The
self-test fails if any of the first two or the `-r2` ones changes. A new edition of a context gets
a new file.

The `-r2` and `-r3` contexts carry a set's order in its own term, `member_order`, as `prv:member_order`, an RDF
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

In the V1.3 context and the `-r3` editions, `prv:` stands for
`https://6529.io/provenance/terms/json-ld.md#`, so a profile term resolves to the JSON-LD page that
6529.io serves under its term base, at the term's own anchor ([Terms](#terms)). On 3 December 2026
that page answered with status 200, and a page name the site does not serve under the base with
404. A field that matches no standard term keeps its own name under it, and the field's meaning is
the one the [family pages](families) and [core.md](core.md) give. These contexts also set `@vocab`
to the same IRI.

The `-r2` contexts and the first V1.1 and V1.2 ones keep the base they were published with,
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

## Terms

In the V1.3 context and the `-r3` editions, a profile term's IRI is the JSON-LD page's address with
the term's name as the fragment, such as `https://6529.io/provenance/terms/json-ld.md#effective_at`.
Each row below carries that anchor and names the pages that define the term. A record type, such as
`PRV_ENTITY`, has an anchor too. 6529.io serves the JSON-LD page at `/provenance/terms/json-ld.md`.
The path is part of every term's IRI, so the page stays at that path whatever the site's layout.

| Term | Defined on |
| --- | --- |
| <a id="about"></a>`about` | [core.md](core.md), [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="abstain"></a>`abstain` | [PRV_DECISION](families/PRV_DECISION.md) |
| <a id="against"></a>`against` | [PRV_DECISION](families/PRV_DECISION.md) |
| <a id="agent"></a>`agent` | [core.md](core.md), [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="aliases"></a>`aliases` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="amount"></a>`amount` | [PRV_EVENT](families/PRV_EVENT.md) |
| <a id="amount_as_recorded"></a>`amount_as_recorded` | [PRV_EVENT](families/PRV_EVENT.md) |
| <a id="asserted_by"></a>`asserted_by` | [core.md](core.md) |
| <a id="assertion"></a>`assertion` | [core.md](core.md), [PRV_ATTESTATION](families/PRV_ATTESTATION.md), [PRV_DECISION](families/PRV_DECISION.md), [PRV_OBSERVATION](families/PRV_OBSERVATION.md) |
| <a id="at_block"></a>`at_block` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="authenticator_data"></a>`authenticator_data` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="authority"></a>`authority` | [PRV_DECISION](families/PRV_DECISION.md) |
| <a id="authors"></a>`authors` | [PRV_DOCUMENT](families/PRV_DOCUMENT.md) |
| <a id="body"></a>`body` | [core.md](core.md), [PRV_DOCUMENT](families/PRV_DOCUMENT.md), [PRV_ENTITY](families/PRV_ENTITY.md), [PRV_EVENT](families/PRV_EVENT.md), [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="bytes"></a>`bytes` | [core.md](core.md) |
| <a id="canonicalization"></a>`canonicalization` | [core.md](core.md) |
| <a id="canonicalization_aliases"></a>`canonicalization_aliases` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="certainty"></a>`certainty` | [core.md](core.md) |
| <a id="cid"></a>`cid` | [core.md](core.md) |
| <a id="claim"></a>`claim` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="class"></a>`class` | [core.md](core.md) |
| <a id="client_data_json"></a>`client_data_json` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="content"></a>`content` | [core.md](core.md), [PRV_DOCUMENT](families/PRV_DOCUMENT.md), [PRV_ENTITY](families/PRV_ENTITY.md) |
| <a id="corrects"></a>`corrects` | [core.md](core.md) |
| <a id="created_by"></a>`created_by` | [PRV_ENTITY](families/PRV_ENTITY.md) |
| <a id="currency"></a>`currency` | [PRV_EVENT](families/PRV_EVENT.md) |
| <a id="date_as_recorded"></a>`date_as_recorded` | [PRV_ENTITY](families/PRV_ENTITY.md) |
| <a id="decided_by"></a>`decided_by` | [PRV_DECISION](families/PRV_DECISION.md) |
| <a id="digest"></a>`digest` | [core.md](core.md) |
| <a id="effective_at"></a>`effective_at` | [core.md](core.md) |
| <a id="environment"></a>`environment` | [PRV_OBSERVATION](families/PRV_OBSERVATION.md) |
| <a id="evidence"></a>`evidence` | [core.md](core.md) |
| <a id="ext"></a>`ext` | [core.md](core.md) |
| <a id="family"></a>`family` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="for"></a>`for` | [PRV_DECISION](families/PRV_DECISION.md) |
| <a id="format"></a>`format` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="holders"></a>`holders` | [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="issued_at"></a>`issued_at` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="jurisdiction"></a>`jurisdiction` | [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="key"></a>`key` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="key_id"></a>`key_id` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="keys"></a>`keys` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="kind"></a>`kind` | [PRV_DOCUMENT](families/PRV_DOCUMENT.md), [PRV_ENTITY](families/PRV_ENTITY.md), [PRV_EVENT](families/PRV_EVENT.md), [PRV_REGISTRY](families/PRV_REGISTRY.md), [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="kinds"></a>`kinds` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="label_lang"></a>`label_lang` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="labels"></a>`labels` | [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="local_id"></a>`local_id` | [core.md](core.md), [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="media"></a>`media` | [PRV_ENTITY](families/PRV_ENTITY.md) |
| <a id="member_order"></a>`member_order` | No payload field: the order of a set's members, in the `-r2` and `-r3` contexts and the V1.3 one ([Two editions](#two-editions)) |
| <a id="method"></a>`method` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md), [PRV_OBSERVATION](families/PRV_OBSERVATION.md) |
| <a id="mode"></a>`mode` | [core.md](core.md), [PRV_ATTESTATION](families/PRV_ATTESTATION.md), [PRV_DECISION](families/PRV_DECISION.md), [PRV_OBSERVATION](families/PRV_OBSERVATION.md) |
| <a id="ns"></a>`ns` | [core.md](core.md), [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="objects"></a>`objects` | [PRV_EVENT](families/PRV_EVENT.md) |
| <a id="observed_at"></a>`observed_at` | [core.md](core.md) |
| <a id="observed_from"></a>`observed_from` | [PRV_OBSERVATION](families/PRV_OBSERVATION.md) |
| <a id="observed_to"></a>`observed_to` | [PRV_OBSERVATION](families/PRV_OBSERVATION.md) |
| <a id="observer"></a>`observer` | [PRV_OBSERVATION](families/PRV_OBSERVATION.md) |
| <a id="outcome"></a>`outcome` | [PRV_DECISION](families/PRV_DECISION.md) |
| <a id="participants"></a>`participants` | [PRV_EVENT](families/PRV_EVENT.md) |
| <a id="predecessor"></a>`predecessor` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="price"></a>`price` | [PRV_EVENT](families/PRV_EVENT.md) |
| <a id="profile"></a>`profile` | [core.md](core.md) |
| <a id="profile_version"></a>`profile_version` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="protocol"></a>`protocol` | [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="public"></a>`public` | [core.md](core.md) |
| <a id="public_key"></a>`public_key` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="qualifier"></a>`qualifier` | [PRV_RELATION](families/PRV_RELATION.md) |
| <a id="reason"></a>`reason` | [core.md](core.md) |
| <a id="recognized_signers"></a>`recognized_signers` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="ref"></a>`ref` | [core.md](core.md), [PRV_OBSERVATION](families/PRV_OBSERVATION.md) |
| <a id="registry"></a>`registry` | [core.md](core.md), [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="resolved_at"></a>`resolved_at` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="result"></a>`result` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md), [PRV_OBSERVATION](families/PRV_OBSERVATION.md) |
| <a id="revision"></a>`revision` | [core.md](core.md) |
| <a id="role"></a>`role` | [core.md](core.md), [PRV_ENTITY](families/PRV_ENTITY.md), [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="salt"></a>`salt` | [core.md](core.md) |
| <a id="schema"></a>`schema` | [core.md](core.md) |
| <a id="scheme"></a>`scheme` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md), [PRV_ENTITY](families/PRV_ENTITY.md) |
| <a id="scope"></a>`scope` | [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="sealed"></a>`sealed` | [core.md](core.md) |
| <a id="sha256"></a>`sha256` | [core.md](core.md) |
| <a id="signature"></a>`signature` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="signer"></a>`signer` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md), [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="source"></a>`source` | [PRV_RELATION](families/PRV_RELATION.md) |
| <a id="statement"></a>`statement` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="statement_digest"></a>`statement_digest` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="status"></a>`status` | [core.md](core.md), [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="subject"></a>`subject` | [core.md](core.md), [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="subject_derivation"></a>`subject_derivation` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="subject_prefix"></a>`subject_prefix` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="successor"></a>`successor` | [PRV_REGISTRY](families/PRV_REGISTRY.md) |
| <a id="summary"></a>`summary` | [core.md](core.md), [PRV_EVENT](families/PRV_EVENT.md) |
| <a id="supports"></a>`supports` | [core.md](core.md) |
| <a id="target"></a>`target` | [PRV_OBSERVATION](families/PRV_OBSERVATION.md), [PRV_RELATION](families/PRV_RELATION.md) |
| <a id="terms"></a>`terms` | [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="text"></a>`text` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md), [PRV_DECISION](families/PRV_DECISION.md) |
| <a id="translation_of"></a>`translation_of` | [PRV_DOCUMENT](families/PRV_DOCUMENT.md) |
| <a id="uri"></a>`uri` | [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="valid"></a>`valid` | [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="valid_as_recorded"></a>`valid_as_recorded` | [PRV_RIGHTS](families/PRV_RIGHTS.md) |
| <a id="value"></a>`value` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md), [PRV_ENTITY](families/PRV_ENTITY.md) |
| <a id="verification"></a>`verification` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md) |
| <a id="version"></a>`version` | [core.md](core.md), [PRV_OBSERVATION](families/PRV_OBSERVATION.md) |
| <a id="visibility"></a>`visibility` | [core.md](core.md), [PRV_EVENT](families/PRV_EVENT.md), [PRV_OBSERVATION](families/PRV_OBSERVATION.md), [PRV_RELATION](families/PRV_RELATION.md) |
| <a id="vote"></a>`vote` | [PRV_DECISION](families/PRV_DECISION.md) |
| <a id="when"></a>`when` | [PRV_DECISION](families/PRV_DECISION.md), [PRV_EVENT](families/PRV_EVENT.md), [PRV_RELATION](families/PRV_RELATION.md) |
| <a id="when_as_recorded"></a>`when_as_recorded` | [PRV_DECISION](families/PRV_DECISION.md), [PRV_EVENT](families/PRV_EVENT.md), [PRV_RELATION](families/PRV_RELATION.md) |
| <a id="PRV_REGISTRY"></a>`PRV_REGISTRY` | [PRV_REGISTRY](families/PRV_REGISTRY.md): the record type, as a node's type |
| <a id="PRV_ENTITY"></a>`PRV_ENTITY` | [PRV_ENTITY](families/PRV_ENTITY.md): the record type, as a node's type |
| <a id="PRV_RELATION"></a>`PRV_RELATION` | [PRV_RELATION](families/PRV_RELATION.md): the record type, as a node's type |
| <a id="PRV_EVENT"></a>`PRV_EVENT` | [PRV_EVENT](families/PRV_EVENT.md): the record type, as a node's type |
| <a id="PRV_DECISION"></a>`PRV_DECISION` | [PRV_DECISION](families/PRV_DECISION.md): the record type, as a node's type |
| <a id="PRV_OBSERVATION"></a>`PRV_OBSERVATION` | [PRV_OBSERVATION](families/PRV_OBSERVATION.md): the record type, as a node's type |
| <a id="PRV_RIGHTS"></a>`PRV_RIGHTS` | [PRV_RIGHTS](families/PRV_RIGHTS.md): the record type, as a node's type |
| <a id="PRV_DOCUMENT"></a>`PRV_DOCUMENT` | [PRV_DOCUMENT](families/PRV_DOCUMENT.md): the record type, as a node's type |
| <a id="PRV_ATTESTATION"></a>`PRV_ATTESTATION` | [PRV_ATTESTATION](families/PRV_ATTESTATION.md): the record type, as a node's type |

## What the self-test checks

`python profile/tools/check.py` checks the seven context files' syntax and coverage, with the
standard library only:

- the document is one `@context`, of `@version` 1.1;
- every term definition uses JSON-LD keywords, containers and types only;
- every compact IRI uses a prefix the context defines, and no term shadows a prefix;
- every field name in the nine V1.1 schemas, 106 in all, has a term in each V1.1 context;
- every one in the nine V1.2 schemas, 110, has a term in each V1.2 context, and every one in the
  nine V1.3 schemas, 124, in the V1.3 context;
- the `prv` and `@vocab` of the V1.3 context and the `-r3` ones are
  `https://6529.io/provenance/terms/json-ld.md#`;
- the [Terms](#terms) table has an anchor for each `prv:` term those contexts map to and for each
  record type, 116 in all;
- in the `-r2` and `-r3` contexts and the V1.3 one, `members` has the `@set` container and
  `member_order` the `@list` one;
- the first two files and the `-r2` ones keep the SHA-256 of their bytes.

It does not expand a payload with a JSON-LD processor, or check the RDF one would produce. No
processor is among the repository's dependencies, and adding one, such as pyld, would be a new
dependency. The triples above for `@set` and `@list` are what JSON-LD 1.1 defines for those
containers; no processor was run on the `-r2`, `-r3` or V1.3 contexts.
