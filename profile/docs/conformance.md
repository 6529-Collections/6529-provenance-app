# Conformance

`tools/check.py` tells you whether a record follows the profile, and says which checks it could not
run. It needs Python 3.10 or later and the `rfc8785` package. Keccak-256, the JSON Schema checks
and secp256k1 recovery are standard library code under `tools/prv/`, and so are Ed25519,
RIPEMD-160, Base58, Bech32 and the CBOR a COSE signature needs, for the V1.3 signature
schemes ([signature-schemes.md](signature-schemes.md)). CI runs it on Python 3.10 and
3.12. Run it from the repository root:

```sh
python profile/tools/check.py                                   # test this repository
python profile/tools/check.py my-record.json                    # validate records you supply
python profile/tools/check.py --evidence-dir content/ my-record.json
```

Every schema pattern ends in `$`. A validator built on Python's `re`, python-jsonschema among them,
lets `$` match before a final line feed, so it accepts a value such as `"1984\n"` as an EDTF date.
The checker refuses it, as validators built on ECMA-262 or RE2 regular expressions do, and the
checker is the reference for a profile verdict.

## Validating your records

Given files, the checker reads each one as untrusted input: an object with `envelope` and
`payload`, and optionally `disclosed` and `files` ([Record files](#record-files)). For each file it
prints `PASS` or `FAIL`, then what it found in three kinds, and exits with status 1 when any file
fails:

```text
PASS examples/valid/registry-declaration.sepolia-museum.json
     checked locally: nesting depth, numbers, times and subject-ID rules; schema PRV_REGISTRY_V1.0
     compared with the envelope (taken as given): recordType, subjectId, effectiveAt, version and revision, declaration registry and namespace, declaration publisher against the owner
     not established offline: the owner in effect at the declaration's RecordPublished event, ordered by block, transaction index and log index, and so whether its trust policy counts
     not established offline: that eip155:11155111:0xee91c45a1893fbb45ce8eea170ef05d8d85bb850 holds version 1 of this subject with this content hash, record type, schema and effective time
     not established offline: the version's publisher (the envelope says eip155:11155111:0x87bd1be4fbdef9251c318b4870542217aa2adb68; taken as given)
     not established offline: the release that holds the version, and whether it is sealed and reconciled with its manifest
     not established offline: that the registry registered PRV_REGISTRY_V1.0 with the document hash 0x5bda3734ddc1cdabc2e03a0add24a290c00059142432d7036ee75f953c2a3f14; the checker used its own copy of the schema
```

- **Checked locally** are the checks of the record's own bytes and of the content files it reads.
  They cover the schema, the number, nesting and time rules, the subject-ID rules, a sealed stub
  against its disclosure, an attestation's digest and signature, an observation's interval, and
  content references.
- **Compared with the envelope** are the comparisons between the payload and the values the
  envelope supplies. The checker takes those values as given: an envelope can say anything, so a
  match shows the record agrees with them, not that they are true.
- **Not established offline** are the facts only the registry can establish. The checker reads no
  chain, so it lists them for every record, however much the envelope supplies. They are that the
  registry holds the version with this content hash, who published it, the release and its
  sealing, the owner at a declaration's event, and that the registry registered the schema literal
  with the document hash in [`profile.json`](../profile.json). The checker resolves a schema
  literal to its own copy of the schema, which proves nothing about what a registry registered.

`PASS` means no error in the local checks or the envelope comparisons. It says nothing about the
facts listed as not established offline: a `PASS` on a file you received does not show that the
institution it names published it. [Checking against the chain](#checking-against-the-chain)
gives the reads that do.

Lines starting `not checked CODE:` are checks the checker could not run on this file, each with a
[code](#not-checked-codes). An `expect` field in your file is ignored and noted: it applies only to
the repository's own examples.

Lines starting `note:` never change `PASS`, `FAIL` or the exit status. Three of them name a value
the schema accepts that matches nothing a reader looks up:

- a reference or `caip19` identifier that looks like an `eip155` ERC token in a form the token index
  does not key, such as `eip155:1/ERC721:0x…/1`, which names no token
  ([token-index.md](token-index.md#keys));
- a declaration's `recognized_signers` entry whose Bech32 Bitcoin address is in upper or mixed case,
  which no `bip137` or `bip322` signature's `signer` can equal ([core.md](core.md#tokens-and-accounts));
- the `cid` of content over 1 MiB whose text does not decode to a CIDv1 of 34 to 64 bytes, the sizes
  a registry takes ([core.md](core.md#references)).

With `--vocabulary POLICY`, lines starting `vocabulary CODE:` list what a record lacks against a
vocabulary policy, such as an agent with no ULAN or Wikidata ID. They never change `PASS`, `FAIL` or
the exit status ([vocabularies.md](vocabularies.md)).

Every file gets `PASS` or `FAIL`, whatever it holds, and the files named after it are still
checked. A file over the [input limit](#limits) fails with `INPUT_SIZE`. A file that is not UTF-8
JSON, or nests too deep for Python's parser, fails with `PARSE`. A payload nested past the
profile's limit fails with `DEPTH` before any other check reads it. If a check itself fails on a
file, the file fails with `CHECKER`, never passes. Given a file nested 100,000 deep and then a
payload nested 65 deep, it prints this, with the paths shortened:

```text
FAIL deep.json
     error PARSE: arrays and objects nest too deep to parse; a payload may nest 64 deep
FAIL deep-payload.json
     error DEPTH: $.payload: arrays and objects nest deeper than 64
```

The checker finds times, references and content references by following the schema to the places
it types them. An institution's extension under `ext`, and any object the schema leaves free, such
as an observation's `result`, is read only by the rules for the payload as JSON
([core.md](core.md#extensions)).

## Limits

The work one record file can cause is bounded, so the checker can serve untrusted input:

| Limit | Value | Code when passed |
| --- | --- | --- |
| A record file | 16 MiB, read in one read | `INPUT_SIZE` |
| Nesting in the payload or the disclosed payload | 64 levels ([core.md](core.md#nesting)) | `DEPTH` |
| One content file, read only with `--evidence-dir` and only from inside it | 64 MiB | `CONTENT_PATH` |
| All content files of one record, its disclosed payload's included | 256 MiB | `CONTENT_PATH` |

The report is bounded too. It holds at most 200 entries of each kind and 64 KiB of message text
for one record, counted in UTF-8 bytes, each message cut to 1,000 bytes. The first error of each
code is always kept, so the verdict and the codes survive the cut, and the report says how many
entries it left out. Vocabulary findings share these limits, and the count by code at the end of a
run counts every finding ([vocabularies.md](vocabularies.md#turn-the-checks-on)). A path in
a message keeps at most 240 characters, and a member name or a value it quotes at most 64. The
schema check stops after 200 errors.

Duplicate member names are found in one pass over each object. Building a value's path costs a
bounded amount, whatever its member names. Where a schema offers a choice (`anyOf`, `oneOf`, `not`,
`if`), the checker tests the value against each branch and stops each test at its first error. With
the limits above, the time a record costs therefore grows linearly with its size, times a factor
the schema fixes. Most of the time goes to Keccak-256, which `tools/prv/` computes in pure Python:
a record of 16 MiB, its payload holding 85,000 references, took 45 seconds on Python 3.12.

A `files` entry is a path relative to the record file. These entries fail with `CONTENT_PATH`
before the checker resolves them: an absolute path, a drive (`C:`), a path from a root (`\x`) and a
network share (`\\host\share`, `//host/share`). Checking a record therefore never makes the
system contact another host.

## Checking against the chain

To establish what the checker lists as not established offline, read the registry at one block
`B`, so every answer describes the same state. With the TypeScript package in this repository,
each reader takes `B` as its block number:

1. `checkRegistry(client, registry, {chainId, blockNumber: B})`: the registry's code is a known
   build, by code hash.
2. `readSubjectSummaries(client, registry, [subjectId], B)`: the subject's record type and its
   version count. The registry stores the record type once, on the subject, not on each version.
3. `readVersions(client, registry, subjectId, count, B)`: the version's content hash, schema ID,
   effective time, publisher, release and deletion state. `readAllVersions` returns the same
   fields with each subject's record type already joined.
4. `readRegistrations(client, registry, overview, B)`: the document hash the registry registered
   for the schema literal. Compare it with `profile.json`.
5. `readOwnerLog(client, registry, count, B)`: the owners and when each took over. For a
   declaration, an owner change in the same block as the declaration is ordered by the block's
   `RecordPublished` and `OwnerChanged` logs, by transaction index and then log index
   ([PRV_REGISTRY](families/PRV_REGISTRY.md#who-may-set-trust-policy)).
6. `reconcileRelease(client, registry, releaseId, manifestBytes, B)`: the release that holds the
   version is sealed, and its members match its manifest.

Then build the envelope from those values, with `publisher` and the owner at the version's event,
and run the checker on the record. The checker's local checks and envelope comparisons, together
with these reads, establish the record. A pinned reference to another registry needs the same
reads on that registry.

## Testing this repository

With no files, or with `--self-test`, the checker runs these, and exits with status 1 on any
failure:

1. **Generated files.** `profile.json` and the nine `schemas/PRV_*_V1.3.schema.json`
   equal what `tools/build.py` makes from `schemas/src/` and the canonicalization pages. Each
   schema's document hash in `profile.json` uses the algorithm its canonicalization page names.
2. **Frozen schemas.** Each of the nine `schemas/PRV_*_V1.0.schema.json` still hashes to the
   document hash the earlier Sepolia Museum profile registry registered. Each of the nine
   `schemas/PRV_*_V1.1.schema.json` and the nine `schemas/PRV_*_V1.2.schema.json` still hashes to
   the one the beta.1 Sepolia registry registered. `tools/build.py` lists all three. That
   hash covers the document's RFC 8785 form, which a whitespace or member-order edit keeps, so each
   file's own bytes are pinned by SHA-256 too. Each canonicalization page still has the SHA-256 its
   spec CID carries ([canonicalization-errata.md](canonicalization-errata.md)).
3. **Schema keywords.** Every schema uses only the keywords the checker's validator enforces,
   listed in `tools/prv/schema.py`. A schema with any other keyword fails, so a schema cannot mean
   more than the checker tests. No pattern in a V1.3 schema uses lookahead or lookbehind, which
   validators built on RE2 cannot compile; `tools/build.py` refuses to write one too.
4. **The Sepolia snapshot** in [`examples/sepolia`](../examples/sepolia):
   - five subject IDs, from their preimages, each preimage split into its parts and rebuilt under
     the [subject-ID rules](subject-ids.md#one-preimage-one-split);
   - each digest's hash algorithm against the one its canonicalization page names, with
     `LF_NORMALIZED` read through the registry declaration's alias as `RAW_BYTES_LF`;
   - three digests and CIDs, from copies of the content;
   - the `PUBLIC_DOCUMENT_V1` schema hash;
   - the three registration calls release 2 sent, re-encoded by `tools/prv/abi.py`;
   - release 3's file index: its CID against `rootCid`, its RFC 8785 form, its 702 entries, and
     the entry for the text copied beside it;
   - a file index that is an array, or whose `files` is one, which the file-index check reports
     and never raises on;
   - each `cid` in [`vectors/file-index-cid.json`](../vectors/file-index-cid.json), which an entry
     carries exactly when the file says it is valid, as the TypeScript package's check reads it;
   - the pair check: each canonicalization is flagged with an algorithm its page does not name.
     An alias is read as the literal it maps to, and a literal the profile does not define is
     neither flagged nor passed.
5. **Integer and nesting vectors.** Each token in
   [`vectors/integers.json`](../vectors/integers.json) gets the verdict and canonical form the file
   gives ([Numbers](core.md#numbers)). Each payload in [`vectors/depth.json`](../vectors/depth.json)
   has the depth and verdict the file gives ([Nesting](core.md#nesting)).
6. **Untrusted input.** A file nested 100,000 deep, a payload nested 65 deep, text that is not
   JSON and a file over 16 MiB each fail with their code, and a valid record named after them still
   passes. A check that raises fails each file with `CHECKER`. A record whose envelope supplies
   `publisher` and `owner` still lists the chain facts. With the per-record content limit lowered
   to a few bytes, two content files fail once their sum passes it, and a sealed record's
   disclosed payload counts against the same limit as its stub. A payload with 20,000 malformed
   language tags of three-byte characters lists fewer than 200 vocabulary findings, within 64 KiB
   of UTF-8, in both vocabulary modes, and the count at the end gives all 20,000. A file holding a
   lone surrogate, `\ud800` in JSON, as a member name or in a string, fails with `PARSE`, and
   `--vocabulary-only` skips it; so does a file holding `1e400`. No raw surrogate reaches the
   report. A policy file that names a key twice is refused, an envelope `registry` with a 33-digit
   chain ID fails with `ENVELOPE`, and CID text in upper case or with bits left over decodes to
   nothing.
7. **Family pages.** Each page under `docs/families/` lists every kind its schema allows.
8. **Record and token vectors.** [`vectors/records.json`](../vectors/records.json) holds what the checker
   concludes for every example. A valid one has its subject ID, and the Keccak-256, SHA-256,
   length and CID of its payload's RFC 8785 bytes. An invalid one has its error codes. Both have
   the codes of the checks the checker could not run. The self-test recomputes the file and fails
   if it differs. A second implementation can compare its own results with it.
   [`vectors/tokens.json`](../vectors/tokens.json) holds the tokens each valid example names and
   eleven release manifests whose token maps are right or wrong ([token-index.md](token-index.md)),
   and the self-test recomputes it too. `python profile/tools/check.py --write-vectors` rewrites
   both files after a deliberate change. The V1.3 signature code is tested against published
   vectors. RFC 8032's three Ed25519 signatures verify, and fail with a changed message, key or R,
   or with S raised by the group order. The twelve
   [ed25519-speccheck](https://github.com/novifinancial/ed25519-speccheck) cases get the verdicts
   the [Ed25519 rule](signature-schemes.md#ed25519) gives: 2 to 5 pass, the rest fail. RIPEMD-160
   gives its authors' values. A BIP 173 address decodes and fails with a changed checksum, as a
   Base58Check string does with a changed character. An Ed25519 key of small order is refused. A
   JWS with `alg` `Ed25519` and a COSE_Sign1 with `alg` -19 verify. A JWS header with no `alg`,
   with `alg` `none`, with `b64`, in UTF-16 or nested 100,000 deep is refused, and so is `alg`
   `ES256` from an Ed25519 `did:key`. A COSE header with `crit`, with no `alg`, with `kid` in both
   headers, with `alg` -7 from an Ed25519 `did:key` or with text that is not UTF-8 is refused too.
   So is WebAuthn authenticator data with the attested-credential flag, without the user-verified
   flag, or with extension data and no extension flag, and client data from a cross-origin frame.
   Where a signature over the refused form is valid, made with `@noble/curves` 1.9.1, only the
   rule refuses it, and no verifier raises. The valid JWS and COSE_Sign1 above are refused once
   respelled: the JWS with the unused bits of its signature's Base64url set, and the COSE_Sign1
   with its array head in two bytes. A
   `counterparty:` reference with a 250-character name passes the V1.3 schema and the token
   index's check, and one of 251 fails both, as does an `eip155` chain ID of 33 digits. An ERC-20
   with a token ID fails as a reference and as a `caip19` identifier, and a `did:web` port written
   `%3a` fails.
9. **Vocabulary vectors and policies.** Each form in
   [`vectors/vocabulary.json`](../vectors/vocabulary.json) is accepted or refused as the file says,
   each URI, term, date and language tag there gives the findings it lists, and so does each
   policy. The policies it marks as bad are refused, and the example policies under
   `vocabularies/` load ([vocabularies.md](vocabularies.md)).
10. **JSON-LD contexts.** The seven files under `context/` are JSON-LD 1.1 syntax, and each has a
    term for every field of its version's schemas. The `-r2` and `-r3` contexts and the V1.3 one map
    a set's `members` one triple each. The `-r3` ones and the V1.3 one put the profile's terms under
    the `https://6529.io/provenance/terms/` base, and `docs/json-ld.md` has an anchor for each of
    those terms. The first two files and the `-r2` ones keep the SHA-256 of their bytes
    ([json-ld.md](json-ld.md#what-the-self-test-checks)).
11. **The release downloader.** `tools/fetch_release.py` runs against two gateways the
    self-test starts on 127.0.0.1:
    - It refuses a redirect to the other gateway unless `--allow-origin` names it, and follows one
      within its own origin. It follows a redirect whose 100-byte body would take 20 seconds
      without reading the body. Five redirects in a request pass, and a sixth is refused, as are
      redirects back and forth between the two gateways.
    - A redirect urllib cannot follow skips the record's row, or for the manifest writes nothing,
      and never ends the run with a traceback. The self-test redirects to `http://[::1`, to a host
      and a path that are not ASCII, and to a path with a control character. A manifest that
      hashes to its CID and nests 100,000 arrays deep is refused.
    - A byte budget that fits the run exactly passes, for bodies with and without a stated length.
      One that runs out on the third of three records stops the run without reading that record,
      and says `--max-bytes` must cover the manifest and the next record.
    - The same command then resumes. It checks the records already written, fetches a changed one
      again and removes a stopped write. A resume whose deadline passes while it checks the
      records is not recorded complete, and the records stay.
    - A run into a folder another run holds is refused, and a run after it ends is not.
    - Gateways that send the body, or the status line and headers, one byte every 0.2 seconds are
      stopped by a 1-second time budget.
    - A folder of another manifest, and one with other `.json` files, are refused.
12. **The bootstrap.** `tools/bootstrap.py` builds the calls for every schema version from the
    files. Given a `profile.json` whose hash for one schema differs from the file, it stops before
    it prints a call. A HashRef with an algorithm past 65,535 or a digest of 31 bytes is refused.
13. **Examples.** Each file under `examples/valid` passes. Each file under `examples/invalid` fails
   with the code its `expect` names. The examples may read content files inside `profile/`. All
   nine families have examples under V1.0, V1.1, V1.2 and V1.3. Eleven V1.3
   attestation examples carry signatures under `tezos`, `bip137`, `solana`, `jws`, `cose` and
   `webauthn`, made with `@noble/curves` 1.9.1 from published test keys, and the checker verifies
   each.

## Record files

```json
{
  "envelope": {"registry": "eip155:...", "recordType": "PRV_ENTITY", "schema": "PRV_ENTITY_V1.2",
               "subjectId": "0x...", "version": 1, "effectiveAt": 1785652200,
               "publisher": "eip155:...", "owner": "eip155:..."},
  "payload": {},
  "files": {"0x<sha256>": "relative/path"},
  "disclosed": {}
}
```

`envelope` holds what the registry holds for the version. The checker checks its types and ranges
before using it, and takes its values as given:

| Field | Required | Meaning |
| --- | --- | --- |
| `registry` | yes | The registry, as a lower-case CAIP-10 account ID |
| `recordType` | yes | The record type literal |
| `schema` | yes | The schema literal, such as `PRV_ENTITY_V1.2` |
| `version` | yes | The version number, from 1 to 2^32 - 1 |
| `effectiveAt` | yes | The Unix time, from 1 to 2^64 - 1 |
| `subjectId` | no | Checked against the subject's derivation when present |
| `contentHash` | no | `keccak256:` or `sha256:` and the payload's hash, checked when present |
| `publisher`, `owner` | no | The account that published the version, and the registry's owner at the version's `RecordPublished` event, as CAIP-10 IDs; a registry declaration's trust policy is compared when both are present |
| `label` | no | The on-chain label, at most 256 bytes of UTF-8: the limit from `v1.0.0-beta.2`, and 128 in earlier builds |

`files` maps a content reference's SHA-256 to a path, relative to the record file, of a local copy
of its bytes. A disclosed payload's content references use the same map. `disclosed`, for a sealed
stub, is the full payload held off-chain ([gaps.md](gaps.md#sealed-records)). An example under
`examples/` also has `expect`, either `"valid"` or `{"error": "CODE"}`.

## Error codes

| Code | Failure |
| --- | --- |
| `INPUT_SIZE` | The record file is larger than 16 MiB |
| `PARSE` | The file cannot be read as UTF-8 JSON: a syntax error, a duplicate member name, `NaN`, a number too large for a 64-bit float such as `1e400`, a lone surrogate such as `\ud800`, or nesting too deep for Python's parser |
| `DEPTH` | The payload or the disclosed payload nests arrays and objects more than 64 deep |
| `CHECKER` | A check failed on the file; the file is not accepted, and the message names the fault |
| `ENVELOPE` | An envelope field is missing, has the wrong type or is out of range, such as version 0 or a `recordType` outside `^[A-Z][A-Z0-9_]*$`, or the envelope has a field the checker does not know |
| `SCHEMA_LITERAL` | The envelope names a schema the profile does not define, or one for another record type |
| `SCHEMA` | The payload fails its JSON Schema |
| `NUMBER` | The payload holds a number with a fraction or an exponent, or an integer outside plus or minus 2^53 - 1 |
| `RECORD_TYPE` | `record_type` differs from the envelope |
| `SUBJECT_ID` | The subject ID does not derive from `subject` and `record_type` |
| `SUBJECT_PREIMAGE` | An `ns` with a label `subject` after its first, or a record type outside `^[A-Z][A-Z0-9_]*$`, in the subject or a subject reference |
| `SEALED_SALT` | A sealed stub carries a `salt` |
| `SEALED_STUB` | A V1.1 or V1.2 sealed stub carries an optional field `sealed.public` does not list, or lacks one it lists |
| `SEALED_SCHEMA` | `sealed.schema` is a schema for another record type |
| `SEALED_DIGEST` | The `disclosed` full payload does not hash to `sealed.digest`, lacks a salt or a body, or differs from the stub in a field the stub carries. Values compare as JSON, so `true` and `1` differ at any depth, extensions included. |
| `EFFECTIVE_AT` | `effective_at` differs from the envelope's `effectiveAt` |
| `TIME` | A value the schema types as a time names no real UTC time, such as `2026-02-30T10:00:00Z` |
| `TOKEN_ID` | Under V1.3, a CAIP-19 ID or a reference names an `eip155` ERC token whose ID is above 2^256 - 1, the largest `uint256` |
| `REVISION` | Version 1 with a reason other than `initial` or `migration`, a later version with `initial`, or a `corrects` that is not an earlier version of this subject |
| `PAYLOAD_DIGEST` | The payload's Keccak-256, or for a `sha256:` hash its SHA-256, differs from the envelope's `contentHash` |
| `HASH_PAIR` | The envelope's `contentHash` uses a hash algorithm the payload's canonicalization page does not name: every payload is `RFC8785_JCS`, whose page names Keccak-256, so a `sha256:` hash fails |
| `DECLARATION` | A registry declaration names another registry or namespace |
| `DECLARATION_AUTHORITY` | A registry declaration with trust-policy fields was published by an account other than the owner the envelope gives |
| `OBSERVATION_TIME` | `effective_at` is not `observed_to`, or the interval runs backwards. Under V1.3, an observation whose `observed_to` falls before 1970-01-01T00:00:01Z needs no equality |
| `STATEMENT_DIGEST` | An attestation's digest is not that of its statement |
| `ATTESTATION_CLAIM` | A `PRV_STATEMENT_V2` statement's signed `claim` differs from the record's `kind` |
| `SIGNATURE` | An `eip712` signature does not recover to the signer, a V1.3 signature the checker verifies does not verify, its key does not belong to the signer or its algorithm cannot verify with that key, or `verification.result` disagrees |
| `CONTENT` | A content reference of at most 1 MiB names a CID other than the raw CID of its SHA-256. Or its hash or size differs from the local copy. Or `RAW_BYTES_LF` text has CR, a byte-order mark or bytes that are not UTF-8. |
| `CONTENT_PATH` | A `files` entry is not a file inside the evidence directory, or passes the [content limits](#limits) |
| `REF_DIGEST` | A pinned reference to a Sepolia version names a digest the registry does not hold |

A disclosed full payload gets every check a public record gets, with the record's `files` and
evidence directory; its errors carry the code of the check, with the message prefixed `the
disclosed payload:`. A file with duplicate member names, or with `NaN` or `Infinity`, fails to load
with `PARSE`.

## Not-checked codes

| Code | What could not be checked |
| --- | --- |
| `CONTENT_FILE` | Content with no local copy in `files`, or a copy not read because `--evidence-dir` was not given |
| `CONTENT_CHUNKED` | The CID of content over 1 MiB, which is chunked and needs the bytes and the import settings |
| `SIGNATURE_SCHEME` | A signature the checker does not verify, and its `verification.result`: every scheme but `eip712` before V1.3, and under V1.3 the schemes and forms [signature-schemes.md](signature-schemes.md#the-schemes) names |
| `LEGACY_STATEMENT` | The referent and kind of a V1.0 statement, which its signed bytes do not name |
| `SEALED_UNDISCLOSED` | A sealed body that was not disclosed |
| `SEALED_SCHEMA_UNKNOWN` | A disclosed body whose schema the checker does not have; its commitment was checked |
| `DECLARATION_AUTHORITY` | A declaration's authority, when the envelope lacks `publisher` or `owner` |
| `PINNED_REF` | A pinned reference to a version the checker has no copy of |

## Bootstrap

`tools/bootstrap.py` prints the 21 registration calls as JSON: three `registerCanonicalization`,
nine `registerRecordType` and nine `registerSchema`, each with its literal, ID and calldata. It
registers the V1.3 schemas by default, which the beta.3 Sepolia registry received at block
12,277,164 and the Museum's Ethereum mainnet registry on 11 December 2026. `--schema-version 1.2`
gives the V1.2 calls instead, and `--schema-version 1.1` the V1.1 calls, both of which the beta.1
Sepolia registry received. `--schema-version 1.0` gives the V1.0 calls, which match byte for byte
the calls the earlier Sepolia Museum profile registry received. A schema is
registered by hash and CID, with no document bytes. `--documents` stores each document on-chain
too. On 5 December 2026 `bootstrap.py --documents` gave 74,522 bytes of documents for the nine V1.2
schemas, 70,179 for the V1.1 ones and 95,717 for the V1.3 ones. `--skip LITERAL` leaves out a
literal the target registry already holds, such as `RFC8785_JCS` on an earlier Sepolia test
registry that registered it before the profile.

Each hash and CID comes from `profile.json`, and the script recomputes it from the file first: a
schema document's Keccak-256 and CID from its RFC 8785 bytes, and a spec page's CID from its
bytes. A registered schema's hash must also be the one `tools/build.py` pins. Any difference stops
the script before it prints a call, since a registration cannot change (rule REG-3).

The script sends nothing, reads no chain and holds no key. Every schema document and
canonicalization spec must be retrievable at its CID before the owner signs. Where the CIDs are
pinned is [open question 8](README.md#open-questions).

The bootstrap's ABI encoder is the one the checker tests against release 2's registration calls.
