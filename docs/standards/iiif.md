# IIIF manifests

`@6529-collections/provenance-core/iiif` turns a registry's profile V1.1 and V1.2 records into IIIF
Presentation API 3.0 Manifests and Collections: the JSON documents that IIIF viewers and
aggregators read. Each image a record names becomes a Canvas, painted from its IPFS CID through a
gateway, with the record's label, creators, identifiers and licence beside it. It is an optional
entry point: the package's main entry does not load it, and it imports nothing beyond the package.

## Run it on the live release

```bash
pnpm install --frozen-lockfile
pnpm build
node examples/export-iiif.mjs --out ./iiif-out
```

[`examples/export-iiif.mjs`](../../examples/export-iiif.mjs) reads release 1 of the Sepolia
registry `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03` and checks every record against its digest,
canonical form and CID before it maps it. It checks every image against the SHA-256 and size its
record gives, then reads the image's width and height from its header. On 28 November 2026, at
Sepolia block 12,232,865, it printed:

```text
records: 589 of 589 match their digest, canonical form and CID
images: 17 of 17 match their SHA-256 and size, and were measured
wrote 17 manifests (17 canvases), 4 collections and collection/index.json to ./iiif-out
```

It also listed 15 containers it left out, each because none of its members has an image (see
[Collections](#collections)). `IIIF_BASE_URI` sets the address the files are served from, by default
`http://localhost:8080/`, and `GATEWAY` the IPFS gateway, by default `https://media.6529.io/ipfs/`.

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
});
// Write each file's json at baseUri + path; `skipped` says what was left out and why.
```

`buildIiif` never fetches and never checks bytes. It reads payloads the caller has already matched
against the registry, and image sizes the caller has measured. `imageSize` reads PNG, GIF, WebP
(lossy, lossless and extended) and JPEG headers without decoding the image.

## What becomes a Manifest

An active `PRV_ENTITY` record gets a Manifest when its own `media` holds an image to paint, and one
Canvas for each such image. The media role decides:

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

Only the latest public version of each subject counts, and only records with status `active`.
Sealed records and records under profile V1.0 are left out.

## Field mapping

| IIIF property                                   | From the records                                                                                                                                                                                                                                    |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                            | `baseUri` + `manifest/<subject ID>.json`                                                                                                                                                                                                            |
| `label`                                         | The entity's `body.label`, as a language map with one value per language                                                                                                                                                                            |
| `summary`                                       | `body.description`                                                                                                                                                                                                                                  |
| `metadata`, Kind                                | The entity's `kind`                                                                                                                                                                                                                                 |
| `metadata`, Creator                             | Each `created_by` agent's label, from that agent's own record, with the role in brackets                                                                                                                                                            |
| `metadata`, Date                                | `body.date`, the EDTF string as written                                                                                                                                                                                                             |
| `metadata`, Identifier                          | Each identifier as `scheme: value`, such as a CAIP-19 token or an accession number                                                                                                                                                                  |
| `metadata`, Classification, Material, Technique | A V1.2 record's `classified_as`, `materials` and `techniques`, each as its vocabulary URI                                                                                                                                                           |
| `metadata`, Documents                           | The labels of the subjects this entity `documents`, from active `PRV_RELATION` records                                                                                                                                                              |
| `metadata`, Licence                             | The licence name and status of each active `PRV_RIGHTS` record whose primary `about` is this entity                                                                                                                                                 |
| `metadata`, Record and Registry                 | The local ID, version number and the registry's CAIP-10 ID                                                                                                                                                                                          |
| `rights`                                        | A licence `uri` from Creative Commons or RightsStatements.org, written as the `http` URI those specifications define                                                                                                                                |
| `requiredStatement`                             | "Published by" and the registry declaration's `name`                                                                                                                                                                                                |
| `provider`                                      | An Agent whose `id` is the registry's CAIP-10 ID and whose label is the declaration's `name`; `providerHomepage` adds a homepage                                                                                                                    |
| `thumbnail`                                     | The first painted image                                                                                                                                                                                                                             |
| `seeAlso`                                       | The record's own payload on IPFS, as a JSON Dataset, and any documentation images                                                                                                                                                                   |
| `partOf`                                        | The top Collection                                                                                                                                                                                                                                  |
| `items`                                         | One Canvas per painted image. Its `width` and `height` are the image's pixels. It holds one AnnotationPage with one `painting` Annotation, whose body is an Image at the gateway URL of the file's CID, with the record's `media_type` as `format`. |

Field names such as "Creator" are written in `fieldLanguage`, English by default. Values carry the
record's own language tags, or `none` for codes, dates and identifiers.

## Collections

An active entity with members gets a Collection: its `body.members`, then the sources of active
`member_of` relations that point to it. The Collection lists, member by member, the member's own
Manifest and either the member's own Collection, when it has members of its own, or the Manifests
of records that document it. After the members come the Manifests of records that document the
container itself. In the Museum catalog this gives 4 Collections. Two are sets: "Conflict at Its
Edges", with one Manifest, and "Keys and Gates", with 16. The other two are the programs "Gift
Acquisitions" and "Keys and Gates", and each lists its set as a nested Collection. A container
with nothing to list gets no Collection, and `skipped` names it.

`collection/index.json` is the top Collection. It lists every Collection, then every Manifest.

## Ids and files

Every document's `id` is `baseUri` plus its `path`, so writing each file at its path under a folder
served at `baseUri` makes every link resolve. Manifests are at `manifest/<subject ID>.json`,
Collections at `collection/<subject ID>.json`, and Canvases, AnnotationPages and Annotations at
paths under their Manifest's. Images and record payloads are at the gateway URL of their CID.

## What is not mapped

- The images are Level 0: whole files on IPFS with no IIIF Image API service, so a viewer scales the
  full image and cannot fetch tiles or smaller sizes. The thumbnail is the full image too.
- Media that is not an image, such as video, audio or text, is not painted. `skipped` lists it.
- Events, decisions, observations and documents such as essays are not mapped, and neither are
  relations other than `documents` and `member_of`.
- A licence URI outside Creative Commons and RightsStatements.org stays in `metadata` only, since
  IIIF's `rights` takes only those or a registered extension.
- EDTF dates are shown as written. No `navDate` is derived from them.
- A creator named by a reference to a record in another registry shows as that registry's CAIP-10
  ID and the subject ID. Its name is in the other registry's record, which the build does not read.
- The provider's `id` is a CAIP-10 ID, such as `eip155:11155111:0x10e1…`. It is a valid URI, which
  is what IIIF asks for, but it is not an `http` address, and a client that expects one finds no page
  there.

## What is not tested

The tests check the output against the rules of the IIIF 3.0 specification it relies on, and
against a golden file built from 12 Museum records (`test/fixtures/iiif/`). No IIIF validator or
viewer has been run on the output.
