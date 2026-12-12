# @6529-collections/provenance-core

[6529 Provenance](https://github.com/6529-Collections/6529-provenance) keeps what gives a work of
art its meaning on Ethereum, beside the art: why a museum collected it, what its curators wrote,
where it sits in the artist's work, and every change to that record. A museum, a
collection or the artist publishes it. This package is its TypeScript toolkit. A wallet, a marketplace, a museum site or a script can use it to read that record
straight from the chain and check every file against the hash its owner published, with no 6529
server involved. The owner uses it to run its registry from a Safe and to publish releases. It
depends only on [viem](https://viem.sh) and has no user interface.

The 6529 Network Museum publishes its catalog on Ethereum mainnet, and keeps a test copy on
Sepolia. Its registries, releases and counts are in the
[deployments](https://github.com/6529-Collections/6529-provenance/blob/main/docs/deployments.md#ethereum-mainnet-museum-registry).
[6529.io/museum/network](https://6529.io/museum/network) shows the Sepolia copy, built with a copy
of part of this package, and its Verify button checks every record again in your browser. On 12
December 2026 the page's `version` meta tag named
[`6529seize-frontend` commit `2325e41`](https://github.com/6529-Collections/6529seize-frontend/blob/2325e41e1523e9a4bf4c0a027bb0439c43f18265/lib/museum/onchain/constants.ts),
whose reader names the Sepolia registry `0xD21b24aE64D82685B0752db11Fe6af473999A55C`, not the
mainnet one.

**Status:** version 0.8.0 is not on npm and has not been audited, with no audit planned. The
record profile in [profile/](profile/README.md) is draft V1.2, with draft V1.3 beside it
([V1.3](profile/docs/README.md#v13)), and the package's exports read records of both. The Museum's
registry on Ethereum mainnet, `0x03412407fB9B9c38fFBA1046712a6d8cd9D52707`, runs contract `v1.0.0`
and holds the catalog under V1.3. Its Sepolia registry, `0xD21b24aE64D82685B0752db11Fe6af473999A55C`,
runs the same code, deployed from tag `v1.0.0-beta.3`, and holds the catalog under V1.2. The earlier
Sepolia Museum registry, `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03`, runs `v1.0.0-beta.1` and
keeps the Sepolia catalog's releases 1 to 3 as history
([deployments](https://github.com/6529-Collections/6529-provenance/blob/main/docs/deployments.md)).

## Check the live release yourself

[`examples/verify-release.mjs`](examples/verify-release.mjs) checks every sealed release of a
registry from the chain and IPFS alone, at the finalized block. It reads the registry's build and
how many releases it has, and a build the package does not know ends the run `NOT OK`. For each
release it reads the header and reconciles the manifest with the release. It fetches every version's
bytes by the version's own CID and checks them against its digest, canonical form and CID, and
counts the versions whose hash algorithm is the one their canonicalization page names. A deletion
clears a version's CID and Arweave ID, so a deleted version is counted as deleted and not fetched,
and the release can still end `OK`. With `--files` it also fetches each release's file index, checks it
against the header's `rootCid` and the index format, and then checks every file it lists by size,
SHA-256 and CID. `RELEASE=n` checks release `n` only. The last line names the releases checked, out
of all the registry's releases.

```bash
git clone https://github.com/6529-Collections/6529-provenance-app.git
cd 6529-provenance-app
pnpm install --frozen-lockfile
pnpm build
node examples/verify-release.mjs --files
```

With no settings it checks the Museum's registry on Ethereum mainnet, the first in
`registryPins`, through PublicNode's public endpoint. On 12 December 2026, at the finalized mainnet
block 26,613,824, it printed:

```text
registry 0x03412407fB9B9c38fFBA1046712a6d8cd9D52707 on chain 1 through ethereum-rpc.publicnode.com at block 26613824: build v1.0.0
releases: 1; checking every release that is sealed
release 1: 3676 records, sealed true, manifest bafybeia24vcgvvgzfofl7qobout52tq36vd5hbhnvfrfs37raniajbizhy
manifest: committed true, header CID match, reconciled true, 3676 member rows, 3676 matching locators, 0 problems
versions: 3676 of 3676 match their digest, canonical form and CID
pairs: 3676 of 3676 use the hash algorithm their canonicalization page names; manifest named
index: verified (dag-pb CIDv1, raw leaves, 1 MiB chunks, 1650737 bytes, RFC 8785)
files: 6805 of 6805 match their size, SHA-256 and CID (420076622 bytes)
OK: 1 of the registry's 1 releases checked
```

The build `v1.0.0` has the same code as tag `v1.0.0-beta.3`, which versions up to 0.7.4 named it.

A file that several releases list is fetched once. Without `RELEASE`, a release that is still open
is listed and not checked, and the last line names it.

`CHAIN_ID=11155111` checks the Museum's Sepolia registry instead, the first pin on Sepolia, through
PublicNode's public Sepolia endpoint. On 12 December 2026, at the finalized Sepolia block
12,321,985, `CHAIN_ID=11155111 RELEASE=15 node examples/verify-release.mjs` named build `v1.0.0`
and ended with `OK: release 15 checked, of the registry's 16`.

The check trusts the RPC endpoint for the chain's state, and its first line names the chain and
the endpoint's host. Set `RPC_URL` to use your own node and take the public endpoint out of what
you trust. `SEPOLIA_RPC_URL` is read only when the chain is Sepolia: set alone, as with 0.7.x, it
is not used, and the run says so on stderr and reads mainnet. `REGISTRY` and `BLOCK` pick another
registry or block, and a registry the package pins or lists brings its own chain ID. `CHAIN_ID`
and `RPC_URL`, with `REGISTRY`, check a registry on any other EVM chain
([examples/network.mjs](examples/network.mjs) gives the rules). `IPFS_GATEWAYS`, a comma-separated
list of gateway URLs such as `http://127.0.0.1:8080` for your own IPFS node, replaces the default
gateways, so the check can read files the default gateways do not serve
([publishing.md](docs/publishing.md#pinning-and-serving-files)). The export examples take the same
settings, and export a registry's current catalog, each subject's newest version that is not
deleted, unless `RELEASE` names one release.

## What it does

The package talks to the chain through the RPC endpoint you give it, on any EVM chain, and fetches
content from any IPFS gateway, Arweave gateway or URL. Reads use the finalized block unless you ask
for the latest. Its default IPFS gateways are 6529's `media.6529.io` and `ipfs.6529.io`, then
`ipfs.io` and `dweb.link`. Fetching alone does not check the digest: `fetchContent` refuses bytes
from any location that the version's CID does not address, when the package can check that CID.
Pass it `acceptVerified`, as in [Read and verify](#read-and-verify), and it returns only bytes that
hash to the digest the registry holds, in canonical form, trying the next location otherwise. A
gateway then decides only where bytes come from.

- Reads a registry on any EVM chain from contract state, with no event logs: subjects, versions,
  releases, registrations, deletions, owners and publisher keys, all typed. Every read is at one
  block, the finalized one by default ([verifying.md](docs/verifying.md#the-block-a-read-uses)).
  `checkRegistry` identifies a registry's code by ERC-165 and its code hash. `readCurrentVersion`
  finds a subject's current version with `findCurrent`, reading at most a set number of versions
  per call.
- Checks fetched bytes against a version's content hash. It hashes the bytes as fetched with
  Keccak-256 or SHA-256 and compares the result with the digest. It checks that the bytes are in
  canonical form (RFC 8785 for JSON, UTF-8 with LF line endings for text), and it checks the CID.
  The three answers stay separate. `verified` is true only when the digest matches, the bytes are
  canonical, and the version's CID addresses them or the version has no CID. A CID the package
  cannot check gives verdict `cid-unchecked` and `verified` false; `contentVerified` covers the
  digest and form alone ([verifying.md](docs/verifying.md#the-check)). `pairing` says whether the
  hash algorithm is the one the canonicalization's page names.
- Reconciles a sealed release with its manifest, the list of the records the release holds, in
  the format [docs/release-manifest.md](docs/release-manifest.md) defines.
- Checks the file index a release names in `rootCid` against that CID and the index format before
  it reads any entry ([verifying.md](docs/verifying.md#file-indexes)).
- Builds the SafeTxs the owner Safe signs for registrations, publisher keys, deletions, freeze,
  successor and ownership, to the rules 6529 Desktop's wallet forwarding enforces. It decodes them
  into named calls, produces the typed data for `eth_signTypedData_v4`, and posts signed SafeTxs to
  the Safe Transaction Service.
- Splits a release into transactions for a publisher key and hands them to a sender you inject.
  Each transaction fits the sending wallet's calldata limit and a gas limit simulated on the chain.
- Optionally, from `@6529-collections/provenance-core/iiif`, builds IIIF Presentation 3.0 Manifests
  and Collections from profile records: each image a record names is painted on a Canvas, with the
  record's label, creators and rights statements beside it. Every test run checks the output
  against the IIIF presentation validator's Presentation 3 schema
  ([docs/standards/iiif.md](docs/standards/iiif.md#validation)).
- Exports an institution's records as [Linked Art](https://linked.art/) JSON-LD, the museum data
  format built on CIDOC CRM, from its own entry point, `@6529-collections/provenance-core/linked-art`.
  Every test run checks each document against its Linked Art API 1.0 class schema and expands it
  with the official context ([docs/standards/linked-art.md](docs/standards/linked-art.md#validation)).
- Exports records to museum and archive standards, from optional entry points that the main one
  leaves out. `@6529-collections/provenance-core/lido` writes LIDO 1.1 for aggregators
  ([lido.md](docs/standards/lido.md)). `@6529-collections/provenance-core/premis` writes PREMIS 3
  preservation metadata with each record's and each file's fixity ([premis.md](docs/standards/premis.md)).
  Every test run checks that output against the LIDO 1.1 and PREMIS 3.0 XML Schemas
  ([lido.md](docs/standards/lido.md#validation), [premis.md](docs/standards/premis.md#validation)).
- Ships plain JSON test vectors in [vectors/](vectors/): inputs and expected outputs that a second
  implementation, such as the 6529-client Rust core, checks itself against.

The provenance routes in `6529seize-frontend`, 6529 Desktop and scripts need the same checks.
6529.io's `/museum/network` vendors this package in `lib/provenance-core`. The [vectors](vectors/)
give any other implementation the cases to check against this one. On each case, a record that one
shows as matching matches in the other, and a SafeTx decodes to the same calls on every signing
screen.

The repository also holds the draft [6529 provenance profile](profile/README.md): the record types,
JSON Schemas, subject-ID rule and canonicalizations an institution registers on a registry, with
examples and a Python conformance checker. The package does not read the profile. Publishers and
viewers use both.

## Museum standards

6529 Provenance supports several widely used
[museum cataloging conventions](profile/docs/museum-standards.md), all of them optional. For
artists, it supports [Getty ULAN](https://www.getty.edu/research/tools/vocabularies/ulan/) and
[Wikidata](https://www.wikidata.org/) IDs, which help readers find the same person across museum
and library collections. For works, it supports both accession numbers and on-chain token
identifiers, so a single record can link to your catalog and the blockchain.

Dates can use the Library of Congress’s [EDTF](https://www.loc.gov/standards/datetime/) format to
capture descriptions such as “about 1960” or “spring 2021.” Work types, materials and roles can use
terms from the [Getty Art & Architecture Thesaurus](https://www.getty.edu/research/tools/vocabularies/aat/).
These shared conventions make it easier to connect records with Getty and Wikidata and to export
them using [CIDOC CRM](https://cidoc-crm.org/) or [Linked Art](https://linked.art/).

## Limits

- The registry's owner, normally the institution's Safe, controls what is written, and the
  publisher keys it authorizes can publish. Whoever holds the owner's keys holds the record.
- A deletion removes a version's CID, Arweave ID and label from the registry's state. The version's
  hashes and lineage stay, marked deleted, and the transaction that published it stays in
  Ethereum's history.
- Content on IPFS can be fetched while someone pins it. Content on Arweave stays for as long as the
  Arweave network keeps it, with no pinning by the institution.
- A reader trusts the RPC endpoint that answers. An endpoint that lies can return a wrong digest.
- The earlier Sepolia test registries run test builds without `findCurrent`. On them
  `readCurrentVersion` makes one `current` call, whose gas grows with the deleted versions above
  the live one, with no bound. A subject with enough deleted versions there fails with the RPC
  endpoint's gas cap, whatever `window` and `maxCalls` say. Every build from `v1.0.0-beta.1` on has
  `findCurrent`.
- A match shows that the bytes are the ones the version's publisher published. It does not show
  that what they say is true. The publisher is the account that sent the transaction: the owner,
  or a publisher key the owner authorized, which a version then names in place of the owner Safe
  ([verifying.md](docs/verifying.md#who-published-a-version)).

[SECURITY.md](SECURITY.md#known-limits) lists every known limit of the package.

## Install

The package is not on npm. To use it from a local clone, run `pnpm install` and `pnpm build` in this
repository, then link it:

```json
{ "dependencies": { "@6529-collections/provenance-core": "link:../6529-provenance-app" } }
```

The build writes ESM with type declarations to `dist/`; there is no CommonJS build. `viem` 2.52 or
later is a peer dependency. `package.json` sets `"private": true`, so `npm publish` refuses it.

## Read and verify

This example reads the Museum's Sepolia registry. For its mainnet registry, pass chain ID 1, the
endpoint `https://ethereum-rpc.publicnode.com` and `0x03412407fB9B9c38fFBA1046712a6d8cd9D52707`.

```ts
import { checkRegistry, makeClient, readOverview, verifyBytes } from "@6529-collections/provenance-core";

const client = makeClient(11155111, "https://ethereum-sepolia-rpc.publicnode.com");
const registry = "0xD21b24aE64D82685B0752db11Fe6af473999A55C";
const check = await checkRegistry(client, registry, { chainId: 11155111 }); // check.build?.name === "v1.0.0"
const overview = await readOverview(client, registry, { chainId: 11155111 });
```

To fetch a record's content and keep only bytes that verify, read its current version and the
canonicalization its registry registered, then pass `acceptVerified` to `fetchContent`:

```ts
import {
  acceptVerified,
  canonicalizationAliasesFor,
  canonicalizationKindFor,
  fetchContent,
  provenanceRegistryAbi,
  readCurrentVersion,
} from "@6529-collections/provenance-core";

// A Museum record: keccak256 of "6529networkmuseum.subject.prv_entity.v1:6529NM-W-0029".
const subjectId = "0x31319b05e3ca5dfcb48fcf40eb1ccfd8bdb74de165cb83869021e9e93ad71290";
const read = await readCurrentVersion(client, registry, subjectId);
if (read.status !== "found") throw new Error(`No current version: ${read.status}`);
const { contentHash, cid, arweaveId } = read.version;
const registration = await client.readContract({
  address: registry,
  abi: provenanceRegistryAbi,
  functionName: "canonicalization",
  args: [contentHash.canonicalizationId],
  blockNumber: read.block,
});
// What the literal means on this registry: the profile's meaning, or the registry's alias map.
const kind = canonicalizationKindFor(registration, canonicalizationAliasesFor(11155111, registry));
const accept = acceptVerified(
  { algorithm: contentHash.algorithm, digest: contentHash.digest, cid },
  { kind },
);
const { bytes, url } = await fetchContent({ cid, arweaveId }, { accept });
```

`fetchContent` throws when no location returns bytes that verify, with every attempt and its
verdict. It takes content up to 32 MiB by default; pass `maxBytes` for up to 174 MiB. The live
tests run this example against the earlier Museum registry, of `v1.0.0-beta.1`.

`verifyBytes(bytes, { algorithm, digest, canonicalizationLiteral, cid })` hashes the bytes as
fetched, compares the result with the registry's digest, checks that the bytes are in canonical
form, and checks the CID. Its `verdict` is `match` only when both hold and the CID addresses the
bytes or is absent. Pretty-printed JSON, CRLF text and a byte order mark give `not-canonical`, even
when their canonical form hashes to the digest. A JSON record inside
a wrapper is checked only when you ask for a member, and then gives `member-match`, which covers
that member only. [docs/verifying.md](docs/verifying.md) has the rules.

## Govern and publish

Governance calls go from the owner Safe as SafeTxs. `buildGovernanceSafeTxs` builds them,
`decodeGovernanceSafeTx` decodes them for the signing screen, and `signCheckedSafeTx` and
`proposeToTxService` sign and post them, each refusing a signature that does not recover to the
signer. `safeExecutionGas` gives the gas limit for executing a signed SafeTx, and refuses while a
contract it calls has no code yet. `profileSubjectId` derives a record's subject ID. Publishing calls go from a publisher key. `planPublish`
splits a release into transactions, and `sendPlan` sends them through a sender you inject.
[docs/publishing.md](docs/publishing.md) has the rules and the sender limits.

## What is tested

- `pnpm test:live` checks the first pin on Ethereum mainnet: the Museum's registry runs build
  `v1.0.0`, and its owner is the 1-of-1 Safe v1.5.0 `MAINNET_MUSEUM_REGISTRY_SAFE`.
- `pnpm test:live` also reads the earlier Sepolia Museum registry
  `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03`, of `v1.0.0-beta.1`, and reconciles its release 1
  against the manifest pinned on `media.6529.io`: 589 rows, each in the release with its digest.
  The 2-of-3 test Safe `0x87BD1Be4FbDEf9251C318b4870542217AA2AdB68` owns it.
- The live tests also read three earlier test registries the same Safe owns:
  `0x0e289576c7565D29018134517309668946Ffc912`, the catalog registry
  `0xee91c45A1893fbb45ce8EeA170eF05d8d85bb850` and the profile registry
  `0xFF4d580292E85A9532E7653fadFD53F97cdA6B5e`. The catalog registry holds the catalog in the
  Museum's own record types, and the profile registry holds it as profile V1.0 records. On 22
  November 2026, 12 records from each of the catalog registry's first two releases were checked
  against the files at the Museum's commit on GitHub; all 24 matched, digest and CID. For a JSON
  record, what matched is the `payload` member, since the Museum's files wrap each payload in an
  envelope.
- The fork tests run on an Anvil fork of Sepolia. The Safe grants a publisher key and batches
  registrations. The key publishes a 40-record release in calls of at most 10 KiB, then resumes a
  partly filled release and seals it. The Safe deletes a version. Another fork test deploys a
  registry of `v1.0.0-beta.3` on a fresh Anvil chain with chain ID 424242 and no Multicall3. It
  publishes a record with a 200-byte label and reads it at the finalized and at the latest block.
  A third batches registrations for a registry not yet deployed: the batch reverts at the estimate
  made before the deployment plus 30%, and executes at the limit `safeExecutionGas` gives.

No test of this package has proposed a SafeTx to a live Safe Transaction Service or sent a
transaction on Sepolia or mainnet. The Museum's own release tool sent the mainnet registry's
deployment and release 1.
[docs/development.md](docs/development.md) lists every test and check.

## Repository layout

| Path                                          | What it holds                                                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `src/`                                        | The package. `src/index.ts` exports everything but the optional exports                                             |
| `src/linkedArt/`                              | The Linked Art export, entry point `/linked-art`                                                                    |
| `src/iiif.ts`, `src/lido.ts`, `src/premis.ts` | The IIIF, LIDO and PREMIS exports, entry points `/iiif`, `/lido` and `/premis`                                      |
| `src/abi/`                                    | The registry ABI and code snapshot from tag `v1.0.0`, with `pin.json`                                               |
| `vectors/`                                    | Shared test vectors, plain JSON                                                                                     |
| `test/`                                       | Unit tests. `test/live/` runs against Sepolia, `test/fork/` on an Anvil fork                                        |
| `examples/`                                   | The release check, the Linked Art, IIIF, LIDO and PREMIS exports, and a locations file for an earlier test registry |
| `docs/standards/`                             | One page per optional export                                                                                        |
| `scripts/`                                    | The ABI check and sync                                                                                              |
| `profile/`                                    | The draft provenance profile: specification, schemas, examples, checker                                             |
| [`REVIEWING.md`](REVIEWING.md)                | A reading order through the package and the profile for a reviewer                                                  |

## License

Apache License 2.0. See [LICENSE](LICENSE). Contributions are signed off under the Developer
Certificate of Origin, as [CONTRIBUTING.md](CONTRIBUTING.md) describes. Participation follows the
[code of conduct](CODE_OF_CONDUCT.md).
