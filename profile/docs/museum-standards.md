# Museum standards

A profile record uses the identifiers and conventions a museum's collection system already uses.
An entity lists its accession number, its token and its Getty ULAN or Wikidata ID. A creator or a
place can be a Getty or Wikidata URI, a date is an EDTF string, and a label is a language map with
BCP 47 tags. A record can therefore be joined to Getty and Wikidata data. Its nine families line up
with CIDOC CRM and Linked Art, so tooling can export a registry to Linked Art or LIDO without a new
vocabulary.

The table gives what this repository does with each standard today. The sections after it say
which of the profile's fields carry what each standard needs, and where the fit is partial.

| Standard | In this repository today |
| --- | --- |
| CIDOC CRM, Linked Art | The correspondence in [CIDOC CRM and Linked Art](#cidoc-crm-and-linked-art). No exporter. |
| LIDO | The correspondence in [LIDO](#lido). No exporter. |
| Spectrum | The correspondence in [Spectrum](#spectrum). |
| PREMIS | The correspondence in [PREMIS](#premis). No exporter. |
| IIIF | The correspondence in [IIIF](#iiif). No manifest builder. |
| Getty AAT, ULAN, TGN, Wikidata | Identifier and reference fields that take their IDs and URIs. The checker does not look terms up. |
| JSON-LD | Records are plain JSON with no `@context`. |
| EDTF, BCP 47 | The schemas check the form of every EDTF date and language tag. |
| Dublin Core | The correspondence in [Dublin Core](#dublin-core). |

## Identifiers, dates and languages

| Standard | Where the profile uses it |
| --- | --- |
| Accession numbers, catalogue numbers | The institution mints one as each entity's `local_id` ([subject-ids.md](subject-ids.md)) and can list it in `body.identifiers` |
| [CAIP-19](https://chainagnostic.org/CAIPs/caip-19) | A token, as `eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031`, in `body.identifiers` or in any reference |
| [Getty ULAN and TGN](https://www.getty.edu/research/tools/vocabularies/) | An agent's or place's ID in `body.identifiers`, or its URI wherever a reference is allowed, such as `created_by`, an event's `participants` and `where` |
| [Wikidata](https://www.wikidata.org/) | The same two places: a `Q` ID in `body.identifiers`, or the entity URI as a reference |
| DOI, ISBN | `body.identifiers`, a reference (`doi:10.1000/182`), or a `local_id` where the subject is the published thing |
| [EDTF](https://www.loc.gov/standards/datetime/) | Every date the record describes: an entity's `date`, an event's `when`, a relation's `when`, a rights record's `valid`. `1938-11~` is about November 1938. |
| [BCP 47](https://www.rfc-editor.org/info/bcp47) | `lang`, a document's `content_lang`, and the keys of every language map, such as `label`, `title` and `text` |
| ISO 3166 | A rights record's `jurisdiction` |

An identifier is `{scheme, value}`, and the scheme is a lowercase name the institution chooses,
such as `accession_number`, `caip19`, `ulan` or `wikidata`. The profile does not fix the list. An
entity's subject ID always derives from its minted ID, and external IDs go in `identifiers`,
because an external ID can turn out wrong or move. A museum's rule that an accession number is
never reused gives the same stability.

The 6529 Network Museum's catalog lists 26 accession numbers and 21 CAIP-19 tokens. It lists no
ULAN or Wikidata ID yet.

## CIDOC CRM and Linked Art

[CIDOC CRM](https://cidoc-crm.org/) (ISO 21127) is ICOM's reference model for cultural heritage
information. [Linked Art](https://linked.art/) is a JSON-LD profile of CIDOC CRM for describing
art, and the profile's families line up with its types. `DigitalObject` comes from
[CRMdig](https://cidoc-crm.org/crmdig/), the CRM extension for digital objects.

| Family and kind | CIDOC CRM | Linked Art | Fit |
| --- | --- | --- | --- |
| `PRV_ENTITY` `object`, `component`, `physical_tag` | E22 Human-Made Object | `HumanMadeObject` | Close. A component's `component_of` relation is `part_of`. |
| `PRV_ENTITY` `work` | E22 Human-Made Object, or D1 Digital Object for a born-digital work, showing an E36 Visual Item | `HumanMadeObject`, which `shows` a `VisualItem`, or a `DigitalObject`, which `digitally_shows` one | Partial. The profile has one entity for the work; Linked Art separates the object from the image it shows. |
| `PRV_ENTITY` `digital_object` | D1 Digital Object | `DigitalObject` | Close |
| `PRV_ENTITY` `token` | No class. A token's CAIP-19 is an E42 Identifier. | `Identifier` on the work | Partial. A token is a ledger entry, which neither model has. |
| `PRV_ENTITY` `edition` | No single class | A `Set` of the copies, or a classified `HumanMadeObject` | Partial. It depends on how the institution counts copies. |
| `PRV_ENTITY` `agent` | E21 Person, or E39 Actor | `Person` | Close |
| `PRV_ENTITY` `group` | E74 Group | `Group` | Close |
| `PRV_ENTITY` `place` | E53 Place | `Place` | Close |
| `PRV_ENTITY` `collection`, `set` | E78 Curated Holding | `Set`, or `CuratedHolding` for a curated collection | Close. A set's `members` is `member_of`. |
| `PRV_ENTITY` `exhibition`, `program` | E7 Activity | `Activity`, classified by type | Close for the activity. The exhibition checklist is a `set`. |
| `PRV_ENTITY` `publication` | E33 Linguistic Object, or E73 Information Object | `LinguisticObject` | Close |
| `PRV_ENTITY` `environment` | No class | None | None. It names the software and hardware a digital work runs on. |
| `PRV_RELATION` | Properties, not classes: `created_by` is `P108i` with `P14`, `component_of` `P46i`, `held_by` `P50` or `P52`, `documents` `P70` | `produced_by` with `carried_out_by`, `part_of`, `current_custodian` or `current_owner`, `documents` | Close for those kinds. `same_as` is `equivalent`. `bound_to`, `corroborates` and `disputes` have no property. A relation with its own evidence or dispute is an E13 Attribute Assignment (`AttributeAssignment`). |
| `PRV_EVENT` `creation`, `mint` | E12 Production | `Production` | Close for creation. A mint is the token's production, which the models do not separate from the work's. |
| `PRV_EVENT` `transfer`, `sale` | E8 Acquisition | `Acquisition`, with a `Payment` for a sale | Close |
| `PRV_EVENT` `loan`, `loss`, `seizure`, `restitution` | E10 Transfer of Custody, with E8 Acquisition where title moves | `TransferOfCustody`, `Acquisition` | Close for custody. The kind says which; the models classify it by type. |
| `PRV_EVENT` `exhibition_showing` | E7 Activity | `Activity` | Close |
| `PRV_EVENT` `treatment` | E11 Modification | `Modification` | Close |
| `PRV_DECISION` `accession`, `deaccession`, `selection` | E87 Curation Activity, `P147` curated an E78 Curated Holding | `CurationActivity`, or an `Activity` with `added_member` or `removed_member` | Close |
| `PRV_DECISION` `gift_acceptance` | E8 Acquisition | `Acquisition` | Close |
| `PRV_DECISION` `attribution` | E13 Attribute Assignment | `AttributeAssignment` | Close |
| `PRV_DECISION` other kinds | E7 Activity | `Activity` | Partial. Neither model has a decision class; `outcome`, `authority` and `vote` have no property. |
| `PRV_OBSERVATION` `condition` | E14 Condition Assessment | `ConditionAssessment` | Close |
| `PRV_OBSERVATION` other kinds | E16 Measurement, or E13 Attribute Assignment for a result that is not a number | `Measurement`, `AttributeAssignment` | Partial. `method` and `environment` go in referred-to text. |
| `PRV_RIGHTS` | E30 Right | `Right` | Close for the position. `scope` and `status` become classifications. |
| `PRV_DOCUMENT` | E33 Linguistic Object; a translation is `P73i` | `LinguisticObject`, `translation_of` | Close |
| `PRV_ATTESTATION` | E13 Attribute Assignment by the third party, documented by an E31 Document | `AttributeAssignment`, `LinguisticObject` | Partial. The signature and its verification have no class. |
| `PRV_REGISTRY` | None | None | None. It describes the registry itself. |

Three core fields line up with the models too. A record's `evidence` maps to `P70i` is documented
in, Linked Art's `documented_in`. Its `assertion.mode` and `certainty` map to an E13 Attribute
Assignment with a type. An EDTF date maps to an E52 Time-Span, whose begin and end an exporter
computes from the string: `1938-11~` gives the start and end of November 1938, marked approximate.

Linked Art classifies with Getty AAT terms: object types, materials, techniques and roles. The
profile has no field for an AAT term. Its kinds and roles are its own lowercase words, which an
exporter maps to AAT, and an institution that classifies with AAT keeps the terms in `ext`
([core.md](core.md#extensions)).

## LIDO

[LIDO](https://cidoc.mini.icom.museum/working-groups/lido/) is ICOM CIDOC's XML schema for
harvesting museum object descriptions into portals such as Europeana. Its parts map to the
families:

| LIDO | Profile |
| --- | --- |
| `objectIdentificationWrap`: titles, repository, work ID | An entity's `label`, `description` and `identifiers` |
| `eventWrap`: production, acquisition, exhibition | An entity's `created_by`, `PRV_EVENT`, an `accession` decision |
| `objectRelationWrap`: related works, subjects | `PRV_RELATION` |
| `rightsWorkWrap`, `rightsResource` | `PRV_RIGHTS` |
| `resourceWrap` | An entity's `media` |
| `recordWrap`: record ID and source | The version's subject, registry and digest |

LIDO's `objectClassificationWrap`, object type and classification, needs terms the profile does
not hold. An institution keeps them in `ext` or in its own system.

## Spectrum

[Spectrum](https://collectionstrust.org.uk/spectrum/) is the Collections Trust's standard for
collections management procedures. The profile records what those procedures produce:

| Spectrum procedure | Profile record |
| --- | --- |
| Acquisition and accessioning | `PRV_DECISION` `gift_acceptance` and `accession`, a `PRV_EVENT` `transfer` |
| Cataloguing | `PRV_ENTITY`, a `PRV_DOCUMENT` `catalogue_entry` |
| Loans in and out | `PRV_DECISION` `loan_approval`, `PRV_EVENT` `loan` |
| Condition checking | `PRV_OBSERVATION` `condition` |
| Rights management | `PRV_RIGHTS` |
| Deaccessioning and disposal | `PRV_DECISION` `deaccession`, `PRV_EVENT` `transfer` |

The workflow itself, its states and approval steps, stays in the institution's own system
([uses-and-generalization.md](../history/uses-and-generalization.md#47-what-the-profile-leaves-to-the-institution)).

## PREMIS

[PREMIS](https://www.loc.gov/standards/premis/) is the Library of Congress data dictionary for
preservation metadata. A content reference holds what PREMIS calls an object's fixity, size and
format: `sha256`, `bytes` and `media_type`, with the CID that locates the bytes. A
`PRV_OBSERVATION` of kind `fixity` is a PREMIS fixity-check event, with its method and interval.
`PRV_RIGHTS` covers PREMIS Rights, and the agents a record names cover PREMIS Agents. The registry
adds what PREMIS records as the ingest event: the account that published each version, and the
block time.

## IIIF

[IIIF](https://iiif.io/) is a set of APIs for delivering and presenting images. An entity's `media`
lists its files by CID, SHA-256, size and media type, with a role that tells the work from its
documentation. That is what a IIIF Presentation manifest lists. The profile has no IIIF field, and
no tool here builds a manifest.

## Dublin Core

[Dublin Core](https://www.dublincore.org/specifications/dublin-core/dcmi-terms/) describes
published resources. A `PRV_DOCUMENT` carries its terms for a text: `title` is `dc:title`,
`authors` is `dc:creator`, `content_lang` is `dc:language`, and the content reference's
`media_type` is `dc:format`.
