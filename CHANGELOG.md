# Changelog

## 0.8.0 (2026-12-12)

The 6529 Network Museum's catalog is on Ethereum mainnet. `registryPins` lists its registry first,
and the examples read it by default. The git tag `v0.8.0` is the release. One build changes its
name, the first pin changes, and the examples change their default network, so it is a minor
release. The contract code, the ABI, the governance rules and the registered profile schemas are
unchanged.

- `registryPins` puts the Museum's registry on Ethereum mainnet,
  `0x03412407fB9B9c38fFBA1046712a6d8cd9D52707`, first, owned by the new constant
  `MAINNET_MUSEUM_REGISTRY_SAFE`, `0x10edE0205ce1b09271a269cD562722c513CB1e6F`. That Safe is a
  1-of-1 Safe v1.5.0: one owner and a threshold of 1, so one signer controls the registry. The
  registry was deployed in block 26,609,074 and sealed release 1, 3,676 records, in block
  26,610,016. `findPin` returns it, so `buildGovernanceSafeTxs` and `checkBeforeSigning` take it.
  The two Sepolia pins follow, unchanged. Code that read `registryPins[0]` as the Sepolia Museum
  registry now gets the mainnet registry on chain 1; it can use
  `registryPins.find((p) => p.chainId === 11155111)`, as the fork tests now do.
- `knownBuilds` names the build with runtime code hash
  `0x8db79d74b0818f766048928187d7d186a7688f0e1c3494bc6db122830207b958` `v1.0.0`, where 0.7.4
  named it `v1.0.0-beta.3`. Contract tags `v1.0.0` and `v1.0.0-beta.3` have the same bytes. Code
  that compares `build.name` with `"v1.0.0-beta.3"` needs the new name, and `checkBeforeSigning`'s
  description of a successor says "runs v1.0.0".
- The ABI pin moves to contract tag `v1.0.0`, commit `9874d94d23e221c0d42baa84f4059ee43f90a1fc`.
  Its two snapshot files are byte for byte those of `v1.0.0-beta.3`, so their SHA-256 in
  `src/abi/pin.json` and the generated ABI are unchanged.
- The comment on `SAFE_THRESHOLD_SLOT` in `src/safe.ts` covers Safe v1.5.0 as well, whose storage
  holds the threshold in slot 4, as v1.3.0 and v1.4.1 do. The dry run and `safeExecutionGas`
  override that slot.
- The examples default to Ethereum mainnet and the Museum's mainnet registry, through PublicNode's
  public endpoint. Their first line names the registry, the chain ID and the endpoint's host.
  `CHAIN_ID=11155111` reads the Sepolia Museum registry, and a `REGISTRY` the package pins or lists
  brings its own chain ID. `SEPOLIA_RPC_URL` is read only on Sepolia, where 0.7.4 read it on any
  chain when `RPC_URL` was not set; set on another chain, it is not used, and the run says so on
  stderr. A setting set to the empty string counts as not set. An endpoint that is not a URL stops
  the run with a message that names the setting, not its value, which can hold a key. The shared
  rules are `networkSettings` in `examples/network.mjs`, which takes the package's tables as an
  argument so the tests can call it without a build. `read-records.mjs` searches events from the
  default registry's deployment block, 26,609,074 on mainnet and 12,271,232 on Sepolia.
- On 12 December 2026, `node examples/verify-release.mjs --files` checked the mainnet registry at
  the finalized block 26,613,824: 3,676 of 3,676 versions and 6,805 of 6,805 files (420,076,622
  bytes) matched, and it ended `OK`. `node examples/export-linked-art.mjs` read the same catalog,
  3,676 versions that match, and wrote 2,120 documents.
- New tests: `test/registries.test.ts` checks the pins: their order, owners, EIP-55 form and
  `findPin`. `test/network.test.ts` checks `networkSettings`: the default, the Sepolia path with
  and without `SEPOLIA_RPC_URL`, a pinned or listed `REGISTRY`, the note for `SEPOLIA_RPC_URL` off
  Sepolia, empty settings, and the errors. With `LIVE=1`, `test/live/mainnetPin.live.test.ts`
  checks that the first pin runs build `v1.0.0` on mainnet, that `owner()` is
  `MAINNET_MUSEUM_REGISTRY_SAFE`, and that the Safe reports version 1.5.0, one owner and a
  threshold of 1.
- The README names the registry 6529.io/museum/network reads: on 12 December 2026, the Sepolia
  registry. `profile/README.md` drops "Do not use the profile for a public record", since the
  Museum's mainnet registry registered V1.3 and publishes its catalog under it. The profile's open
  question 2, aliases or profile families on mainnet, is closed:
  the mainnet release published profile families.
- V1.3 is now the profile's current version, since the Museum's mainnet registry registered its
  nine schemas and holds the catalog under it. On 12 December 2026 that registry held the nine
  V1.3 schemas with the document hashes `profile/profile.json` lists. `profile.json`, from
  `profile/tools/build.py`, now gives `profile` `PRV_PROFILE_V1.3` and `previousProfile`
  `PRV_PROFILE_V1.2`, and drops `nextProfile`. Each V1.3 schema's status is "current; frozen:
  registered on the beta.3 Sepolia registry and the Ethereum mainnet Museum registry", each V1.2
  schema's is "frozen: registered on the beta.1 Sepolia registry", and the top status says the
  profile is in use, where it said "draft for review" and "Sepolia test deployments only". Literals, IDs, hashes, CIDs and schema files are
  unchanged. `profile/tools/bootstrap.py` prints the V1.3 calls by default, where it printed
  V1.2's; `--schema-version 1.2` gives the old output. The profile pages say V1.3 is current, and
  `profile/docs/museum-standards.md` names V1.3 beside V1.2 for AAT terms and JSON-LD contexts.
- The profile is no longer called a draft: V1.3 is in use on the Museum's mainnet registry, contract
  release `v1.0.0`. The README, AGENTS.md, CONTRIBUTING.md, REVIEWING.md, the glossary, the profile
  pages, the profile issue template and a comment in `src/verify.ts` drop the word. The registered
  schema documents, V1.0 to V1.3, keep "Draft of the 6529 provenance profile" in their
  `description`, since a registration fixes their bytes.
- Links to the contract repository's Sepolia registries go to its new `docs/sepolia-registries.md`.

## 0.7.4 (2026-12-10)

Fixes for community reports of 6 December 2026 on toolkit 0.7.1, issues #48 to #53
([docs/review-dispositions.md](docs/review-dispositions.md)). The git tag `v0.7.4` is the release.
No exported type changes, and the one new export is the constant `MAX_EFFECTIVE_AT`, so it is a
patch release. Some calls now refuse input that 0.7.3 took, each listed below. The contract, the
ABI pin, the registry pin and the registered profile schemas are unchanged. `vectors/cid.json`
gains `arweave`, the text form of Arweave IDs.

### Publishing

- `recordProblem`, and so `planPublish` and `validatePublishPlan`, refuse an `effectiveAt` above
  2^40 - 1 Unix seconds, the new `MAX_EFFECTIVE_AT` (#48). From `v1.0.0-beta.2` the registry
  reverts above it (rule PUB-2), so a time in milliseconds from November 2004 on failed only in the
  simulation, and a value of 2^64 or more threw viem's `IntegerOutOfRangeError` from
  `encodeAction`. An earlier time in milliseconds is below the bound and is not caught. Earlier
  builds take any non-zero uint64, and the package holds them to the same bound: there rule PUB-7
  leaves `effectiveAt` out, so a version whose only change is its `effectiveAt` reverts with
  `UnchangedRecord`, and a wrong time cannot be corrected on its own. A time of 0 or before 1970
  gets its own message.
- `parseRecordRows` refuses that `effectiveAt` too, where it took up to 2^64 - 1, and refuses a
  digest of 32 zero bytes, which the registry refuses with `InvalidHash` (#48). Each row it returns
  also passes `recordProblem` with the same label limit.
- `defaultTxServices` names `https://api.safe.global/tx-service/sep` for Sepolia and
  `https://api.safe.global/tx-service/eth` for mainnet (#49). The earlier hosts answer with an HTTP
  308 redirect to these, and `fetch` drops the API key when it follows a redirect to another
  origin.
- `proposeToTxService` asks `fetch` not to follow a redirect, and throws on one, so nothing is
  proposed (#49). Outside a browser the error names the redirect's target, which a browser hides.
  `proposeToTxService` starts to cancel the response's body before it throws, which frees the
  connection. A `fetchImpl` that follows the redirect anyway can send the proposal and the API key
  on before the package sees the answer; the call throws if the response says it was redirected.
- `proposalUrl` and `proposalBody` write every address in EIP-55 checksum form, and so does
  `proposeToTxService` (#50). The Safe Transaction Service answers HTTP 422 to a Safe address in
  lower case, which an EIP-1193 wallet can give. Text that is not an address throws.
- `compactPrefix`, and so `dryRun` and `chainMeasure`, keep the earlier publish calls of a subject
  that an earlier deletion names (#51). The prefix kept the deletion but dropped the versions it
  deletes, so a valid plan's later transaction failed with `UnknownSubject`.
- `arweaveIdFromString` reads only the 43 base64url characters of an Arweave ID, without padding
  or whitespace (#52). It refuses a last character that sets either of the 2 bits past the 32 bytes,
  which `atob` ignores, so 4 texts read as one ID and a typo in the last character gave another ID.
  It refuses standard base64's `+` and `/`, padding, and whitespace, which 0.7.3 removed from either
  end or ignored. `parseRecordRows` reads a row's Arweave ID with it.

### Profile tools

- `check.py` takes an envelope `label` of up to 256 bytes of UTF-8, the limit from
  `v1.0.0-beta.2`, where it took 128 (#53). The envelope does not name the registry's build, and
  earlier builds take 128 bytes, so the larger limit applies.
  [conformance.md](profile/docs/conformance.md) says the same.

## 0.7.3 (2026-12-06)

Fixes from a community review in the Museum wave, 6 December 2026, of toolkit 0.7.2 and the profile
tools ([docs/review-dispositions.md](docs/review-dispositions.md)). The git tag `v0.7.3` is the
release. No exported type loses a field: `readSafe` takes an optional block, and `el` takes `false`
and `null` in a child array. So it is a patch release. Some calls now refuse or fail where 0.7.2
went on, each listed below. The contract, the ABI pin, the registry pin and the registered profile
schemas are unchanged, and so is `vectors/`; `profile/vectors/vocabulary.json` gains three EDTF
cases.

### Publishing

- `eip1193Sender` listens for `chainChanged` until the receipt arrives and reads the wallet's chain
  once more after it. An event that names the plan's chain moves nothing. A change after the wallet
  returned the hash, or another chain after the receipt, throws a `ReceiptError` with the hash, and
  `sendPlan` records no step for it. A change
  while the receipt is pending stops the wait at the next poll, and the read after the receipt
  waits up to 30 s and stops on the wait's `signal`. Before, a wallet behind Desktop forwarding,
  whose transactions name no chain, could switch chain during its prompt and have the step recorded
  as mined ([publishing.md](docs/publishing.md#senders)).
- For a Safe, `dryRun` reads the Safe's nonce at the block it simulates on and fails every
  transaction when the plan's SafeTxs start below it. The simulation passes with any nonce, so it
  could not show that signatures over a used nonce never execute. `readSafe` reads the owners,
  threshold and nonce at one block, and takes an optional `blockNumber`. Both retry a read that
  reaches an endpoint's lagging server, as the simulation does.
- `withRetry`, which the simulation and `safeExecutionGas` use, matches a viem error's
  `shortMessage`, `details` and HTTP status along its cause chain, and retries a `TimeoutError`.
  Before, it matched the whole message, whose calldata could hold `429` or `502`, so a revert
  could be sent 3 more times.
- `planRelease` names the revert when its eight measurements end without measuring one record,
  where it said the record did not fit in the budget.
- `parseRecordRows` refuses a row whose `schemaId` and `schema`, or `canonicalizationId` and
  `canonicalization`, name two IDs. Before, the ID form won.
- The internal `freezeDeep` freezes what an already frozen object holds, as its JSDoc says. The
  objects it freezes are the package's own copies, made with `structuredClone` or built from them,
  so no plan changes.

### Exports

- `subjectDerives` gives false for a subject that breaks `profileSubjectProblem`'s rules, such as
  record type `PRV_Entity`, which builds the same preimage as `PRV_ENTITY`. The exports leave such
  a record out, Linked Art included. The new `subjectHashMatches` gives 0.7.2's test, the hash
  alone. The rules that count every record that may apply read it, so such a record still counts
  there: in IIIF a statement or `documents` relation with such a subject stops `rights`, unread,
  even with no `status`, and in Linked Art such a work or agent holds back a token's or an
  account's link. Both read the record type in any ASCII case, as the hash does, and IIIF and
  PREMIS do so in references too. In PREMIS a reference to such a record resolves to nothing, by
  local ID or by subject ID. In IIIF a `documents` relation to one still documents a second entity,
  and no label comes from it: the entry names it by the registry and its subject ID.
- IIIF keys a subject by a JSON array of its namespace, record type and local ID, where it joined
  them with NUL. In 0.7.2 a record whose namespace or record type held NUL could share another
  record's key, displace a takedown and let a licence set `rights`. A `documents` target whose
  record type holds NUL is read as that type, where 0.7.2 read it as `PRV_ENTITY`.
- The `files` of a file index from `verifyFileIndex` or `fetchFileIndex` has no prototype, so
  `files["toString"]` is a listed path or `undefined`. Code that calls `files.hasOwnProperty`
  uses `Object.hasOwn` instead.
- PREMIS and LIDO leave a rights body's missing `status` or `scope` out of the text, where they
  wrote `undefined`. PREMIS writes no `rightsGranted` for a statement with no `scope`, since PREMIS
  requires its `act`; a note in its basis says what the statement restricts or permits, so a
  restriction that cites a licence does not read as that licence
  ([premis.md](docs/standards/premis.md#rights)).
- The XML writer escapes a carriage return in text as `&#13;`, and skips `false` and `null` in a
  child array as its JSDoc says.
- Linked Art sorts its documents by UTF-16 code units, as IIIF does, so the order no longer depends
  on the runtime's locale. The reviewed export keeps its order.

### Governance

- `checkBeforeSigning`: a successor with no code is described as such, and a quoted version also
  escapes U+061C, U+200E and U+200F.

### Examples

- `verify-release.mjs` counts a verified version with no CID, fetched by its Arweave ID, and a
  manifest whose header has no CID, where it ended `NOT OK`. It prints an empty manifest CID as
  `none`, and with `--files` does not fail a release whose `rootCid` is empty. It reads release
  headers with `iterateReleases`, so a registry of test build 1 or 2 is read with its own ABI.
- `read-records.mjs` reads release headers the same way, finds the seal transaction by those
  builds' own `ReleaseSealed`, and gives no sealer for them. With
  `RELEASE` it counts a deleted version in `deleted` and does not fetch it, and it refuses a release
  the registry does not have. A version with no CID gets no `cid`, where it got `b`.

### Profile

- `bootstrap.py` recomputes each schema document's Keccak-256 and CID, and each spec page's CID,
  from the files, checks a registered schema's hash against `build.py`'s pin, and stops on any
  difference ([conformance.md](profile/docs/conformance.md#bootstrap)).
- The checker's strict parser refuses a number too large for a 64-bit float, such as `1e400`, and
  a lone surrogate, as I-JSON does; a record file holding one fails with `PARSE`. A policy file is
  read with the same parser, so a key named twice is refused.
- An envelope's `registry`, `publisher` and `owner` take a chain ID of 1 to 32 digits.
- A JWS, COSE or WebAuthn signature whose Base64url has its unused bits set, or whose COSE value
  writes a CBOR argument in more bytes than it needs, is invalid
  ([signature-schemes.md](profile/docs/signature-schemes.md#dids-jws-cose-and-webauthn)).
- The checker notes the `cid` of content over 1 MiB whose text does not decode to a CIDv1 of 34 to
  64 bytes, and the vocabulary checks report an EDTF time on a date with unspecified digits, such as
  `1985-XX-XXT12:00:00Z`, as `VOCAB_DATE`. Neither changes a verdict, since the registered V1.3
  schemas accept both ([core.md](profile/docs/core.md#references)).
- `abi.py` refuses a HashRef algorithm past uint16 and a digest that is not 32 bytes with a
  `ValueError`, also under `python -O`. CID text in upper case or with bits left over decodes to
  nothing.

### Docs

- [publishing.md](docs/publishing.md#gas-to-execute-a-safetx) and [SECURITY.md](SECURITY.md) say
  that `SAFE_SIGNATURE_GAS` prices an ECDSA signature, and that an EIP-1271 owner's check can cost
  more.

## 0.7.2 (2026-12-06)

A fix from a community report in the 6529 Network Museum wave, 6 December 2026, on toolkit 0.7.1
([docs/review-dispositions.md](docs/review-dispositions.md)). The git tag
`v0.7.2` is the release. `GovernanceCheck` gains two optional fields and no exported type loses
one, so it is a patch release. A SafeTx whose checks passed before can now list a problem. The
contract, the ABI pin, the registry pin and the registered profile schemas are unchanged, and so is
`vectors/`.

### Governance

- `checkBeforeSigning` reads the address a `declareSuccessor` or `transferOwnership` call names,
  at the block of its other reads. Before, it checked only that a successor was not the zero
  address. For a successor it lists a problem when the address has no code, when its code hash
  matches no known build, when its `owner()` cannot be read or is not the pinned Safe, and when its
  `frozen()` is true or cannot be read. The decoded call's description names the successor's build
  and owner. For a new owner it lists a problem when the address is already the registry's owner,
  has no code, has an EIP-7702 delegation, or has a `VERSION()` below 1.3.0 or that cannot be
  read; a version shown in a problem is quoted and cut to 32 characters, with bidirectional
  controls escaped. A cancel, to the zero address, reads nothing more. A read that reverts, returns
  no data or returns data that does not decode counts as unreadable; an RPC failure still throws.
  The reads come back in the new optional fields `successor` (`SuccessorTarget`) and `newOwner`
  (`NewOwnerTarget`) ([publishing.md](docs/publishing.md#sign-and-propose)).

### Docs

- [SECURITY.md](SECURITY.md) says that the contract checks only that a successor holds code and is
  not the registry itself, so `checkBeforeSigning` is the guard; that `signCheckedSafeTx` does not
  sign a transfer to an owner that is not a Safe of 1.3.0 or later by its `VERSION()`; and that
  any contract can return a version string.

## 0.7.1 (2026-12-06)

Fixes from the review of 6 December 2026, of toolkit 0.7.0
([docs/review-dispositions.md](docs/review-dispositions.md)). The git tag `v0.7.1` is the release.
No exported type changes, and the new options are optional with the old defaults' results, so it is
a patch release. The contract, the ABI pin, the registry pin and the registered profile schemas are
unchanged, and so is `vectors/`.

### Reading

- By default, no `eth_call` reads more than 500 versions, across the `getVersions` calls Multicall3
  batches into it. Before, one call could read 5,000. On Anvil, 1,000 versions of the largest shape
  cost 48,739,549 gas in one call, close to a 50 million gas cap, and 500 cost 22,841,771.
  `iterateAllVersions`, `readAllVersions` (a new last argument) and `reconcileRelease` take
  `maxVersionsPerCall` to set another limit
  ([verifying.md](docs/verifying.md#reading-every-version)).
- `parseLocations` refuses an entry whose `pointer` is not text.

### Exports

- The exports join records by the token index's keys, so the index and the exports give one answer
  to which token an identifier names. A V1.2 record's ERC address in mixed case names the token
  another record writes in lower case, and a `counterparty` identifier names its asset in every
  profile version. A `caip19` value that names no token, such as a whole contract, joins nothing and
  does not make an object a `DigitalObject`
  ([linked-art.md](docs/standards/linked-art.md#what-each-record-becomes)).

### Governance

- `describeAction` names the whole subject ID of a deletion, where it showed 10 hex digits.

### Examples

- `verify-release.mjs` counts a deleted version as deleted and does not fetch it, so a release
  with a deletion can still end `OK`. A registry whose code matches no build the package knows ends
  `NOT OK`. A failed fetch is listed with the reason each location gave.

### Profile

- The checker reads a COSE header key only as an integer or a text string, so the CBOR value
  `true` is not label 1. It parses JWS headers and WebAuthn client data with its strict JSON
  parser, and a repeated member name makes the signature invalid
  ([signature-schemes.md](profile/docs/signature-schemes.md)).
- The checker notes a reference or `caip19` identifier that looks like an ERC token and names no
  token, such as `eip155:1/ERC721:0x…/1`, and a recognized signer whose Bech32 address is not in
  lower case. A note never changes a verdict
  ([conformance.md](profile/docs/conformance.md#validating-your-records)).
- The token index page says that a token outside ERC-721, ERC-1155 and Counterparty is keyed as
  written. The migration table has a row for the `jws` and `cose` value forms, [core.md](profile/docs/core.md)
  names the seasons that run into February, and [attestations.md](profile/docs/attestations.md)
  gives the `v` an EIP-712 signature may carry.

### Docs

- [REVIEWING.md](REVIEWING.md) says what the 6529.io Museum checks on its server and in the browser.
  [verifying.md](docs/verifying.md) says that all four releases of 6 December name a dag-pb file
  index, verified live. [publishing.md](docs/publishing.md) says that a `callbackSender`'s function
  throws for a reverted receipt, and when a record already published is sent again.

## 0.7.0 (2026-12-06)

Fixes from community reports of 6 December 2026, issues #37 to #45
([docs/review-dispositions.md](docs/review-dispositions.md)). The git tag `v0.7.0` is the release.
It is a minor release because `recordType` on a read version changes type (#42). The contract, the
ABI pin, the registry pin and the registered profile schemas are unchanged, and so is `vectors/`.

### Reading

- `iterateAllVersions` and `readAllVersions` give each version `subjectRecordType`, the subject's
  record type at the block read, and `recordType`, the type the version was published under where
  state shows it (#42). From `v1.0.0-beta.2` the owner can publish a version of another type while
  no version of the subject is live; state then holds only the new type, and 0.6.0 gave it to every
  earlier version. `recordType` is now the subject's type from its oldest live version on, and
  undefined for an earlier version and for every version of a subject with none live: only the
  version's `RecordPublished` event holds its type. `recordType` changes from `Hex` to
  `Hex | undefined` ([verifying.md](docs/verifying.md#a-versions-record-type)).
- [verifying.md](docs/verifying.md#who-published-a-version) says that a version's publisher is the
  account that sent it, a publisher key included, and how a reader finds the owner behind a key
  (#45). The README and publishing.md say the same.

### Importing records

- `recordFromFile` refuses a subject template without `{name}`, which gave every file the same
  subject ID (#39).
- `parseRecordRows` reads an `arweaveId` of 43 base64url characters that starts with `0x` or `0X`
  as an Arweave ID; 0.6.0 refused it as hex that is not 32 bytes (#40). `0x` and 41 hex digits, a
  hex ID cut short, is still refused. An Arweave ID the package cannot read now names its row.

### Exports

- Linked Art writes a ULAN, AAT, TGN or Wikidata value that names no URI, such as `_:b0`, as an
  Identifier; 0.6.0 wrote it as an `equivalent` id, which then failed the class schema and JSON-LD
  expansion (#37).
- LIDO keeps an accession decision without `effective_at` as an event dated by its V1.3 `when`,
  and leaves out one with neither field; 0.6.0 threw and wrote no document (#38). Linked Art gives
  a decision with neither field no TimeSpan, where 0.6.0 wrote one without bounds.
- An unspecified digit in an EDTF date gives the earliest and latest real dates it allows (#41). In
  Linked Art, `199X-02-29` spans 29 February 1992 to 29 February 1996, where 0.6.0 gave no
  TimeSpan, and `199X-0X-31` ends on 31 August 1999, not 30 September. LIDO and PREMIS ranges
  (`edtfRange`) follow the same rule, and a year before 0 with an X, such as `-199X`, runs from
  `-1999` to `-1990`, where 0.6.0 gave the two ends the other way round. `edtfRange` still clamps
  a date no real day matches to the calendar, and Linked Art still gives it no TimeSpan.

### Examples

- The IIIF, Linked Art and LIDO examples link files through the first `IPFS_GATEWAYS` entry when
  `GATEWAY` is not set, and print the prefix (#43). Without `IPFS_GATEWAYS` the prefix stays
  `https://media.6529.io/ipfs/`.
- `verify-release.mjs` checks every sealed release by default, and `RELEASE=n` checks one (#44).
  It prints how many releases the registry has, lists an open release as not checked, and ends
  with `OK` or `NOT OK` and the releases checked. A release it cannot read counts as not OK, and
  the others are still checked. With `--files` it fetches a file that several releases list once. The README shows its run on the Museum's registry on 6 December 2026.

## 0.6.0 (2026-12-05)

Profile V1.3, and exports that read it. The git tag `v0.6.0` is the release. The contract, the ABI
pin and the registry pin are unchanged, and the V1.0, V1.1 and V1.2 schema files keep their bytes
and verdicts. For every V1.0, V1.1 and V1.2 record, each export writes the same output as 0.5.5,
save one string: the Linked Art reason for skipping a V1.0 record lists V1.3 among the versions it
maps.

The Museum's Sepolia registry `0xD21b24aE64D82685B0752db11Fe6af473999A55C`, of contract
`v1.0.0-beta.3`, registered the nine `PRV_*_V1.3` schemas on 5 December 2026 at 17:14:36 UTC. Its
owner Safe sent them in transaction
`0x7037db0f9e8dea228e2ad095bc74aa0d2536a22c36ea2cf9cd98c5bdccac9313`, block 12,277,164. Each was
read back with the literal, document hash and CID `profile/profile.json` gives. `profile.json` lists V1.3 as
"next draft; frozen: registered on the beta.3 Sepolia registry", names it `nextProfile` in place of
`proposedProfile`, and `tools/build.py` pins the V1.3 hashes and bytes as it pins V1.2's.

### Profile V1.3

The nine `PRV_*_V1.3` schemas, built from `profile/schemas/src/`, with their pages, examples, vectors
and checker support ([profile/docs/README.md](profile/docs/README.md#v13)). Every new field is
optional.

- Dates: a decision's own EDTF date, `body.when`, so an act from before 1970 keeps its date, and an
  observation that ended before 1970 can be published. `date_as_recorded`, `when_as_recorded` and
  `valid_as_recorded` keep a date as its source wrote it, in any calendar and language. The EDTF
  sub-year codes 25 to 41 are taken as a whole `YYYY-NN` value. V1.3 refuses `..` alone, `../..`
  and times past 23:59:59.
- Signers: a CAIP-10 account on any chain, or a `did:web` or `did:key` DID, under the schemes
  `tezos`, `bip137`, `bip322`, `solana`, `jws`, `cose` and `webauthn`
  ([signature-schemes.md](profile/docs/signature-schemes.md)). A `did:web` signature carries the key
  it was checked with and when the DID document was resolved. The checker verifies the schemes it
  can and reports the others as not checked.
- Tokens: Counterparty assets as identifiers and as `counterparty:` references, and a `caip19`
  value with an ERC token's address in lower case and its token ID in decimal, at most 2^256 - 1.
- Rights: `moral_rights`, and `cultural_protocol`, which cites a protocol such as a Local Contexts
  label in `body.protocol`. A jurisdiction can be an ISO 3166-2 subdivision, such as `BR-SP`.
- Price: `body.price` on any event, an amount as a decimal string with an ISO 4217, CAIP-19 or
  `counterparty:` currency, and the price as recorded.
- Token index: a release manifest can carry a `tokens` member that maps each token its records name
  to their subjects, one key per token ([token-index.md](profile/docs/token-index.md)).
- Contexts: a JSON-LD context for V1.3 on the `https://6529.io/provenance/terms/` base, each term at
  its own anchor, and `-r3` editions of the V1.1 and V1.2 contexts.
- Decisions: the proposal's open questions became a Decisions section
  ([profile/docs/README.md](profile/docs/README.md#decisions)). V1.3 has no `6529chain` scheme; a
  later version can add it once the 6529 chain publishes its signing and grant format.

### Exports: profile versions

- `PROFILE_VERSIONS`, `PROFILE_RECORD_TYPES`, `EXPORT_PROFILES`, `profileSchemaLiteral` and
  `profileSchemaId` give the profile literals the package knows and the schema literal and ID a
  payload's `profile` and `record_type` name. A test compares them with `profile/profile.json`.
- IIIF and Linked Art map V1.3 records, as LIDO and PREMIS do. `LINKED_ART_PROFILES` lists V1.3.
- `payloadShapeProblem` checks the types of the V1.3 fields the exports read:
  `date_as_recorded`, `when_as_recorded`, `valid_as_recorded`, `protocol` and `price`.

### Exports: dates

- A V1.3 decision's `body.when` dates it in Linked Art and in LIDO's accession event, and orders a
  work's accessions in LIDO. `effective_at` dates a decision only when it has no `when`.
- A date as recorded becomes LIDO `displayDate` entries, one per language, and further Names of the
  Linked Art TimeSpan, each with its language. IIIF lists an entity's `date_as_recorded` as "Date as
  recorded".
- EDTF codes 25 to 41, written as V1.3 takes them, give their months in the Linked Art, LIDO and
  PREMIS exports of a V1.3 record: hemisphere seasons as meteorological seasons, quarters,
  quadrimesters and semesters ([linked-art.md](docs/standards/linked-art.md#sub-year-groupings)).
  IIIF lists the date as written.

### Exports: rights

- `moral_rights` and `cultural_protocol` records: in Linked Art a `Right` named and classified by
  the kind, with the protocol's name, address and labels as a statement; in LIDO a
  `rightsType` term that names the kind and the protocol; in PREMIS a statement of basis `other`
  named by the kind. IIIF lists them and never sets or stops `rights` with them
  ([iiif.md](docs/standards/iiif.md#moral-rights-and-cultural-protocols)).
- A V1.3 ISO 3166-2 or `EU` jurisdiction is carried as written, and in lower case in a PREMIS
  copyright statement.

### Exports: price, accounts and tokens

- A V1.3 `body.price` becomes a Linked Art `Payment` part of the acquisition, with a
  `MonetaryAmount` when a JSON number states the amount exactly (`exactNumber`), and as text
  otherwise. A Counterparty currency is named by its `counterparty:` reference. An event that states
  no acquisition keeps its price as text. LIDO and PREMIS write no price.
- A V1.3 `counterparty` identifier names a token as a `caip19` one does: it joins an object to its
  work in Linked Art and LIDO, and LIDO publishes it as `objectPublishedID`.
- `profileTokens`, `tokenKey`, `buildTokenIndex`, `tokenIndexProblems`, `findSubjectsByToken` and
  `tokenLookupProblems` build and check a manifest's `tokens` member as
  [token-index.md](profile/docs/token-index.md) defines it, tested against
  `profile/vectors/tokens.json` ([verifying.md](docs/verifying.md#the-token-index)).
- The exports read attestations of every V1.3 signature scheme without error. The package checks no
  attestation signature.
- `vectors/exports-v13.json` holds V1.3 records with what each export writes for them, and
  `vectors/token-index.json` token keys, the tokens payloads name, a release's tokens member and
  lookups, for a second implementation to compare with.

## 0.5.5 (2026-12-04)

A fix to the exports' rights rule, from an automated review of this package's copy in
6529seize-frontend ([docs/review-dispositions.md](docs/review-dispositions.md)). The git tag
`v0.5.5` is the release. The contract, the ABI pin, the registry pin and the registered profile
schemas are unchanged.

### Exports

- IIIF counts a rights statement whose payload lacks the JSON types the exports read
  (`payloadShapeProblem`) as a statement about its entity, one whose body it does not read, so it
  stops `rights` as a sealed stub does. From 0.5.2 to 0.5.4 the build left such a statement out
  before the rights rule ran. A takedown or restriction with text where `terms` holds a language
  map then no longer stopped a licence beside it from setting a Manifest's `rights`. Before 0.5.2
  the build read the statement as it read any other, and a takedown or restriction stopped
  `rights`. The statement counts unless its `status` is text other than `active` or its
  `assertion.mode` is `disputed`. Its metadata entry gives its kind and copies nothing else
  ([iiif.md](docs/standards/iiif.md#rights)).
- IIIF counts a `documents` relation whose payload lacks those types when it decides whether a
  Manifest reads the statements of the one entity its own entity documents. When the relation's
  target does not read as that entity or as a record that is not an entity, the relation can
  document a second one, and the Manifest reads none. Such a relation alone never makes a Manifest
  read them.
- Linked Art counts a work whose payload lacks those types when it links an object to the one
  work that names its token, and a person or group record when it resolves a CAIP-10 account to
  the one record that lists it. Such a record that names the token or the account leaves the object
  unlinked and the account unresolved ([linked-art.md](docs/standards/linked-art.md#references)).
  Toolkit 0.5.2 to 0.5.4 left the record out, so an object was linked to the other work that names
  its token. In 0.5.4, which added the account rule, an account resolved to the other record.

## 0.5.4 (2026-12-04)

Fixes from a community tester's report on toolkit 0.5.3
([docs/review-dispositions.md](docs/review-dispositions.md)). The git tag `v0.5.4` is the release.
The contract, the ABI pin, the registry pin and the registered profile schemas are unchanged.

### Governance

- `safeExecutionGas(client, safe, tx, { minBlock, blockNumber, marginPercent })` gives the gas
  limit for executing a signed SafeTx. It reads at one numbered block and refuses one before
  `minBlock`. It refuses while a call in the SafeTx goes to an address with no code, as a registry
  does before its deployment is mined. It estimates the real `execTransaction` from the Safe's first
  owner with the threshold set to 1, adds 15,000 gas per signature of the real threshold
  (`SAFE_SIGNATURE_GAS`) and 30%, and checks the limit with `eth_call`, doubling it up to three
  times. A tester's 1-of-1 Safe batch on Sepolia reverted at 219,807 gas, 30% over an estimate of
  169,083 made against the block before its registry's deployment; one block later the estimate
  is 2,830,576. A fork test reproduces the revert.
- `decodeRevert` names a Safe's `GS` codes, such as
  `GS013: a call in the Safe transaction reverted`. viem decodes `Error(string)` with any ABI, so
  the names had never been reached.

### Reading and the examples

- `catalogVersions(versions, { releaseId })` picks each subject's current version, the newest one
  not deleted, across every release, or with `releaseId` the versions one release published.
- The IIIF, Linked Art, LIDO and PREMIS examples export the current catalog by default, so a record
  corrected in a later release is exported with the records it refers to; `RELEASE` exports one
  release. `examples/read-release.mjs` is now `examples/read-records.mjs`. For the catalog, the
  PREMIS example describes the files of the newest sealed release that names a file index.
- `IPFS_GATEWAYS`, a comma-separated list of gateway URLs, replaces the default gateways in every
  example that fetches. `parseIpfsGateways` reads the list, and `fetchContent` takes
  `ipfsGateways: undefined` for the defaults.
- `read-records.mjs` searches for publish and seal events from block 12,271,232, the deployment of
  the pinned registry, when `REGISTRY` is not set; 0.5.3 kept the earlier registry's block.

### Subject IDs

- The main entry point exports `profileSubjectId`, `profileSubjectPreimage`,
  `profileSubjectProblem`, which names the subject-ID rule a namespace, record type or local ID
  breaks, and `subjectDerives`. `profileSubjectId` lowercases the record type in ASCII only, as the
  profile's checker does: the Kelvin sign no longer lowercases to `k`.

### Linked Art

- A `sale` or `transfer` that cites evidence and names its receiver, of a token or any other thing
  that is not a `HumanMadeObject`, is an `Activity` classified as acquisition (collections
  management), AAT 300157782, carried out by the receiver, with the giver as `participant`. The
  Linked Art API's `Acquisition` takes a `HumanMadeObject` only, which keeps its Provenance Activity.
- A reference that is a CAIP-10 account resolves to the one person or group whose record lists it
  as a `caip10` identifier, so a transfer into an institution's Safe reaches the institution.

### Documentation

- The profile README runs `bootstrap.py` without `--skip`, which a new registry needs.
- [profile/docs/recording.md](profile/docs/recording.md) gives the V1.2 fields for a price paid, a
  Safe's signers and an essay, with four new example records, and core.md says the exports leave
  `ext` out by design.
- [docs/publishing.md](docs/publishing.md) covers the gas to execute a SafeTx, test ETH on Sepolia,
  and pinning and serving files.

## 0.5.3 (2026-12-04)

The Museum's catalog moves to a new Sepolia registry of contract `v1.0.0-beta.3`. The git tag
`v0.5.3` is the release. The registered profile schemas are unchanged.

- The ABI pin moves to contract tag `v1.0.0-beta.3`: runtime code hash
  `0x8db79d74b0818f766048928187d7d186a7688f0e1c3494bc6db122830207b958`, interface `0xbaf53c64`.
  Its only ABI change from `v1.0.0-beta.1` is `InvalidEffectiveAt(uint64)`, selector `0x8fa3c40b`,
  which carries the refused value.
- `knownBuilds` lists `v1.0.0-beta.2` and `v1.0.0-beta.3`, each with `maxLabelBytes` 256. Code that
  matches no known build is still held to 128 bytes, the smallest limit.
- `decodeRevert` names the errors of every known build. `legacyErrorsAbi` in `src/abi/legacy.ts`
  holds `InvalidEffectiveAt()`, selector `0xb9fb57e8`, which `v1.0.0-beta.1` and the test builds
  revert with.
- `registryPins` puts the Sepolia Museum registry `0xD21b24aE64D82685B0752db11Fe6af473999A55C`
  (`v1.0.0-beta.3`) first, so the examples read it by default. The earlier Museum registry
  `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03` (`v1.0.0-beta.1`) keeps its pin and its releases 1
  to 3. The same test Safe owns both.
- The fork test on a chain the package does not list deploys `v1.0.0-beta.3` from
  `test/fixtures/ProvenanceRegistry.v1.0.0-beta.3.creation.json` and publishes a 200-byte label.
  The fork test of `readCurrentVersion` still deploys `v1.0.0-beta.1`.

## 0.5.2 (2026-12-04)

Fixes from an outside attack review of package 0.4.2
([docs/review-dispositions.md](docs/review-dispositions.md)). The git tag `v0.5.2` is the release.
The contract, the ABI pin, the registry pin and the registered profile schemas are unchanged.

### Exports

- Every export checks the JSON type of each payload field it reads before it maps a payload, with
  the new `payloadShapeProblem`, and leaves out a payload that fails with the reason: LIDO and
  PREMIS in `omitted`, IIIF and Linked Art in `skipped`. Such a version still counts as its
  subject's newest, so an older one does not stand in for it, and PREMIS writes no object for it.
  A value of a record reaches a document only as text, a number or a structure the export builds,
  so a payload cannot name an XML element, add a JSON-LD keyword such as `@context`, or give a file
  CID that names a path. LIDO no longer reads a rights record whose licence is not an object with a
  name as one with no licence: it leaves the record out.
- The XML writer behind LIDO and PREMIS refuses an element or attribute name that is not an ASCII
  XML name, an attribute value that is not a string or a number, and a child that is neither text
  nor an element `el` made. Elements are frozen.
- IIIF takes each subject's latest version as the newest one under its registry subject ID before
  it reads the payload, as the other exports do. A newest version that is not an object, does not
  derive to its subject ID or lacks the profile's types leaves its subject out; an older version no
  longer stands in for it.
- IIIF ends a `summary`, `metadata` or `requiredStatement` value that starts with `<` and ends with
  `>` with a space, so a client that follows section 4.5 of Presentation 3.0 shows it as text
  ([iiif.md](docs/standards/iiif.md#text-that-starts-with--and-ends-with-)).
- A vocabulary scheme, language tag, pin prefix, file extension or revert reason that names a
  property every object inherits, such as `constructor`, no longer reaches it: `identifierUri`,
  Linked Art's `language`, `pinMatchesDigest`, `mediaTypeOfPath` and the Safe error names read own
  entries only, and IIIF's language maps define their keys.
- Linked Art notes a qualifier value as JSON text, so an object `String` cannot convert no longer
  stops the export, and it adds to a list in linear time, keeping the JSON text of what it holds.
- `export-linked-art.mjs` writes each document at a path built from its class, its subject ID and
  a CID read with `parseCidV1`, never from the id's text, and `export-iiif.mjs` writes only paths of
  the form the build gives. The export examples refuse a body on its hash with `acceptVerified`,
  parse payloads with `parseProfileJson` and leave out a payload `payloadShapeProblem` refuses.

### Reading

- `acceptVerified` refuses a body whose digest does not match on its hash, before anything decodes
  or parses it. `verifyBytes` still canonicalizes such bytes to name their form, as
  `vectors/verify.json` pins; its comment, `MAX_CONTENT_BYTES`'s and SECURITY.md say what that
  costs.
- `parseCid` refuses text over `MAX_CID_TEXT` characters before it decodes it, as `parseCidV1`
  does, since base58 decoding takes time quadratic in the length. Before the change, the unit test's
  200,002-character `Qm` text took 22 seconds to refuse, on 4 December 2026 on Windows Server 2025.

### Publishing

- `recordFromFile` puts the file name into `subjectTemplate` as it is: `$'`, `$&` and `$$` in a name
  were replacement patterns, so `W-{name}` gave `0001$'` and `0001` one subject ID. It refuses a
  name or template with a lone surrogate, and `recordProblem` and `releaseHeaderProblem`, and so
  `planPublish`, `validatePublishPlan` and `sendPlan`, refuse such a label.
- `parseRecordRows` reads a records file with the strict JSON parser, which refuses a member named
  twice and a lone surrogate, and checks every field's JSON type: `expectedVersion` `"5"`, `true`
  or `"0x10"`, or a number as a label, is refused, never converted. `null` counts as left out.
- `eip1193Sender` refuses an answer to `eth_sendTransaction` that is not 32 bytes of hex, and a
  receipt whose `transactionHash` is not the hash sent or whose `to` is not the plan's registry.
  A `removeListener` that throws after the send no longer loses the hash.
- `exportForScript` validates the plan with `validatePublishPlan` and exports the checked copy.
- `simulateSequence` refuses an `eth_simulateV1` answer without one block of one call for each
  call sent.
- `checkSafeTxSignature`, and so `signCheckedSafeTx` and `proposeToTxService`, takes exactly 130
  hex digits; 129 had passed `size` as 65 bytes.

### Profile tools

- `fetch_release.py` refuses a redirect urllib cannot follow, such as `http://[::1` or a host or
  path that is not ASCII, as it refuses one to another origin: the row is skipped, or for the
  manifest nothing is written. It refuses a manifest nested past Python's recursion limit, and its
  report escapes what a console cannot show.
- `check.py` reads a file index entry's `cid` by the package's rule: lowercase base32 text that
  decodes to a CIDv1 of 34 to 64 bytes. The new shared `profile/vectors/file-index-cid.json` holds
  20 cases that both check.

### CI and dependencies

- CI clones the contract repository at the tag `src/abi/pin.json` names and runs
  `pnpm abi:check --with-contract`, which compares the vendored ABI and code snapshot byte for byte
  with the tag. Without it, two tuple members that trade names kept every selector and passed.
- The lockfile moves the dev dependency `cross-spawn`, under ESLint, from 7.0.6 to 7.1.2 for
  GHSA-ghv9-86vm-4v8m and GHSA-m6qr-m48x-3xhh. The package's only dependency is still viem.

### Writing

- 6529 Writer 0.10.0 checks the repository's writing. `.6529-writer.json` gives each page its
  voice, skips the changelog and the hashed copies, names the glossary and lists the claims that
  are untrue here. The `Writing` workflow runs it on the lines a pull request changes, and it is not
  a required check. [development.md](docs/development.md#checks) has the command.
- `docs/WRITING.md`, the glossary's "Words we do not use" table, `tools/check_writing.py` and its
  tests are gone, with their two steps in the `checks` job. The `glossary_patterns` in
  `.6529-writer.json` keep the glossary's retired words.

## 0.5.1 (2026-12-04)

The git tag `v0.5.1` is the release. The contract, the ABI pin, the registry pin and the registered
profile schemas are unchanged.

- IIIF reads a Manifest's `rights` from the statements about the one entity it `documents` when its
  own entity has none, and lists them in its metadata. With no statement on `image_reproduction`,
  the one statement with a Creative Commons or RightsStatements.org URI sets `rights` whatever its
  scope, and a `public_domain` licence or a `copyright_status` with a RightsStatements.org URI
  counts ([iiif.md](docs/standards/iiif.md#rights)). A digital object's images reproduce the work
  it documents, and a Creative Commons licence or RightsStatements.org statement says by its own
  terms which uses it covers, copying the images included.

## 0.5.0 (2026-12-03)

Fixes from three outside reviews ([docs/review-dispositions.md](docs/review-dispositions.md)). The
git tag `v0.5.0` is the release. The contract, the ABI pin, the registry pin and the registered
profile schemas are unchanged.

### Reading

- A read with no block number reads the finalized block, so a verified result cannot be reorged
  away. `makeClient(chainId, rpcUrl, { blockTag: "latest" })`, or
  `client.extend(readBlockTag("latest"))` on a caller's own viem client, reads the latest block;
  `readBlockNumber` gives the block a read would use. Planning, simulating and sending a release,
  and building a SafeTx, still read the latest block. An endpoint with no finalized block fails the
  read and says so.
- `makeClient` reads a registry on any EVM chain from its chain ID and an RPC URL. A chain the
  package does not list gets a minimal definition; reads batch through Multicall3 when the new
  `multicall3` option names it, and otherwise make one `eth_call` per call at the same block.
  `examples/` take `CHAIN_ID` and `RPC_URL`. A fork test deploys the beta.1 registry on a fresh
  Anvil chain with chain ID 424242 and no Multicall3 and reads it.

### Fetching and verifying

- `fetchContent` checks every body against the version's CID, from Arweave and the fallback URL as
  well as from IPFS gateways. A dag-pb CID over SHA-256 is checked as `fetchFileIndex` checks a
  root: bytes that do not rebuild it with 1 MiB raw-leaf chunks are refused, so content added with
  other import settings is not fetched. The result's new `cidChecked` says whether the CID checked
  the bytes.
- `fetchBytes` follows at most 5 redirects (`MAX_REDIRECTS`), each only to the same scheme, port
  and host or a subdomain of the host (`redirectAllowed`), which keeps arweave.net's and dweb.link's
  subdomain redirects working.
- A dag-cbor, dag-json or json CID is a `match` only when the bytes decode under its codec
  (`blockDecodeProblem`, `BLOCK_MAX_DEPTH`); bytes its multihash names that do not decode give
  `not-checkable` and verdict `cid-unchecked`. A file index under such a root is `unsupported`.
  `vectors/verify.json` changes one case to `cid-unchecked` and adds four.
- `verifyBytes` returns `pairing`: whether the canonicalization's page names the version's hash
  algorithm (`algorithmPairing`, `CANONICALIZATION_ALGORITHMS`; `PROFILE_CANONICALIZATIONS` entries
  carry `algorithm`). It does not change the verdict. `vectors/verify.json` gives it for every
  case. `verify-release.mjs` prints the count.
- `labelHint` gives the on-chain label as a hint, in the registry's `label_lang`, only when it is
  valid UTF-8; a reader shows the payload's `body.label`. The glossary no longer calls the label
  UTF-8.

### Publishing

- Each `KnownBuild` has `maxLabelBytes`, 128 on every known build, and `maxLabelBytesFor` and
  `DEFAULT_MAX_LABEL_BYTES` read it. `planPublish` reads the build first and refuses a label over
  its limit, in UTF-8 bytes, before it simulates; the plan carries `maxLabelBytes`, and
  `validatePublishPlan` and `sendPlan` check every label against it. `recordProblem`,
  `releaseHeaderProblem`, `parseRecordRows` and `recordFromFile` take `maxLabelBytes`.

### Profile

- `profile.json` gives each canonicalization's `hashAlgorithm`, which `build.py` reads from its
  page. The checker fails an envelope `contentHash` whose algorithm the page does not name, with
  the new code `HASH_PAIR`, and now reads `sha256:` there. Its self-test checks the Sepolia
  snapshot's and the schemas' pairs.
- The three canonicalization pages are frozen by SHA-256 in `build.py`, as the registered schemas
  are; `check.py` fails when one changes, and corrections go on the new
  `profile/docs/canonicalization-errata.md`.

### Tests and docs

- `pnpm test` checks LIDO output against the LIDO 1.1 XML Schema and PREMIS output against the
  PREMIS 3.0 XML Schema: the expected outputs and every other document the LIDO and PREMIS tests
  write. `scripts/standards-schemas.mjs` pins the 36 schema files by address and SHA-256, LIDO's
  GML 3.1.1, XLink, SMIL and XML-namespace imports included, and takes `--lido` and `--premis`. The
  validator is the new dev dependency `xmllint-wasm` 5.3.0; the package's only dependency is still
  viem.
- The LIDO and Linked Art guides say how a relation's `when` is read: a qualifier (`?`, `~`, `%`)
  is dropped and the end counts, and an end that is not a year, month or day is ignored. The
  behavior is unchanged, and the tests pin it.

## 0.4.4 (2026-12-01)

The git tag `v0.4.4` is the release. The contract, the ABI pin, the registry pin and the registered
profile schemas are unchanged.

- The read client turns CCIP-Read (EIP-3668) off. The registry never uses it, and with it on, a
  contract's revert can name a URL that a server reading the registry then fetches.
- LIDO reads a cited licence that is not an object with a string name, such as `null` in a payload
  that never passed the schema, as no licence. The set names its kind and status, and the document
  is still written.
- Linked Art reads a payload without `lang` as English, as LIDO and PREMIS do, so the document is
  still written.

## 0.4.3 (2026-12-01)

Fixes from an outside review of the exports and from community comments on the profile
([docs/review-dispositions.md](docs/review-dispositions.md)). The git tag `v0.4.3` is the release.
The contract, the ABI pin, the registry pin and the registered profile schemas are unchanged.

- Pins written as the schema writes them, `keccak256:0x…` or `sha256:0x…`, now resolve in every
  export, and the prefix must name the version's hash algorithm when it is known. IIIF and Linked
  Art take `digestAlgorithm` beside `digest`; the examples pass it.
- Every export checks a payload's subject against the version's subject ID. A payload published
  under another subject is left out and reported, and never answers for the subject it names.
- IIIF skips disputed and withdrawn records, relations included, as the other exports do.
- A `held_by` or `member_of` whose `when` interval has closed is no longer current: LIDO names no
  repository from it, Linked Art skips it, and IIIF leaves the membership out. LIDO and Linked Art
  take an `asOf` option, now by default.
- LIDO says a licence record's status when it is not a full grant, and names a restriction or
  takedown by its kind and status instead of the licence it cites.
- IIIF lists a Collection's members by `display_order`, then local ID.
- One RFC 4647 language lookup for every export: `pt-BR` falls back to `pt`, without regard to case.
- The Linked Art term base moves from GitHub to `https://6529.io/provenance/terms/`.
- `core.md` says what a payload under the wrong subject is; the integer vectors say what `-0`
  means.
- Docs: the LIDO and PREMIS pages give the sizes of the release 2 exports that toolkit 0.4.2
  writes, at Sepolia block 12,237,825: 178,759 and 3,805,014 bytes.

## 0.4.2 (2026-11-29)

Fixes from the independent follow-up review of 29 November 2026
([docs/review-dispositions.md](docs/review-dispositions.md)). Not published to npm; the git tag
`v0.4.2` is the release. The contract, the ABI pin, the registry pin and the registered profile
schemas are unchanged.

### Official schemas in every test run

- `scripts/standards-schemas.mjs` checks IIIF output against the IIIF presentation validator's
  Presentation 3 schema (commit `749b0da`) and Linked Art output against the Linked Art API 1.0
  class schemas (linked-art/json-validator `43277cc`), and expands it with the official Linked Art
  context in jsonld.js's safe mode. It pins each file by commit and SHA-256 and fetches it from
  GitHub once. `pnpm test` runs it on the golden exports and on invented records; `--iiif DIR` and
  `--linked-art DIR` check an export. `ajv` and `jsonld` are dev dependencies; the package's only
  dependency is still viem. The `uri` and `date-time` formats are checked in full: percent
  escapes, real calendar days and clock times. A class document without a context is checked,
  and a type is looked up among the script's own class names only.

### IIIF

- The `provider` Agent's `id` is the new `providerId` option, an http(s) URI. Without it the output
  has no `provider`; the registry's CAIP-10 ID stays in `metadata`. `providerHomepage` needs
  `providerId`. Both must name a host. With 0.4.1 no resource of release 2 passed the schema; now
  22 of 22 do, for both releases ([iiif.md](docs/standards/iiif.md#validation)).
- A Manifest's `rights` comes only from the one current licence to reproduce its entity's images,
  scope `image_reproduction`, and a Collection never gets one. Every rights statement about an
  entity is listed in `metadata` as "Rights statement", with its scope, status, validity and
  jurisdiction ([rule](docs/standards/iiif.md#rights)). Only a subject's latest version counts. A
  record reference to this registry, `{registry, subject}`, names the same entity as a subject
  reference; one pinned to a version names it only for the latest version and its digest, which
  records take in a new `digest` field.
- Image sizes must be positive safe integers. The Collection walk no longer recurses, and
  `maxCollectionDepth` (32) and `maxCollectionSteps` (1,000,000) bound it. New option `asOf`.

### Linked Art

- Every document passes its Linked Art API 1.0 class schema and expands with the official context:
  522 of 522 for each Museum release, against 0 of 336 with 0.4.1
  ([linked-art.md](docs/standards/linked-art.md#validation)). Language references carry no
  `notation`, and a longer tag stays in the label. A record citation dates its publication on the
  record ID's `AttributeAssignment`. A text's file and a work's files are `DigitalObject`
  documents that `digitally_carries` or `digitally_shows` them. Rights on a class without
  `subject_to` are a licence statement, and a `Right` keeps its scope, validity and jurisdiction in
  a statement. An activity's things that are not objects or sets are in `influenced_by`. `part_of`
  names one whole for an object, a digital object or an activity, and a list for a work or a text.
  A person or group is a member of a group only.
- A decision is mapped as the act of deciding and never as an `Acquisition`. Only a `sale` or
  `transfer` of a `HumanMadeObject` that names a party and cites evidence states a transfer of
  title. Activities use the `event` segment in their IDs.
- A pinned reference resolves only when the export maps that version with that digest; versions
  take a new `digest` field. One export maps one registry, and versions of two throw a
  `RangeError`.

### LIDO and PREMIS

- The shared catalog maps only public, active, undisputed versions, accepts a sealed stub with no
  `body`, resolves a pinned reference to that exact version when its digest matches, and both
  exports report `omitted` and `unresolvedPins`.
- PREMIS: a rights statement keeps its scope and names what it is about. A licence, permission or
  consent that is `licensed` or `public_domain` grants its scope as an act, with `termOfGrant`; a
  restriction, a takedown or a `restricted` status restricts it, with `termOfRestriction`; anything
  else grants nothing. It links
  only the image files of the thing itself under scope `image_reproduction`, and no record version.
  A sealed or withdrawn version keeps its object and fixity. The new `owners` option, the
  registry's owner history, gives each event the owner at its time as authorizer; `owner` alone
  authorizes nothing. `release.sealedBy` names the sealer.
- LIDO: a current repository comes only from a `held_by` relation, not from an accession decision;
  a holder the export does not hold keeps its registry and subject ID. Each rights statement has
  one `rightsType`, as LIDO 1.1's Schematron requires, whose term names its scope.
- On 29 November 2026 the release 2 exports passed the LIDO 1.1 and PREMIS 3.0 XML Schemas.

### File index, CIDs and publishing

- `verifyFileIndex` and `fetchFileIndex` check a release's file index against its `rootCid` before
  anything reads it. A single-block CID is checked by its hash, a dag-pb root is rebuilt with raw
  leaves and 1 MiB chunks, and other roots are `unsupported`. The index form is checked too: RFC
  8785 bytes, no duplicate keys, fields and paths. The problems list keeps the first 20 and counts
  the rest, whatever the index's size.
- `examples/verify-release.mjs --files` prints an `index:` line and needs a verified index for `OK`.
  `examples/read-release.mjs` returns no `fileIndex` unless the index verified, and reads the
  registry's owner history and the release's sealer for the PREMIS export.
- The file index format states its path rule and how an index over 1 MiB is added; the profile
  checker applies the same rule.
- `parseCid` and `parseCidV1` refuse base32 text that is not a CIDv1 and `Qm` text that is not a
  CIDv0. `vectors/cid.json` adds the case, and `pnpm vectors:write` now writes its `text` section.
- New `SentTx.observerFailed`: `sendPlan` stops when `onSubmitted` or `onSent` throws `undefined`.
- `pnpm test:fork`, `test:live` and `vectors:write` run through `scripts/vitest-env.mjs` and work in
  the Windows command prompt.

### Profile tools

- `fetch_release.py` follows a redirect only to the gateway's origin and each `--allow-origin`, and
  stops a run at a time and byte budget (`--max-seconds`, default 3600; `--max-bytes`, default
  1 GiB). It writes each record through a temporary file and a rename, and resumes a stopped run,
  checking each record already written against its CID and digest. A request follows at most five
  redirects and reads no redirect body; the time budget covers name lookup, connection, headers and
  body; no read passes the byte budget; and an operating-system lock keeps a second run out of the
  folder while one writes.
- The accession check keys subjects by namespace as well, so `archive/W1` and `museum/W1` stay
  apart. A lone surrogate in a key no longer stops the vocabulary checks, and the file index check
  reports an index that is not an object.
- The vocabulary checks follow the payload's schema to its references, terms, EDTF dates and
  language tags, `about` and `evidence` included, and no longer read `ext` or an observation's free
  `result`. IDs take ASCII digits only. A V1.2 term on Getty's host must be
  `http://vocab.getty.edu/aat/` and the ID. New advisory codes `VOCAB_URI`, `VOCAB_DATE` and
  `VOCAB_LANG`. Verdicts and the V1.2 schemas are unchanged.
- Report limits count UTF-8 bytes. With a vocabulary policy the checker reads a release twice,
  keeping subject keys only, and the summary counts every finding.
- `context/prv-v1.1-r2.context.jsonld` and `prv-v1.2-r2.context.jsonld` give each set member its own
  `la:has_member` triple and add `member_order`. The earlier two files keep their bytes.
- `core.md` lists the EDTF forms and the language-tag subset the V1.2 schemas accept. The CENTURY
  #31 V1.2 example names what release 2's record carries.

### Docs

- The Sepolia Museum registry's release 2 holds version 2 of all 589 records under profile V1.2.
  REVIEWING.md, the profile's README and docs index, the museum-standards page and the registry
  pin's comment say so.
- profile/docs/museum-standards.md corrects its Linked Art, Getty, Wikidata, LIDO, Spectrum,
  PREMIS, IIIF, identifier, EDTF and language-tag statements, and links the export validation
  sections. The README and REVIEWING.md describe the 6529.io page as a reader and verifier of its
  own, which does not use this package.
- CONTRIBUTING.md separates the sign-off rule from what the DCO app checks and gives the full reach
  of the review bypass. `tools/check_writing.py`, as in the contract repository: `negative-close`
  passes a paragraph that ends on a step to take, and the structural rules catch a few more
  phrasings. [WRITING.md](https://github.com/6529-Collections/6529-provenance-app/blob/v0.4.2/docs/WRITING.md#the-check)
  records that the check is a heuristic aid.

## 0.4.1 (2026-11-29)

No change in behavior or exports. `src/publish.ts` is split in two: planning and sending stay in
`src/publish.ts`, and the sender capability and the senders (`readSenderCapability`,
`eip1193Sender`, `callbackSender`, `collectingSender`, `exportForScript`, `senderLimitProblem`,
`ReceiptError`) move to `src/senders.ts`. Every file a front end vendors from the main entry point
now stays under 800 lines. `src/index.ts` exports the same 293 names.

## 0.4.0 (2026-11-28)

Optional exports to museum and archive standards, and the profile's vocabulary and linked-data
work. Not published to npm; the git tag `v0.4.0` is the release. The contract, the ABI pin and
the registry pin are unchanged from 0.3.1, and the main entry point's functions keep their
signatures.

- `@6529-collections/provenance-core/iiif`, an optional entry point: `buildIiif` builds IIIF
  Presentation 3.0 Manifests and Collections from profile records, `imageSize` reads PNG, GIF,
  WebP and JPEG sizes, and `examples/export-iiif.mjs` writes them for a live release
  ([docs/standards/iiif.md](docs/standards/iiif.md)).
- `@6529-collections/provenance-core/linked-art`: an optional Linked Art JSON-LD export of profile
  records, and `examples/export-linked-art.mjs`, which exports a release from the chain and IPFS
  ([docs/standards/linked-art.md](docs/standards/linked-art.md)).
- Optional LIDO 1.1 and PREMIS 3 exports, `toLido` and `toPremis`, from the entry points
  `@6529-collections/provenance-core/lido` and `/premis`, with `examples/export-lido.mjs` and
  `examples/export-premis.mjs`.
- Profile, all optional: vocabulary checks in `check.py` against a policy of Getty, Wikidata,
  CAIP-19 and accession-number IDs, with `tools/fetch_release.py` to download a release to check;
  a JSON-LD context for V1.1 payloads; and a guide from Spectrum 5.1's procedures to the families
  ([vocabularies.md](profile/docs/vocabularies.md), [json-ld.md](profile/docs/json-ld.md),
  [spectrum.md](profile/docs/spectrum.md)).
- Docs: the 6529.io demo reads the `v1.0.0-beta.1` registry.
- [profile/docs/museum-standards.md](profile/docs/museum-standards.md): what CIDOC CRM, Linked Art,
  the Getty vocabularies, Wikidata, LIDO, Spectrum, PREMIS, IIIF, EDTF and Dublin Core are, who
  maintains and uses each, and how a record uses it, with a table from every family and kind to
  CIDOC CRM and Linked Art. The contract repository keeps the same page. README.md's Museum
  standards section links it.
- Docs: AGENTS.md, SECURITY.md, REVIEWING.md and the glossary cover the optional exports and the
  V1.2 vocabulary terms.
- README.md opens with what the toolkit gives the people who read and keep a record, and puts the
  live-release check first. No audit is planned for the contract or the package.
- The `DCO` check is GitHub's DCO app, as in `6529seize-frontend`. `tools/check_dco.py`, its tests
  and its CI job are gone.
- `tools/check_writing.py` has five strict structural rules: `opening-caveat`, `slogan-opener`,
  `pointer-ending`, `disclaimer-pile` and `negative-close`. [WRITING.md](https://github.com/6529-Collections/6529-provenance-app/blob/v0.4.0/docs/WRITING.md#the-check)
  describes each. An irregular past tense, such as "made", now counts as a verb in an opening.

### Profile V1.2 (draft)

- The Linked Art, IIIF, LIDO and PREMIS exports read V1.2 records as well as V1.1, and carry their
  terms: Linked Art's `classified_as`, `made_of` and `technique`, LIDO's `objectWorkType`,
  `eventMaterialsTech` and `roleActor` concepts, and IIIF `metadata`. Both EDTF readers take a
  season, which spans its year, and the LIDO range clamps an `X` month or day to the calendar.
- The nine `PRV_*_V1.2` schemas add optional vocabulary terms: `classified_as`, `materials` and
  `techniques` on an entity, and `role_classified_as` on every agent role. A Getty AAT term is
  `http://vocab.getty.edu/aat/` and its numeric ID; another vocabulary's term is any `http` or
  `https` URI ([core.md](profile/docs/core.md#vocabulary-terms)).
- V1.2 states EDTF dates exactly: a month from 01 to 12, a day from 01 to 31, `X` digits, and the
  seasons 21 to 24, so spring 2021 is `2021-21` and `2021-13` fails.
- `profile` and a declaration's `profile_version` are `PRV_PROFILE_V1.2`. V1.1 records stay valid
  under their own schemas, which are now frozen as the beta.1 Sepolia registry registered them.
- The vocabulary checks take a `classification` policy (`VOCAB_CLASSIFICATION`), check a classified
  role against its AAT concept, and check every term's shape. `context/prv-v1.2.context.jsonld`
  maps the new fields to CIDOC CRM. `tools/bootstrap.py` registers the V1.2 schemas by default.
- The beta.1 Sepolia registry, `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03`, registered the nine V1.2
  schemas by hash and CID on 28 November 2026, in one Safe transaction
  ([`0x6ef864f3df70dc22d76b76abc61ff769f482347e61959edbaa16db182ffd7d2f`](https://sepolia.etherscan.io/tx/0x6ef864f3df70dc22d76b76abc61ff769f482347e61959edbaa16db182ffd7d2f),
  block 12,233,078, 8,175,156 gas); it now holds 18 schemas. `tools/build.py` pins their hashes
  and bytes as it pins V1.1's. The documents are pinned on 6529's IPFS, and hash as follows:

| Schema                 | Document hash (Keccak-256 of the RFC 8785 bytes)                     | Raw CID                                                       | Bytes |
| ---------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------- | ----: |
| `PRV_REGISTRY_V1.2`    | `0x4341d46fc7469cb47251e1f2fb489c7d300e94cb4979e175c0bf0c0c88c42530` | `bafkreih4ohrs4hdcvh4asa64memsvqsd2qcixabfdo5n3ajerihgvlycua` | 9,021 |
| `PRV_ENTITY_V1.2`      | `0xa3d3f28888769091609f21c01b83905c3c661e82fd5e4758bf4a89b912bfbc32` | `bafkreibblwlf2nwpgagi6lsou53cjzgvty45ytb4mfa3xv34zkfpwo47ee` | 8,630 |
| `PRV_RELATION_V1.2`    | `0xd64136d81eadbf3d7483ba72c6fc906fb4e40933452ecc0a83c11dc3031b86f9` | `bafkreidmlrvseh7cbxblvifzb6xlgkzh5dpqd67jyg4gts3bxxmt4femgy` | 7,714 |
| `PRV_EVENT_V1.2`       | `0x3dc5f1d3afbde7c2b2955b9a1f6a36e574223aec1578fbd16d4d1dccabf463be` | `bafkreihhxozwvf4qm7bgucrdljbnegmocrsqjj2mgafqfilqlvf6evxxru` | 7,799 |
| `PRV_DECISION_V1.2`    | `0x7d5f37738462ea273b44557594fe557741e89e13b5ba80eafa973a5ab6eae272` | `bafkreiapcvzkfrndx7eswziegp27gkujdjcbkkr752nbgpwm3u4gwddrsy` | 7,999 |
| `PRV_OBSERVATION_V1.2` | `0x5424f6766250311c5cf8e8765ca958788522fccdc3db005e2f1389cb6b554e27` | `bafkreifksaru46ba6rcqsukek2wmcjw72oxr7inkcmcqhg3h2xmks3y2uu` | 8,073 |
| `PRV_RIGHTS_V1.2`      | `0x6796fba18ac09175aaf69d74356c1d680ad5183952e2dbe751404a06299270f5` | `bafkreifo6lgcf5ddyaebjlj2tfgfc3ra63kjnj6fqs5zvc4ppgsdccfjty` | 7,807 |
| `PRV_DOCUMENT_V1.2`    | `0x45a259df8380cca64f00a7f304f23bf6ffa288ada8f4b3121e0c5d0d3b7634fd` | `bafkreigtzy5c3a5w2onlnnbdd3oqaummwzq7f43jby5kdtd6hhrrkv4hye` | 7,896 |
| `PRV_ATTESTATION_V1.2` | `0x02810d6ed473358ab187e1a2ca32516217ac1c55b306e061a3779846bf8320ab` | `bafkreiccdgahlhosmpv4qf5p2mhzixzbuphgkjmkm6yjv36edxkau6wvvi` | 9,583 |

## 0.3.1 (2026-11-28)

Fixes from the independent review of 28 November. Not published to npm; the git tag `v0.3.1` is the
release. The contract, the ABI pin, the registry pin and the profile's schema hashes are unchanged
from 0.3.0, and no public function's signature changed.

### Publishing

- `planPublish` and `planRelease` copy and freeze their input before the first await, and each
  returned transaction carries the exact actions its simulation measured. A form edited while
  planning runs can no longer return calldata or a target other than the one simulated.
- `eip1193Sender` reads the wallet's chain before gas estimation and again just before sending,
  cancels the send on a `chainChanged` event in between, and names the plan's chain in the
  transaction's `chainId` (not through 6529 Desktop forwarding, which `setsChainId: false` marks).
  `Eip1193Provider` gains optional `on` and `removeListener`.
- An `onSubmitted` callback that throws no longer loses the transaction's hash: the send waits for
  the receipt and returns the error with it (`SentTx.observerError`). `sendPlan` reads an opener's
  release ID before calling `onSent`, and when either callback throws it stops with a
  `PublishError` that carries every mined step and the release ID.

### Verifying

- `reconcileRelease` reads a manifest row's `cid` with the new `parseCidV1`: bounded text, a
  complete CID with a well-formed multihash, a CIDv0 read as its dag-pb CIDv1, and the registry's
  rule CID-1. An invalid `cid` fails its row even when the version is deleted, and a CIDv0 row now
  matches the CIDv1 the registry holds. [docs/release-manifest.md](docs/release-manifest.md) states
  the rule, and `vectors/cid.json` gains valid and invalid CID texts. The records-file importer
  uses the same reader.
- [`examples/verify-release.mjs`](examples/verify-release.mjs) checks a release end to end from the
  chain and IPFS: on the Sepolia Museum registry, 589 of 589 versions and 702 of 702 indexed files.

### Profile checker (draft profile unchanged)

- The report of one record is bounded: at most 200 entries of each kind and 64 KiB, each message
  at most 1,000 characters, with paths and quoted values shortened. The schema check stops after
  200 errors, and each branch of `anyOf`, `oneOf`, `not` and `if` stops at its first error.
- A `files` entry that is absolute, names a drive or a network share fails `CONTENT_PATH` before
  it is resolved.

### Repository

- The `DCO` check reads Git trailers, requires a sign-off with the author's email, and admits
  Dependabot's own sign-off only on a pull request GitHub records as opened by Dependabot.
- SECURITY.md and the issue chooser name both reporting routes: GitHub's private vulnerability
  reporting once the repository is public, and a direct message to the owner at all times.
- A notice beside the Museum test fixtures gives their source commit and rights.

## 0.3.0 (2026-11-28)

The first release for community testing. Not published to npm; the git tag `v0.3.0` is the release.
The contract it reads is pre-audit and deployed only on Sepolia, and the profile is a draft. None of
it is ready to hold a public record.

### Compatibility

|                      |                                                                                                                         |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Contract builds read | `v1.0.0-beta.1` and three earlier test builds, by runtime code hash (`knownBuilds`)                                     |
| ABI pinned to        | `v1.0.0-beta.1`: code hash `0xcb3d55665a7e9385d97c0bcbf69f0b0b8f8aaa0285aeadb19dfaa5f2705a1bd5`, interface `0xbaf53c64` |
| Registry pinned      | Sepolia `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03`, owner Safe `0x87BD1Be4FbDEf9251C318b4870542217AA2AdB68`           |
| viem                 | `^2.52.2`, a peer dependency; CI tests 2.52.2 and the locked version                                                    |
| Node.js              | 22.12 or later                                                                                                          |
| Release manifest     | Version 1, as [docs/release-manifest.md](docs/release-manifest.md) defines it                                           |

The profile in `profile/` is a draft, versioned apart from the package. At this release its
schemas and canonicalization pages hash as `profile/profile.json` lists them. The Sepolia registry
above registered the nine V1.1 schemas and the three canonicalizations with these hashes. The V1.0
schemas stay byte for byte as an earlier Sepolia test registry registered them.

| Schema                 | Document hash (Keccak-256 of the RFC 8785 bytes)                     | Status               |
| ---------------------- | -------------------------------------------------------------------- | -------------------- |
| `PRV_REGISTRY_V1.0`    | `0x5bda3734ddc1cdabc2e03a0add24a290c00059142432d7036ee75f953c2a3f14` | Frozen as registered |
| `PRV_ENTITY_V1.0`      | `0xce945f39c09304b7a4cba45f9d406b7f4acb06352b0ce26ddc8ea820ec504169` | Frozen as registered |
| `PRV_RELATION_V1.0`    | `0x6183b9fb89295d339edb6bf7addf923f40e4d4a9d49819f585a5e739c35e19ae` | Frozen as registered |
| `PRV_EVENT_V1.0`       | `0x74f459bc361664bf0e047c7dd6ff51333e3a38ac8986ffb27fa7ef448d15f912` | Frozen as registered |
| `PRV_DECISION_V1.0`    | `0xa6407e75a6cd1fa44131d0a39effc4d31beb54adc9b1dc0208382446631d7695` | Frozen as registered |
| `PRV_OBSERVATION_V1.0` | `0x0c549d863251d84ebd89d1deb36928159f9693c62d40802f7e99250d7bd08938` | Frozen as registered |
| `PRV_RIGHTS_V1.0`      | `0x186221658e1cdc3262e1cb1da005a7dfcdadf07aaf9564bfd1ddd67d02149bf5` | Frozen as registered |
| `PRV_DOCUMENT_V1.0`    | `0xff5ad4a4b0a6a9c3d165f18760b57eb6ebc34bcd2f2529238388737dd91037c3` | Frozen as registered |
| `PRV_ATTESTATION_V1.0` | `0xd32058c0c6b4c058afd426e3be3d1f989c890cb13134ca656c6e183c4d9fc038` | Frozen as registered |
| `PRV_REGISTRY_V1.1`    | `0xbd67b27657a718697ed2af32dde64dbba0fc0fc3857bc2642387e8fd16253364` | Current              |
| `PRV_ENTITY_V1.1`      | `0xa80b3350e115ebf0d1823d6b85640431b2106a3538148933388b33f8d2c13c5d` | Current              |
| `PRV_RELATION_V1.1`    | `0x4cebaff29542227998dbe529ba2a95cdd7b58a2cda33ba2207aa087030db4c1e` | Current              |
| `PRV_EVENT_V1.1`       | `0x1b0b6e3b3889d9706eea7c089754c2f0b26411a829d15a28dd3d3e5d07c89dfd` | Current              |
| `PRV_DECISION_V1.1`    | `0xed603d5fbe1942efba7ae708e56f77dce79fe6460ddd0f1306dc4865cdb5d0cc` | Current              |
| `PRV_OBSERVATION_V1.1` | `0xc88febeb259f4d96ec5bc2bd436aa6dd85bd0b8aa331da83927fbdf6a909e9c8` | Current              |
| `PRV_RIGHTS_V1.1`      | `0x1941f9f1c87c6041c73b08ce9e095fe4c404a2ce9b7eb6a826242429b2fbcbff` | Current              |
| `PRV_DOCUMENT_V1.1`    | `0x6fef432e16d9a01c3f0b3602c11ab158f8d5c7d8cff8a4067bd8a19faff7cdec` | Current              |
| `PRV_ATTESTATION_V1.1` | `0xc432e55af536351acffb5a27151ab2f55486370c4e710e80d0c28340c7f49564` | Current              |

| Canonicalization | SHA-256 of the spec page                                             |
| ---------------- | -------------------------------------------------------------------- |
| `RFC8785_JCS`    | `0x49ff684091e74d19f3bd8093b6fef4839c3d95ae4bd15da40b9eb9eea4fb73aa` |
| `RAW_BYTES_LF`   | `0x3fd7e61961456b7ad13f3098e0e4de376b0b9da0a2f0ecc23407ebbfeadee367` |
| `RAW_BYTES`      | `0xd2e12d61413892064c68f708156fb55f3ac99c1012f0d4d0ee79dd082d33dba6` |

### Package

- Reads a registry from contract state, with no event logs: subjects, versions, releases,
  registrations, deletions, owners and publisher keys. `checkRegistry` identifies a registry's code
  by ERC-165 and its runtime code hash, and names the build from `knownBuilds`.
- `readCurrentVersion` reads a subject's current version at one block. On `v1.0.0-beta.1` it pages
  `findCurrent` with a window of 1,000 versions, at most 16 calls; on a build without
  `findCurrent` it calls `current` once. It returns `found`, `none` with the registry's reason, or
  `incomplete` with the version to resume at.
- `readVersionLabel` and `readReleaseLabel` return a label's bytes, its decoded text and whether
  the bytes are valid UTF-8.
- `verifyBytes` hashes bytes as fetched and reports the digest, the canonical form and the CID
  apart. `verified` is true only when all three hold or the version has no CID; `contentVerified`
  covers the digest and form alone, and a CID the package cannot check gives verdict
  `cid-unchecked`. A canonicalization literal is read by what the registry registered:
  `canonicalizationKindFor(registration, aliases)` takes a profile literal by its meaning only
  with the profile page's CID, and any other literal through the registry's alias map
  (`canonicalizationAliasesFor`).
- `fetchContent` fetches a version's content by CID from 6529's IPFS gateways first, then public
  ones, or by Arweave ID, up to 32 MiB by default. With `acceptVerified` it returns only bytes that
  verify.
- `reconcileRelease` checks a sealed release against its manifest at one block. It reports
  whether the manifest is the one the header commits to (`manifestCommitted`), the header CID's
  own status (`headerCid`), and for each row its membership (`member`) and location (`locator`)
  apart. The manifest is untrusted input: a malformed row fails that row and never throws.
- Governance: builds the SafeTxs the owner Safe signs, decodes them into named calls, and checks
  them against the registry pin before signing (`checkBeforeSigning`). `signCheckedSafeTx` and
  `proposeToTxService` sign and post only a frozen copy of what was checked, and check the wallet's
  signature against the signer (`checkSafeTxSignature`).
- Publishing: `planPublish` splits a release into transactions that fit the sending wallet's
  calldata limit and a gas limit simulated on the chain. `sendPlan` checks the plan
  (`validatePublishPlan`), sends a frozen copy, reads the release ID from the `ReleaseOpened`
  event, and on any failure after the first transaction throws a `PublishError` with the mined
  steps.
- `iterateAllVersions` yields chunks of at most 5,000 versions and reports progress per page of
  subjects.
- `vectors/` holds plain JSON test vectors for a second implementation, one file per area:
  calldata, CIDs, current-version paging, governance, hashes, canonical JSON, LF text, publish
  limits, Safe hashes and verification.
- CI runs the unit tests, the fork tests on an Anvil fork of Sepolia, the viem floor, the
  profile's checker on Python 3.10, the writing checks and a `DCO` job that fails unless every
  commit of a pull request is signed off.

### Profile (draft)

- Nine record families (`PRV_REGISTRY`, `PRV_ENTITY`, `PRV_RELATION`, `PRV_EVENT`,
  `PRV_DECISION`, `PRV_OBSERVATION`, `PRV_RIGHTS`, `PRV_DOCUMENT`, `PRV_ATTESTATION`), three
  canonicalizations and one subject-ID rule. V1.1 is the current version; V1.0 is frozen.
- A payload's integers stay within plus or minus 2^53 - 1 and its arrays and objects nest at most
  64 deep, extensions included. V1.1 requires `RAW_BYTES` for non-text content, signs a
  statement's referent and claim, and lets a sealed record publish only the fields it lists.
- The Python checker validates payloads against their schemas and the core rules, reports what it
  checked locally, what it took from the envelope as given and what only the registry can
  establish, and fails a file without crashing on untrusted input. `vectors/records.json` holds its
  conclusion for every example.
- `tools/bootstrap.py` prints the 21 registration calls for a new registry.
- The Sepolia registry `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03` holds the 6529 Network
  Museum's catalog as 589 V1.1 records in release 1, with manifest
  `bafkreify54kj6vsc2c4kediv4ryl2orwu24zxywr7mu3qddm7nt7jxdqxe`.
