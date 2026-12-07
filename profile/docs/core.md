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
| `schemaId` | `record_type`, `profile` | The schema is `<record_type>_V1.2`, or the V1.1 or V1.0 schema for a payload whose `profile` is `PRV_PROFILE_V1.1` or `PRV_PROFILE_V1.0`, or the V1.3 schema for `PRV_PROFILE_V1.3`; [`profile.json`](../profile.json) lists all four |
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
| `profile` | yes | `PRV_PROFILE_V1.2`; `PRV_PROFILE_V1.1` or `PRV_PROFILE_V1.0` under the earlier schemas, `PRV_PROFILE_V1.3` under the V1.3 ones |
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
has a chunked CID ([file-index.md](file-index.md)), which only the bytes confirm. No schema up to
V1.3 bounds the length of `cid` or decodes it. The checker notes a chunked `cid` that is not CIDv1
text of 34 to 64 bytes, the file index's rule, and the note leaves the verdict as it is. Refusing
it in the schema takes a new literal.

## Tokens and accounts

The V1.3 schemas ([V1.3](README.md#v13)) take accounts on any chain and two
token forms, and give each one written form:

| Form | Where | V1.3 rule | Example |
| --- | --- | --- | --- |
| CAIP-10 account | A declaration's `recognized_signers`, an attestation's `signer` | `namespace:reference:address` as [CAIP-10](https://standards.chainagnostic.org/CAIPs/caip-10) gives it; an `eip155` address in lower case | `tezos:NetXdQprcVkpaWU:tz1MJx9vhaNRSimcuXPK2rW4fLccQnDAnVKJ` |
| Ethereum account | A declaration's `registry`, `keys`, `predecessor` and `successor`; a record reference's `registry` | `eip155:`, a chain ID and a lower-case address | `eip155:1:0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266` |
| DID | `recognized_signers`; the `signer` of the `jws`, `cose` and `webauthn` schemes | `did:web:` and a domain, with a port written `%3A` and the number, or `did:key:z` and Base58 | `did:key:z6MkwSD8dBdqcXQzKJZQFPy2hh2izzxskndKCjdmC2dBpfME` |
| CAIP-19 token | A reference; an identifier of scheme `caip19` | [CAIP-19](https://standards.chainagnostic.org/CAIPs/caip-19); an ERC-20, ERC-721 or ERC-1155 address in lower case, with a decimal token ID for an ERC-721 or ERC-1155 and none for an ERC-20 | `eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031` |
| Counterparty asset | A reference | `counterparty:` and the asset's name | `counterparty:RAREPEPE` |
| Counterparty asset | An identifier of scheme `counterparty` | The asset's name | `RAREPEPE` |

A registry is a `ProvenanceRegistry` contract on an EVM chain, so the fields that name a registry
or its keys stay Ethereum accounts. The signer of a statement can hold its key on any chain
([signature-schemes.md](signature-schemes.md)).

An `eip155` address is written in lower case, from V1.2 on, so one account has one form. The
`eip155` CAIP-10 namespace page asks implementers for EIP-55 checksum case, and wallets and CAIP-122
sign-in write it, so the profile departs from that page on purpose. A reader lower-cases a wallet's
CAIP-10 account before it compares it with a record. Signers match as exact strings. A
declaration's `recognized_signers` entry names a signature's `signer` only when the two strings are
the same, so a Bech32 Bitcoin address is written in lower case there, as the `bip137` and `bip322`
schemes require.

Counterparty assets are issued on Bitcoin, and the Rare Pepes are among them. An asset's name
follows the Counterparty protocol ([assets](https://docs.counterparty.io/docs/advanced/protocol/)).
A named asset is 4 to 12 upper-case Latin letters and does not start with `A`. A numeric asset is
`A` and an integer from 26^12 + 1 to 2^64 - 1. A subasset is its parent's name, a period and more,
at most 250 characters in all, from letters, digits and `.-_@!`, with no two periods together and
none at the end. The schema checks that form, and a numeric asset's 17 to 20 digits, and leaves its
range to the protocol. `counterparty:` is the profile's prefix: it is not a registered URI scheme or
a CAIP namespace. A reference that starts with it names a Counterparty asset on Bitcoin mainnet.

Run against the V1.3 schemas:

| Value | As | V1.3 schema |
| --- | --- | --- |
| `bip122:000000000019d6689c085ae165831e93:128Lkh3S7CkDTBZ8W7BbpsN3YYizJMp8p6` | A CAIP-10 account | accepted |
| `cosmos:cosmoshub-3:cosmos1t2uflqwqe0fsj0shcfkrvpukewcw40yjj6hdc0` | A CAIP-10 account | accepted |
| `eip155:1:0xF39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | A CAIP-10 account | refused: an `eip155` address in mixed case |
| `hedera:mainnet/nft:0.0.55492/12`, the CAIP-19 specification's own example | A `caip19` identifier | accepted |
| `eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/0x1` | A `caip19` identifier | refused: a token ID in hex |
| `RAREPEPE`, `A95428956661682177`, `RAREPEPE.card_1` | A `counterparty` identifier | accepted |
| `APEPE`, `XCP`, `rarepepe`, `RAREPEPE..x` | A `counterparty` identifier | refused |

A reference keeps the V1.2 form, `^[a-z][a-z0-9+.-]*:[!-~]+$`, and adds two rules: an `eip155`
ERC token's CAIP-19 ID in the form above, and a `counterparty:` reference with a valid name. A
CAIP-10 account in a reference, such as an agent, keeps the looser V1.2 form.

An `eip155` chain ID has at most 32 digits, as CAIP-2 bounds a chain reference, and an ERC token
ID at most 78, with no leading zero, as CAIP-19 bounds a token ID. ERC-721 and ERC-1155 give a
token ID the type `uint256`, whose largest value, 2^256 - 1, also has 78 digits. The pattern checks
the form, and in a V1.3 record the checker reports a larger ID, such as 2^256, as `TOKEN_ID`.

## Times

`effective_at` is the institution's time for the statement. The registry stores it as an unsigned
Unix time, never zero, so an `effective_at` falls after 1 January 1970. Every time field in the
profile, such as `effective_at`, `observed_at` or an attestation's `issued_at`, is a real UTC
calendar time in the form `YYYY-MM-DDTHH:MM:SSZ`, with seconds from 00 to 59. The schema pattern
checks the form, and the checker reports a date such as `2026-02-30T10:00:00Z` as `TIME`.

A date the record describes, such as a 1938 sale, lives in the body as an
[EDTF](https://www.loc.gov/standards/datetime/) string (`1938-11~`, `1890/1899`, `../1999`).
Under V1.2 the month is 01 to 12, `0X`, `1X` or `XX`, and the day 01 to 31, a digit and `X`, or
`XX`. A season takes the month's place, with no day: `2021-21` is spring 2021, then 22 summer,
23 autumn and 24 winter. The V1.1 and V1.0 schemas take any two digits or `X` as a month or a day.
An event and a relation date themselves this way. Under V1.3, a decision does too, in
`body.when`, so a museum that migrates an older register dates each act, however long ago
([PRV_DECISION](families/PRV_DECISION.md)).

### The EDTF forms V1.2 accepts

The V1.2 `edtf` pattern accepts a subset of EDTF levels 0 to 2. A date is a year of four digits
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
| `1985-XX-XXT12:00:00Z`, `19XX-04-12T12:00:00Z` | accepted | No date and time: EDTF gives a time only to a complete date |

The optional vocabulary checks report each accepted value above that names no date or time as
`VOCAB_DATE` ([vocabularies.md](vocabularies.md)), and never change a verdict. The V1.2 schemas,
which the beta.1 Sepolia registry has registered, keep these forms. A registered schema stays as it
is, so a form that names no date would stay valid under it for good.

The V1.3 `edtf` pattern refuses three of them: `..` alone, `../..`, and a time past 23:59:59, with
hours from 00 to 23 and seconds from 00 to 59. `..` still stands for one end of an interval whose
other end is a date, as in `../1999` and `1984/..`. V1.3 still takes `2021-02-31`, which only a
calendar check catches, and a time on a date with unspecified digits, and still refuses the empty
end. Run against the V1.2 and V1.3 schemas:

| Value | V1.2 | V1.3 |
| --- | --- | --- |
| `../1999`, `1984/..`, `2021-01-01T23:59:59Z` | accepted | accepted |
| `..`, `../..` | accepted | refused |
| `2021-01-01T29:59:69Z`, `2021-12-01T24:00:00Z`, `2021-01-01T23:59:60Z` | accepted | refused |
| `2021-02-31` | accepted | accepted |
| `1985-XX-XXT12:00:00Z` | accepted | accepted |
| `1984/`, `/2006` | refused | refused |

### Sub-year groupings in V1.3

The V1.3 `edtf` pattern takes every sub-year code EDTF defines, 21 to 41
([EDTF](https://www.loc.gov/standards/datetime/), 4 February 2019). Codes 21 to 24 are EDTF level
1, and V1.3 takes them where V1.2 does. Codes 25 to 41 are level 2, which defines them as a whole
value only: a year of four digits, a hyphen and the code, as in `2021-33`. It shows no qualified
form of them and no interval. V1.3 takes them in that form alone, with no qualifier, no `X` in the
year and not as the end of an interval.

| Code | Meaning |
| --- | --- |
| 21, 22, 23, 24 | Spring, summer, autumn, winter |
| 25, 26, 27, 28 | Spring, summer, autumn, winter, Northern Hemisphere |
| 29, 30, 31, 32 | Spring, summer, autumn, winter, Southern Hemisphere |
| 33, 34, 35, 36 | Quarters 1 to 4, of three months each |
| 37, 38, 39 | Quadrimesters 1 to 3, of four months each |
| 40, 41 | Semesters 1 and 2, of six months each |

The rest of the pattern is V1.2's, less the three forms above that name no date or time
([The EDTF forms V1.2 accepts](#the-edtf-forms-v12-accepts)). Run against the V1.2 and V1.3
schemas:

| Value | V1.2 | V1.3 |
| --- | --- | --- |
| `2021-21`, `2021-24`, `2021-21~` | accepted | accepted |
| `2021-25`, `2021-29`, `2021-33`, `2021-37`, `2021-40`, `2021-41`, `-0500-40` | refused | accepted |
| `2021-41~`, `2021-29/2022-32`, `../2021-41`, `XXXX-33`, `1X2X-25` | refused | refused |
| `2021-20`, `2021-42`, `2021-25-05` | refused | refused |

A season of 21 to 24 names no hemisphere, and the Northern and Southern codes do. A reader that
turns a code into months uses the hemisphere the code names. The toolkit's Linked Art, LIDO and
PREMIS exports read a season with a hemisphere, 25 to 32, as a meteorological season of whole
months, and IIIF lists the date as written. The northern spring is
March to May, the southern spring September to November, and the northern winter and the
southern summer each run from December to the end of the next February ([linked-art.md](../../docs/standards/linked-art.md)). The exports read the codes 25
to 41 in V1.3 records only.

### Dates as recorded

Under V1.3, each EDTF date can carry the date as its source wrote it, in a language
map beside it. The maps are an entity's `date_as_recorded`, the `when_as_recorded` of an event, a
relation and a decision, and a rights record's `valid_as_recorded`. EDTF holds Gregorian dates. A
date as recorded keeps what a register, an inscription or a ledger says, in any calendar and
language:
`{"ja": "昭和十三年"}` beside `1938`, or `{"en": "5th November 1938"}` beside `1938-11-05`. The
language tag can name a calendar with the Unicode extension of
[RFC 6067](https://www.rfc-editor.org/rfc/rfc6067), as `ar-u-ca-islamic` does. The schema
requires the EDTF date when the date as recorded is present, so a reader that sorts or compares
dates always has one.

An export writes a date as recorded as LIDO's display date, `lido:displayDate`, and as the name
of the Linked Art timespan the EDTF date becomes. The toolkit's exports read V1.1 to V1.3 records.
LIDO writes one `displayDate` per language of the map ([lido.md](../../docs/standards/lido.md)).
Linked Art adds a name of the timespan per language
([linked-art.md](../../docs/standards/linked-art.md)). IIIF lists the date in the manifest's
`metadata` ([iiif.md](../../docs/standards/iiif.md)).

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
