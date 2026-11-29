# Museum standards

6529 Provenance supports the cataloging conventions museums already share, all of them optional. A
work can carry your accession number and its token. An artist or a place can carry a Getty ULAN,
TGN or Wikidata ID, which helps readers find the same person or place across museum and library
collections. Under profile V1.2, which the beta.1 Sepolia registry has registered, a work's type,
materials and techniques and a creator's role can carry Getty AAT terms, and dates can use EDTF,
seasons included. Labels can carry BCP 47 language
tags. Because these names are shared, records connect to Getty and Wikidata data, and the toolkit's
optional exports write a registry as Linked Art, LIDO, PREMIS or IIIF.

| Standard | What 6529 Provenance offers |
| --- | --- |
| [CIDOC CRM](#cidoc-crm) | A table of each family and kind against the CRM class that fits, and where none does ([Families and CIDOC CRM classes](#families-and-cidoc-crm-classes)). The optional [JSON-LD context](json-ld.md) reads a payload as CRM-based linked data. |
| [Linked Art](#linked-art) | An optional export, `exportLinkedArt`, from `@6529-collections/provenance-core/linked-art` ([linked-art.md](../../docs/standards/linked-art.md)) |
| [Getty AAT, ULAN and TGN](#getty-vocabularies) | ULAN and TGN IDs and URIs in identifier and reference fields, and AAT terms in V1.2's `classified_as`, `materials`, `techniques` and `role_classified_as`. Optional checks against a vocabulary policy, `check.py --vocabulary POLICY` ([vocabularies.md](vocabularies.md)). |
| [Wikidata](#wikidata) | IDs and URIs in identifier and reference fields, which the optional [vocabulary checks](vocabularies.md) recognize |
| [LIDO](#lido) | An optional LIDO 1.1 export, `toLido`, from `@6529-collections/provenance-core/lido` ([lido.md](../../docs/standards/lido.md)) |
| [Spectrum](#spectrum) | A guide from each Spectrum 5.1 procedure to the family that records its outcome ([spectrum.md](spectrum.md)) |
| [PREMIS](#premis) | An optional PREMIS 3 export, `toPremis`, from `@6529-collections/provenance-core/premis` ([premis.md](../../docs/standards/premis.md)) |
| [IIIF](#iiif) | Optional Presentation 3.0 manifests and collections, `buildIiif`, from `@6529-collections/provenance-core/iiif` ([iiif.md](../../docs/standards/iiif.md)) |
| JSON-LD | Optional contexts for V1.1 and V1.2 payloads, which read a payload as linked data without changing its bytes ([json-ld.md](json-ld.md)) |
| [EDTF](#edtf) | The schemas check every EDTF date against the profile's subset of EDTF, and V1.2 adds seasons ([core.md](core.md#the-edtf-forms-v12-accepts)) |
| BCP 47 | The schemas check every language tag against the profile's subset of BCP 47 ([core.md](core.md#language-tags)) |
| [Dublin Core](#dublin-core) | The JSON-LD context maps a document's title, language and format to Dublin Core terms ([json-ld.md](json-ld.md)) |

## Identifiers, dates and languages

| Standard | Where the profile uses it |
| --- | --- |
| Accession numbers, catalogue numbers | The institution mints one as each entity's `local_id` ([subject-ids.md](subject-ids.md)) and can list it in `body.identifiers` |
| [CAIP-19](https://chainagnostic.org/CAIPs/caip-19) | A token, as `eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031`, in `body.identifiers` or in any reference |
| Getty ULAN and TGN | An agent's or place's ID in `body.identifiers`, or its URI wherever a reference is allowed, such as `created_by`, an event's `participants` and `where` |
| Getty AAT | Under V1.2, an entity's `classified_as`, `materials` and `techniques`, and an agent role's `role_classified_as`, each a list of terms such as `http://vocab.getty.edu/aat/300033618` |
| Wikidata | The same places as ULAN: a `Q` ID in `body.identifiers`, or the entity URI as a reference |
| DOI, ISBN | `body.identifiers`, a reference (`doi:10.1000/182`), or a `local_id` where the subject is the published thing |
| EDTF | Every date the record describes: an entity's `date`, an event's `when`, a relation's `when`, a rights record's `valid` |
| [BCP 47](https://www.rfc-editor.org/info/bcp47) | `lang`, a document's `content_lang`, and the keys of every language map, such as `label`, `title` and `text` |
| ISO 3166 | A rights record's `jurisdiction` |

An identifier is `{scheme, value}`, with a lowercase scheme name the institution chooses, such as
`accession_number`, `caip19`, `ulan` or `wikidata`; the profile does not fix the list. An entity's
subject ID always derives from the ID the institution minted, and external IDs go in `identifiers`,
because an external ID can turn out wrong or move. It is the same rule that keeps a museum from
reusing an accession number.

Release 2 of the 6529 Network Museum's catalog lists 26 accession numbers, 21 CAIP-19 tokens, 12
Wikidata IDs and 6 Getty ULAN IDs. It classifies 60 records and 33 creator roles with Getty AAT
terms.

## CIDOC CRM

The [CIDOC Conceptual Reference Model](https://cidoc-crm.org/) is a formal ontology for cultural
heritage information: it defines the concepts and relationships that museum, library and archive
records use, so data from different systems can be joined. The CIDOC CRM Special Interest Group, a
volunteer group of member institutions, maintains it under CIDOC, ICOM's committee for
documentation. It has been an ISO standard since 2006, now
[ISO 21127:2023](https://cidoc-crm.org/).

The group's [members](https://cidoc-crm.org/sig-members-list) include the Bibliothèque nationale de
France, the Germanisches Nationalmuseum, the Musée d'art et d'histoire de Genève and Historic
England. Its [list of use cases](https://cidoc-crm.org/useCasesPage) includes ResearchSpace, Arches,
WissKI and the German Digital Library.

The CRM names its classes with an E number and its properties with a P number. The making of a work
is an event that links the work to its maker:

```text
E12 Production   P108 has produced    E22 Human-Made Object   "Jeanne (Spring)"
E12 Production   P14 carried out by   E21 Person              "Édouard Manet"
```

The CRM's extensions add classes for other fields: [CRMdig](https://cidoc-crm.org/crmdig/) adds
D1 Digital Object, which born-digital works need.

Nearly every family and kind corresponds to a CRM class, as
[Families and CIDOC CRM classes](#families-and-cidoc-crm-classes) shows, so a museum never writes CRM
itself. The optional [JSON-LD context](json-ld.md) reads a payload, unchanged, as linked data in CRM
terms, which helps the records join the research data of the institutions above.

## Linked Art

[Linked Art](https://linked.art/about/) is a community of museum and cultural heritage
professionals that defines a data model for describing cultural heritage, and an API for reading
it. The model is an application profile of CIDOC CRM: its
[JSON-LD context](https://linked.art/ns/v1/linked-art.json) maps each type to a CRM class, such as
`HumanMadeObject` to E22 Human-Made Object. An editorial board drawn from participating institutions
has managed it since January 2019 ([community](https://linked.art/community/)).

Its [participants](https://linked.art/community/) include the J. Paul Getty Trust, the Louvre, the
Metropolitan Museum of Art, the Museum of Modern Art, the Rijksmuseum, the Smithsonian Institution,
the Victoria and Albert Museum and the Yale Center for British Art.

A Linked Art record is a JSON-LD document. Its `type` comes from the model, and `classified_as`
points to Getty AAT terms. The model's [basic patterns](https://linked.art/model/base/) open with
this object:

```json
{
  "@context": "https://linked.art/ns/v1/linked-art.json",
  "id": "https://linked.art/example/object/spring/2",
  "type": "HumanMadeObject",
  "_label": "Jeanne (Spring) by Manet",
  "classified_as": [
    { "id": "http://vocab.getty.edu/aat/300133025", "type": "Type", "_label": "Artwork" },
    { "id": "http://vocab.getty.edu/aat/300033618", "type": "Type", "_label": "Painting" }
  ]
}
```

The toolkit's optional [Linked Art export](../../docs/standards/linked-art.md), `exportLinkedArt`
from `@6529-collections/provenance-core/linked-art`, maps profile V1.1 and V1.2 records. The latest
version of each public work, object, artist, collection, text and decision becomes a document like
this one; sealed, withdrawn and superseded records are skipped. A V1.2 record's terms become
`classified_as`, `made_of` and `technique`. Every document cites the registry record it
came from, so a reader can check each statement against the chain.

## Families and CIDOC CRM classes

The table maps each family and kind to the CIDOC CRM class and the Linked Art type that carry the
same fact. The Linked Art names are those in its [JSON-LD context](https://linked.art/ns/v1/linked-art.json).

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

The four V1.2 vocabulary fields map as the [JSON-LD context](json-ld.md) maps them:

| V1.2 field | CIDOC CRM | Linked Art |
| --- | --- | --- |
| `classified_as` | `P2` has type | `classified_as` |
| `materials` | `P45` consists of | `made_of` |
| `techniques` | `P32` used general technique | `technique` |
| `role_classified_as` | `P14.1` in the role of | None |

## Getty vocabularies

The [Getty Vocabularies](https://www.getty.edu/research-conservation/tools-databases/vocabularies/about/)
are structured vocabularies for the visual arts, managed by the Getty Vocabulary Program. Three of
them matter here. The Art & Architecture Thesaurus (AAT) holds concepts for art, architecture,
conservation and cultural heritage. The Union List of Artist Names (ULAN) holds people and firms,
and the Getty Thesaurus of Geographic Names (TGN) holds places
([Getty Vocabularies](https://www.getty.edu/research-conservation/tools-databases/vocabularies/)).
Getty has published the AAT, TGN and ULAN as Linked Open Data since 2013, under the Open Data
Commons Attribution License
([about](https://www.getty.edu/research-conservation/tools-databases/vocabularies/about/)).

Institutions, consortia and individuals contribute terms, and Getty keeps
[a list of contributors](https://www.getty.edu/research-conservation/tools-databases/vocabularies/contributors/).
Linked Art classifies objects with AAT terms, as in the example above, and Wikidata links its items
to ULAN, AAT and TGN IDs ([Wikidata](#wikidata)).

Every term, name and place has a numeric ID and a URI. The AAT concept "Painting" is
`http://vocab.getty.edu/aat/300033618` in the [Linked Art example](https://linked.art/model/base/).

A record can carry an artist's ULAN ID or a place's TGN ID in `body.identifiers`, or use its URI as
a reference, such as a `created_by` agent or an event's `where`. That helps readers find everything
else filed under the same name. Under V1.2, an entity's `classified_as`, `materials` and
`techniques` and an agent role's `role_classified_as` hold AAT terms as URIs, and the schema refuses
a term under `http://vocab.getty.edu/aat/` or `https://vocab.getty.edu/aat/` that is not
`http://vocab.getty.edu/aat/` and a number. Other AAT addresses, such as Getty's `/page/` form,
pass the schema, and the vocabulary checks report them ([core.md](core.md#vocabulary-terms)). The optional
[vocabulary checks](vocabularies.md), `check.py --vocabulary POLICY`, measure a set of records
against the institution's own policy: which entities must name an authority record, which works
must name their token, and which roles and licences it uses.

## Wikidata

[Wikidata](https://www.wikidata.org/wiki/Wikidata:Introduction) is a free, collaborative,
multilingual knowledge base that supplies structured data to Wikipedia, the other Wikimedia wikis
and anyone else. Its editors and bots enter the data, which is published under the Creative Commons
Public Domain Dedication.

Each item has a `Q` ID, and each property a `P` ID. Wikidata links its items to the Getty
vocabularies through three properties:

| Property | Holds |
| --- | --- |
| [`P245`](https://www.wikidata.org/wiki/Property:P245) | A ULAN ID |
| [`P1014`](https://www.wikidata.org/wiki/Property:P1014) | An AAT ID |
| [`P1667`](https://www.wikidata.org/wiki/Property:P1667) | A TGN ID |

A record can carry a Wikidata ID in `body.identifiers`, or use the entity URI as a reference. A
reader can follow it to the artist's ULAN record and the reverse, so one ID reaches both. The
optional [vocabulary checks](vocabularies.md) recognize Wikidata IDs and URIs alongside the Getty
ones.

## LIDO

[LIDO](https://icom-documentation.mini.icom.museum/working-groups/lido/lido-overview/about-lido/what-is-lido/),
Lightweight Information Describing Objects, is an XML schema for delivering museum object
descriptions to portals and aggregators. One institution can then supply the same data to many
portals without a mapping for each. LIDO v1.0 was released at the ICOM CIDOC conference in 2010,
and v1.1 in December 2021. It is an application of CIDOC CRM, and grew out of CDWA Lite, from the
J. Paul Getty Trust and ARTstor, and museumdat, from the German Museums Association
([background](https://icom-documentation.mini.icom.museum/working-groups/lido/lido-overview/about-lido/lidos-background/)).
The [LIDO Working Group](https://icom-documentation.mini.icom.museum/working-groups/lido/) of ICOM
CIDOC maintains it.

Aggregators publish LIDO profiles of their own: the German Digital Library (DDB LIDO) and Finland's
Finna both have one, and so does EODEM, a profile for exchanging exhibition object data
([LIDO profiles](https://icom-documentation.mini.icom.museum/working-groups/lido/lido-overview/profiles/)).

A LIDO record describes one object. Its descriptive part holds identification, classification,
events and relations, and its administrative part holds rights, the record itself and resources
([LIDO schema](https://icom-documentation.mini.icom.museum/working-groups/lido/lido-overview/lido-schema/)).
An abbreviated record:

```xml
<lido:lido xmlns:lido="http://www.lido-schema.org">
  <lido:lidoRecID lido:type="local">EX-W-0001</lido:lidoRecID>
  <lido:descriptiveMetadata xml:lang="en">
    <lido:objectIdentificationWrap>
      <lido:titleWrap>
        <lido:titleSet>
          <lido:appellationValue>Example work</lido:appellationValue>
        </lido:titleSet>
      </lido:titleWrap>
    </lido:objectIdentificationWrap>
  </lido:descriptiveMetadata>
</lido:lido>
```

The toolkit's optional [LIDO export](../../docs/standards/lido.md), `toLido` from
`@6529-collections/provenance-core/lido`, writes one such record per work, with its title, token,
creators, accession, rights and images from profile V1.1 and V1.2 records. A V1.2 record's terms
become LIDO's work types, materials and techniques, and actor roles. A museum can then send its
registry to the portals that take LIDO without keeping a second catalog. Its
[field mapping](../../docs/standards/lido.md#field-mapping) leaves out exhibitions, condition
reports and texts, which LIDO would hold in its relation sections.

## Spectrum

[Spectrum](https://collectionstrust.org.uk/spectrum/spectrum-5/) is the UK's collections management
standard, published by Collections Trust and used in other countries too. All Accredited museums in
the UK use it. The current version, Spectrum 5.1, was published in September 2022. It is free to use
non-commercially, in English, Welsh, German and Swedish, with Spectrum 5.0 in six more languages
([Spectrum](https://collectionstrust.org.uk/spectrum/)).

Spectrum describes what a museum does with its collection as 21
[procedures](https://collectionstrust.org.uk/spectrum/procedures/), nine of them primary. Each has a
definition, its scope, the minimum requirements a museum's own procedure meets, and a suggested
workflow with the units of information to record. It is not software, and works with paper records
or a collections management system
([introduction](https://collectionstrust.org.uk/spectrum/spectrum-5/)).

A registry can record what the procedures produce, which helps a reader outside the museum see each
accession, loan and deaccession as the dated act it was. The profile's
[Spectrum guide](spectrum.md) names, for each of the 21 procedures, the family that records its
outcome, with examples from the Museum's Sepolia catalog. Valuation and insurance stay out of the
profile, because they are confidential, and the workflow itself stays in the museum's own system.

## PREMIS

[PREMIS](https://www.loc.gov/standards/premis/) is the data dictionary for preservation metadata:
what a repository records to keep digital objects usable over time. Its
[version 3.0](https://www.loc.gov/standards/premis/v3/index.html) defines four entities: Objects,
Events, Rights and Agents. A working group convened by OCLC and RLG first wrote it. The PREMIS
Editorial Committee now maintains it, and the Library of Congress is its maintenance agency
([editorial committee](https://www.loc.gov/standards/premis/premis-editorial-committee.html)).

The committee's members come from the Library of Congress, the US National Archives and Records
Administration and the Royal Library of Denmark, among others. Two preservation vendors, Preservica
and Artefactual Systems, sit on it too
([editorial committee](https://www.loc.gov/standards/premis/premis-editorial-committee.html)).

A PREMIS Object records the fixity of a file as a digest and its algorithm. Every file a record
names carries the same facts, plus the CID that locates the bytes:

```json
{
  "cid": "bafkreicmyazcjgtev2n4t6ym72itild4irasfqf5llssnqprddp6jtznva",
  "sha256": "0x4cc032249a64ae9bc9fb0cfe91342c7c444122c0bd5ae526c1f118dfe4cf2da8",
  "bytes": 681,
  "media_type": "text/markdown",
  "canonicalization": "RAW_BYTES_LF"
}
```

`sha256` is the PREMIS message digest under algorithm SHA-256, `bytes` its size, and `media_type`
its format. A `PRV_OBSERVATION` of kind `fixity` can record a file check as a PREMIS fixity-check
Event, with its method and interval.

The toolkit's optional [PREMIS export](../../docs/standards/premis.md), `toPremis` from
`@6529-collections/provenance-core/premis`, writes each record version and each file of a release as
a PREMIS Object with its fixity, and each publication as an Event with its transaction. A
preservation system can then check every byte of a release against the hashes the registry holds.

## IIIF

[IIIF](https://iiif.io/get-started/how-iiif-works/), the International Image Interoperability
Framework, standardizes how images and audio-visual files are delivered and viewed on the web. Its
[Image API](https://iiif.io/api/image/3.0/) delivers an image's pixels at a size, region or
rotation set in the URL. Its [Presentation API](https://iiif.io/api/presentation/3.0/) describes how
to show an object, in a JSON-LD document called a manifest.

The IIIF Consortium has [73 members](https://iiif.io/community/consortium/members/), among them the
British Library, the Bibliothèque nationale de France, Europeana, the J. Paul Getty Trust, the
National Gallery of Art, the Smithsonian Institution and the Vatican Library.

A Presentation 3.0 manifest names an object and lists one canvas per image in `items`. Its labels
are language maps, as the profile's are:

```json
{
  "@context": "http://iiif.io/api/presentation/3/context.json",
  "id": "https://example.org/iiif/EX-W-0001/manifest",
  "type": "Manifest",
  "label": { "en": ["Example work"] },
  "items": []
}
```

The toolkit's optional [IIIF module](../../docs/standards/iiif.md), `buildIiif` from
`@6529-collections/provenance-core/iiif`, builds those manifests and collections from profile V1.1
and V1.2 records. Each image of the work itself becomes a canvas, painted from its IPFS CID through
a gateway. The record's label, creators, identifiers and licence sit beside it, and a documentation
image is linked in `seeAlso`, never painted. The images are whole files with no IIIF Image API
service, so a viewer scales the full image and cannot fetch tiles.

## EDTF

The [Extended Date/Time Format](https://www.loc.gov/standards/datetime/) is a Library of Congress
specification for dates that are uncertain, approximate or partly unknown. It has three conformance
levels: level 0 is a subset of ISO 8601-1, and levels 1 and 2 add features of ISO 8601-2. `1985-04`
is a month and `1985` a year; `?` marks a date as uncertain, `~` as approximate, and `%` as both.

Dates can use the EDTF forms the profile's schemas accept. A date runs to the day, with an optional
UTC time, and takes `?`, `~` or `%`, and `X` for an unspecified digit. An interval can have an open
end (`..`). `1938-11~` is about November 1938, and `1890/1899` a decade. Under V1.2 a date can also
be a season, so spring 2021 is `2021-21`. The schemas check the form of each month and day, so
`2021-13` fails; they do not know month lengths, so `2021-02-31` passes.

## Dublin Core

[Dublin Core](https://www.dublincore.org/specifications/dublin-core/dcmi-terms/) is the Dublin Core
Metadata Initiative's set of terms for describing resources. Its original fifteen elements are ISO
15836-1:2017. An essay or catalogue entry published as a `PRV_DOCUMENT` carries the terms a text
needs. The optional [JSON-LD context](json-ld.md) reads its `title` as `dcterms:title`, its
`content_lang` as `dcterms:language` and its content reference's `media_type` as `dcterms:format`.
