# LIDO export

`toLido` writes a registry's works as LIDO 1.1, the XML format that museum aggregators such as
Europeana harvest. Each work becomes one `lido:lido` record with its title, token, creators,
accession, rights and images, built from profile V1.1 to V1.3 records and the chain facts of their versions.
It is an optional entry point, `@6529-collections/provenance-core/lido`, outside the package's main
entry point. It reads no chain and fetches nothing: the caller passes records whose payloads already
match their versions' digests.

## Run it

[`examples/export-lido.mjs`](../../examples/export-lido.mjs) reads a registry's current catalog,
each subject's newest version that is not deleted, or with `RELEASE` the versions one release
published. It checks every version against the registry and writes the LIDO file:

```bash
pnpm install --frozen-lockfile
pnpm build
node examples/export-lido.mjs museum-lido.xml
```

On 4 December 2026 it read release 2 of the earlier Museum registry, with
`REGISTRY=0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03 RELEASE=2 FROM_BLOCK=12234267 BLOCK=12237825`
and Tenderly's public Sepolia endpoint as `RPC_URL`. All 589 versions matched their digest,
canonical form and CID, and it wrote 29 LIDO records, one per work, in 178,779 bytes:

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

`GATEWAY` sets the prefix of file links, by default the first `IPFS_GATEWAYS` entry followed by
`/ipfs/`, which without `IPFS_GATEWAYS` is `https://media.6529.io/ipfs/`. `KINDS` sets the entity
kinds exported, comma-separated (default `work`).
[`examples/read-records.mjs`](../../examples/read-records.mjs) lists the network settings, and
`IPFS_GATEWAYS`, the gateways it fetches from.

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
to nothing and answers for no subject. Neither does a version whose payload lacks the JSON types
the exports read (`payloadShapeProblem`), such as an object where a language map holds text,
though it is still its subject's newest version. `omitted` lists each version left out this way,
with the reason. The XML writer takes only text from a record: it refuses an element or attribute
name that is not an XML name, and any child that is not text or an element it made. A reference
pinned to a version, `{registry, subject, version, digest}`, reads that version only, and only when
its digest equals the version's `contentHash` digest. The pin writes it as the schema does,
`keccak256:0x…` or `sha256:0x…`, and the prefix must name the version's hash algorithm. For each
work, the export also reads:

- the other entities that name the same thing: they share a token, keyed as the token index keys
  it ([linked-art.md](linked-art.md#what-each-record-becomes)), or an accession number. The Museum describes CENTURY #31 both as a work and as the
  accessioned object `6529NM.2026.001.01`, and the LIDO record joins the two;
- the `created_by` relations whose source is one of them;
- the `documents` relations whose target is one of them, for their sources' files;
- the `accession` decisions with outcome `accessioned` about one of them;
- the newest `held_by` relation whose source is one of them and that still holds at `asOf`, for
  the current repository. A custody whose `when` interval closed before `asOf`, now by default, is
  past, however late it was published;
- the `PRV_RIGHTS` records about one of them.

A relation's `when` is read as an EDTF date or interval, by the same rule in every export
(`edgeHoldsAt`). No `when`, or a single date, says nothing of an end, so the relation holds. Each
end of an interval counts at its own precision, a year, a month or a day, and an open end (`..`)
bounds nothing. A qualifier (`?`, `~` or `%`) is dropped and the end still counts, so `2005/2020?`
closed in 2020. An end that is not a year, month or day even then, such as `2020-W05` or a
five-digit year, is ignored: it bounds nothing on its side, and the relation can still hold.

## Field mapping

LIDO Terminology terms are written as `lido:conceptID` URIs under
`http://terminology.lido-schema.org/`, with their English label as `lido:term`.

| LIDO element                                                    | Written from                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lidoRecID`, `recordID`                                         | The work's subject ID, of type Local identifier (`lido00100`), with the registry's CAIP-10 ID as `lido:source`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `objectPublishedID`                                             | Each identifier that is a URI or names one (Wikidata, ULAN, VIAF, DOI), of type URI (`lido00099`); a CAIP-19 token, of type Local identifier with source `CAIP-19`; a `counterparty` asset name, of type Local identifier with source `Counterparty`                                                                                                                                                                                                                                                                                                                                                                         |
| `category`                                                      | Human-made object (`lido00096`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `objectWorkType`                                                | Each Getty AAT identifier, and each `classified_as` term of a V1.2 or V1.3 record, as its URI; otherwise the entity's kind, such as `work`, as a term                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `titleSet`                                                      | `body.label`, one `appellationValue` per language                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `repositorySet`                                                 | Each `workID`, of type Accession number (`lido00189`), is an `accession_number` identifier. Only with a `held_by` relation, the record's dated custody statement, is the set of type Current repository (`lido00475`), with that relation's target as `repositoryName`. An accession decision names who decided when it took effect, not who holds the work now.                                                                                                                                                                                                                                                             |
| `objectDescriptionSet`                                          | `body.description`, one value per language                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Production event (`lido00007`)                                  | `eventActor`: the agents of `body.created_by` and of the `created_by` relations, one per agent with every role it holds. `eventDate`: `body.date` ([Dates](#dates))                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Production event, V1.2 terms                                    | `eventMaterialsTech`: a V1.2 or V1.3 record's `materials` and `techniques`, each a `termMaterialsTech` of type `material` or `technique` with the term's URI as its `conceptID`. A role's `role_classified_as` terms are further `roleActor` concepts of its actor.                                                                                                                                                                                                                                                                                                                                                          |
| Change of legal title event (`lido00001`, labelled Acquisition) | One per accession decision, oldest first: `eventID` is the decision's subject ID, `eventActor` its `decided_by`, `eventDate` its date ([Dates](#dates)), and `eventDescriptionSet` its `body.text`                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `rightsWorkSet`                                                 | One per rights record: one `rightsType`, as LIDO 1.1's Schematron allows untyped, a licence record has the licence URI as `conceptID` and a term that names the licence, then its status when it is not `licensed` or `public_domain`, then the scope, such as `CC BY-NC 4.0; status: restricted; scope: all listed uses`. Any other record, such as a restriction or a takedown that cites a licence, has no `conceptID` and a term that names its kind and status first, such as `restriction: restricted; licence: CC BY-NC 4.0; scope: commercial use`; `rightsDate` is `valid`; each `rightsHolder` is one of `holders` |
| `recordType`                                                    | Item-level record (`lido00141`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `recordSource`                                                  | The first agent in the work record's `assertion.asserted_by`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `recordInfoSet`                                                 | Of type Metadata (`lido00913`): the subject ID and version, a link to the record's own CID, and the version's `publishedAt`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `resourceSet`                                                   | One per file in `body.media` of the work, of entities that name the same thing, and of `documents` sources: its CID, a gateway link of type Provided representation (`lido00481`), media type and role                                                                                                                                                                                                                                                                                                                                                                                                                       |

A legal body or actor that a record reference names and the export does not hold keeps that
reference's subject ID, with its registry as `lido:source`. An actor's or legal body's IDs are
otherwise the URIs its identifiers name (ULAN, Wikidata, VIAF, DOI, or any
`http` URI), then its subject ID.

### Dates

An event's `eventDate` has a `displayDate` and the date's EDTF range as `earliestDate` and
`latestDate`. A season of 21 to 24, such as `2021-21`, gives its year as the earliest and latest
date; winter, `24`, runs to February of the next year. A V1.3 sub-year grouping from 25 to 41 gives
its first and last month: `1938-29`, the southern spring, gives `1938-09` and `1938-11`
([Sub-year groupings](linked-art.md#sub-year-groupings)). An unspecified digit, `X`, stands for any
digit, and the range runs from the earliest real date to the latest: `199X-02-29` gives
`1992-02-29` and `1996-02-29`, and `-199X` gives `-1999` and `-1990`. A date no real day matches
is clamped to the calendar: `2026-02-30` gives `2026-02-28`.

The `displayDate` is the EDTF date as written. A V1.3 record that gives the date as its source wrote
it, in `date_as_recorded` or `when_as_recorded`, has one `displayDate` per language of that map
instead, with `xml:lang`, as LIDO repeats `displayDate` for language variants only. The 1938 print
of the profile's examples shows `<lido:displayDate xml:lang="ja">昭和十三年</lido:displayDate>`
beside an earliest and latest date of `1938`.

An accession decision is dated by its V1.3 `body.when`, when it has one: `effective_at` is then when
the record of the decision takes effect, and a decision taken before 1970 has its date only there.
Without `when`, the decision is dated by `effective_at`, with its day as the earliest and latest
date. Every schema requires `effective_at`, but the type check lets a payload without it through; a
decision with neither field has no event. A work's accessions are ordered by these dates, oldest
first.

### Rights in V1.3

A `moral_rights` record's `rightsType` term names its kind and status, as `moral rights: asserted;
scope: attribution`. A `cultural_protocol` record's term adds the protocol it cites:
`cultural protocol: community protocol; protocol: Local Contexts TK Labels
(https://localcontextshub.org/projects/…/); labels: TK A; scope: access`. Neither takes a
`conceptID`: a protocol's address is a page about the protocol, not a rights type. A V1.3
`valid_as_recorded` is not written, since LIDO's `rightsDate` has no display element.

## What it does not map

- `PRV_EVENT`, `PRV_OBSERVATION` and `PRV_DOCUMENT` records: exhibitions, condition reports and
  texts. LIDO's `objectRelationWrap` and `relatedWorksWrap` are not written. A V1.3 sale's or
  transfer's `body.price` is therefore not written either: LIDO has no element for a price outside
  an event, and the export writes no sale or transfer event.
- `member_of` relations, so collections and sets do not appear.
- Decisions other than accessions with outcome `accessioned`: gift acceptances, deaccessions,
  attributions.
- A rights record's `terms` and `jurisdiction`.
- Relation qualifiers, such as display order or media context.
- Evidence, assertion modes and revisions.
- Measurements, culture, places and subjects, which the profile has no fields for. A V1.2 or V1.3
  record's materials and techniques are written, in the production event.

## Limits

- The element names, order and cardinality follow the LIDO v1.1 documentation published on
  20 December 2021 at [lido-schema.org](https://lido-schema.org/schema/latest/lido.html), and the
  term IDs the LIDO Terminology lists. Every test run checks the output against the LIDO 1.1 XML
  Schema ([Validation](#validation)). That check does not run the 14 Schematron rules
  `lido-v1.1.xsd` carries in its annotations, and a portal that applies a LIDO profile, such as
  Europeana's, adds rules of its own.
- A work type without an AAT identifier is the profile's kind, which is not an AAT or LIDO term.
- Each role is the profile's token, such as `artist`, `creator` or `accessioning_institution`, as a
  `roleActor` term. A V1.2 or V1.3 role's `role_classified_as` terms, such as an AAT role URI, are
  further `roleActor` concepts; a V1.1 role has its token only.
- `lidoRecID` is unique within one registry. A harvester that merges registries reads
  `lido:source` with it.
- Characters XML 1.0 cannot carry, such as most control characters, are removed from text in the
  document. The records themselves are not changed.

## Validation

`pnpm test` checks LIDO output against the LIDO 1.1 XML Schema,
[`lido-v1.1.xsd`](https://lido-schema.org/schema/v1.1/lido-v1.1.xsd). The schema imports 34 files:
the W3C schemas of the XML namespace and XLink, and GML 3.1.1 with its SMIL 2.0 schemas from
schemas.opengis.net. [`scripts/standards-schemas.mjs`](../../scripts/standards-schemas.mjs) pins
each file by its address and SHA-256 and fetches it on the first run. When lido-schema.org does
not answer within 15 seconds on each of three tries, it fetches the same bytes from a copy at a
pinned commit of [6529seize-backend](https://github.com/6529-Collections/6529seize-backend), and
the same SHA-256 decides. It points every `schemaLocation` at a pinned file, so the check reads no
other schema. The validator is libxml2's xmllint compiled to WebAssembly, from the dev dependency
`xmllint-wasm`.

[`test/lido.test.ts`](../../test/lido.test.ts) checks well-formed XML, the expected output for 15
Museum records, and each mapping above. It then checks every distinct document its tests write
against the schema: the expected output, and exports of the Museum records with invented changes.
Their rights statements include licences with and without a full grant, a restriction and a
takedown. The exports also cover objects as well as works, a deleted version, custody statements, a
sealed and a withdrawn work, profile V1.2 vocabulary terms, and text with markup and control
characters.
[`test/standards-schemas.test.ts`](../../test/standards-schemas.test.ts) checks that a record with
an element the schema does not define fails.
[`test/profileV13.test.ts`](../../test/profileV13.test.ts) checks its exports of the profile's V1.3
examples and invented V1.3 records against the schema. They hold decisions dated by `when`, dates as
recorded, sub-year groupings, vocabulary terms, moral rights, a cultural protocol and a Counterparty
asset.

To check an export, pass `--lido` a file or a folder of `.xml` files. The script prints the first
errors of each file that fails, with their line numbers, and exits 1 when one fails. On the tests'
expected output:

```bash
node scripts/standards-schemas.mjs --lido test/fixtures/standards/lido.xml
```

```text
LIDO 1.1 XML Schema: 1 of 1 documents pass
```

On 29 November 2026 the release 2 export above passed the LIDO 1.1 XML Schema from lido-schema.org,
with the files it imports, under the validator of OpenJDK 21.
