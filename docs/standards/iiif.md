# IIIF manifests

`@6529-collections/provenance-core/iiif` turns a registry's profile V1.1 to V1.3 records into IIIF
Presentation API 3.0 Manifests and Collections: the JSON documents that IIIF viewers and
aggregators read. Each image a record names is painted on a Canvas of its own, from its IPFS CID
through a gateway, with the record's label, creators, identifiers and rights statements beside it.
It is an optional entry point: the package's main entry does not load it, and it imports nothing
beyond the package.

## Run it on the live release

```bash
pnpm install --frozen-lockfile
pnpm build
node examples/export-iiif.mjs --out ./iiif-out
```

[`examples/export-iiif.mjs`](../../examples/export-iiif.mjs) reads a registry's current catalog:
each subject's newest version that is not deleted, whatever release published it. A work corrected
in a later release is then read with its artist and the other records it names from earlier
releases, and its Manifest shows their names. `RELEASE` reads only the versions one release
published. It checks every record against its digest, canonical form and CID before it maps it. It
checks every image against the SHA-256 and size its record gives, then reads the image's width and
height from its header.

On 29 November 2026, when release 1 of the earlier Museum registry was its default, it printed the
counts below at Sepolia block 12,237,390. On 4 December 2026 it printed them again, with
`REGISTRY=0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03 RELEASE=1 BLOCK=12237390` and Tenderly's public
Sepolia endpoint as `RPC_URL`:

```text
registry 0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03 at block 12237390, release 1
records: 589 of 589 match their digest, canonical form and CID
images: 17 of 17 match their SHA-256 and size, and were measured
no provider: set IIIF_PROVIDER_ID or --provider-id to name one
wrote 17 manifests (17 canvases), 4 collections and collection/index.json to ./iiif-out
```

It also listed 15 containers it left out, each because none of its members has an image (see
[Collections](#collections)). `IIIF_BASE_URI` sets the address the files are served from, by
default `http://localhost:8080/`. `IPFS_GATEWAYS` sets the gateways the example fetches records and
images from ([publishing.md](../publishing.md#pinning-and-serving-files)). `GATEWAY` sets the
prefix of the Manifests' image links: by default the first of those gateways followed by `/ipfs/`,
and without `IPFS_GATEWAYS` `https://media.6529.io/ipfs/`. The example prints the prefix it used.
`--provider-id`, or `IIIF_PROVIDER_ID`, gives the institution's http(s) URI for the
[provider](#the-provider).

## Use it in code

```ts
import { buildIiif, iiifImageNeeds, imageSize } from "@6529-collections/provenance-core/iiif";

// records: [{ payload, subjectId, version, cid }], each payload already a match for its version.
const sizes = new Map();
for (const need of iiifImageNeeds(records)) {
  const bytes = await fetchAndCheck(need.cid, need.sha256); // your fetch, checked against the record
  const size = imageSize(bytes);
  if (size) sizes.set(need.cid, size);
}
const { manifests, collections, index, skipped } = buildIiif(records, {
  baseUri: "https://example.org/iiif/",
  registry: "eip155:11155111:0x10e1c00d13c9281d9aed0c8581c41fea95c2bc03",
  imageSizes: sizes,
  providerId: "https://example.org/", // optional: the institution's own http(s) URI
});
// Write each file's json at baseUri + path; `skipped` says what was left out and why.
```

`buildIiif` never fetches and never checks bytes. It reads payloads the caller has already matched
against the registry, and image sizes the caller has measured. `imageSize` reads PNG, GIF, WebP
(lossy, lossless and extended) and JPEG headers without decoding the image. `buildIiif` throws on
an invalid option and on nothing in the records.

| Option               | Default                       | What it sets                                                                                           |
| -------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------ |
| `baseUri`            | required                      | Where the files are served, an http(s) URI ending in `/`. Every `id` starts with it.                   |
| `registry`           | required                      | The registry's CAIP-10 account ID, listed in `metadata`                                                |
| `imageSizes`         | required                      | Width and height of each image to paint, by CID: integers from 1 to `Number.MAX_SAFE_INTEGER`          |
| `gateway`            | `https://media.6529.io/ipfs/` | The IPFS gateway for image and record URLs                                                             |
| `fieldLanguage`      | `en`                          | The language of the field names this module writes, such as "Creator"                                  |
| `providerId`         | none                          | The `id` of the [provider](#the-provider) Agent, an http(s) URI                                        |
| `providerHomepage`   | none                          | An http(s) page about the institution, added to the provider. Needs `providerId`.                      |
| `asOf`               | when `buildIiif` runs         | The moment a rights statement's `valid` interval is judged at ([Rights](#rights))                      |
| `maxCollectionDepth` | 32                            | How deep Collections nest ([Collections](#collections))                                                |
| `maxCollectionSteps` | 1,000,000                     | How many member and documenting-record lookups the Collection walk makes ([Collections](#collections)) |

## What becomes a Manifest

An active `PRV_ENTITY` record gets a Manifest when its own `media` holds an image to paint. In IIIF a
Canvas is a view, and one Canvas can hold several resources. This exporter paints each image on a
Canvas of its own, sized to the image. The media role decides what is painted:

| Role            | In the Manifest                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| `component`     | Painted on its own Canvas: part of the work                                                                   |
| `manifestation` | Painted: a carrier of the work                                                                                |
| `derivative`    | Painted: a copy made from the work, such as an access image. The Canvas label names the role.                 |
| `documentation` | Linked in `seeAlso`, never painted. The profile says a reader never treats a documentation image as the work. |

An entity whose only images are documentation, or that has no images, gets no Manifest, because a
IIIF Manifest needs at least one Canvas. In the 6529 Network Museum catalog the works carry no
media of their own. Their images are `digital_object` records, each with a `derivative` or
`manifestation` image and a `documents` relation to the work. Each of those 17 records gets a
Manifest, and its metadata names the work it documents.

This is the Manifest built for one of them, with its optional properties left out and its subject
ID shortened:

```json
{
  "@context": "http://iiif.io/api/presentation/3/context.json",
  "id": "https://example.org/iiif/manifest/0x27ef6b7d.json",
  "type": "Manifest",
  "label": { "en": ["Take the Key! presentation record"] },
  "items": [
    {
      "id": "https://example.org/iiif/manifest/0x27ef6b7d/canvas/1",
      "type": "Canvas",
      "label": { "en": ["Image 1 (derivative)"] },
      "width": 1280,
      "height": 1920,
      "items": [
        {
          "id": "https://example.org/iiif/manifest/0x27ef6b7d/canvas/1/page",
          "type": "AnnotationPage",
          "items": [
            {
              "id": "https://example.org/iiif/manifest/0x27ef6b7d/canvas/1/page/painting",
              "type": "Annotation",
              "motivation": "painting",
              "body": {
                "id": "https://media.6529.io/ipfs/bafkreigsr2e3pssymr6obn5as6okqe4niij4hqfubagxnn7rks2seyjlaq",
                "type": "Image",
                "format": "image/webp",
                "width": 1280,
                "height": 1920
              },
              "target": "https://example.org/iiif/manifest/0x27ef6b7d/canvas/1"
            }
          ]
        }
      ]
    }
  ]
}
```

Only the latest version of each subject counts, and only when it is public, under profile V1.1,
V1.2 or V1.3, with status `active`, and not `disputed` (`assertion.mode`), as in the other exports.
The latest version is the newest one given under the registry's subject ID, whatever its payload holds,
so an older version never stands in for a newer one that cannot be mapped. A subject whose latest
version is sealed is left out, whatever an older public version said. A record whose payload
subject does not hash to the subject ID it was published under does not conform, so it counts for
no subject, and `skipped` names it. A record whose subject hashes to that ID but breaks the
profile's subject rules (`profileSubjectProblem`) is mapped to nothing either, since two such
subjects can share an ID, and `skipped` gives the rule it breaks. A rights statement or a
`documents` relation of that kind still counts against `rights`, unread
([Rights](#rights)). The hash lowercases a record type's ASCII letters, so the export reads
`PRV_Rights` as `PRV_RIGHTS`, in a record and in a reference. A version whose payload lacks the JSON
types the exports read (`payloadShapeProblem`) is mapped to nothing, and `skipped` names the first
field that fails.
Such a payload holds an object where a language map holds text, say, or a file CID with characters
other than `b` and lowercase letters and digits. A rights statement or a `documents` relation among
them still counts against `rights` ([Rights](#rights)). An image whose width or height is not an
integer from 1 to `Number.MAX_SAFE_INTEGER` is left out, and `skipped` gives the size it was passed.

## Field mapping

| IIIF property                                   | From the records                                                                                                                                                                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                            | `baseUri` + `manifest/<subject ID>.json`                                                                                                                                                                                                    |
| `label`                                         | The entity's `body.label`, as a language map with one value per language                                                                                                                                                                    |
| `summary`                                       | `body.description`                                                                                                                                                                                                                          |
| `metadata`, Kind                                | The entity's `kind`                                                                                                                                                                                                                         |
| `metadata`, Creator                             | Each `created_by` agent's label, from that agent's own record, with the role in brackets                                                                                                                                                    |
| `metadata`, Date                                | `body.date`, the EDTF string as written                                                                                                                                                                                                     |
| `metadata`, Date as recorded                    | A V1.3 record's `body.date_as_recorded`, the date as its source wrote it, with the record's language tags: `{"en": ["First quarter of 1938"], "fr": ["premier trimestre 1938"]}`                                                            |
| `metadata`, Identifier                          | Each identifier as `scheme: value`, such as a CAIP-19 token or an accession number                                                                                                                                                          |
| `metadata`, Classification, Material, Technique | A V1.2 or V1.3 record's `classified_as`, `materials` and `techniques`, each as its vocabulary URI                                                                                                                                           |
| `metadata`, Documents                           | The labels of the subjects this entity `documents`, from active `PRV_RELATION` records                                                                                                                                                      |
| `metadata`, Rights statement                    | One entry for each active `PRV_RIGHTS` record whose primary `about` is this entity. A Manifest of an entity with none lists those of the one entity it documents ([Rights](#rights)).                                                       |
| `metadata`, Record and Registry                 | The local ID, version number and the registry's CAIP-10 ID                                                                                                                                                                                  |
| `rights`                                        | On a Manifest only, the licence `uri` of the one statement that passes the [rights rule](#rights), as its `http` URI                                                                                                                        |
| `requiredStatement`                             | "Published by" and the registry declaration's `name`                                                                                                                                                                                        |
| `provider`                                      | With `providerId`, an Agent with that `id` and the declaration's `name` as its label ([The provider](#the-provider))                                                                                                                        |
| `thumbnail`                                     | The first painted image                                                                                                                                                                                                                     |
| `seeAlso`                                       | The record's own payload on IPFS, as a JSON Dataset, and any documentation images                                                                                                                                                           |
| `partOf`                                        | The top Collection                                                                                                                                                                                                                          |
| `items`                                         | One Canvas per painted image, with the image's pixels as its `width` and `height`. It holds one AnnotationPage with one `painting` Annotation, whose body is an Image at the gateway URL of the file's CID, with the record's `media_type`. |

Field names such as "Creator" are written in `fieldLanguage`, English by default. Values carry the
record's own language tags, or `none` for codes, dates and identifiers. A rights statement's value
is written in `fieldLanguage`, since it joins field names to the record's codes.

### Text that starts with < and ends with >

Section 4.5 of the Presentation 3.0 specification has a client read a `summary`, or the `value` of
a `metadata` entry or of `requiredStatement`, as HTML when it starts with `<` and ends with `>`.
Every value the build writes there is text from a record, so the build adds a space at the end of
any such value, as that section recommends for text. A client that follows the section shows the
characters as written, and a record's text cannot place markup or a script in a viewer. A label is
never read as HTML, so it keeps its text unchanged. The tests write a description, a date and a
registry name of `<img src="x" onerror="alert(1)">` and check each of those values.

## The provider

IIIF gives a resource's `provider` as an Agent whose `id` is an http(s) URI. The registry
declaration names the institution but carries no such URI, so the caller supplies one as
`providerId`. `buildIiif` checks that it is an http(s) URI with a host, in printable ASCII. With
it, every Manifest and Collection, the top one included, has one provider: that `id`, labelled with
the declaration's `name`, with `providerHomepage` as its homepage when given. Without it, or when no
active declaration gives a `name`, the output has no `provider`. The institution's name stays in
`requiredStatement`, and the registry's CAIP-10 ID in `metadata` under "Registry".

## Rights

Every `PRV_RIGHTS` record whose latest version is active and names an entity as its primary `about`
gets a "Rights statement" entry. The `about` can name the entity by a subject reference or by a
record reference to this registry, `{registry, subject}`; a record reference pinned to a version
names the entity only when it pins the latest version with that version's `digest`, which the
caller passes with each record. A pin writes its digest as the schema does, `keccak256:0x…` or
`sha256:0x…`; when the caller also passes `digestAlgorithm`, the prefix must name it. A disputed
statement sets no rights. The entry goes in that entity's `metadata`, in local ID order. The entry gives the
record's kind, scope, status, licence name and URI, `valid` interval and jurisdiction as the record
writes them, then the record's local ID, version and payload URL on the gateway. The record's
`terms` and `holders` are in that payload; they are not copied. A V1.3 `cultural_protocol` entry
also gives the protocol's name and address and its labels, after the licence:
`protocol Local Contexts TK Labels, https://localcontextshub.org/projects/…/; labels TK A`. A
sealed stub that publishes its `about`, or a record under a profile other than V1.1, V1.2 and V1.3,
is listed by its kind, visibility and profile, since its body is not read. A sealed stub that keeps
its `about` sealed names no entity: it is not listed, and it cannot stop `rights`.
The profile's example licence,
[`rights.example-licence.v1-2.json`](../../profile/examples/valid/rights.example-licence.v1-2.json),
gives this entry when its record comes with no CID:

```text
kind licence; scope image_reproduction; status licensed; licence CC BY-NC 4.0, https://creativecommons.org/licenses/by-nc/4.0/; valid 2026-11-01/2031-10-31; jurisdiction international; record EX-W-0001/image_reproduction version 1
```

A statement whose payload lacks the JSON types the exports read is listed too, and its body is not
read. It counts when its primary `about` names the entity in a form the build can read, unless its
`status` is text other than `active` or its `assertion.mode` is `disputed`. A missing status, or
one that is not text, does not rule it out. The entry gives the statement's kind, when that is
text, and copies no other value from it. For a takedown with the local ID `T-1`, version 1, passed
with no CID, it reads:

```text
kind takedown; payload without the profile's types; body not read; record T-1 version 1
```

A statement whose subject breaks the profile's subject rules counts the same way, and its entry
reads `subject outside the profile's rules; body not read` in place of the payload's types. A kind
that is not text is written `kind not read`.

A Manifest reads the statements about its own entity. When its entity has none and `documents`
exactly one entity, by an active, undisputed `PRV_RELATION`, the Manifest reads the statements
about that entity instead: a digital object's images reproduce the work it documents. Its "Rights
statement" entries are then the work's, so you see which statements `rights` comes from, and its
"Documents" entry names the work. A `documents` relation to a record that is not a `PRV_ENTITY`
does not count. A relation to an entity whose subject breaks the profile's subject rules counts as
documenting a second entity, whether it names that entity by local ID or by subject ID. The
"Documents" entry names such an entity by the registry and its subject ID. A relation from the
entity whose payload lacks the JSON types the exports read, or whose subject breaks the profile's
subject rules, never lets the Manifest read another entity's statements, and it can stop it. When its target does not read as that same entity or as a record
that is not a `PRV_ENTITY`, the relation can document a second entity, and the Manifest reads no
statements. Such a relation counts unless a field it gives
as text rules it out. These rule it out: a kind other than `documents`, a profile other than V1.1,
V1.2 and V1.3, a visibility other than `public`, a status other than `active`, and the assertion
mode `disputed`. A Collection lists only the statements about its own entity.

A Manifest gets `rights` only when all of these hold for the statements it reads, leaving out the
V1.3 kinds `moral_rights` and `cultural_protocol` ([Moral rights and cultural protocols](#moral-rights-and-cultural-protocols)):

1. None of them has kind `restriction` or `takedown`, whatever its scope.
2. Every one of them is readable. None is a sealed stub or a record under a profile other than
   V1.1, V1.2 and V1.3. None has a payload that lacks the JSON types the exports read, or a subject
   that breaks the profile's subject rules.
3. One of them is the candidate. When exactly one has scope `image_reproduction`, it is the
   candidate. When none has that scope, the candidate is the one statement whose licence `uri` is
   a Creative Commons or RightsStatements.org URI (condition 5), whatever its scope. Two or more
   statements with scope `image_reproduction`, or, without one, two or more with such a URI, leave
   no candidate.
4. The candidate is a `licence` with status `licensed` or `public_domain`, or a `copyright_status`
   with any status but `restricted`.
5. Its licence `uri` is a Creative Commons licence or public-domain tool, under
   `creativecommons.org/licenses/` or `creativecommons.org/publicdomain/`, or a RightsStatements.org
   statement, under `rightsstatements.org/vocab/`, over http or https. A `copyright_status` needs a
   RightsStatements.org statement.
6. Its `valid`, when present, is an exact date or interval that contains `asOf`. Each end is a year,
   a month, a day or a UTC second, or `..` for an open end. These do not count: a date marked
   uncertain, approximate or unspecified (`?`, `~`, `%`, `X`), a season or other sub-year grouping
   (codes 21 to 41), a day the calendar lacks and a year before 0000. Neither does a lone `..`, or
   an interval that ends before it starts.
7. Its `jurisdiction` is absent or `international`. A country, a V1.3 ISO 3166-2 subdivision such as
   `BR-SP`, or `EU` limits it to one place, and IIIF's `rights` has none.

`rights` is then the candidate's URI with `http`, the form IIIF requires for those two
vocabularies. With `asOf` from 1 November 2026 to the end of 31 October 2031, UTC, the profile's
example licence sets the `rights` of the Manifest of `EX-W-0001`, given an image to paint, to
`http://creativecommons.org/licenses/by-nc/4.0/`. A `copyright_status` with status `in_copyright`,
any scope and the licence `uri` `http://rightsstatements.org/vocab/InC/1.0/` sets that URI, when
it is the only statement the Manifest reads.

IIIF reads a Manifest's `rights` as the licence of its content, the images it paints included. The
profile names the use of copying an entity's images `image_reproduction`
([PRV_RIGHTS](../../profile/docs/families/PRV_RIGHTS.md)), and the
[Spectrum guide](../../profile/docs/spectrum.md) maps Spectrum's Reproduction procedure to it, so a
statement with that scope decides. A scope such as `display`, `commercial_use` or an institution's
`all_listed_uses` names a use the record or the institution defines. A statement of such a scope
sets `rights` only by its URI, when no statement has scope `image_reproduction` and it is the one
statement with a Creative Commons or RightsStatements.org URI. A Creative Commons licence or
public-domain tool, or a RightsStatements.org statement, says by its own terms which uses it
covers, copying the images included, so its scope does not decide. A statement of another scope
without such a URI stays in `metadata`, with its scope beside it.

A Collection never gets `rights`. It paints no image, and IIIF would read its `rights` as the
licence of every resource it lists.

### Moral rights and cultural protocols

The V1.3 kinds `moral_rights` and `cultural_protocol` never set a Manifest's `rights` and never stop
it. The rule above leaves them out, read or not, whatever their scope, status, licence or
jurisdiction, and each is still listed in `metadata`. IIIF's `rights` names the licence of the
content, and neither kind is a licence. The profile does not say that either kind limits a use
([PRV_RIGHTS](../../profile/docs/families/PRV_RIGHTS.md)). A moral right is the author's right to
be named with the work and to object to its distortion. A cultural protocol is the community's
condition: the record says the institution follows it, and the protocol's own page says what it
asks. So a licence beside them sets `rights` as it would alone. A use that a protocol withholds stops `rights` only when the institution also
records it as a `restriction` or a `takedown`. This holds for a sealed stub of either kind too,
whose kind the stub publishes. It holds only for a record that names V1.3, the version that defines
the two kinds. A record of either kind under a profile the build does not read, such as
`PRV_PROFILE_V2.0`, counts as any statement whose body is not read, and stops `rights`.

## Collections

An active entity with members gets a Collection: its `body.members`, then the sources of active,
undisputed `member_of` relations that point to it. Those go by the relation's
`qualifier.display_order`, then by local ID, so the order does not depend on the order the records
arrive in. A membership
whose `when` is an interval that closed before `asOf`, or opens after it, is left out. The Collection lists, member by member, the member's own
Manifest and either the member's own Collection, when it has members of its own, or the Manifests
of records that document it. After the members come the Manifests of records that document the
container itself. In the Museum catalog this gives 4 Collections. Two are sets: "Conflict at Its
Edges", with one Manifest, and "Keys and Gates", with 16. The other two are the programs "Gift
Acquisitions" and "Keys and Gates", and each lists its set as a nested Collection. A container
with nothing to list gets no Collection, and `skipped` names it.

The walk keeps its own stack, so a deep or looping membership graph cannot exhaust the call stack.
In a membership loop, the container reached a second time is listed by its Manifests, so which
container nests the other follows record order. Two limits bound the walk:

- `maxCollectionDepth`, 32 by default, is how deep Collections nest, each Collection counted. A
  Collection that would hold a deeper chain is left out, and so is every Collection that would hold
  it.
- `maxCollectionSteps`, 1,000,000 by default, counts every member and every documenting record the
  walk looks up, repeats included. When the walk reaches it, the Collection it was building and
  every Collection not yet built are left out.

`skipped` names each Collection left out, with the reason. Every Collection the build writes lists
all of its members, and every Collection it lists is one the build wrote.

`collection/index.json` is the top Collection. It lists every Collection, then every Manifest.

## Ids and files

Every document's `id` is `baseUri` plus its `path`, so writing each file at its path under a folder
served at `baseUri` makes every link resolve. Manifests are at `manifest/<subject ID>.json`,
Collections at `collection/<subject ID>.json`, and Canvases, AnnotationPages and Annotations at
paths under their Manifest's. Images and record payloads are at the gateway URL of their CID.

## What is not mapped

- The images are whole files on IPFS, painted by their gateway URL. The output names no IIIF Image
  API service for them, so a viewer scales the full image and cannot fetch tiles or smaller sizes.
  The thumbnail is the full image too.
- Media that is not an image, such as video, audio or text, is not painted. `skipped` lists it.
- Events, decisions, observations and documents such as essays are not mapped, and neither are
  relations other than `documents` and `member_of`.
- A licence URI outside Creative Commons and RightsStatements.org stays in `metadata` only, since
  IIIF's `rights` takes only those or a registered extension.
- EDTF dates are shown as written. No `navDate` is derived from them.
- A creator named by a reference to a record in another registry shows as that registry's CAIP-10
  ID and the subject ID. Its name is in the other registry's record, which the build does not read.

## Validation

`pnpm test` checks every Manifest and Collection of the golden output against the Presentation 3
schema of the IIIF presentation validator: `schema/iiif_3_0.json` at commit
`749b0dafdc3769f59a957f8746f1012fd9df5b93` of
[IIIF/presentation-validator](https://github.com/IIIF/presentation-validator). The golden output,
`test/fixtures/iiif/expected.json`, is built from 12 Museum records in `test/fixtures/iiif/`.
[`scripts/standards-schemas.mjs`](../../scripts/standards-schemas.mjs) pins the schema by commit
and SHA-256 and fetches it from GitHub on the first run. The unit tests also check the Museum
output with a `providerId`, a Manifest under each case of the rights rule, and Collections cut by
each walk limit against the schema.
[`test/profileV13.test.ts`](../../test/profileV13.test.ts) checks its builds of the profile's V1.3
examples and invented V1.3 records against the schema, with a date as recorded, vocabulary terms,
and moral rights and a cultural protocol beside a licence.

To check a folder of exporter output, run:

```bash
node scripts/standards-schemas.mjs --iiif ./iiif-out
```

It prints the count of Manifests and Collections that pass, with the first errors of each that
fails, and exits 1 when one fails. On the release 1 output above it printed:

```text
IIIF Presentation 3 schema: 22 of 22 resources pass
```

The export of release 2, at Sepolia block 12,237,414 on 29 November 2026, passed the same way: 22
of 22, with and without a `providerId`.

The schema checks each resource's JSON: the properties it requires and allows, value types,
http(s) ids, language maps and `rights` values. It does not show that a viewer displays the output
as intended or that the image URLs resolve. It says nothing about the IIIF Image API, since the output
names no Image API service. No IIIF viewer has been run on the output.

The schema accepts only letters and hyphens in a language tag, while IIIF allows any BCP 47 tag
and the profile allows digits. A label tagged `es-419` fails the schema, though the output follows
the specification.
