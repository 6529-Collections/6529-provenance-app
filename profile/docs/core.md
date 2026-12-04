# The payload core

The payload core lets a reader check any profile record the same way, whichever institution
published it: every family carries the same subject, time, revision, status and assertion fields.
Every profile record is a JSON payload, hashed under [`RFC8785_JCS`](canonicalization/RFC8785_JCS.md)
with Keccak-256, and published as one registry version. The fields below are common to all nine
families. Each family's schema adds its `kind` values and the shape of `body`. The core is closed:
a field not in the table below or in the family's body fails validation.

## The version and the payload

The registry holds a version's subject ID, record type, schema ID, content hash, effective time and
locations. The content hash does not commit to the subject or the effective time, so the payload
repeats the parts a reader checks against the registry:

| Registry field | Payload field | Reader's check |
| --- | --- | --- |
| `subjectId` | `subject.ns`, `subject.local_id`, `record_type` | The subject ID derives from them ([subject-ids.md](subject-ids.md)) |
| `recordType` | `record_type` | Equal literals |
| `schemaId` | `record_type`, `profile` | The schema is `<record_type>_V1.2`, or the V1.1 or V1.0 schema for a payload whose `profile` is `PRV_PROFILE_V1.1` or `PRV_PROFILE_V1.0`; [`profile.json`](../profile.json) lists all three |
| `effectiveAt` | `effective_at` | The RFC 3339 time equals the Unix time |
| `version` | `revision.reason` | Version 1 has reason `initial` or `migration`; no later version has `initial` |

A reader that finds a mismatch treats the version as not conforming to the profile. The registry
cannot reject it, because it does not read content. The version's bytes can still match its
digest, so a byte check reports a match: what the mismatch decides is that the record does not
conform. A reader maps no such record and never lets it answer for the subject its payload
names. The exports in this package leave it out and list it with the reason.

## Fields

| Field | Required | Meaning |
| --- | --- | --- |
| `profile` | yes | `PRV_PROFILE_V1.2`; `PRV_PROFILE_V1.1` or `PRV_PROFILE_V1.0` under the earlier schemas |
| `record_type` | yes | The family literal |
| `kind` | yes | One value from the family's list. A subject's kind does not change across its versions; the registry cannot enforce this, so readers check it. |
| `subject` | yes | `{ns, local_id}`, the preimage parts of the subject ID |
| `about` | no | What the record is about, as `{role, ref}` items, the primary first |
| `effective_at` | yes | When the statement takes effect, UTC, `YYYY-MM-DDTHH:MM:SSZ` |
| `revision` | yes | `{reason, summary, corrects}`; see below |
| `status` | yes | `active`, `superseded` or `withdrawn` |
| `superseded_by` | with `superseded` | The subject that replaces this one |
| `assertion` | yes | `{mode, asserted_by, certainty}`; see below |
| `evidence` | per family | Sources, each with an evidence class |
| `lang` | yes | The default language of the record's text, as a [language tag](#language-tags) |
| `visibility` | yes | `public`, or `sealed` ([gaps.md](gaps.md#sealed-records)) |
| `body` | when public | The family's fields |
| `sealed` | when sealed | `{digest, schema, reason, public}` of the full payload held off-chain; `public` lists the optional fields the stub publishes ([gaps.md](gaps.md#what-a-sealed-stub-publishes)) |
| `salt` | no; never in a sealed stub | 16 random bytes as `0x` and 32 hex digits, in a public payload that holds personal or confidential data, and in the full payload of a sealed record ([gaps.md](gaps.md)) |
| `ext` | no | Institution fields, under namespace keys. Nothing a profile reader needs goes here, and the core rules do not read inside it ([Extensions](#extensions)). |

### Revision

A corrected fact and a changed fact look the same on-chain, so `reason` says why this version
exists:

- `initial`: the first version.
- `update`: the thing changed, and the statement follows it.
- `correction`: the previous statement was wrong. Requires `summary` and `corrects`.
- `redaction`: content was removed. Requires `summary` and `corrects`.
- `migration`: the statement moved from another system or schema unchanged in meaning. A subject
  carried into a successor registry keeps its `ns`, so its subject ID, and starts there at version
  1 with this reason.

`corrects` pins the corrected version of the same subject by registry, subject, version and
digest.

### Status

`withdrawn` keeps the record readable and says the institution no longer stands by it. A statement
that turns out wrong is withdrawn or corrected. A deletion on the registry is for content that must
stop being served.

`superseded` says another subject replaces this one, as when a subject moves to a profile family
from an institution's own record type. `superseded_by` names the new subject.

### Assertion

`mode` has no default:

- `asserted`: the institution states it.
- `observed`: measured by a stated method.
- `reported`: someone else said it, and the institution repeats it without endorsing it.
- `inferred`: concluded from other records.
- `disputed`: the institution records the claim and disputes it.

The registry records the key that published a version. `asserted_by` names the people or bodies
inside the institution who stand behind it. `certainty` is `certain`, `probable` or `possible`.

### Evidence

Each item has a `class` and a `ref`, a `content` reference or both. The classes are the 6529
Network Museum's:

| Class | Meaning |
| --- | --- |
| A | Verifiable on a chain |
| B | An authoritative source document |
| C | The institution's own technical verification |
| D | Third-party history |
| E | Interpretation |

## References

A `ref` takes one of three forms:

- A URI or chain identifier, as a string: a CAIP-19 token
  (`eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031`), a CAIP-10 account, an
  `https:` URL, a `doi:`. Hex addresses are lowercase and token IDs decimal.
- A record reference to any registry: `{registry, subject, version, digest}`. `registry` is a
  CAIP-10 account ID. `version` and `digest` come together and pin one statement. Without them the
  reference means the subject's current version, which can change.
- A subject reference inside the same registry: `{record_type, local_id}`, with `ns` when the
  namespace differs from the record's own. A reader derives the subject ID from it. It means
  something only inside the registry that holds the record, so a signed statement, which is read
  outside it, uses the other two forms ([attestations.md](attestations.md)).

A content reference names bytes: `{cid, sha256, bytes, media_type, canonicalization}`. Text
(`text/*`) uses `RAW_BYTES_LF`, everything else `RAW_BYTES`; the V1.1 and V1.2 schemas enforce both, the
V1.0 schemas only the first. Content of at most 1 MiB is one raw block, so its `cid` is the raw
CIDv1 of its `sha256`, and the checker compares the two without the bytes. Content over 1 MiB
has a chunked CID ([file-index.md](file-index.md)), which only the bytes confirm.

## Times

`effective_at` is the institution's time for the statement. The registry stores it as an unsigned
Unix time, never zero. Every time field in the profile, such as `effective_at`, `observed_at` or
an attestation's `issued_at`, is a real UTC calendar time in the form `YYYY-MM-DDTHH:MM:SSZ`, with
seconds from 00 to 59. The schema pattern checks the form, and the checker reports a date such as
`2026-02-30T10:00:00Z` as `TIME`.

A date the record describes, such as a 1938 sale, lives in the body as an
[EDTF](https://www.loc.gov/standards/datetime/) string (`1938-11~`, `1890/1899`, `../1999`).
Under V1.2 the month is 01 to 12, `0X`, `1X` or `XX`, and the day 01 to 31, a digit and `X`, or
`XX`. A season takes the month's place, with no day: `2021-21` is spring 2021, then 22 summer,
23 autumn and 24 winter. The V1.1 and V1.0 schemas take any two digits or `X` as a month or a day.

### The EDTF forms V1.2 accepts

The V1.2 `edtf` pattern accepts a subset of EDTF levels 0 and 1. A date is a year of four digits
or `X`, with an optional leading `-`. After the year come a month and a day, a month alone, a
season or nothing. A full date can add a time, `THH:MM:SSZ`. One qualifier, `?`, `~` or `%`, can
end a date. An interval is two dates joined by `/`, and `..` stands for either end. The pattern
checks the form of each part, with hours from 00 to 29 and seconds from 00 to 69. It checks no
calendar and no clock. Run against the V1.2 schema:

| Value | V1.2 schema | What it means in EDTF |
| --- | --- | --- |
| `1938-11~`, `198X`, `1985-XX-XX`, `2021-0X-3X` | accepted | An approximate month, and dates with unspecified digits |
| `2021-21`, `2021-24` | accepted | Spring and winter 2021 |
| `../1999`, `1984/..` | accepted | An interval with an open start, and one with an open end |
| `2021-02-31` | accepted | No date: February has no 31st |
| `..`, `../..` | accepted | No date: `..` stands for an open end of an interval, and these have a date at neither end |
| `2021-01-01T29:59:69Z`, `2021-12-01T24:00:00Z` | accepted | No time: the clock stops at 23:59:59 |
| `2021-25`, `2021-21-05`, `2021-X2`, `2021-13` | refused | No season past 24, no day after a season, no month whose first digit alone is `X`, no month 13 |
| `1984/`, `1985-04-12/` | refused | Level 1 intervals with an unknown end, which EDTF writes as an empty end |
| `1938-11-05T10:00:00`, `1938-11-05T10:00:00+01:00` | refused | Level 0 times in local time and with an offset |

The optional vocabulary checks report each accepted value above that names no date or time as
`VOCAB_DATE` ([vocabularies.md](vocabularies.md)), and never change a verdict. Making the schema
refuse them, or accept an empty end, changes the V1.2 schemas, which the beta.1 Sepolia registry
has registered. That takes a new literal, such as `PRV_EVENT_V1.3`, registered on chain like the
others. No such literal exists.

## Language tags

`lang`, `content_lang`, `label_lang` and the keys of every language map, such as `label` and
`title`, hold a language tag. The schemas of every version accept the profile's subset of
[BCP 47](https://www.rfc-editor.org/rfc/rfc5646#section-2.1). A tag starts with a primary language
of two or three lowercase letters. Any number of subtags follow, each a `-` and one to eight ASCII
letters and digits. `en`, `en-US`, `zh-Hant-TW` and `de-1996` pass. The pattern does not check the
order or the length of the subtags BCP 47 defines. Run against the V1.2 schema:

| Tag | Schema | BCP 47 |
| --- | --- | --- |
| `en-a` | accepted | Not well-formed: the extension `a` has no subtag after it |
| `en-x` | accepted | Not well-formed: the private-use `x` has no subtag after it |
| `x-private` | refused | A well-formed private-use tag |
| `EN` | refused | Well-formed; BCP 47 tags ignore case |

The optional vocabulary checks report a tag the schema accepts that is not well-formed BCP 47 as
`VOCAB_LANG`. A schema that follows the BCP 47 grammar takes a new literal too.

## Vocabulary terms

From V1.2, a record can classify what it describes with terms from a shared vocabulary. A term is
a URI. A Getty Art & Architecture Thesaurus (AAT) term is `http://vocab.getty.edu/aat/` and its
numeric ID, as in `http://vocab.getty.edu/aat/300033618` for paintings. A term of another
vocabulary, such as a Wikidata entity, is any `http` or `https` URI. A list of terms holds 1 to 64
distinct URIs.

The schema refuses a term that starts `http://vocab.getty.edu/aat/` or
`https://vocab.getty.edu/aat/` in any other form, such as a label in place of the ID or `https`.
It accepts other AAT addresses, such as Getty's page `https://vocab.getty.edu/page/aat/paintings`
or the host in upper case, and an `http` or `https` URI with no host, such as
`https:///classification`. The optional vocabulary checks report these
([vocabularies.md](vocabularies.md#uris-and-terms)). Making the schema refuse them changes the
registered V1.2 schemas, so it takes a new literal.

| Field | Where | Says |
| --- | --- | --- |
| `classified_as` | A `PRV_ENTITY` body | What the thing is: a painting, a work of generative art, a photographer |
| `materials` | A `PRV_ENTITY` body | What it is made of |
| `techniques` | A `PRV_ENTITY` body | How it was made |
| `role_classified_as` | Every agent role: `created_by`, `participants`, `decided_by`, `authors`, `holders`, `observer`, `asserted_by` | The role, next to the record's own `role` word |

Every one is optional. The `kind` and `role` words stay required, so a reader that knows no
vocabulary still reads the record. The checker checks a term's form; it does not look terms up.
Each family page says what `effective_at` means for it.

## Numbers

A payload number is an integer between -(2^53 - 1) and 2^53 - 1, written without a fraction or an
exponent. JavaScript reads a JSON number as a 64-bit float, which holds every integer in that range
exactly and rounds larger ones, so 9007199254740993 would hash differently in JavaScript and in
Python. A larger quantity or an identifier, such as a token ID, goes in a string. The rule holds
for the whole payload, extensions included, and for every version of the profile. The checker
applies it to V1.0 records too, and the 589 V1.0 records on the earlier Sepolia Museum profile
registry meet it. From V1.1, the schemas also state it, and bound some fields more narrowly: a `version` is at most
2^32 - 1, as the registry stores it.
[`vectors/integers.json`](../vectors/integers.json) lists the boundary tokens, the adjacent values
and the exponent forms, with the verdict and canonical form for each; the checker and the
TypeScript package both test them.

## Nesting

Arrays and objects in a payload nest at most 64 deep. The payload object is depth 1, an array or
object inside it depth 2, and so on; a string, number, boolean or null adds no depth. The rule
holds for the whole payload, extensions included, and for every version of the profile. JSON
parsers stop at different depths, which depend on the language, its version and the stack: the
TypeScript package's parser stops past 512. A limit well below where parsers stop gives every
implementation the same verdict on the same bytes. The profile's examples and its Sepolia snapshot
nest at most 6 deep. The checker reports a deeper payload as
`DEPTH`, and the package's `parseProfileJson` refuses it.
[`vectors/depth.json`](../vectors/depth.json) holds payloads at the limit and one level past it,
with arrays, objects, both alternating and the extra level inside `ext`; the checker and the
TypeScript package both test them.

## Extensions

`ext` holds an institution's own fields under namespace keys, such as
`"6529networkmuseum": {...}`. The core rules treat its contents as opaque: a time field, a
reference or a content reference inside `ext` is not checked as one, so two readers agree on a
record whatever its extensions hold. The same holds for any object the schema leaves free, such
as an observation's `result` and `environment`: a reader finds times, references and content
references by following the schema to the places it types them, never by a member's name. Only the rules for the payload as JSON apply inside `ext`:
member names are unique, numbers follow [Numbers](#numbers), nesting follows
[Nesting](#nesting), and the bytes hash under `RFC8785_JCS` with the rest of the payload.

The toolkit's IIIF, Linked Art, LIDO and PREMIS exports leave `ext` out. A field there means what
one institution says it means, and a second reader has no rule to map it by. A fact for an export
to carry goes in a profile field: [recording.md](recording.md) gives the fields for a price
paid, a Safe's signers and an essay.
