# PREMIS export

`toPremis` writes PREMIS 3, the preservation metadata standard that digital archives use, for the versions of a registry's records and the files a release lists. Each record version and each file becomes a PREMIS object with its fixity, and each publication an event with its transaction. A preservation system can then check each record's bytes against the digest the registry holds, and each file's bytes against the file index, whose own bytes the release's `rootCid` names. Each rights record becomes a rights statement that keeps its scope. It is an optional entry point, `@6529-collections/provenance-core/premis`, outside the package's main entry point. It reads no chain and fetches nothing: the caller passes records whose payloads already match their versions' digests, and the release's file index.

## Run it

[`examples/export-premis.mjs`](../../examples/export-premis.mjs) reads a registry's current catalog, each subject's newest version that is not deleted, or with `RELEASE` the versions one release published, and checks every version against the registry. It fetches the file index of the release it read, or for the catalog of the newest sealed release that names one in `rootCid`. It checks the index's bytes and form against that CID with `verifyFileIndex`, and writes the PREMIS file. It describes the indexed files only when the index verifies, and exits 1 when it does not:

```bash
pnpm install --frozen-lockfile
pnpm build
node examples/export-premis.mjs museum-premis.xml
```

On 29 November 2026, and again on 4 December 2026, it read release 2 of the earlier Museum registry, with `REGISTRY=0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03 RELEASE=2 FROM_BLOCK=12234267 BLOCK=12237825`; the second run used Tenderly's public Sepolia endpoint as `RPC_URL`. All 589 versions matched their digest, canonical form and CID, and the verified file index listed 702 files. It wrote 3,805,014 bytes:

| PREMIS element | Count | What they are                                                                  |
| -------------- | ----: | ------------------------------------------------------------------------------ |
| `object`       | 1,291 | 589 record versions and 702 indexed files                                      |
| `event`        |   590 | 589 publications, each with its transaction, and the release's seal            |
| `agent`        |     1 | The 2-of-3 test Safe: the only owner, every version's publisher and the sealer |
| `rights`       |     8 | The release's 8 licence records                                                |

[`examples/read-records.mjs`](../../examples/read-records.mjs) lists the network settings, and `IPFS_GATEWAYS`, the gateways it fetches from. Transaction hashes come from the publish and seal events, read from `FROM_BLOCK`. Without `REGISTRY`, `FROM_BLOCK` defaults to the pinned registry's deployment block. With `REGISTRY`, set `FROM_BLOCK` too, or the export carries no transaction hashes.

In code:

```ts
import { toPremis } from "@6529-collections/provenance-core/premis";

const premis = toPremis(records, {
  registry: "eip155:11155111:0x10e1c00d13c9281d9aed0c8581c41fea95c2bc03",
  owners, // [{ owner, since }] from the registry's ownerCount and ownerAt
  fileIndex, // the index fetchFileIndex verified against the release's rootCid
  release: { id: 2, rootCid, sealedAt, sealedBy, transactionHash },
});
```

Each item of `records` holds a version's `subjectId`, `version` and parsed `payload`, and the chain facts the export uses when they are present: `contentHash`, `cid`, `size`, `publisher`, `publishedAt`, `transactionHash`, `deleted`, `deletedAt` and `deletionTransactionHash`. The result carries the document as `xml` and the counts of objects, events, agents and rights statements. It also carries `omitted` and `unresolvedPins`. `omitted` lists each subject whose newest version feeds no mapping, with the reason, and every version whose payload lacks the JSON types the exports read (`payloadShapeProblem`), which gets no object. `unresolvedPins` lists each pinned reference the records do not hold.

`fileIndex` is taken as given, so pass it only after checking its bytes against the release's `rootCid`: `verifyFileIndex` and `fetchFileIndex` do that ([file-index.md](../../profile/docs/file-index.md)). `owners` is the registry's owner history, as `ownerCount` and `ownerAt` return it, each owner with the block time it became owner. The authorizer of an event is the owner at the event's time. An event in the same second as an ownership change names none, since a block time cannot order the two, and so does every event when `owners` is not given. An `owner` given alone, read at one block, is listed as an agent and authorizes nothing.

## Field mapping

### Objects

Every version given becomes a `premis:object` of type `premis:file`: deleted versions, earlier versions, sealed stubs, and withdrawn, superseded or disputed records included. Each keeps its identifiers and fixity. A version whose payload lacks the JSON types the exports read is the one exception: the export reads nothing from it, and `omitted` names it. Only a public, active, undisputed version's statement feeds the rest of the mapping, such as its media and its rights:

| PREMIS element           | Written from                                                                                                                                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `objectIdentifier`       | The CID, of type `IPFS CID`, then `<registry>/<subject ID>/<version>`, of type `ProvenanceRegistry version`                                                                                                                                            |
| `compositionLevel`       | `0`                                                                                                                                                                                                                                                    |
| `fixity`                 | The registry's digest, as `Keccak-256` or `SHA-256` by the version's algorithm, with the registry as `messageDigestOriginator`. For a raw CID, also the SHA-256 the CID carries, with `IPFS CID` as originator. Without `contentHash`, only the latter |
| `size`                   | The payload's size in bytes                                                                                                                                                                                                                            |
| `formatName`             | `application/json`                                                                                                                                                                                                                                     |
| `originalName`           | The record's local ID                                                                                                                                                                                                                                  |
| `linkingEventIdentifier` | Its publication, and its deletion                                                                                                                                                                                                                      |

Every file the file index lists becomes an object too, in path order, and so does every file a current entity names in `body.media` that the index does not list. Identical content at two paths is one object, identified by its CID and both paths:

| PREMIS element                     | Written from                                                                                                    |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `objectIdentifier`                 | The CID, of type `IPFS CID`, then the index path, of type `file index path`                                     |
| `fixity`                           | SHA-256, from the file index or from the entity's `body.media`                                                  |
| `size`                             | The file's size in bytes                                                                                        |
| `formatName`                       | The media type an entity gives the file; otherwise one from the path's extension, or `application/octet-stream` |
| `originalName`                     | The index path                                                                                                  |
| `linkingEventIdentifier`           | The release's seal, when `release.sealedAt` is given                                                            |
| `linkingRightsStatementIdentifier` | The rights statements that cover the file ([Rights](#rights))                                                   |

### Events

| Event                   | `eventType` | Written when                                                                              | Agents                                                                          |
| ----------------------- | ----------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| A version's publication | `ingestion` | `publishedAt` is known. `eventDetail` names the registry and, when known, the transaction | The publisher as `implementer`, and the owner at that time as `authorizer`      |
| A version's deletion    | `deletion`  | The version is deleted and `deletedAt` is known                                           | The owner at that time as `authorizer`                                          |
| The release's seal      | `ingestion` | `release.sealedAt` is given. It links every indexed file                                  | `release.sealedBy` as `implementer`, and the owner at that time as `authorizer` |

Each event's `eventDateTime` is the block time, in UTC, and its `eventOutcome` is `success`: the registry records only transactions that succeeded.

### Agents

Each publisher, the sealer and each owner an event names is a `premis:agent`, identified by its CAIP-10 account ID, such as `eip155:11155111:0x87bd…`, and named `Publisher`, `Sealer`, `Registry owner`, or more than one of these.

### Rights

Each current `PRV_RIGHTS` record becomes one `premis:rightsStatement`, identified by `<registry>/<subject ID>/<version>`. The statement describes one use of one thing. When the record permits or limits that use, `rightsGranted` gives the scope as its `act` and records the kind and status in `rightsGrantedNote`.

- A `licence`, `permission` or `consent` with status `licensed` or `public_domain` permits the use. The export writes `valid` as `termOfGrant`.
- A `restriction` or `takedown` limits the use. The export writes that kind as `restriction` and `valid` as `termOfRestriction`.
- For every other kind with status `restricted`, the export writes `restricted` as `restriction` and `valid` as `termOfRestriction`. For example, a restricted display permission has `display` as its act and `restricted` as its restriction.

Other records, such as a `copyright_status` with status `in_copyright`, have no `rightsGranted`. PREMIS requires an act, so the export also omits `rightsGranted` when a record lacks the required `scope`. A note in the rights basis then gives the kind and status and says whether the record permits or restricts an unnamed use.

A note names the thing the record is about in the primary role, by label and `<registry>/<subject ID>/<version>`, even when every version of it is deleted. A reference pinned to a version names that version only, and only when the digest matches.

A statement links only the files it covers. A current `licence`, `permission`, `restriction` or `takedown` with scope `image_reproduction` covers the image files of the thing itself: its `body.media` with role `component`, `manifestation` or `derivative`. It links no record version, since a position on a thing grants nothing over the record that describes it. It links no file under any other scope, such as `display` or `all_listed_uses`, since those do not say which files they cover. The Museum's 8 licence records have scope `all_listed_uses`, so they link no object.

| Rights record                                                 | `rightsBasis` | Written as                                                                                                                                                 |
| ------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1.3 kind `moral_rights` or `cultural_protocol`, any status   | `other`       | The kind, `moral rights` or `cultural protocol`, as `otherRightsBasis`, and notes: `terms`, the protocol, the status and jurisdiction                      |
| A licence, or status `licensed`                               | `license`     | The licence URI as `licenseDocumentationIdentifier`, `terms` as `licenseTerms`, the licence name as `licenseNote`, and `valid` as `licenseApplicableDates` |
| Status `in_copyright` or `public_domain`, with a jurisdiction | `copyright`   | `copyrighted` or `publicdomain`, the jurisdiction in lower case, `terms` as `copyrightNote`                                                                |
| Any other status                                              | `other`       | The status as `otherRightsBasis`, `terms` as `otherRightsNote`                                                                                             |

The rows apply in order. An author's moral rights and a community's protocol rest on neither a licence nor copyright, so their basis is `other` whatever their status, licence or jurisdiction. Their `otherRightsNote` entries are the `terms`, then for a protocol its name, address and labels, such as `Protocol: Local Contexts TK Labels (https://localcontextshub.org/projects/…/); labels TK A.`, then the status and jurisdiction, such as `Status community_protocol; jurisdiction AU-NT.`, then the thing the record is about. A V1.3 jurisdiction can be an ISO 3166-2 subdivision or `EU`; a copyright statement writes it in lower case as well, as `br-sp` or `eu`. A V1.3 `valid_as_recorded` is not written. A sub-year grouping in `valid` gives its first and last month as the applicable dates ([Sub-year groupings](linked-art.md#sub-year-groupings)), and an unspecified digit the earliest and latest real dates it allows, as in LIDO ([Dates](lido.md#dates)).

## What it does not map

- Record content: titles, creators, decisions and texts stay in the payload, which each object identifies. The [LIDO export](lido.md) describes the works. A V1.3 event's price and a V1.3 date as recorded are content too.
- Signatures: an attestation of any V1.3 scheme is an object like any other version, and the export checks no signature.
- Release membership beyond the seal event, and the release manifest.
- Rights holders, which are entities of the profile and not accounts.
- Arweave IDs.
- Format registry entries, such as PRONOM IDs: `formatName` is a media type.

## Limits

- PREMIS does not register Keccak-256 as a `messageDigestAlgorithm`, and Keccak-256 is not SHA3-256: the two pad their input differently. The export names it `Keccak-256`, as the registry does, and adds the SHA-256 a raw CID carries, so a tool that knows only SHA-256 can still check a record's bytes.
- The event types `ingestion` and `deletion` and the agent roles `implementer` and `authorizer` are terms of the PREMIS preservation vocabularies at id.loc.gov. Identifier types such as `IPFS CID` and `CAIP-10` are this export's own.
- An agent's name says what the account did on the registry. Who controls the account is not part of the record.
- Characters XML 1.0 cannot carry, such as most control characters, are removed from text in the document. The payloads and files the objects describe are not changed.

## Validation

`pnpm test` checks PREMIS output against the PREMIS 3.0 XML Schema, [`premis-v3-0.xsd`](https://www.loc.gov/standards/premis/v3/premis-v3-0.xsd) from the Library of Congress, which imports no other file. [`scripts/standards-schemas.mjs`](../../scripts/standards-schemas.mjs) pins it by its address and SHA-256 and fetches it on the first run. The validator is libxml2's xmllint compiled to WebAssembly, from the dev dependency `xmllint-wasm`.

[`test/premis.test.ts`](../../test/premis.test.ts) checks well-formed XML, the expected output for 15 Museum records, and each mapping above. It then checks every distinct document its tests write against the schema: the expected output, and exports of the Museum records with invented changes. Their rights statements include an image-reproduction and a display licence, all eight rights kinds with status `restricted`, a copyright, a copyright status and dated rights. The exports also cover owner histories, a deletion and a sealed release, a pinned reference, a sealed stub, a withdrawn record, and files outside the index or at two paths. [`test/standards-schemas.test.ts`](../../test/standards-schemas.test.ts) checks that a file object without its characteristics fails. [`test/profileV13.test.ts`](../../test/profileV13.test.ts) checks its exports of the profile's V1.3 examples and invented V1.3 records against the schema, with moral rights, a cultural protocol, subdivision and `EU` jurisdictions, and attestations of every V1.3 scheme.

To check an export, pass `--premis` a file or a folder of `.xml` files. The script prints the first errors of each file that fails, with their line numbers, and exits 1 when one fails. On the tests' expected output:

```bash
node scripts/standards-schemas.mjs --premis test/fixtures/standards/premis.xml
```

```text
PREMIS 3.0 XML Schema: 1 of 1 documents pass
```

On 29 November 2026 the release 2 export above passed the PREMIS 3.0 XML Schema under the validator of OpenJDK 21.
