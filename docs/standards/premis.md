# PREMIS export

`toPremis` writes PREMIS 3, the preservation metadata standard that digital archives use, for the
versions of a registry's records and the files a release lists. Each record version and each file
becomes a PREMIS object with its fixity, and each publication an event with its transaction. A
preservation system can then check every byte of a release against the hashes the registry holds.
Each rights record becomes a rights statement. It is an optional entry point,
`@6529-collections/provenance-core/premis`, outside the package's main entry point. It reads no chain
and fetches nothing: the caller passes records whose payloads already match their versions' digests,
and the release's file index.

## Run it

[`examples/export-premis.mjs`](../../examples/export-premis.mjs) reads a release, checks every
version against the registry, fetches the file index the release names in `rootCid`, and writes the
PREMIS file:

```bash
pnpm install --frozen-lockfile
pnpm build
node examples/export-premis.mjs museum-premis.xml
```

On 28 November 2026, at Sepolia block 12,232,891, it read release 1 of the Museum registry
`0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03`. All 589 versions matched their digest, canonical form
and CID, and the file index listed 702 files. It wrote 3,806,850 bytes:

| PREMIS element | Count | What they are                                                           |
| -------------- | ----: | ----------------------------------------------------------------------- |
| `object`       | 1,291 | 589 record versions and 702 indexed files                               |
| `event`        |   590 | 589 publications, each with its transaction, and the release's seal     |
| `agent`        |     1 | The 2-of-3 test Safe that owns the registry and published every version |
| `rights`       |     8 | The release's 8 licence records                                         |

[`examples/read-release.mjs`](../../examples/read-release.mjs) lists the network settings.
Transaction hashes come from the publish and seal events, read from `FROM_BLOCK`, which defaults to
the pinned registry's deployment block.

In code:

```ts
import { toPremis } from "@6529-collections/provenance-core/premis";

const premis = toPremis(records, {
  registry: "eip155:11155111:0x10e1c00d13c9281d9aed0c8581c41fea95c2bc03",
  owner: "0x87BD1Be4FbDEf9251C318b4870542217AA2AdB68",
  fileIndex, // the parsed file index the release names in rootCid
  release: { id: 1, rootCid, sealedAt, transactionHash },
});
```

Each item of `records` holds a version's `subjectId`, `version` and parsed `payload`, and the chain
facts the export uses when they are present: `contentHash`, `cid`, `size`, `publisher`,
`publishedAt`, `transactionHash`, `deleted`, `deletedAt` and `deletionTransactionHash`. The result
carries the document as `xml` and the counts of objects, events, agents and rights statements.

## Field mapping

### Objects

Every version given, deleted versions and earlier versions included, becomes a `premis:object` of
type `premis:file`:

| PREMIS element                     | Written from                                                                                                                                                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `objectIdentifier`                 | The CID, of type `IPFS CID`, then `<registry>/<subject ID>/<version>`, of type `ProvenanceRegistry version`                                                                                                                                            |
| `compositionLevel`                 | `0`                                                                                                                                                                                                                                                    |
| `fixity`                           | The registry's digest, as `Keccak-256` or `SHA-256` by the version's algorithm, with the registry as `messageDigestOriginator`. For a raw CID, also the SHA-256 the CID carries, with `IPFS CID` as originator. Without `contentHash`, only the latter |
| `size`                             | The payload's size in bytes                                                                                                                                                                                                                            |
| `formatName`                       | `application/json`                                                                                                                                                                                                                                     |
| `originalName`                     | The record's local ID                                                                                                                                                                                                                                  |
| `linkingEventIdentifier`           | Its publication, and its deletion                                                                                                                                                                                                                      |
| `linkingRightsStatementIdentifier` | The rights records about its subject                                                                                                                                                                                                                   |

Every file the file index lists becomes an object too, in path order, and so does every file a
current entity names in `body.media` that the index does not list. Identical content at two paths is
one object, identified by its CID and both paths:

| PREMIS element                     | Written from                                                                                                    |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `objectIdentifier`                 | The CID, of type `IPFS CID`, then the index path, of type `file index path`                                     |
| `fixity`                           | SHA-256, from the file index or from the entity's `body.media`                                                  |
| `size`                             | The file's size in bytes                                                                                        |
| `formatName`                       | The media type an entity gives the file; otherwise one from the path's extension, or `application/octet-stream` |
| `originalName`                     | The index path                                                                                                  |
| `linkingEventIdentifier`           | The release's seal, when `release.sealedAt` is given                                                            |
| `linkingRightsStatementIdentifier` | The rights records about an entity that names the file                                                          |

### Events

| Event                   | `eventType` | Written when                                                                              | Agents                                                        |
| ----------------------- | ----------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| A version's publication | `ingestion` | `publishedAt` is known. `eventDetail` names the registry and, when known, the transaction | The publisher as `implementer`, and the owner as `authorizer` |
| A version's deletion    | `deletion`  | The version is deleted and `deletedAt` is known                                           | The owner as `authorizer`                                     |
| The release's seal      | `ingestion` | `release.sealedAt` is given. It links every indexed file                                  | The owner as `authorizer`                                     |

Each event's `eventDateTime` is the block time, in UTC, and its `eventOutcome` is `success`: the
registry records only transactions that succeeded.

### Agents

Each publisher and the owner is a `premis:agent`, identified by its CAIP-10 account ID, such as
`eip155:11155111:0x87bd…`, and named `Publisher`, `Registry owner` or both.

### Rights

Each current `PRV_RIGHTS` record becomes one `premis:rightsStatement`, identified by
`<registry>/<subject ID>`. It links the objects of the records it is about and of their files,
including the versions of a subject that are all deleted:

| Rights record                                                 | `rightsBasis` | Written as                                                                                                                                                 |
| ------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A licence, or status `licensed`                               | `license`     | The licence URI as `licenseDocumentationIdentifier`, `terms` as `licenseTerms`, the licence name as `licenseNote`, and `valid` as `licenseApplicableDates` |
| Status `in_copyright` or `public_domain`, with a jurisdiction | `copyright`   | `copyrighted` or `publicdomain`, the jurisdiction in lower case, `terms` as `copyrightNote`                                                                |
| Any other status                                              | `other`       | The status as `otherRightsBasis`, `terms` as `otherRightsNote`                                                                                             |

## What it does not map

- Record content: titles, creators, decisions and texts stay in the payload, which each object
  identifies. The [LIDO export](lido.md) describes the works.
- Release membership beyond the seal event, and the release manifest.
- Rights holders, which are entities of the profile and not accounts, and a rights record's
  `scope`.
- Arweave IDs.
- Format registry entries, such as PRONOM IDs: `formatName` is a media type.

## Limits

- PREMIS does not register Keccak-256 as a `messageDigestAlgorithm`, and Keccak-256 is not
  SHA3-256: the two pad their input differently. The export names it `Keccak-256`, as the registry
  does, and adds the SHA-256 a raw CID carries, so a tool that knows only SHA-256 can still check a
  record's bytes.
- The element names, order and cardinality follow the PREMIS 3.0 XML Schema,
  [premis-v3-0.xsd](https://www.loc.gov/standards/premis/v3/premis-v3-0.xsd). The tests check
  well-formed XML, the expected output for 15 Museum records, and each mapping above. They do not
  validate against the schema.
- The event types `ingestion` and `deletion` and the agent roles `implementer` and `authorizer` are
  terms of the PREMIS preservation vocabularies at id.loc.gov. Identifier types such as
  `IPFS CID` and `CAIP-10` are this export's own.
- An agent's name says what the account did on the registry. Who controls the account is not part
  of the record.
- Characters XML 1.0 cannot carry, such as most control characters, are removed from text in the
  document. The payloads and files the objects describe are not changed.
