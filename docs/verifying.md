# Verifying content

`verifyBytes` checks that bytes you hold, or bytes a host serves, are the bytes an institution
published to its registry. It needs the bytes and the registry's content hash for the version, read
from the chain. A match shows that the registry's publisher published those bytes. It does not show
that what they say is true.

## The check

A version's content hash has three parts: an algorithm, a 32-byte digest and a canonicalization ID.
`verifyBytes` follows the rule of the contract's
[integrator guide](https://github.com/6529-Collections/6529-provenance/blob/main/docs/integrators.md#verify-a-record)
and of the profile's [canonicalization pages](../profile/docs/canonicalization/RFC8785_JCS.md):

1. Take the bytes. `fetchContent` fetches them by the version's own CID through IPFS gateways
   first, then by its Arweave ID, then from a fallback URL. The default gateways start with 6529's
   (`media.6529.io`, then `ipfs.6529.io`), which pin the content of 6529's registries as single raw
   blocks, so the CID in the registry resolves there. Every gateway is untrusted. A body from any
   location that the version's CID does not address counts as a failed attempt, and
   `fetchContent` tries the next location. A single-block CID refuses bytes its multihash does not
   name. A dag-pb CID over SHA-256 refuses bytes that do not rebuild it with `unixfsFileCidV1`'s
   import settings, 1 MiB raw-leaf chunks, so content added with other settings is not fetched.
   The result's `cidChecked` is true when the CID checked the bytes returned, and false with no
   CID or one the package cannot check. Outside a browser, a fetch follows at most 5 redirects
   (`MAX_REDIRECTS`), and `redirectAllowed` takes only a redirect to the same scheme, port and
   host, or to a subdomain of the host, as arweave.net makes. A browser follows redirects by its
   own rules and limit, and only the final URL is checked against that rule
   ([SECURITY.md](../SECURITY.md)). Only the comparison in step 3 decides: `fetchContent` makes it
   when you pass `accept: acceptVerified(expected, options)`, which takes only bytes whose verdict
   is `match` ([README](../README.md#read-and-verify) has the example). It refuses a body whose
   digest does not match on its hash alone, before anything decodes or parses it, so a host that
   serves other bytes costs their size and one hash. `verifyBytes` called on such bytes still
   canonicalizes them to name their form, which for JSON costs many times their size in memory. `fetchContent` takes up to
   32 MiB (`MAX_CONTENT_BYTES`) by default; `maxBytes` raises that to at most 174 MiB
   (`MAX_FETCH_BYTES`), the largest file `recordFromFile` builds.
2. Hash the bytes as fetched with the version's algorithm: 1 is Keccak-256, 2 is SHA-256.
3. Compare the result with the digest. `digestMatch` is true when they are equal.
4. Check that the bytes are in canonical form, by what the canonicalization means on the
   version's registry ([below](#canonicalization-literals-belong-to-a-registry)). The result's
   `form` is `canonical`, `not-canonical`, `unknown` or `invalid`:

   | Kind      | Literal                                   | Canonical form                                                                 |
   | --------- | ----------------------------------------- | ------------------------------------------------------------------------------ |
   | `jcs`     | `RFC8785_JCS`                             | UTF-8 JSON that, parsed and written again under RFC 8785, gives the same bytes |
   | `lf`      | `RAW_BYTES_LF`                            | Valid UTF-8, no CR byte, and no byte order mark at the start                   |
   | `raw`     | `RAW_BYTES`                               | Any bytes                                                                      |
   | `unknown` | Any other, unless the registry's map says | Not checked; the result's `canonical.note` says the package does not know it   |

5. Check the CID when the version has one. The result's `cid.status` is `match`, `mismatch`,
   `not-checkable`, `absent` or `invalid`. A CIDv1 of a single-block codec (raw `0x55`, dag-cbor
   `0x71`, dag-json `0x0129` or json `0x0200`) addresses one block, which is the content bytes
   themselves. With a SHA-256 or Keccak-256 multihash, the package hashes the fetched bytes and
   compares; with the identity multihash, it compares the bytes the CID holds. Bytes the multihash
   names must also decode under the codec (`blockDecodeProblem`). For json that is UTF-8 I-JSON,
   for dag-json the same with no member named `/`, which DAG-JSON reserves for links and bytes,
   and for dag-cbor one item in DAG-CBOR's strict form. Bytes that do not decode give
   `not-checkable`, so JSON bytes under a dag-cbor CID are not a `match`. A dag-pb
   CID addresses a graph of blocks. The package rebuilds that graph with the import settings of
   `unixfsFileCidV1` (CIDv1, raw leaves, a 1 MiB chunker, the balanced layout), the settings
   6529's IPFS service uses. When the CIDs agree the status is `match`. When they differ the
   status is `not-checkable`: another chunker gives the same bytes another CID, so only an IPFS
   node can tell. Every other CID, such as one with a BLAKE3 multihash or a codec the package does
   not know, is `not-checkable` too.

The three answers stay separate fields: `digestMatch` (step 3), `form` (step 4) and `cid` (step 5).
`verdict` combines them, and `verified` is true exactly when `verdict` is `match`: the digest
matches, the bytes are canonical, and the CID addresses them or the version has none. **A screen
shows content as verified only when `verified` is true**, and gives every other verdict its own
words.

| `verdict`         | Meaning                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `match`           | The fetched bytes hash to the digest and are in canonical form, and the CID addresses them or is absent                   |
| `cid-unchecked`   | The fetched bytes hash to the digest and are canonical, but the CID is `not-checkable`                                    |
| `cid-mismatch`    | The fetched bytes hash to the digest and are canonical, but the version's CID does not address them or is not a valid CID |
| `unknown-form`    | The fetched bytes hash to the digest, but the package does not know the canonicalization, so their form is unchecked      |
| `not-canonical`   | The fetched bytes, or their canonical form, hash to the digest, but the bytes are not canonical                           |
| `mismatch`        | Neither the fetched bytes nor their canonical form hash to the digest                                                     |
| `invalid`         | The bytes cannot be read under the canonicalization and do not hash to the digest: not UTF-8, or JSON that is not I-JSON  |
| `canonical-match` | Only with `acceptCanonicalForm`                                                                                           |
| `member-match`    | Only with `pointer` or `tryMembers`                                                                                       |

`pairing` says whether the canonicalization's page names the version's algorithm: `named`,
`not-named` or `unknown` for a canonicalization the package does not know. `RFC8785_JCS` names
Keccak-256 (1), and `RAW_BYTES_LF` and `RAW_BYTES` name SHA-256 (2)
(`CANONICALIZATION_ALGORITHMS`). The registry takes any pair, and `pairing` does not change the
verdict. A screen shows `not-named` beside it as a record that does not follow its
canonicalization's page.

`contentVerified` is true when the fetched bytes hash to the digest and are in canonical form,
whatever the CID: verdicts `match`, `cid-unchecked` and `cid-mismatch`. It says the bytes are the
published bytes. It does not say that the version's IPFS location holds them. A screen that shows
`cid-unchecked` says both halves, for example "Content matches the registry; its IPFS CID was not
checked", and shows the CID's status. `cid-mismatch` means the version names a location that
holds other bytes, which a screen shows as a fault of the version.

Pretty-printed JSON, CRLF or lone CR line endings, a byte order mark, and text that is not valid
UTF-8 give `not-canonical` when the bytes hash to the digest.
`canonicalDigestMatch` then says which case it is. True means a host reformatted the published
bytes. False, with `digestMatch` true, means the institution published bytes that were not in
canonical form.

### Canonicalization literals belong to a registry

A canonicalization literal is a name a registry's owner registers, with a spec CID (contract rule
REG-2). Two registries can give one name two meanings, so the package reads a name only by a
meaning it can tie to the registry:

- The profile's three literals, `RFC8785_JCS`, `RAW_BYTES_LF` and `RAW_BYTES`, mean what the
  profile's canonicalization pages say. The pages are frozen, so each page's CID keeps naming the
  same bytes ([errata](../profile/docs/canonicalization-errata.md)). `PROFILE_CANONICALIZATIONS`
  lists each one's kind, the CID of its page and the hash algorithm the page names.
  `canonicalizationKindFor(registration, aliases)` takes the registry's registration, as
  `canonicalization(id)` returns it, and reads a profile literal by its profile meaning only when
  it was registered with that page's CID.
- Any other registration counts only through an alias map for that registry. An entry names the
  literal, its kind and the spec CID it was registered with. `canonicalizationAliasesFor(chainId,
registry)` returns the package's map for a registry, from `canonicalizationAliases`: three
  entries, for two Sepolia registries whose owners registered `RFC8785_JCS` and `LF_NORMALIZED`
  with no spec CID. Each entry gives its evidence.
- Everything else is `unknown`, and the verdict is at best `unknown-form`. Names such as `RAW`,
  `IDENTITY` or `LF_NORMALIZED` mean nothing by themselves.

`verifyBytes` takes the result as `{ kind }`. Given only `canonicalizationLiteral`, it reads the
profile's literals by name, without their spec CIDs, and any other literal through `{ aliases }`.

### Accepting the canonical form

`verifyBytes(bytes, expected, { acceptCanonicalForm: true })` gives `canonical-match` where the
default gives `not-canonical` because the canonical form hashes to the digest. The bytes you hold
are then not the published bytes. They hold the same JSON value, or the same text with other line
endings or a byte order mark. `digestMatch` stays false, and `canonicalCid` holds the CID check of
the canonical bytes.

## JSON parsing

RFC 8785 requires I-JSON. The parser rejects what `JSON.parse` lets through: duplicate member names,
lone surrogates and invalid UTF-8. Numbers are IEEE 754 doubles, as RFC 8785 specifies. A number a
double cannot hold is rounded, so its canonical form differs from the input, and the package reports
such a document as `not-canonical`. The unit tests run the RFC's own examples
([test/jcs.test.ts](../test/jcs.test.ts)).

Profile payloads are stricter. The profile allows only integers from -(2^53 - 1) to 2^53 - 1,
written without a fraction or exponent; a larger value, such as a token ID, is a string.
`parseProfileJson` checks that rule on each number's original text, before the number becomes a
double, which rounds an integer past 2^53. It throws naming the first number that breaks the rule.
[profile/vectors/integers.json](../profile/vectors/integers.json) holds the endpoints, the values
past them, and fraction and exponent forms; the package's tests and the profile's checker both run
it.

## Records inside a wrapper

Some institutions serve a record inside a wrapper. The 6529 Network Museum's files hold an
`envelope` and the hashed value under `payload`. Such a file is not the published bytes, so by
default it gives `mismatch`. For `RFC8785_JCS`, two options check one member of the file:

- `{ pointer: "/payload" }` checks the JSON value at that RFC 6901 pointer. A string third argument
  is the same as `{ pointer }`.
- `{ tryMembers: true }` tries each top-level member whose value is a JSON object, in document
  order, when the whole file does not match. A member that holds a string, number, array, boolean
  or null is not tried.

Both read the file after a leading UTF-8 byte order mark, which is outside every member.

A member whose canonical form hashes to the digest gives `member-match`. `digestMatch` stays false,
because the file's bytes do not hash to the digest. The result's `scope` says what was checked:

| `scope`  | `canonical.pointer` | What was checked                                                  |
| -------- | ------------------- | ----------------------------------------------------------------- |
| `whole`  | `""`                | The fetched bytes                                                 |
| `member` | `/payload`, ...     | The JSON value at that pointer. The rest of the file is unchecked |

**A `member-match` covers that member and nothing else.** Take a file that holds a published payload
and a forged `envelope`, with a wrong subject ID, record type or effective time. With `tryMembers`
it gives `member-match` on `/payload`. Read the version's subject, record type and effective time
from the registry, never from the envelope. A screen that shows a `member-match` labels it as a
match of the member, for example "Member match: /payload", and does not show fields from outside
the member as matching. `vectors/verify.json` holds this case.

## Locations files

A locations file says where to fetch content that is not pinned on IPFS. It is JSON in one of two
forms:

```json
{ "template": "https://example.org/records/{subjectId}.json", "pointer": "/payload" }
```

```json
{
  "base": "https://raw.githubusercontent.com/OWNER/REPO/COMMIT/",
  "pointer": "/payload",
  "entries": {
    "0x…subject ID or digest…": "records/a.json",
    "0x…": { "url": "docs/b.md", "pointer": "" }
  }
}
```

A template can use `{subjectId}`, `{digest}`, `{cid}` and `{version}`. An entry's key is a subject
ID or a digest, and the digest is looked up first. Relative URLs resolve against `base`.

A wrong or hostile locations file can cause a mismatch. It cannot cause a false match, because every
fetched byte is still checked against the digest from the chain.

For a sample check, `spreadSample` picks records spread evenly across a release, the first and last
included. Each record is fetched by its CID, and through the locations file when it has no pinned
copy.

The Sepolia Museum registry's records are pinned on 6529's IPFS, so the Museum needs no locations
file. On 28 November 2026 the 589 record CIDs of its release 1, the release's manifest and its file
index were each fetched from `media.6529.io`, and every one matched its CID. The contract
repository's [Sepolia registries page](https://github.com/6529-Collections/6529-provenance/blob/main/docs/sepolia-registries.md#earlier-test-registries)
records the release.
An earlier Sepolia test registry holds the catalog as 588 subjects in the Museum's own record
types. [examples/museum-sepolia-locations.json](../examples/museum-sepolia-locations.json) maps
them to the Museum's files on GitHub at commit `92966f2`, as an example of the format.

## Releases and their manifests

Sealing a release checks only how many records it holds (the contract's rule REL-6), so a sealed
release does not show which records those are. Its header commits to a manifest by hash and CID.
[release-manifest.md](release-manifest.md) defines the manifest's format, version 1.
`reconcileRelease(client, registry, releaseId, manifestBytes, options)` checks the manifest bytes
against the header with `verifyBytes`, then checks each manifest row against the version at the
row's sequence, all at one block (`options.blockNumber`, or the finalized block when it starts). It
reads the manifest's canonicalization as the registry registered it, through
`canonicalizationKindFor` and the registry's alias map (`options.aliases`, or
`canonicalizationAliasesFor` by default).

The result reports the header in two fields:

- `manifestCommitted` is true when the bytes hash to the header's digest and are canonical
  (`contentVerified`). The digest and form decide which records the manifest lists.
- `headerCid` is the header CID's own check: `match`, `absent`, `not-checkable`, `mismatch` or
  `invalid`. A CID the package cannot check leaves `reconciled` as it is, and a screen shows the
  status beside it. A CID that names other bytes, or is not a valid CID, adds a problem.

When `manifestCommitted` is false, the rows describe bytes the release never committed to, so
`reconcileRelease` stops before it reads any subject and returns no rows. Pass `diagnosticRows: n`
to compare the first `n` rows anyway; the result then says `diagnostic` true and `reconciled`
false.

The manifest is untrusted input. Each row field the format defines is checked for type and syntax
before any comparison, and a malformed one fails its row. `reconcileRelease` reads the chain only
for the subjects of rows inside the release. Each row reports two results apart:

- `member` is true when the version at the row's sequence is the row's subject, in this release,
  with the row's digest and, where given, its version number. A deleted version keeps its digest in
  state, so it is still a member, and the row says `deleted`.
- `locator` compares the row's `cid`: `match`, `mismatch`, `absent` when the row has none, or
  `not-checked` when the row is not a member. It is `unavailable` for a deleted version, whose
  original CID is no longer in state to compare.

`reconciled` is true when the manifest is committed, the rows number the release's record count,
every row is a `member`, and no row's `locator` is `mismatch`. A row whose locator is `unavailable`
still counts, and a screen says so beside it. The result keeps `sealed` and `reconciled` apart. A
screen says a release holds the records its manifest lists only when both are true. A sealed
release with `reconciled` false holds the right number of records, but not the records its
manifest lists. On 28 November 2026 release 1 of the Sepolia Museum registry
`0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03` reconciled against its manifest
`bafkreify54kj6vsc2c4kediv4ryl2orwu24zxywr7mu3qddm7nt7jxdqxe`: 589 rows, each matching the chain
([test/live/reconcile.live.test.ts](../test/live/reconcile.live.test.ts)).

### The token index

Under profile V1.3, a manifest can carry a `tokens` member that maps each token its
records name, a CAIP-19 asset ID or a `counterparty:` asset, to the subjects that name it
([token-index.md](../profile/docs/token-index.md)). `reconcileRelease` reads a manifest with it as
it reads any other, and four functions of the main entry point handle the member:

- `profileTokens(payload)` gives the tokens one payload names, in the places its own schema version
  types as a URI reference, and in a `PRV_ENTITY`'s `caip19` and `counterparty` identifiers.
- `buildTokenIndex(versions)` gives the member for a release from every version it holds, each as
  `{subjectId, payload}`.
- `tokenIndexProblems(manifest, versions?)` checks the member's form, and with every version the
  release holds, that it is the member those payloads give.
- `findSubjectsByToken(manifest, token)` gives the subjects the member lists under a token, and none
  when the member's form is wrong. It looks the token up by its key (`tokenKey`), so an ERC
  address written in mixed case finds the same subjects as in lower case. `tokenLookupProblems(token, subjects, versions)` then checks that
  each listed subject has a version among those fetched that names the token; a subject with none
  makes the member wrong, and the reader uses none of it.

Fetch each listed subject's versions by their manifest rows and check their bytes against the rows'
digests before passing them. A member can still leave out a record that names a token, which only
reading every record of the release shows: pass all of them to `tokenIndexProblems`.
[test/tokenIndex.test.ts](../test/tokenIndex.test.ts) compares the functions with the profile
checker's verdicts in [`profile/vectors/tokens.json`](../profile/vectors/tokens.json).

## File indexes

A release's `rootCid` can name a file index: every file the release refers to, each with its
SHA-256, size and CID, in the format [file-index.md](../profile/docs/file-index.md) defines.
`fetchFileIndex(rootCid, options)` fetches it from the same locations as `fetchContent`, and
`verifyFileIndex(bytes, rootCid)` checks it before anything reads it:

1. It checks the bytes against the root CID. A single-block CIDv1 (`cidCoversBytes`) is checked
   by its multihash. A dag-pb root over SHA-256 is rebuilt from the bytes with `unixfsFileCidV1`,
   the settings the format uses for an index over 1 MiB, and compared. A gateway serves a dag-pb
   root as the reassembled file, so those are the bytes to pass.
2. It parses the bytes as UTF-8 JSON with no duplicate member name, and checks that they give the
   same bytes when written again under RFC 8785.
3. It checks the fields, the paths and each entry against the format. `fileIndexPathProblem`
   checks one path.

| `status`      | Meaning                                                                                                                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verified`    | The bytes give the root CID, are in RFC 8785 form and follow the format; `index` holds the parsed index                                                                                                                 |
| `mismatch`    | The package checks this kind of root CID, and the bytes do not give it, including a dag-pb root built with other import settings                                                                                        |
| `unsupported` | The package cannot check the root CID: another codec or hash function, a CID that does not decode, a dag-pb root over 174 MiB, or bytes that hash to a dag-cbor, dag-json or json root without decoding under its codec |
| `invalid`     | The bytes give the root CID but are not I-JSON, not in RFC 8785 form, or break the format                                                                                                                               |

`index` is set only when the status is `verified`. For every other status, `problems` gives the
reasons, at most 20 of them (`FILE_INDEX_MAX_PROBLEMS`) and then a count of the rest. Bytes from a
location that do not give the root CID count as a failed attempt, and `fetchFileIndex` tries the
next location. A root CID it cannot check returns `unsupported` without a fetch. When locations
answered but none served bytes that give the root CID, the status is `mismatch`; when none answered,
`fetchFileIndex` throws with the attempts. A `verified` index shows that the bytes are the ones the
release header names. It trusts the RPC endpoint that read the header, and it says nothing about a
file until you fetch that file and compare it with its entry.

`examples/verify-release.mjs --files` checks the listed files only when the index is `verified`, and
prints `OK` only then. `examples/read-records.mjs`, which the PREMIS and LIDO examples read
records with, returns no file index otherwise and lists the reason as an issue. The unit tests check
the Museum catalog's raw index and a 7,000-entry index over 1 MiB under a dag-pb root. They also
check a tampered copy of each, a dag-pb root built with 256 KiB chunks, and roots that are
unsupported or do not decode. On 6 December 2026, each of the four releases of the Sepolia Museum
registry named a dag-pb index, and `verify-release.mjs --files` verified all four
([README](../README.md#check-the-live-release-yourself)).

## Schema documents

A schema's document hash can use a different algorithm and canonicalization from the records that
follow it. To check a schema document, read the schema with `readRegistrations` and call
`verifyBytes` with its `documentHash` and `cid`. The bytes are the copy stored on-chain
(`readSchemaDocument`) when the schema has one, or a copy you fetch by CID or URL.

## The block a read uses

Every registry read in the package reads one block: the block number you pass, or else the block
the client's read block tag names when the read starts. That is `finalized` by default, the newest
block the chain's consensus has finalized, so a verified result cannot be reorged away. A release
shows once its block is final: on 3 December 2026 at 23:21 UTC, PublicNode's Sepolia endpoint
reported the finalized block 86 blocks, 18 minutes, behind the latest. `makeClient(chainId, rpcUrl, { blockTag: "latest" })` reads the latest block instead;
on a client you build with viem, `client.extend(readBlockTag("latest"))` does the same.
`readBlockNumber(client)` gives the block a read would use, to pass to several reads.

An endpoint that has no finalized block fails the read with an error that says so; read at a
block number or with `latest` there. Planning, simulating and sending a release, and building and
checking a SafeTx, read the latest block whatever the client's tag: a transaction runs on it.

## Any EVM chain

`makeClient(chainId, rpcUrl)` reads a registry on any EVM chain. A chain `supportedChains` lists
(Ethereum, Sepolia, a local Anvil) gets viem's definition of it. Any other chain ID gets a minimal
definition with that ID and the endpoint. Reads batch their calls through Multicall3 when the
client knows its address: pass it as `multicall3` for such a chain. Without one, each call of a
batch is its own `eth_call`, at the same block. Pass `chainId` to `checkRegistry` and
`readOverview` so that an endpoint on another chain fails. The fork tests deploy a registry of
`v1.0.0-beta.3` on a fresh Anvil chain with chain ID 424242 and no Multicall3, and read it at the
finalized and at the latest block.

## The current version

A subject's current version is its newest version that is not deleted.
`readCurrentVersion(client, registry, subjectId)` reads it at one block: `blockNumber`, or the
finalized block when the read starts ([the block a read uses](#the-block-a-read-uses)).

On a registry of `v1.0.0-beta.1` or later, it calls `findCurrent` with a window of 1,000
versions (`window`). The contract's gas table measures about 2,514 gas per version read at that
tag, so a full window costs about 2.5 million gas
([gas.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/gas.md)). When the
window ends on a deleted version, it calls again from where the window stopped, at most 16 calls
(`maxCalls`). The earlier test builds have no `findCurrent`, so on their registries, the three
earlier Sepolia test registries among them, the read is one call to `current`, which reads every
deleted version above the live one.

The result's `status` is one of:

- `found`, with the version;
- `none`, with the registry's reason: `UnknownSubject`, `SubjectIsDeleted` or `NoCurrentVersion`;
- `incomplete`, when `maxCalls` calls found no live version, with `resumeAt`. Pass it as
  `fromVersion`, with the same `blockNumber`, to go on.

A dropped request or an RPC gas cap throws. Code that matches no known build is read with
`findCurrent`; if it has none, the error says that the code matches no known build.
[vectors/current.json](../vectors/current.json) holds
the paging cases. The unit tests compare the result with `current` for every pattern of deleted
versions up to 7 versions long, for windows of 1 to 8. The fork tests deploy a registry of
`v1.0.0-beta.1` on an Anvil fork of Sepolia, delete 5 of a subject's 6 versions and page through
them. They also read `current` on the earlier Sepolia catalog registry, of test build 1.

## Reading every version

`iterateAllVersions` and `readAllVersions` read versions with `getVersions`, 50 a call at most,
and batch the calls through Multicall3. The calls in one batch run in one `eth_call`, so the gas
of the versions they read adds up. An endpoint refuses a call over its gas cap, and PublicNode's
Sepolia endpoint caps one at 50 million. No `eth_call` reads more than `maxVersionsPerCall`
versions, 500 by default. `reconcileRelease` takes the same option.

The figures come from `eth_estimateGas` on Anvil 1.7.1, with the `v1.0.0-beta.3` runtime code, on
6 December 2026:

| Versions read in one `eth_call` | 36-byte CID, no label | 64-byte CID, Arweave ID, 256-byte label |
| ------------------------------- | --------------------: | --------------------------------------: |
| 50, one `getVersions` call      |               919,749 |                               2,029,580 |
| 500, Multicall3 of 10 calls     |            10,637,480 |                              22,841,771 |
| 1,000, Multicall3 of 20 calls   |            22,823,527 |                              48,739,549 |

A lower `maxVersionsPerCall` suits an endpoint with a lower cap. A `getVersions` call then reads at
most that many versions. Below 50, `reconcileRelease` reads a subject with more versions than that
outside the batch: it finds the version with a search, one `getVersion` call after another, then
reads the subject's versions in pages. A release with many such subjects then takes many more
round trips.

## A version's record type

`iterateAllVersions` and `readAllVersions` read every version from state. Each version carries
`subjectRecordType`, the subject's record type at the block read, and `recordType`, the type the
version was published under where state shows it. From `v1.0.0-beta.2` on, the owner can publish a
version of another type while no version of the subject is live, and the subject takes that type
(rule PUB-6 of the
[specification](https://github.com/6529-Collections/6529-provenance/blob/v1.0.0-beta.3/docs/specification.md)).
State keeps only the current type. Each earlier version's `RecordPublished` event keeps the type it
was published under, in topic 2.

The contract has no call that makes a deleted version live again, so every version from the
subject's oldest live version on was published under the current type, and gets it as
`recordType`. An earlier version, and every version of a subject with no live version, has
`recordType` undefined: state cannot tell whether it was published under an older type, which only
its event would hold. The fork tests delete a subject's only version and publish version 2 of
another type from the owner. They then read `recordType` undefined for version 1 and the new type
for version 2, and version 1's event still carries the old type.

## Who published a version

A version's `publisher` is the account that sent its `publish` transaction: the registry's owner,
or a publisher key the owner had authorized. The registry links a version to nothing else, so a
version a key published names the key, not the owner Safe. To show the institution behind a key, a
reader can read:

- the owner at the version's `publishedAt`, from the owner log (`readOwnerLog`, with `ownerCount`
  from `readOverview`), and the key's grants and revocations, from the publisher log
  (`readPublisherLog`). Both logs record block times, so an ownership change in the same second as
  the version leaves the owner at that time unknown;
- the registry's declaration, whose `keys` names the agent each owner and publisher key belongs to.
  It counts only when the owner published it
  ([PRV_REGISTRY](../profile/docs/families/PRV_REGISTRY.md#who-may-set-trust-policy)).

The PREMIS export links each version's publication to its publisher as `implementer` and to the
owner at that time as `authorizer`, when the caller passes the owner log
([premis.md](standards/premis.md)). The Linked Art export gives the publisher's account only.

## Labels

A version's label and a release's label are bytes, up to the limit of the registry's build
(`maxLabelBytes` in [builds.ts](../src/config/builds.ts): 128 bytes up to `v1.0.0-beta.1`, 256
from `v1.0.0-beta.2`). The
contract does not check that they are UTF-8, and they carry no language tag. viem decodes them as
strings, with U+FFFD for each invalid sequence, and every reader in the package that returns a
version or a release returns that string. A label can also hold U+FFFD as valid text, so the string
alone does not tell the two apart. `readVersionLabel` and `readReleaseLabel` read the label's bytes
and return them with the decoded `text` and `validUtf8`. For bytes you hold, call `decodeLabel`.
The fork tests open a release whose label is the bytes `0x41ff42` and read them back.

A screen shows a record's label from its payload: `body.label`, the language map a `PRV_ENTITY`
payload carries, in the reader's language, once the payload is fetched and verified. The version's
on-chain label is outside the content hash, so nothing checks that it agrees with the payload. A
screen can show it as a hint before the payload arrives. `labelHint(label, labelLang)` gives the
label's text with `labelLang`, the language the registry's declaration names in `label_lang`
([PRV_REGISTRY](../profile/docs/families/PRV_REGISTRY.md)). It gives nothing for an empty label or
one that is not valid UTF-8.

## Limits

- **The package trusts your RPC endpoint for chain state.** An endpoint that lies can show a wrong
  digest, and the check then compares against the wrong value. Use your own node for a check that
  matters. Pass `chainId` to `checkRegistry` and `readOverview` so that an endpoint on another
  chain fails with `ChainMismatchError`; the other read functions do not check the chain.
- The package does not validate JSON against its schema.
- A host must allow cross-origin reads (CORS) for the browser to fetch from it.
  `raw.githubusercontent.com` and IPFS gateways do.
- The package's fetch functions refuse content larger than 32 MiB (`MAX_CONTENT_BYTES`) unless
  you pass `maxBytes`, and anything larger than 174 MiB (`MAX_FETCH_BYTES`).
