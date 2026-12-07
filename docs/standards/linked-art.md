# Linked Art export

`exportLinkedArt` turns an institution's profile records into [Linked Art](https://linked.art/)
JSON-LD, the museum data format built on CIDOC CRM. Each work, object, artist, collection, text and
decision becomes a Linked Art document, and each file that carries a text or shows a work becomes a
DigitalObject document. Every document keeps to the shapes the Linked Art API 1.0 class schemas
allow and expands with the official Linked Art context ([Validation](#validation)). Every document
cites the registry records it came from, with the registry, the version, the publisher's account and
the IPFS address of the payload, so a reader can check each statement against the chain.

The export is optional. It has its own entry point, `@6529-collections/provenance-core/linked-art`,
which the main entry point does not load, and it adds no dependency.

## Run it

[`examples/export-linked-art.mjs`](../../examples/export-linked-art.mjs) exports a registry's current
catalog from the chain and IPFS:

```bash
pnpm install --frozen-lockfile
pnpm build
node examples/export-linked-art.mjs
```

It reads each subject's current version, the newest one not deleted, whatever release published
it (`catalogVersions`). A record corrected in a later release is then mapped with the records it
refers to from earlier releases, such as its artist. `RELEASE` exports only the versions one release
published. It fetches each version by its own CID and keeps the versions whose bytes match their
digest, canonical form and CID. It maps those and writes one file per document under
`linked-art-out/`, named after the document's `id`, with `report.json` beside them. `BASE_URI` sets
the URI the documents are published under; the default, `https://example.org/linked-art/`, is a
placeholder. `IPFS_GATEWAYS` sets the gateways it fetches from
([publishing.md](../publishing.md#pinning-and-serving-files)), and `GATEWAY` the prefix of the
documents' file links, by default the first of those gateways followed by `/ipfs/`, which without
`IPFS_GATEWAYS` is `https://media.6529.io/ipfs/`. `REGISTRY`, `RELEASE`, `BLOCK`, `RPC_URL` and
`OUT` set the rest.

On 4 December 2026, with `REGISTRY=0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03 BLOCK=12271635` and
Tenderly's public Sepolia endpoint, `https://sepolia.gateway.tenderly.co`, as `RPC_URL`, it read the
current catalog of the earlier Museum registry: 3,447 versions, 126 from release 2 and 3,321 from
release 3. It printed:

```text
registry 0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03 at block 12271635, the current catalog: 3447 versions
versions that match: 3447 of 3447
documents: 2107 (167 Activity, 967 DigitalObject, 13 Group, 574 LinguisticObject, 95 Person, 94 Set, 197 VisualItem)
skipped: 158, notes: 1719, written to linked-art-out/
```

Of the catalog's 103 sales and transfers, 73 name the Museum's own record as the buyer or receiver,
and each becomes the Museum's acquisition ([below](#what-each-record-becomes)). The other 30 name no
giver or receiver the export holds: their parties are accounts that no agent record in the catalog
lists.

With `RELEASE=1 BLOCK=12237626` on the same registry, it printed on 29 November 2026, and again on
4 December 2026:

```text
registry 0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03 at block 12237626, release 1: 589 versions
versions that match: 589 of 589
documents: 522 (4 Activity, 234 DigitalObject, 3 Group, 189 LinguisticObject, 44 Person, 19 Set, 29 VisualItem)
skipped: 3, notes: 260, written to linked-art-out/
```

The 589 records become 336 subject documents and 186 file documents, one for the file of each text
that has one. Of the other 253 records, 250 add to the subject documents: 233 relations, 8 rights
records and 9 observations. The three skipped versions are the registry declaration and two
observations of pages on 6529.io, which are not records in the release. Of the 260 notes, 249 are
relation qualifiers with no Linked Art property, such as `selection_status`, nine are the
observations' results, and two say that the two accession decisions state no Acquisition. Release
2 gives the same counts.

In code, pass versions you have already checked:

```ts
import { exportLinkedArt } from "@6529-collections/provenance-core/linked-art";

const { documents, skipped, notes } = exportLinkedArt(versions, {
  baseUri: "https://collection.example.org/linked-art/",
  contentUrl: (cid) => `https://media.6529.io/ipfs/${cid}`,
});
```

Each version is `{registry, subjectId, version, cid, publisher, publishedAt, digest,
digestAlgorithm, payload}`, with the registry as a CAIP-10 account ID, `digest` the registry's
content digest and `digestAlgorithm` its hash algorithm, and the payload
parsed from bytes that match it. The export reads no network and checks no digest. All versions
come from one registry: document IDs hold the subject ID, which two registries can share, so the
export throws a `RangeError` for versions of two registries, and each registry gets a base URI of
its own.

## What each record becomes

The export works on the whole set of versions, not one record at a time, because Linked Art keeps
some facts on the other end of an edge from the profile. A set's members carry `member_of`, a
relation becomes a property of its source, and a file says what it carries or shows.

| Profile record                                                                                             | Linked Art                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PRV_ENTITY` `work`                                                                                        | `VisualItem`: the artwork as visual content, whatever carries it                                                                                                      |
| `object`, `edition`, `component` with a token identifier (below); `token`, `digital_object`, `environment` | `DigitalObject`. An object and a work with the same token are linked by `digitally_shows`.                                                                            |
| `object`, `edition`, `component` without a token; `physical_tag`                                           | `HumanMadeObject`, linked to a work with the same token by `shows`                                                                                                    |
| `agent`                                                                                                    | `Person`                                                                                                                                                              |
| `group`                                                                                                    | `Group`                                                                                                                                                               |
| `place`                                                                                                    | `Place`                                                                                                                                                               |
| `collection`, `set`, `program`                                                                             | `Set`. A collection is also classified as Collection (AAT 300025976).                                                                                                 |
| `exhibition`                                                                                               | `PropositionalObject`, classified as Exhibition (AAT 300417531)                                                                                                       |
| `publication`                                                                                              | `LinguisticObject`                                                                                                                                                    |
| `PRV_DOCUMENT`                                                                                             | `LinguisticObject`. Its file is a `DigitalObject` document at the text's CID that `digitally_carries` it.                                                             |
| `PRV_DECISION`, any kind                                                                                   | `Activity` carried out by the deciding body, classified by its kind and outcome, with its text, its time and what it concerns                                         |
| `PRV_EVENT` `sale`, `transfer`                                                                             | A Provenance Activity (AAT 300055863) whose `Acquisition` transfers title of a `HumanMadeObject`, or the receiver's acquisition (AAT 300157782) of a token; see below |
| `PRV_EVENT` `exhibition_showing`                                                                           | `Activity` classified as Exhibiting (AAT 300054766), at its place                                                                                                     |
| Any other `PRV_EVENT`                                                                                      | `Activity` with its time, place, participants and objects                                                                                                             |
| `PRV_RELATION`                                                                                             | A property of the source: see the next table                                                                                                                          |
| `PRV_RIGHTS`                                                                                               | On a `VisualItem` or `LinguisticObject`, a `Right` in `subject_to`; on any other class, a licence statement (AAT 300435434). See below.                               |
| `PRV_OBSERVATION`                                                                                          | Cited in the `subject_of` of the thing observed                                                                                                                       |

A token identifier is one the token index reads as a token, in any profile version
([token-index.md](../../profile/docs/token-index.md#the-tokens-a-record-names)). It is a `caip19`
identifier whose value is a CAIP-19 asset ID with a token ID, or a `counterparty` identifier, which
names a Counterparty asset such as `RAREPEPE`. Two records name the same token when the index gives
their identifiers the same key. So a V1.2 record that writes an ERC address in mixed case names the
token another record writes in lower case. A `caip19` value that names no token, such as a whole
ERC-721 contract or `counterparty:RAREPEPE`, joins nothing and does not make an object a
`DigitalObject`. The LIDO export joins records by the same keys.

An object is linked to a work only when one work names its token. A work whose payload lacks the
JSON types the exports read maps to nothing, and so does one whose subject breaks the profile's
subject rules (`profileSubjectProblem`). Each still counts here: when it names the token, the
object is linked to no work. It counts unless a field it gives as text rules it out. These rule it
out: a kind other than `work`, a profile other than V1.1, V1.2 and V1.3, a visibility other than
`public`, a status other than `active`, and the assertion mode `disputed`. Of its `identifiers`,
only entries whose scheme and value are text are read.

A decision is the institution's act of deciding. It names who decided, not who gave or received
title, and its outcome can be a refusal, so it is never an `Acquisition`: a declined accession moves
nothing, and an accepted one does not say who received title. An `accession` or `deaccession`
decision gets a note saying so. Its time span is its V1.3 `body.when`, an EDTF date, when it has
one ([PRV_DECISION](../../profile/docs/families/PRV_DECISION.md)). `effective_at` is then when the
record of the decision takes effect, and a decision taken before 1970 has its date only in `when`.
A `when` the export cannot read gives no time span and a note. A decision without `when` is dated
by `effective_at`, an instant. Every schema requires `effective_at`, but the type check lets a
payload without it through; a decision with neither field has no time span. An event states a transfer of ownership when all of these hold:

- its kind is `sale` or `transfer`;
- a participant gave title (`seller`, `from`, `donor`, `transferor`, `previous_owner`) or received
  it (`buyer`, `to`, `recipient`, `transferee`, `new_owner`);
- it cites evidence.

Such an event that names a `HumanMadeObject` is a Provenance Activity with an `Acquisition` that
transfers title of those objects from the givers to the receivers. The Linked Art API transfers
title of a `HumanMadeObject` only, and `Acquisition` takes no other class. `RightAcquisition`, its
class for acquiring a right such as ownership, refers to a `LegalRight` definition the API's core
schema lacks ([json-validator issue 7](https://github.com/linked-art/json-validator/issues/7)). So
an event that names no `HumanMadeObject`, such as a token's transfer into an institution's Safe,
and names who received it, is an `Activity` classified as acquisition (collections management),
AAT 300157782. Getty's scope note for that term ends "The act of obtaining an asset or object by
any means." The receivers carry the activity out, the givers take part in it, and a note says why
it has no `Acquisition`.

A `sale` or `transfer` that cites no evidence, or names no one who gave or received title, is an
`Activity` with a note giving the reason. Its named parties are in `participant`, and the things it
names are listed as the next paragraph says. So is one that names only who gave a token.

A V1.3 event of any kind can give the amount paid in or for it in `body.price`
([PRV_EVENT](../../profile/docs/families/PRV_EVENT.md#price)). It holds a decimal `amount`, a
`currency` and `amount_as_recorded`, the amount as its source wrote it. The currency is an ISO 4217
code, the CAIP-19 ID of a crypto asset, or a Counterparty asset's `counterparty:` reference. The
price of a stated acquisition becomes a `Payment` part of it, paid from the receivers to the givers,
as the Linked Art model records a purchase
([Acquisitions](https://linked.art/model/provenance/acquisition/)):

- Its `paid_amount` is a `MonetaryAmount` whose `value` is the amount as a JSON number, when one
  states the same decimal value. JSON writes a number in the shortest form that reads back as the
  same 64-bit float, so `1500.00` becomes `1500` and `0.1` stays `0.1`. An amount such as
  `0.123456789012345678` ETH would be written `0.12345678901234568`, another amount, so the
  Payment then has no `paid_amount`, which needs a `value`. It keeps the amount and currency as
  text in a statement classified by the profile's term `json-ld.md#price`, and `notes` says why.
- The `currency` is a `Currency` with the code, the ID or the reference as its label. A CAIP-19
  ID, such as `eip155:1/slip44:60` for ether, or a reference such as `counterparty:PEPECASH`, is its
  URI. An ISO 4217 code becomes the profile's term for it,
  `families/PRV_EVENT.md#currency-USD` under the term base: the Linked Art API's currency reference
  takes an id, a type and a label only.
- Each language of `amount_as_recorded` is a Name of the `MonetaryAmount`, in that language, or a
  statement of the `Payment`, classified by `json-ld.md#amount_as_recorded`, when there is no
  `MonetaryAmount`.

A transfer of title of a `HumanMadeObject` then has two parts, its `Acquisition` and its `Payment`.
A token's acquisition with a price is also classified as a Provenance Activity, since only that class
of the API takes a `Payment` part. Its schema has no `participant`, so the givers appear as the
Payment's `paid_to`. An event that states no acquisition, such as a sale without evidence or a
mint, keeps its price as statements, with a note.

An activity lists what it concerns in `used_specific_object` when that is a `HumanMadeObject` or a
`Set`, the two classes the API allows there, and in `influenced_by` otherwise. In CIDOC CRM, "used
specific object" is a narrower form of "was influenced by".

A rights record keeps the use, time and place it covers. A `Right` carries the licence URI, the
status and the scope as Types, and the holders in `possessed_by`. In `referred_to_by` it has a
statement such as `licence: scope image reproduction; status licensed; valid 2020/..; jurisdiction
international`, then the terms. The API's `Right` has no time span or place, so validity and
jurisdiction stay in that statement, whatever their form: a V1.3 jurisdiction can be an ISO 3166-2
subdivision such as `BR-SP`, or `EU`. A class whose API schema has no `subject_to`, such as a
`DigitalObject`, gets one licence statement with the licence name and URI, the same qualifiers and
the holders' names, then the terms.

The V1.3 kinds `moral_rights` and `cultural_protocol` add their kind to the `Right`'s Types, first,
and the `Right` is named by the kind, or by the protocol it cites. Their status, such as `asserted`,
does not say what they are. A `cultural_protocol` record's `body.protocol` becomes a statement
classified by the profile's term `json-ld.md#protocol`, after the qualifiers. It gives the
protocol's name, its address and the labels applied:
`Local Contexts TK Labels (https://localcontextshub.org/projects/…/); labels TK A`. The API's
`Right` refers to a text only by an embedded statement, so the address is in that statement's text.
A V1.3 `valid_as_recorded` adds a statement per language, classified by
`json-ld.md#valid_as_recorded`. These terms are the anchors that the profile's JSON-LD page gives
each field ([json-ld.md](../../profile/docs/json-ld.md#terms)), under the term base. On a class
without `subject_to`, the licence statement starts with the kind.

| Relation kind  | Linked Art                                                                                                                                                                                                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `created_by`   | The maker in the source's `created_by` or `produced_by`. A `publisher` becomes a Publishing activity (AAT 300054686) in `used_for`, and any other role a classified `part`.                                                                                                                           |
| `member_of`    | `member_of` the target set or group. `display_order` becomes a Sort Value (AAT 300456575) for that set. A person or group is a member of a group only, as the API allows. A `when` interval that closed before `asOf`, or opens after it, is skipped, since the property states a current membership. |
| `component_of` | `part_of` the target, when both have the same class. The API gives a `HumanMadeObject`, `DigitalObject` or `Activity` one whole, so a second `component_of` from such a source is skipped; a `VisualItem` or text can be part of several.                                                             |
| `documents`    | From a text, `about` the target. From a file whose media are all images, the file `digitally_shows` a target `VisualItem` and is a `representation` of any other target; from any other file, a `subject_of` the target.                                                                              |
| `held_by`      | From a set, a Curating activity (AAT 300054277) in `used_for`. From a physical object, `current_custodian`. A `when` interval that closed before `asOf`, now by default, or opens after it, is skipped.                                                                                               |
| `same_as`      | `equivalent`, when the target is a URI                                                                                                                                                                                                                                                                |

A relation's `when` is read as an EDTF date or interval, by the same rule in every export
(`edgeHoldsAt`). No `when`, or a single date, says nothing of an end, so the relation holds. Each
end of an interval counts at its own precision, a year, a month or a day, and an open end (`..`)
bounds nothing. A qualifier (`?`, `~` or `%`) is dropped and the end still counts, so `2005/2020?`
closed in 2020. An end that is not a year, month or day even then, such as `2020-W05` or a
five-digit year, is ignored: it bounds nothing on its side, and the relation can still hold.

Every document also has:

- Names in `identified_by`, one Primary Name (AAT 300404670) per language of the label, with the
  language as its AAT term (English, Dutch) or its Library of Congress ISO 639 URI, by the tag's
  primary subtag. The API's language reference takes an id, a type and a label only, so a longer
  tag stays in the label: `en-GB` is "English (en-GB)".
- Identifiers in `identified_by`: an accession number classified as AAT 300312355, a CAIP-19 token
  or any other scheme classified by the profile's term for it. Such a scheme can be a `caip10`
  account on any chain or a `counterparty` asset. A ULAN, AAT, TGN or Wikidata ID becomes an
  `equivalent` URI, as does an `http` or `https` URI under one of those schemes. Any other value
  under them, such as `_:b0`, names no URI and is an Identifier as other schemes are.
- EDTF dates as a TimeSpan in the creation, the event or the decision. `begin_of_the_begin` and
  `end_of_the_end` are the outer limits of what the date can mean, and the TimeSpan's Name keeps the
  date as written, qualifier included: `1938-11~` spans 1 to 30 November 1938. An unspecified digit,
  `X`, stands for any digit, and only real dates count: `199X-02-29` spans 29 February 1992 to 29
  February 1996, and `199X-0X-31` ends on 31 August 1999. A date no real day matches, such as
  `1900-02-29`, gives no TimeSpan and a note. A season of 21 to 24
  fixes no months, since they depend on the hemisphere: `2021-21`, spring 2021, spans the year
  2021, and a winter, `24`, runs on to the end of the next February. V1.3's codes 25 to 41 name
  their months ([Sub-year groupings](#sub-year-groupings)).
- A V1.3 date as recorded, `date_as_recorded` or `when_as_recorded`, as a further Name of the
  TimeSpan per language, in tag order, with the language as above. The 1938 print's TimeSpan is
  named `1938` and, in Japanese, `昭和十三年`.
- A V1.2 or V1.3 record's vocabulary terms. `classified_as` joins the kind's Type in `classified_as`.
  `materials` becomes `made_of` on a `HumanMadeObject`, one `Material` per term. `techniques`
  becomes the creation's `technique`. A role's `role_classified_as` classifies that agent's part of
  the creation, next to the profile's term for the role.
- The profile's kinds, roles, outcomes and identifier schemes as Types under
  `https://6529.io/provenance/terms/`, such as `families/PRV_ENTITY.md#kind-work`. The `termBase`
  option moves them. The fragment names the term; the page it resolves to defines the kind. Up to
  v0.4.2 the base was `https://github.com/6529-Collections/6529-provenance-app/blob/main/profile/docs/`;
  an ID under it names the same term as the ID with the same path under the new base.
- A `subject_of` entry per record it carries, its own first. The entry names the record type, the
  subject and the version, and carries the record ID `<registry>/<subject ID>/<version>`, the
  publisher as a CAIP-10 account and the payload's address at `contentUrl`. The API's embedded text
  has no creation, so the publication time is on the record ID, in the `AttributeAssignment` that
  assigned it.

A work's own files and images, and a text's file, are `DigitalObject` documents of their own,
because the API gives a `VisualItem` and a `LinguisticObject` no property for the file. A file
document has the format and the file's address at `contentUrl`, and says what it shows
(`digitally_shows`) or carries (`digitally_carries`). A work's other files, such as a note, are a
`subject_of` it.

Document IDs are `<baseUri><segment>/<subject ID>`, with segments after the Linked Art API's
endpoints: `visual`, `digital`, `object`, `person`, `group`, `place`, `set`, `text`, `work` and
`event`. A file document's ID is `<baseUri>digital/<subject ID>/<CID>`, under the subject it belongs
to.

## Sub-year groupings

Profile V1.3 adds EDTF's sub-year codes 25 to 41 as whole values, such as `2021-33`
([core.md](../../profile/docs/core.md#sub-year-groupings-in-v13)). The Linked Art, LIDO and PREMIS
exports read each one in a V1.3 record as the months below, in its year. IIIF lists the date as
written, such as `1938-33`, and gives it no months. The V1.1 and V1.0 schemas take any two digits as a
month. An export reads such a date in a record of those versions as it did before V1.3, and Linked
Art gives it no TimeSpan. A season with a hemisphere is a meteorological season, whole months,
as the exports already read a winter of code 24. A form V1.3 refuses, such as `2021-41~` or
`2021-29/2022-32`, gives no TimeSpan in Linked Art.

| Codes          | Meaning                               | Months                                                                             |
| -------------- | ------------------------------------- | ---------------------------------------------------------------------------------- |
| 25, 26, 27, 28 | Spring, summer, autumn, winter, north | March to May, June to August, September to November, December to the next February |
| 29, 30, 31, 32 | Spring, summer, autumn, winter, south | September to November, December to the next February, March to May, June to August |
| 33 to 36       | Quarters                              | January to March, and so on                                                        |
| 37, 38, 39     | Quadrimesters                         | January to April, May to August, September to December                             |
| 40, 41         | Semesters                             | January to June, July to December                                                  |

`1938-29`, the southern spring of 1938, spans 1 September to 30 November 1938 in Linked Art, and
`1938-09` to `1938-11` in LIDO and PREMIS.

## References

A subject reference, or a record reference without a version, names the subject's current version:
its document. A reference that is a CAIP-10 account, such as
`eip155:1:0x2222222222222222222222222222222222222222`, names the one `Person` or `Group` whose
record lists that account in `identifiers` with the scheme `caip10`. The account can be on any
CAIP-2 chain, such as `tezos:NetXdQprcVkpaWU:tz1gSWiJFwBFap91L6cXVfVvSS5rUcRmuQKs`. An `eip155`
address is compared in lower case, and any other address as written. A transfer recorded with the
institution's Safe as the receiver then reaches the institution
([recording.md](../../profile/docs/recording.md#a-safes-signers)). An account that no such record
lists, or that two records list, is left out, and `notes` says which. A record whose payload lacks
the JSON types the exports read, or whose subject breaks the profile's subject rules, counts as one
of those records when it lists the account. It follows the rule a work follows for a token
([above](#what-each-record-becomes)), with `agent` or `group` in place of `work`.

A pinned reference, `{registry, subject, version, digest}`, names one statement. It resolves only
when the export maps that version and the version's `digest` equals the pin's. The
pin writes its digest as the schema does, `keccak256:0x…` or `sha256:0x…`; when a version carries
`digestAlgorithm` (1 = Keccak-256, 2 = SHA-256), the prefix must name it.
Otherwise the reference is left out, and `notes` says why: the export maps another version, the
digest differs, the version was given no digest, or the pin lacks one of the two fields.

## What it does not carry

- Profile V1.0 records, sealed records, withdrawn and superseded records, records the institution
  marks as disputed, attestations and the registry declaration. `skipped` lists each with its reason.
  An attestation of any V1.3 signature scheme is skipped as any other is; the export checks no
  signature.
- A version whose payload lacks the JSON types the exports read (`payloadShapeProblem`), such as
  an object where a language map holds text. Every value the export copies into a document is then
  text, a number or a structure the export builds, so a payload cannot add a JSON-LD keyword such
  as `@context` or `@id`. `skipped` names the first field that fails. Such a record still counts
  where a token or an account must name one record, and stops the link.
- A version whose subject breaks the profile's subject rules (`profileSubjectProblem`), though it
  hashes to the subject ID: two such subjects can build one preimage, so one can stand in for
  the other's record. `skipped` gives the rule it breaks, and it still counts where a token or an
  account must name one record. The hash lowercases the record type's ASCII letters, so a work
  whose record type is `PRV_Entity` counts there as a `PRV_ENTITY`.
- Only the latest version of each subject in the input is mapped.
- A reference to a subject that is not in the input, or a pin the input does not hold
  ([References](#references)). `notes` lists each.
- Relation qualifiers other than a `created_by` role and a `member_of` display order; the kinds
  `derived_from`, `bound_to`, `corroborates` and `disputes`; `same_as` to a record in another
  registry.
- An observation's method and result. Its record is cited on the thing observed.
- A decision's `authority` and `vote`, and a document's `translation_of`.
- A person or group in a `Set`, and a second whole a component is part of. `notes` lists each.
- Assertion mode and certainty, evidence, revision history and `ext` fields. The cited record holds
  them. `ext` stays out by design: no rule maps an institution's own fields
  ([core.md](../../profile/docs/core.md#extensions)).
- An agent's or a place's `date`: the profile's date for a thing's existence has no single Linked
  Art property for people and places.
- A file's size and SHA-256. Its CID, at `contentUrl`, names the bytes.

These are partly mapped:

- A transfer of ownership of a token or any other thing that is not a `HumanMadeObject`: it is the
  receiver's acquisition, an `Activity`, with no `Acquisition` part ([above](#what-each-record-becomes)).
- A right's validity and jurisdiction: they are in its statement, as text.
- An exhibition showing lists its objects in `used_specific_object` one by one; the Linked Art API
  expects a Set of the exhibited objects there.
- A participant's role in an event other than seller or buyer is dropped; the agent stays in
  `carried_out_by`.
- A ?, ~ or % qualifier on a date keeps the date's outer limits and does not widen them.
- A file record whose body lists no media is linked as a text, in `subject_of`, because the export
  cannot tell it is an image. The Museum's file records keep their media type in `ext`, which a
  profile reader does not read; 23 of the Museum's `documents` relations point from such records.

## Validation

Two checks run on every document, in every `pnpm test` and so in CI, through
[`scripts/standards-schemas.mjs`](../../scripts/standards-schemas.mjs):

- **The Linked Art API 1.0 class schemas** of
  [linked-art/json-validator](https://github.com/linked-art/json-validator) at commit
  `43277cc20e088de0611868bb34ea2cf4d279016e`: each document against the schema for its `type`, such
  as `text.json` for a `LinguisticObject`, and an `Activity` classified as a Provenance Activity
  against `provenance.json`. The schemas declare draft 2020-12 but use draft-07's array form of
  `items` once; the repository's own runner reads them as draft-07, and so does this check.
  `provenance.json` refers to a `LegalRight` definition that `core.json` lacks at that commit, so
  any value that reaches it fails.
- **JSON-LD expansion** with the official context, `https://linked.art/ns/v1/linked-art.json`, as
  `docs/ns/v1/linked-art.json` holds it at commit `7650a86504e77b2f49b119956786676c6b84071c` of
  [linked-art/linked.art](https://github.com/linked-art/linked.art), in jsonld.js's safe mode, which
  fails on any term the context does not define.

The script fetches each file once from GitHub at its commit and checks its SHA-256 before use. The
tests in [`test/linkedArt.test.ts`](../../test/linkedArt.test.ts) and
[`test/standards-schemas.test.ts`](../../test/standards-schemas.test.ts) run both checks on the
golden export of 29 Museum records, 17 documents. They run them on invented records too, which reach the classes
and shapes the Museum's release does not, such as a `HumanMadeObject`, a `Place`, an exhibition, a
transfer of title, a text's file and a work's files. They also compare the golden export with a
reviewed copy and check that every link between documents resolves.
[`test/profileV13.test.ts`](../../test/profileV13.test.ts) runs both checks on every document it
writes from the profile's V1.3 examples and invented V1.3 records. Those include a decision dated by
`when`, dates as recorded, vocabulary terms, moral rights, a cultural protocol, payments with and
without a `MonetaryAmount`, and a Counterparty asset.

To check an export, run `node scripts/standards-schemas.mjs --linked-art linked-art-out`. On 29
November 2026 the exports of both Museum releases, at Sepolia blocks 12,237,615 (release 2) and
12,237,626 (release 1), passed both checks:

```text
Linked Art class schemas: 522 of 522 documents pass (digital.json 234/234, event.json 4/4, group.json 3/3, image.json 29/29, person.json 44/44, set.json 19/19, text.json 189/189)
Linked Art JSON-LD expansion: 522 of 522 documents expand
```

The checks show that the documents have the shapes the Linked Art API describes and use only terms
the context defines. They do not show that a particular Linked Art consumer accepts them, and no
consumer was run on them.
