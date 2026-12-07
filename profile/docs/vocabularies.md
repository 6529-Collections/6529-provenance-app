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

Digits are ASCII digits, 0 to 9; a digit of another script, such as the full-width `５`, makes a
value malformed. In an identifier or a reference, the checks accept a Getty URI with `https` too,
and in the `/page/` form Getty serves to browsers. A V1.2 vocabulary term uses the one form the schema
declares ([URIs and terms](#uris-and-terms)). The three Getty examples resolve to the names
beside them on Getty's SPARQL endpoint, checked on 28 November 2026.

An ID goes in two places:

- in a `PRV_ENTITY`'s `identifiers`, as `{"scheme": "ulan", "value": "500012368"}`;
- as the URI of any reference: a creator's `agent`, an event's `where`, a relation's `source` or
  `target`, an `about` entry, an evidence item's `ref`. A ULAN URI there names the artist
  directly.

The checks find references, terms, dates and language tags by following the record's schema to
the places it types them, in the whole payload, `about` and `evidence` included. They read
nothing under `ext`, and nothing in an object the schema leaves free, such as an observation's
`result`. A payload is read with the schema its `profile` names, and one with no known `profile`
with its record type's V1.2 schema.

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

Each file's findings are listed within the report limits of one record
([conformance.md](conformance.md#limits)): 200 entries and 64 KiB of message text, counted in
UTF-8 bytes. The count by code at the end counts every finding, listed or not, and each file says
how many it left out. With a policy that checks accession numbers, the checker reads the files
twice: once for the subject keys the accession check needs, then one file at a time for the
checks. It holds no more than one payload at a time.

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
| `licence` | URI prefixes, each ending in `/`: `["https://creativecommons.org/"]`. A prefix is matched as text, so `https://x.org` would also match `https://x.org.example` | `VOCAB_LICENCE`: a `PRV_RIGHTS` record of kind `licence` has no `licence.uri`, or one under none of the prefixes |

With any policy, four checks of form run too:

| Finding | What it reports |
| --- | --- |
| `VOCAB_ID_SHAPE` | An identifier of a recognized scheme, or a reference or V1.2 term on Getty's or Wikidata's host, not in its scheme's form ([URIs and terms](#uris-and-terms)) |
| `VOCAB_URI` | An `http` or `https` reference or term with no host, a port that is not a number up to 65535, or a character RFC 3986 allows nowhere in a URI |
| `VOCAB_DATE` | An EDTF date the V1.2 schema accepts that names no date or time, such as `..`, `2021-02-31`, `2021-01-01T29:59:69Z` or `1985-XX-XXT12:00:00Z` ([core.md](core.md#the-edtf-forms-v12-accepts)) |
| `VOCAB_LANG` | A language tag the schema accepts that is not well-formed BCP 47, such as `en-a` ([core.md](core.md#language-tags)) |

A malformed ID does not count towards `authority` or `token`, and a term in another AAT form does
not count as `aat` towards `classification` or a role's concept.

## URIs and terms

A reference or a term on Getty's host, `vocab.getty.edu`, whose path names AAT, ULAN or TGN is
checked against that vocabulary's form. The checks compare the host and the path in any case, and
with or without `/page/`, so `http://VOCAB.getty.edu/aat/300033618` and
`https://vocab.getty.edu/page/aat/paintings` are both read as AAT:

| Where | Accepted form | Example |
| --- | --- | --- |
| A reference, such as `agent` or an `about` entry's `ref` | `http` or `https`, with or without `/page/`, and the scheme's ID | `https://vocab.getty.edu/page/ulan/500012368` |
| A V1.2 term in `classified_as`, `materials`, `techniques` or `role_classified_as` | `http://vocab.getty.edu/`, the vocabulary, `/` and the ID | `http://vocab.getty.edu/aat/300033618` |

Any other form gets `VOCAB_ID_SHAPE`: `https` or `/page/` in a term, a host or a vocabulary in
upper case, a port, a label in place of the ID, or digits of another script. A URI on Getty's host
naming another vocabulary, such as CONA, is not checked. A reference or a term on
`www.wikidata.org` or `wikidata.org` is an item's `/entity/` or `/wiki/` URI, with a `Q` ID.

The V1.2 schema refuses only a term under `http://vocab.getty.edu/aat/` or
`https://vocab.getty.edu/aat/` that is not the accepted form, and checks no host
([core.md](core.md#vocabulary-terms)). These checks apply the stricter reading without changing
a verdict. Putting it in the schema changes the V1.2 schemas, which the beta.1 Sepolia registry
has registered, so it takes a new literal, such as `PRV_ENTITY_V1.3`, and its registration on
chain.

An entity is accessioned when a `PRV_DECISION` of kind `accession` with outcome `accessioned` names
it in `about`, or names a set it is a member of. The checks match a subject by its namespace,
record type and local ID. A reference without `ns`, in `about` or in a set's `members`, names a
subject in the referring record's own namespace ([core.md](core.md#references)), so `W1` in two
namespaces is two entities. With `--vocabulary-only`, a decision that names an entity none of the
files holds gets a note.

A sealed stub has no public body, so only the four checks of form run on it, on the fields it
publishes, such as `about`.

Two policies come with the profile:

- [`authorities.json`](../vocabularies/authorities.json): agents, groups and places name a Getty or
  Wikidata record, works and objects name their token, and accessioned entities carry an accession
  number.
- [`6529-network-museum.json`](../vocabularies/6529-network-museum.json): the same, plus the 6529
  Network Museum's accession-number pattern, its four agent roles (`artist` and `author` mapped to
  AAT), and licences under Creative Commons or RightsStatements.org.

## The Museum's catalog

Release 2 of the Sepolia Museum registry `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03` holds the
Museum's 589 records under V1.2. [`tools/fetch_release.py`](../tools/fetch_release.py) downloads a
release's records by the CIDs its manifest lists, and keeps each only if its bytes match the row's
CID and digest:

```sh
python profile/tools/fetch_release.py bafkreigf6ylp2egyomdgi5eaxbpj2mibo2s4u4zdhmu7fmnszgvyi2c3i4 museum-release-2
python profile/tools/check.py --vocabulary-only profile/vocabularies/6529-network-museum.json museum-release-2
```

On 29 November 2026 the download kept 589 of 589 records from `https://media.6529.io/ipfs/`, and
the two policies found:

| Code | `authorities.json` | `6529-network-museum.json` | What it means |
| --- | ---: | ---: | --- |
| `VOCAB_AUTHORITY` | 35 | 35 | 33 agents and 2 groups name no ULAN or Wikidata record |
| `VOCAB_TOKEN` | 16 | 16 | 16 of the 29 works, `6529NM-W-0008` to `6529NM-W-0023`, name no token |
| `VOCAB_LICENCE` | | 0 | Every licence names its URI |
| `VOCAB_ACCESSION` | 0 | 0 | The 10 accessioned entities all carry an accession number in the Museum's pattern |
| `VOCAB_ROLE` | | 0 | Every role is one of the four the policy lists |
| `VOCAB_ID_SHAPE`, `VOCAB_URI`, `VOCAB_DATE`, `VOCAB_LANG` | 0 | 0 | |

Release 1 holds the same catalog as 589 V1.1 records, under the manifest
`bafkreify54kj6vsc2c4kediv4ryl2orwu24zxywr7mu3qddm7nt7jxdqxe`. On the same day,
`6529-network-museum.json` gave 64 findings on it: 47 `VOCAB_AUTHORITY`, 16 `VOCAB_TOKEN`, and 1
`VOCAB_LICENCE` for `6529NM.2026.003.RIGHTS.01`, which names CC BY-NC 4.0 without its URI. Release 2
names 12 more agents and groups by an authority, and gives that licence its URI.

The gateway is untrusted. `fetch_release.py` follows at most 5 redirects in a request, each only
to the gateway's own origin or to an origin given with `--allow-origin`, and reads no redirect's
body. It refuses a record over 16 MiB and a manifest over 64 MiB. The whole run stops when it has
read 1 GiB of response bodies or spent an hour, or the limits `--max-bytes` and `--max-seconds`
give:

- The time limit is one deadline. A request ends when it passes, whatever the request is waiting
  for: a name lookup, a connection, headers or the body. The run checks it again before each
  record and before it records the run complete, so a run past it is never recorded complete.
- The byte limit counts every body byte read, the manifest's included. A response that states its
  length is refused before its body is read if the body does not fit. For a response of unknown
  length, the run reads up to the limit and then one more byte, never kept, to tell whether the
  body has ended.

Each record is written to a temporary file and renamed into place, and `.fetch-release-state` in
the folder names the manifest and whether the run completed. While a run writes, it holds an
operating-system lock on `.fetch-release-lock` in the folder, and a second run into the same
folder is refused. The system drops the lock when the run ends, however it ends. The same
command, run again after a stop, resumes: it checks each record already in the folder against its
row's CID and digest, keeps the ones that match and fetches the rest. Each run reads the manifest
again, so `--max-bytes` has to cover the manifest and at least the next record still to fetch.
Raising it keeps the records already written. The tool refuses a folder that holds `.json` files
with no state for the same manifest, so two releases never mix.

The manifest CID is release 2's `manifestCid`, from the contract repository's
[deployments page](https://github.com/6529-Collections/6529-provenance/blob/main/docs/deployments.md).
`fetch_release.py` reads no chain state: that the manifest belongs to the release is what the
package's `reconcileRelease` checks.

## Vectors

[`vectors/vocabulary.json`](../vectors/vocabulary.json) holds the forms each scheme accepts and
refuses, and the findings for single references, terms, dates and language tags. It holds policies
with the findings they give on small sets of payloads, among them references in `about`, a sealed
stub and an observation's free `result`, and policies the checker refuses.
`python profile/tools/check.py` runs them in its self-test, with both example policies.
