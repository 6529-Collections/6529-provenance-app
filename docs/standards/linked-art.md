# Linked Art export

`exportLinkedArt` turns an institution's profile records into [Linked Art](https://linked.art/)
JSON-LD, the museum data format built on CIDOC CRM. Each work, object, artist, collection, text and
decision becomes a Linked Art document that a collection site, an aggregator or a JSON-LD tool reads
as it reads any museum's data. Every document cites the registry records it came from, with the
registry, the version, the publisher's account and the IPFS address of the payload, so a reader can
check each statement against the chain.

The export is optional. It has its own entry point, `@6529-collections/provenance-core/linked-art`,
which the main entry point does not load, and it adds no dependency.

## Run it

[`examples/export-linked-art.mjs`](../../examples/export-linked-art.mjs) exports a whole release from
the chain and IPFS:

```bash
pnpm install --frozen-lockfile
pnpm build
node examples/export-linked-art.mjs
```

It fetches every version of release 1 of the Sepolia Museum registry by its own CID, and keeps the
versions whose bytes match their digest, canonical form and CID. It maps those and writes one file
per document under `linked-art-out/`, named after the document's `id`, with `report.json` beside
them.
`BASE_URI` sets the URI the documents are published under; the default,
`https://example.org/linked-art/`, is a placeholder. `GATEWAY`, `REGISTRY`, `RELEASE`, `BLOCK`,
`SEPOLIA_RPC_URL` and `OUT` set the rest. On 28 November 2026, at Sepolia block 12,232,903, it
printed:

```text
registry 0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03 at block 12232903, release 1: 589 versions
versions that match: 589 of 589
documents: 336 (4 Activity, 48 DigitalObject, 3 Group, 189 LinguisticObject, 44 Person, 19 Set, 29 VisualItem)
skipped: 3, notes: 258, written to linked-art-out/
```

The 589 records become 336 documents. Of the other 253, 250 add to those documents: 233 relations,
8 rights records and 9 observations. The three skipped versions are the registry declaration and two
observations of pages on 6529.io, which are not records in the release. The 258 notes are relation
qualifiers with no Linked Art property, such as `selection_status`, and the nine observations'
results.

In code, pass versions you have already checked:

```ts
import { exportLinkedArt } from "@6529-collections/provenance-core/linked-art";

const { documents, skipped, notes } = exportLinkedArt(versions, {
  baseUri: "https://collection.example.org/linked-art/",
  contentUrl: (cid) => `https://media.6529.io/ipfs/${cid}`,
});
```

Each version is `{registry, subjectId, version, cid, publisher, publishedAt, payload}`, with the
registry as a CAIP-10 account ID and the payload parsed from bytes that match the registry's digest.
The export reads no network and checks no digest.

## What each record becomes

The export works on the whole set of versions, not one record at a time, because Linked Art keeps
some facts on the other end of an edge from the profile. A set's members carry `member_of`, a
relation becomes a property of its source, and a rights record becomes a `subject_to` of the thing
it is about.

| Profile record                                                                                             | Linked Art                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `PRV_ENTITY` `work`                                                                                        | `VisualItem`: the artwork as visual content, whatever carries it                                                                             |
| `object`, `edition`, `component` with a CAIP-19 token identifier; `token`, `digital_object`, `environment` | `DigitalObject`. An object and a work with the same token are linked by `digitally_shows`.                                                   |
| `object`, `edition`, `component` without a token; `physical_tag`                                           | `HumanMadeObject`, linked to a work with the same token by `shows`                                                                           |
| `agent`                                                                                                    | `Person`                                                                                                                                     |
| `group`                                                                                                    | `Group`                                                                                                                                      |
| `place`                                                                                                    | `Place`                                                                                                                                      |
| `collection`, `set`, `program`                                                                             | `Set`. A collection is also classified as Collection (AAT 300025976).                                                                        |
| `exhibition`                                                                                               | `PropositionalObject`, classified as Exhibition (AAT 300417531)                                                                              |
| `publication`                                                                                              | `LinguisticObject`                                                                                                                           |
| `PRV_DOCUMENT`                                                                                             | `LinguisticObject` carried by a `DigitalObject` at the text's CID                                                                            |
| `PRV_DECISION` `accession`, `deaccession`                                                                  | A Provenance Activity (AAT 300055863) whose `Acquisition` transfers title of the objects to, or from, the deciding body                      |
| Any other `PRV_DECISION`                                                                                   | `Activity` carried out by the deciding body, with the decision's text, outcome and objects                                                   |
| `PRV_EVENT` `sale`, `transfer`                                                                             | A Provenance Activity whose `Acquisition` transfers title from the seller to the buyer                                                       |
| `PRV_EVENT` `exhibition_showing`                                                                           | `Activity` classified as Exhibiting (AAT 300054766), at its place                                                                            |
| Any other `PRV_EVENT`                                                                                      | `Activity` with its time, place, participants and objects                                                                                    |
| `PRV_RELATION`                                                                                             | A property of the source: see the next table                                                                                                 |
| `PRV_RIGHTS`                                                                                               | A `Right` in the `subject_to` of the thing it is about, classified by the licence URI, with the terms as a licence statement (AAT 300435434) |
| `PRV_OBSERVATION`                                                                                          | Cited in the `subject_of` of the thing observed                                                                                              |

| Relation kind  | Linked Art                                                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `created_by`   | The maker in the source's `created_by` or `produced_by`. A `publisher` becomes a Publishing activity (AAT 300054686) in `used_for`, and any other role a classified `part`. |
| `member_of`    | `member_of` the target set or group. `display_order` becomes a Sort Value (AAT 300456575) for that set.                                                                     |
| `component_of` | `part_of` the target, when both have the same class                                                                                                                         |
| `documents`    | From a text, `about` the target. From a file whose media are all images, a `representation` of the target; from any other file, a `subject_of` the target.                  |
| `held_by`      | From a set, a Curating activity (AAT 300054277) in `used_for`. From a physical object, `current_custodian`.                                                                 |
| `same_as`      | `equivalent`, when the target is a URI                                                                                                                                      |

Every document also has:

- Names in `identified_by`, one Primary Name (AAT 300404670) per language of the label, with the
  language as its AAT term (English, Dutch) or its Library of Congress ISO 639 URI.
- Identifiers in `identified_by`: an accession number classified as AAT 300312355, a CAIP-19 token
  or any other scheme classified by the profile's term for it. A ULAN, AAT, TGN or Wikidata ID
  becomes an `equivalent` URI.
- EDTF dates as a TimeSpan in the creation, the event or the right. `begin_of_the_begin` and
  `end_of_the_end` are the outer limits of what the date can mean, and the TimeSpan's Name keeps the
  date as written, qualifier included: `1938-11~` spans 1 to 30 November 1938. A season fixes no
  months, since they depend on the hemisphere: `2021-21`, spring 2021, spans the year 2021, and a
  winter, `24`, runs on to the end of the next February.
- A V1.2 record's vocabulary terms. `classified_as` joins the kind's Type in `classified_as`.
  `materials` becomes `made_of` on a `HumanMadeObject`, one `Material` per term. `techniques`
  becomes the creation's `technique`. A role's `role_classified_as` classifies that agent's part of
  the creation, next to the profile's term for the role.
- The profile's kinds, roles, outcomes and identifier schemes as Types under
  `https://github.com/6529-Collections/6529-provenance-app/blob/main/profile/docs/`, such as
  `families/PRV_ENTITY.md#kind-work`. The `termBase` option moves them. The fragment names the term;
  the page it resolves to defines the kind.
- A `subject_of` entry per record it carries, its own first. The entry names the record type, the
  subject and the version, and carries the record ID `<registry>/<subject ID>/<version>`, the
  publisher as a CAIP-10 account, the publication time and the payload's address at `contentUrl`.

Document IDs are `<baseUri><segment>/<subject ID>`, with segments after the Linked Art API's
endpoints: `visual`, `digital`, `object`, `person`, `group`, `place`, `set`, `text`, `work`, `event`
and `provenance`.

## What it does not carry

- Profile V1.0 records, sealed records, withdrawn and superseded records, records the institution
  marks as disputed, attestations and the registry declaration. `skipped` lists each with its reason.
- Only the latest version of each subject in the input is mapped.
- A reference to a subject that is not in the input. `notes` lists each.
- Relation qualifiers other than a `created_by` role and a `member_of` display order; the kinds
  `derived_from`, `bound_to`, `corroborates` and `disputes`; `same_as` to a record in another
  registry.
- An observation's method and result. Its record is cited on the thing observed.
- A decision's `authority` and `vote`, a document's `translation_of`, a right's `jurisdiction`.
- Assertion mode and certainty, evidence, revision history and `ext` fields. The cited record holds
  them.
- An agent's or a place's `date`: the profile's date for a thing's existence has no single Linked
  Art property for people and places.
- A file's size and SHA-256. Its CID, at `contentUrl`, names the bytes.

These are partly mapped:

- An accession's `Acquisition` names the institution as the recipient and leaves the previous owner
  out, since the decision does not name one. Its time is the decision's effective time.
- An exhibition showing lists its objects in `used_specific_object` one by one; the Linked Art API
  expects a Set of the exhibited objects there.
- A participant's role in an event other than seller or buyer is dropped; the agent stays in
  `carried_out_by`.
- A ?, ~ or % qualifier on a date keeps the date's outer limits and does not widen them.
- A file record whose body lists no media is linked as a text, in `subject_of`, because the export
  cannot tell it is an image. The Museum's file records keep their media type in `ext`, which a
  profile reader does not read; 23 of the Museum's `documents` relations point from such records.

## Check the output

The tests in [`test/linkedArt.test.ts`](../../test/linkedArt.test.ts) export 29 records of the
Museum's release and compare the result with a reviewed copy. They check that every property and
class in the output is a term of the Linked Art context, `https://linked.art/ns/v1/linked-art.json`,
as of 28 November 2026, and that every link between documents resolves. The output has not been run
through the Linked Art JSON schemas or a Linked Art consumer.
