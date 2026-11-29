# Vocabularies

A museum's collection system already names its artists, places and concepts by Getty and Wikidata
IDs, and its works by accession number. A profile record carries the same IDs, so a reader can join
it with Getty's or Wikidata's data about the same artist or place. The checker measures a set of
records against a vocabulary policy: which entities must name an authority record, which works
must name their token, which roles and licences the institution uses. The checks are optional. They
run only when a policy is given, and their findings never change whether a record conforms to the
profile.

## The schemes the checks recognize

| Scheme | Names | Forms | Example |
| --- | --- | --- | --- |
| `ulan` | A person or group in the Getty Union List of Artist Names | `500` and 6 digits, or `http://vocab.getty.edu/ulan/` and the ID | `500012368`, Mary Cassatt |
| `aat` | A concept in the Getty Art & Architecture Thesaurus | `300` and 6 digits, or `http://vocab.getty.edu/aat/` and the ID | `300025103`, artists (visual artists) |
| `tgn` | A place in the Getty Thesaurus of Geographic Names | 7 digits, the first not 0, or `http://vocab.getty.edu/tgn/` and the ID | `7007567`, New York |
| `wikidata` | A Wikidata item | `Q` and a number, or `http://www.wikidata.org/entity/` or `https://www.wikidata.org/wiki/` and the ID | `Q42` |
| `caip19` | A token on any chain, in the CAIP-19 form | `chain/namespace:reference`, and for one token `/token-id` | `eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031`, CENTURY #31 |
| `accession_number` | The institution's own accession number | Any text, or what the policy's pattern allows | `6529NM.2026.001.01` |

A Getty URI is accepted with `https` too, and in the `/page/` form Getty serves to browsers. The
three Getty examples resolve to the names beside them on Getty's SPARQL endpoint, checked on
28 November 2026.

An ID goes in two places:

- in a `PRV_ENTITY`'s `identifiers`, as `{"scheme": "ulan", "value": "500012368"}`;
- as the URI of any reference: a creator's `agent`, an event's `where`, a relation's `source` or
  `target`, an `about` entry. A ULAN URI there names the artist directly.

The V1.1 schemas have no field for a work type, a material or a technique. An institution that
records them puts them in `ext`, which the core rules do not read, and neither do these checks.
Roles are tokens such as `artist`; a policy maps each to its AAT concept.

## Turn the checks on

```sh
python profile/tools/check.py --vocabulary profile/vocabularies/authorities.json my-record.json
python profile/tools/check.py --vocabulary-only profile/vocabularies/authorities.json records/
```

`--vocabulary POLICY` adds the vocabulary findings to each record's usual report, as lines that
start with `vocabulary`, and prints a count by code at the end. `--vocabulary-only POLICY` runs only
these checks, on record files or bare payloads, and lists only the files with findings. A folder
stands for the `.json` files in it. A finding never changes a `PASS` or `FAIL`, or the exit
status. `--vocabulary-only` exits with status 1 only when a file cannot be read. The accession
check reads all the files given together, so pass a whole release to check it.

The checker refuses a policy with an unknown key, an unknown scheme or kind, a pattern that is not
a regular expression, or a role mapped to something other than an AAT ID, and exits with status 2.
A typo never turns a check off without a word.

## The policy

A policy is a JSON object. Each key turns one check on; leave a key out to leave its check off.

| Key | Value | Finding |
| --- | --- | --- |
| `policy` | `"PRV_VOCABULARY_POLICY_V1"`, required | |
| `description` | Text for people | |
| `authority` | `PRV_ENTITY` kinds, each mapped to the schemes that satisfy it: `{"agent": ["ulan", "wikidata"]}` | `VOCAB_AUTHORITY`: an entity of a listed kind has no identifier from its schemes |
| `token` | `{"kinds": ["work", "object"]}` | `VOCAB_TOKEN`: an entity of a listed kind has no `caip19` identifier |
| `accession_number` | `{}`, or `{"pattern": REGEX}` | `VOCAB_ACCESSION`: an accessioned entity has no `accession_number` identifier, or one the pattern does not match |
| `classification` | `PRV_ENTITY` kinds, each mapped to the term schemes that satisfy it: `aat`, `wikidata` or `uri`, any other URI. `{"work": ["aat"]}` | `VOCAB_CLASSIFICATION`: an entity of a listed kind has no `classified_as` term of those schemes (V1.2) |
| `roles` | Each allowed role mapped to its AAT ID or URI, or to `null` when AAT has no concept for it | `VOCAB_ROLE`: a role in `created_by`, `participants`, `decided_by`, `authors`, `holders` or `observer` is not in the list, or a V1.2 role whose `role_classified_as` lacks the AAT concept the policy maps it to |
| `licence` | URI prefixes: `["https://creativecommons.org/"]` | `VOCAB_LICENCE`: a `PRV_RIGHTS` record of kind `licence` has no `licence.uri`, or one under none of the prefixes |

With any policy, `VOCAB_ID_SHAPE` reports an identifier of a recognized scheme, or a reference URI
or V1.2 term on Getty's or Wikidata's host, that does not have its scheme's form. A malformed ID does not count
towards `authority` or `token`.

An entity is accessioned when a `PRV_DECISION` of kind `accession` with outcome `accessioned` names
it in `about`, or names a set it is a member of. With `--vocabulary-only`, a decision that names an
entity none of the files holds gets a note.

A sealed record has no public body, so the checks skip it.

Two policies come with the profile:

- [`authorities.json`](../vocabularies/authorities.json): agents, groups and places name a Getty or
  Wikidata record, works and objects name their token, and accessioned entities carry an accession
  number.
- [`6529-network-museum.json`](../vocabularies/6529-network-museum.json): the same, plus the 6529
  Network Museum's accession-number pattern, its four agent roles (`artist` and `author` mapped to
  AAT), and licences under Creative Commons or RightsStatements.org.

## The Museum's catalog

Release 1 of the Sepolia Museum registry `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03` holds 589
records. [`tools/fetch_release.py`](../tools/fetch_release.py) downloads a release's records by the
CIDs its manifest lists, and keeps each only if its bytes match the row's CID and digest:

```sh
python profile/tools/fetch_release.py bafkreify54kj6vsc2c4kediv4ryl2orwu24zxywr7mu3qddm7nt7jxdqxe museum-release-1
python profile/tools/check.py --vocabulary-only profile/vocabularies/6529-network-museum.json museum-release-1
```

On 28 November 2026 the download kept 589 of 589 records, and the two policies found:

| Code | `authorities.json` | `6529-network-museum.json` | What it means |
| --- | ---: | ---: | --- |
| `VOCAB_AUTHORITY` | 47 | 47 | 44 agents and 3 groups name no ULAN or Wikidata record |
| `VOCAB_TOKEN` | 16 | 16 | 16 of the 29 works, `6529NM-W-0008` to `6529NM-W-0023`, name no token |
| `VOCAB_LICENCE` | | 1 | `6529NM.2026.003.RIGHTS.01` names CC BY-NC 4.0 without its URI |
| `VOCAB_ACCESSION` | 0 | 0 | The 10 accessioned entities all carry an accession number in the Museum's pattern |
| `VOCAB_ROLE` | | 0 | Every role is one of the four the policy lists |
| `VOCAB_ID_SHAPE` | 0 | 0 | |

The gateway is untrusted. `fetch_release.py` follows a redirect only to the gateway's own origin
and to each origin given with `--allow-origin`. The whole run stops when it has read 1 GiB or
spent an hour, or the limits `--max-bytes` and `--max-seconds` give. It refuses a record over
16 MiB and a manifest over 64 MiB. Each record is written to a temporary file and renamed into
place, and `.fetch-release-state` in the folder names the manifest and whether the run completed.
The same command, run again after a stop, resumes: it checks each record already in the folder
against its row's CID and digest, keeps the ones that match and fetches the rest. It refuses a
folder that holds `.json` files with no state for the same manifest, so two releases never mix.

The manifest CID is release 1's `manifestCid`, from the contract repository's
[deployments page](https://github.com/6529-Collections/6529-provenance/blob/main/docs/deployments.md).
`fetch_release.py` reads no chain state: that the manifest belongs to the release is what the
package's `reconcileRelease` checks.

## Vectors

[`vectors/vocabulary.json`](../vectors/vocabulary.json) holds the forms each scheme accepts and
refuses, policies with the findings they give on small sets of payloads, and policies the checker
refuses. `python profile/tools/check.py` runs them in its self-test, with both example policies.
