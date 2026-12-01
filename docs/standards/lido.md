# LIDO export

`toLido` writes a registry's works as LIDO 1.1, the XML format that museum aggregators such as
Europeana harvest. Each work becomes one `lido:lido` record with its title, token, creators,
accession, rights and images, built from profile V1.1 and V1.2 records and the chain facts of their versions.
It is an optional entry point, `@6529-collections/provenance-core/lido`, outside the package's main
entry point. It reads no chain and fetches nothing: the caller passes records whose payloads already
match their versions' digests.

## Run it

[`examples/export-lido.mjs`](../../examples/export-lido.mjs) reads a release, checks every version
against the registry, and writes the LIDO file:

```bash
pnpm install --frozen-lockfile
pnpm build
node examples/export-lido.mjs museum-lido.xml
```

On 29 November 2026, at Sepolia block 12,237,825, it read release 2 of the Museum registry
`0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03` (`RELEASE=2 FROM_BLOCK=12234267`). All 589 versions
matched their digest, canonical form and CID, and it wrote 29 LIDO records, one per work, in
178,759 bytes:

| The records that carry                          | Count |
| ----------------------------------------------- | ----: |
| A production event with its creators            |    29 |
| A production date                               |     6 |
| A CAIP-19 token in `objectPublishedID`          |    13 |
| A `repositoryWrap` with an accession number     |    13 |
| A current repository, from a `held_by` relation |     0 |
| An acquisition event from an accession decision |     8 |
| A rights statement                              |     8 |
| An image, in `resourceWrap`                     |    16 |

`GATEWAY` sets the prefix of file links (default `https://media.6529.io/ipfs/`), and `KINDS` the
entity kinds exported, comma-separated (default `work`).
[`examples/read-release.mjs`](../../examples/read-release.mjs) lists the network settings.

In code:

```ts
import { toLido } from "@6529-collections/provenance-core/lido";

const { xml, subjects } = toLido(records, {
  registry: "eip155:11155111:0x10e1c00d13c9281d9aed0c8581c41fea95c2bc03",
  gateway: "https://media.6529.io/ipfs/",
});
```

Each item of `records` holds a version's `subjectId`, `version` and parsed `payload`, and the chain
facts the export uses when they are present: `cid`, `publishedAt`, `publisher` and `contentHash`.
`subjects` lists the subject IDs exported, in document order. `omitted` lists each subject whose
newest version maps to nothing, with the reason, and `unresolvedPins` each pinned reference the
records do not hold ([Which records it reads](#which-records-it-reads)).

## Which records it reads

The entities of the `kinds` given, `work` by default, become LIDO records, in the order the records
were given. Each subject reads as its newest version that is not deleted. Only a public, active
version that the institution does not dispute is mapped: a sealed stub has no public body, and a
withdrawn, superseded or disputed record is no longer the institution's statement. A record whose
payload subject does not derive to the subject ID it was published under does not conform: it maps
to nothing and answers for no subject. `omitted` lists each subject left out this way. A reference
pinned to a version, `{registry, subject, version, digest}`, reads that version only, and only when
its digest equals the version's `contentHash` digest. The pin writes it as the schema does,
`keccak256:0x…` or `sha256:0x…`, and the prefix must name the version's hash algorithm. For each
work, the export also reads:

- the other entities that name the same thing: they share a CAIP-19 token or an accession number.
  The Museum describes CENTURY #31 both as a work and as the accessioned object
  `6529NM.2026.001.01`, and the LIDO record joins the two;
- the `created_by` relations whose source is one of them;
- the `documents` relations whose target is one of them, for their sources' files;
- the `accession` decisions with outcome `accessioned` about one of them;
- the newest `held_by` relation whose source is one of them and that still holds at `asOf`, for
  the current repository. A custody whose `when` interval closed before `asOf`, now by default, is
  past, however late it was published;
- the `PRV_RIGHTS` records about one of them.

## Field mapping

LIDO Terminology terms are written as `lido:conceptID` URIs under
`http://terminology.lido-schema.org/`, with their English label as `lido:term`.

| LIDO element                                                    | Written from                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lidoRecID`, `recordID`                                         | The work's subject ID, of type Local identifier (`lido00100`), with the registry's CAIP-10 ID as `lido:source`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `objectPublishedID`                                             | Each identifier that is a URI or names one (Wikidata, ULAN, VIAF, DOI), of type URI (`lido00099`); a CAIP-19 token, of type Local identifier with source `CAIP-19`                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `category`                                                      | Human-made object (`lido00096`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `objectWorkType`                                                | Each Getty AAT identifier, and each `classified_as` term of a V1.2 record, as its URI; otherwise the entity's kind, such as `work`, as a term                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `titleSet`                                                      | `body.label`, one `appellationValue` per language                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `repositorySet`                                                 | Each `workID`, of type Accession number (`lido00189`), is an `accession_number` identifier. Only with a `held_by` relation, the record's dated custody statement, is the set of type Current repository (`lido00475`), with that relation's target as `repositoryName`. An accession decision names who decided when it took effect, not who holds the work now.                                                                                                                                                                                                                                                                 |
| `objectDescriptionSet`                                          | `body.description`, one value per language                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Production event (`lido00007`)                                  | `eventActor`: the agents of `body.created_by` and of the `created_by` relations, one per agent with every role it holds. `eventDate`: `body.date` as `displayDate`, and its EDTF range as `earliestDate` and `latestDate`                                                                                                                                                                                                                                                                                                                                                                                                        |
| Production event, V1.2 terms                                    | `eventMaterialsTech`: a V1.2 record's `materials` and `techniques`, each a `termMaterialsTech` of type `material` or `technique` with the term's URI as its `conceptID`. A role's `role_classified_as` terms are further `roleActor` concepts of its actor. A season date, such as `2021-21`, gives its year as the earliest and latest date; winter, `24`, runs to February of the next year.                                                                                                                                                                                                                                   |
| Change of legal title event (`lido00001`, labelled Acquisition) | One per accession decision: `eventID` is the decision's subject ID, `eventActor` its `decided_by`, `eventDate` its `effective_at`, and `eventDescriptionSet` its `body.text`                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `rightsWorkSet`                                                 | One per rights record: one `rightsType`, as LIDO 1.1's Schematron allows untyped, a licence granted in full (kind `licence`, status `licensed` or `public_domain`) has the licence URI as `conceptID` and a term that names the licence, then the scope, such as `CC BY-NC 4.0; scope: all listed uses`. Any other record, such as a restricted licence, a restriction or a takedown that cites a licence, has no `conceptID` and a term that names its kind and status first, such as `restriction: restricted; licence: CC BY-NC 4.0; scope: commercial use`; `rightsDate` is `valid`; each `rightsHolder` is one of `holders` |
| `recordType`                                                    | Item-level record (`lido00141`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `recordSource`                                                  | The first agent in the work record's `assertion.asserted_by`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `recordInfoSet`                                                 | Of type Metadata (`lido00913`): the subject ID and version, a link to the record's own CID, and the version's `publishedAt`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `resourceSet`                                                   | One per file in `body.media` of the work, of entities that name the same thing, and of `documents` sources: its CID, a gateway link of type Provided representation (`lido00481`), media type and role                                                                                                                                                                                                                                                                                                                                                                                                                           |

A legal body or actor that a record reference names and the export does not hold keeps that
reference's subject ID, with its registry as `lido:source`. An actor's or legal body's IDs are
otherwise the URIs its identifiers name (ULAN, Wikidata, VIAF, DOI, or any
`http` URI), then its subject ID.

## What it does not map

- `PRV_EVENT`, `PRV_OBSERVATION` and `PRV_DOCUMENT` records: exhibitions, condition reports and
  texts. LIDO's `objectRelationWrap` and `relatedWorksWrap` are not written.
- `member_of` relations, so collections and sets do not appear.
- Decisions other than accessions with outcome `accessioned`: gift acceptances, deaccessions,
  attributions.
- A rights record's `terms` and `jurisdiction`.
- Relation qualifiers, such as display order or media context.
- Evidence, assertion modes and revisions.
- Measurements, culture, places and subjects, which the profile has no fields for. A V1.2 record's
  materials and techniques are written, in the production event.

## Limits

- The element names, order and cardinality follow the LIDO v1.1 documentation published on
  20 December 2021 at [lido-schema.org](https://lido-schema.org/schema/latest/lido.html), and the
  term IDs the LIDO Terminology lists. The tests check well-formed XML, the expected output for 15
  Museum records, and each mapping above. They do not validate against the LIDO XML Schema. On 29
  November 2026 the release 2 export above and the tests' expected output passed the LIDO 1.1 XML
  Schema, `lido-v1.1.xsd` from lido-schema.org with the GML and XML schemas it imports, under the
  validator of OpenJDK 21. A portal that applies a LIDO profile, such as Europeana's, adds rules of
  its own.
- A work type without an AAT identifier is the profile's kind, which is not an AAT or LIDO term.
- Each role is the profile's token, such as `artist`, `creator` or `accessioning_institution`, as a
  `roleActor` term. A V1.2 role's `role_classified_as` terms, such as an AAT role URI, are further
  `roleActor` concepts; a V1.1 role has its token only.
- `lidoRecID` is unique within one registry. A harvester that merges registries reads
  `lido:source` with it.
- Characters XML 1.0 cannot carry, such as most control characters, are removed from text in the
  document. The records themselves are not changed.
