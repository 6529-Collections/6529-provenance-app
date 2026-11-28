# Uses and generalization

A provenance registry lets an institution keep its curatorial record on Ethereum, where anyone can
read and check it without permission and without the institution's servers or any platform. Shared
record types let that record be reused: a reader, an indexer or another institution can interpret
records from a registry it has never seen. Twenty-three uses of a provenance registry, from a
museum's collection record to a restitution claim, mix four kinds of statement: descriptions,
happenings, acts and measurements. The profile gives each kind of authority its own record type,
because the record type is the only meaning a reader sees without fetching content. Classes that
share an authority share a family and differ by `kind`. Nine families cover every use below, and
the 6529 Network Museum's 18 record types map onto them.

This is the design profile v1 was drafted from. **Where the two differ, the specification pages
and the schemas hold**, and [docs/README.md](../docs/README.md#changes-from-the-proposal) lists
each difference. The registry is pre-audit and deployed only on Sepolia as a test. Nothing here
describes a public record.

## 1. What the contract gives a profile

Six properties of `ProvenanceRegistry` shape every choice below.

1. **A subject is the history of one record, about a thing.** A subject's first version fixes its
   record type (PUB-6). The Museum's derivation is
   `keccak256("6529networkmuseum.subject." + lower(recordType) + ".v1:" + record_id)`. It puts the
   record type in the preimage, so one artwork has one subject per record type that describes it.
   For `MEDIA_PRESENTATION_AMENDMENT` the subject is the amendment itself, and the object it amends
   is named only inside the payload. The contract cannot say which thing a record is about, so the
   profile says it.
2. **The record type is permanent; the schema is not.** Each version names its own schema, so a
   subject can move from `..._V1` to `..._V2`. It can never change family. Record-type literals are
   therefore broad and stable, and carry no version suffix.
3. **The content hash does not commit to the subject or the effective time.** A publisher can
   publish the same payload under any subject, with any `effectiveAt`. A payload carries enough to
   recompute its own subject ID and states its effective time, so a reader can detect a mismatch.
4. **A version means "this replaces the previous statement".** The contract does not say whether
   a new version is a correction, an update to a changed fact, or a redaction. The payload says it.
5. **The record type is the only meaning visible without fetching content.** `RecordPublished`
   indexes `subjectId`, `recordType` and `releaseId`. A log filter can select by family; anything
   finer needs the payload.
6. **Subjects cost more than versions.** The registry's
   [gas.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/gas.md) measured
   these on Sepolia under the Glamsterdam rules on 22 November 2026. A new subject without a label
   costs 681,478 gas per record in a batch, and 1,013,882 with a 55-byte label. A new version
   costs 475,511. A profile that makes every relation or every observation its own subject
   multiplies cost; the Museum catalog's 402 records include 233 relations.

Only the owner and its publisher keys write. Every third-party statement enters through the
institution or through a registry of the third party's own.

## 2. Uses

Each row states what is asserted, by whom, about what, how it changes, what backs it, and the
privacy constraint. "Institution" means the registry's owner.

| Use | Assertion | Asserted by | About | Change over time | Evidence | Privacy |
| --- | --- | --- | --- | --- | --- | --- |
| Museum collection record | Description, accession, rights, condition, location | Museum, through registrar and curators | Work, object, token, accession lot | Descriptions revised; status moves through a workflow | Chain state, signed deeds, reports, scans | Donor names, insurance values, storage location |
| Archive and library | Finding-aid entries, fixity, custody chain of a fonds | Archive | Fonds, series, item, digital object | Arrangement changes; fixity checked on a cycle | Accession registers, checksums, transfer bags | Third parties named in records, closure periods |
| Artist and estate | Authorship, editions, intent, display instructions, authorized reproductions | Artist or estate | Work, edition, series, software | Instructions revised; estate succeeds artist | Studio records, signed statements, source code | Personal data of the artist and collaborators |
| Gallery | Consignment, sale, edition allocation, exhibition history | Gallery | Work, edition, exhibition | Each sale is a new event | Invoices, consignment agreements | Buyer identity, prices |
| Auction house | Lot description, provenance text, result, catalogue | Auction house | Lot, work | Post-sale corrections and withdrawals | Catalogue, condition reports, sale result | Consignor and buyer identity |
| Collector | Ownership history, purchase, loans out | Collector | Work, token | Each acquisition or disposal | Receipts, wallet history | Usually high; often wants pseudonymity |
| DAO or onchain collective | Collection decisions, votes, custody, curation | DAO through its Safe | Proposal, work, token, treasury asset | Proposals pass or fail; decisions superseded | Vote records, transactions | Voter identity is public on-chain; members' real names are not |
| NFT platform | Mint records, metadata snapshots, takedowns, verified creator status | Platform | Token, contract, creator account | Metadata refreshes; takedowns | Contract state, metadata responses | Creator KYC data must stay off |
| Conservation lab | Condition, treatment, analysis, emulation results | Lab or institution | Object, digital object, environment | Each treatment is an event; reports corrected | Images, spectra, logs, render captures | Low, except lab staff |
| Scholar and publisher | Essays, catalogue entries, attributions, citations | Author through publisher | Work, artist, document | Editions, errata, withdrawals | Sources cited | Low |
| Catalogue raisonné | Inclusion or exclusion of a work, numbering, attribution | Committee or estate | Work, the catalogue as a whole | Supplements, reattributions, removals | Committee minutes, technical analysis | Owners named in entries |
| Rights organization | Copyright status, licences, consents, takedowns | Rights holder or collecting society | Work, reproduction, use class | Licences expire; status changes on death plus term | Agreements, registrations | Licence fees, parties who are not public |
| Foundation or grantmaker | Grants, awards, conditions, reports | Foundation | Grant, recipient, project | Grant lifecycle from award to report | Agreements, reports | Recipient personal data |
| Exhibition and loan | Checklist, loan agreement, venues, dates, condition at entry and exit | Borrower, lender or both | Exhibition, loan, object | Venues added; loans extended | Agreements, courier reports | Lender names, values, transport schedules |
| Insurer | Valuation, coverage, claim, loss | Insurer | Object, policy | Revaluations; claims | Appraisals | Values and policy terms are confidential |
| Authenticator | Opinion that a work is or is not by an artist | Expert or committee | Work | Opinions revised or withdrawn | Technical analysis, archives | Owner who requested the opinion |
| Generative-art and software preservation | Code, dependencies, environment, rendering equivalence | Institution, artist, conservator | Software component, environment, output | Migrations and emulations add versions | Source hashes, render captures, test results | Low |
| Physical-digital twin | Binding of a physical object to a token or chip | Issuer or institution | Physical object, token, tag | Rebinding after loss; token burn | Chip attestations, photographs | Physical location |
| Deaccessioning | Decision to remove, method, recipient, proceeds use | Institution | Object | One-way decision, sometimes reversed | Board minutes, policy | Recipient, sale price |
| Restitution claim | A claim of loss, the institution's research, resolution | Claimant, institution | Object, historical event | Claim opened, researched, resolved | Archival documents, sale catalogues | Claimant identity, family history |
| Corrections and withdrawals | A previous statement was wrong or is withdrawn | Original publisher | Any earlier record | Single act, sometimes reversed | The reason and its sources | The reason can itself be sensitive |
| Translation | Same text in another language | Translator, institution | Document | Follows the source's revisions with a lag | Source version | Low |
| Multi-party attestation | Two or more parties assert the same fact | Each party | Any statement | Each party can withdraw | Each party's signature | Signers' identities |

Four patterns repeat across the rows:

- Most uses mix descriptions (what a thing is), happenings (what occurred), acts (what the
  asserter decided, which is true because they decided it) and measurements (what was observed by
  a method).
- Most need the asserter to be someone other than the registry's owner at least some of the time.
- Most have personal data that must never reach a public payload.
- Most need corrections that keep the corrected statement.

## 3. How each use fits the model

### Subject identity

A subject is identified by a namespace, the record type and a local ID. Local IDs come from three
sources:

- Minted IDs that the institution assigns once and never reuses: accession numbers
  (`6529NM.2026.001.01`), catalogue numbers, grant numbers, document numbers. These are the
  default.
- External IDs that name the thing itself: a CAIP-19 token
  (`eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031`), a DOI, an ISBN, a
  Wikidata or ULAN ID. Any reader can compute a subject from one without an index. An external ID
  fails when it turns out to be wrong, migrates (a token bridged or re-minted) or does not exist
  yet (a pre-mint program outcome). The Museum rule "a correction never re-identifies the original
  object" therefore keeps them from being the primary key of an entity.
- Paths, titles, slugs and wallet addresses. These change. The `PUBLIC_DOCUMENT` test derived
  subjects from repository paths, and a renamed essay would have started a new history. They are
  never preimages.

### Versions or new subjects

A new version means the institution's statement about that subject has been replaced. A new
subject means a new statement about something else, or a new occurrence. Per family:

- Descriptions, rights statements and status subjects take new versions. Each version states why
  it exists (`revision.reason`: `correction`, `update`, `redaction`, `migration`), because a
  corrected fact and a changed fact look the same on-chain.
- Events, decisions and observations take a new subject per occurrence. A second condition report
  is a new subject. Versions of such a subject are corrections of that occurrence only.

The Museum's `CONDITION_REPORT` and `RIGHTS_STATEMENT` payloads carry an `events` array with
`supersedes_event_id`, so each version restates an internal history beside the version chain.
The design keeps one history per subject, the version chain, and allows embedded history only for
dossier records whose purpose is to summarize.

### Relations

A relation from A to B can be an embedded reference in A's payload, a relation record of its own,
or membership inside a set record. Section 4.4 gives the rule for choosing.

### Evidence

Every material claim cites evidence, in one of these forms:

- a content reference, a CID with a SHA-256 or Keccak-256 digest;
- a registry record reference;
- a chain reference: a transaction, a block, or a CAIP-19 ID at a block;
- a URI with an observation time, when nothing better exists.

The Museum's five evidence classes are a general vocabulary, and the profile uses them as its
default: A chain-verifiable, B authoritative source, C the institution's technical verification,
D third-party history, E interpretation.

### Media

A media file is a thing with its own subject when it has a lifecycle: rights, preservation or a
presentation role. A still used once inside an essay is a content reference in that essay. The
Museum's distinction between a work and its documentation surrogate carries over. A media record
states its role (`component`, `manifestation`, `documentation`, `derivative`), and a reader never
treats a documentation image as the work.

### Time

A record has three times:

- `publishedAt`: block time, set by the contract.
- `effectiveAt`: when the institution's statement takes effect. It is a Unix time, never zero
  (PUB-2), unsigned, and not compared across versions. Backdating is allowed, which a migration
  of older records needs.
- Event time: when the described thing happened. It lives in the payload as an
  [EDTF](https://www.loc.gov/standards/datetime/) string, which handles `1938-11~` (about
  November 1938), `1890/1899`, and open ranges. A 1938 sale cannot be an `effectiveAt`.

`effectiveAt` means, per family:

- for a decision, when it took effect;
- for an observation, when the observation ended;
- for a description or document, when this revision was adopted;
- for a migrated record, its original effective time.

The payload repeats it as `effective_at`, and a reader flags a mismatch with the chain value.

### Corrections and withdrawals

A correction is a new version with `revision.reason: "correction"`, `revision.summary`, and the
corrected version named by number and digest. A withdrawal is a new version whose `status` is
`retracted` or `withdrawn`. It keeps the record readable and says the institution no longer stands
by it. v1 keeps `withdrawn` only. Deletion is for content that must stop being reachable; a wrong
statement is corrected or withdrawn.

The Museum's `MEDIA_DESCRIPTION_AMENDMENT` and `MEDIA_PRESENTATION_AMENDMENT` are amendment
records with subjects of their own, made because the GitHub-era files had no version chain. On
the registry the same corrections are new versions of the affected subjects. A correction that
spans many subjects and needs its own authority record becomes a decision (`kind: correction`) that
the new versions cite.

### Deletion and redaction

Deletion clears the CID, Arweave ID and label and keeps the digest (DEL-2). That has two
consequences:

- Redaction goes by supersession first. Publish a redacted version, then delete the earlier one.
  The deletion's `reasonDigest` is the digest of a decision record (`kind: deletion`), public in
  outline even when its body is sealed.
- The retained digest confirms guesses. If a deleted payload is short and predictable, for
  example a name and a date, anyone can hash candidates and confirm one. Every payload that holds,
  or can come to hold, personal or confidential data carries a 128-bit random `salt`. Whether a
  salted digest of personal data is still personal data under data-protection law is a legal
  question for the maintainers, and this design does not settle it.

Content published to Arweave cannot be taken down; deletion only clears the pointer. Anything
an institution can be asked to remove goes to IPFS only. The registry's
[SCOPE.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/history/SCOPE.md), section
12, already requires this for third-party media whose rights do not allow permanent copies.

### Multilingual content

Short fields are language maps: `"title": {"en": "...", "de": "..."}`, with BCP 47 tags and a
`lang` default at the record root. A translated document is its own subject, because it has its
own translator, review and corrections. It names its source by registry reference and the source
version it translates. The on-chain label has one language, which the registry declaration names.

### Cross-registry references

Every reference to another record uses one object shape, so the same reader code resolves local
and foreign records:

```json
{
  "registry": "eip155:1:0x6529000000000000000000000000000000000000",
  "subject": "0x679e5d5d3ba5319ec829712587487f2be970587d62e5fb25275d3b484fa7b34c",
  "version": 1,
  "digest": "keccak256:0x1fef3d9ed642c0e89522b3c6f9fc0bf18e2815249bbd0ad2b1427861da2a9757"
}
```

`registry` is a CAIP-10 account ID. `version` and `digest` together pin one statement. Without
them, the reference means the subject's current version, which can change underneath the citing
record. Tokens are CAIP-19 strings, lowercase, token ID in decimal. Other things are URIs, such as
a Getty ULAN URI or `doi:10.1000/182`.

## 4. Generalization

### 4.1 The core every payload carries

Every payload is an RFC 8785 JSON object with these fields. Family schemas extend it.

```json
{
  "profile": "PRV_CORE_V1.0",
  "record_type": "PRV_EVENT",
  "kind": "transfer",
  "subject": {"ns": "example.org", "local_id": "EX-EV-2026-0042"},
  "about": [
    {"role": "primary", "ref": "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031"},
    {"role": "object", "ref": {"registry": "eip155:1:0x...", "subject": "0x..."}}
  ],
  "effective_at": "2026-08-02T06:30:00Z",
  "revision": {"reason": "initial"},
  "status": "active",
  "assertion": {
    "mode": "asserted",
    "asserted_by": [{"agent": {"registry": "eip155:1:0x...", "subject": "0x..."}, "role": "registrar"}],
    "certainty": "certain"
  },
  "evidence": [
    {"class": "A", "ref": "eip155:1:tx:0x5fbf...", "supports": "title_passage"},
    {"class": "B", "content": {"cid": "bafk...", "sha256": "0x...", "media_type": "application/pdf"}}
  ],
  "lang": "en",
  "visibility": "public",
  "salt": "0x9b1f...e2",
  "ext": {}
}
```

The fields mean:

- `subject`: the preimage parts. A reader recomputes the subject ID and rejects the payload if it
  differs from the subject it was read from.
- `about`: typed references to what the record is about, primary first. An indexer answers "every
  record about token X" from this field.
- `revision`: the reason for this version, and for a correction, the version it corrects.
- `status`: `active`, `superseded`, `retracted`, `withdrawn`. `superseded` is for a subject replaced
  by another subject (section 6, gap 7).
- `assertion.mode`: `asserted` (the institution states it), `observed` (measured by a stated
  method), `reported` (someone else said it; the institution repeats it without endorsing it),
  `inferred`, `disputed`. This field carries most of the meaning that would otherwise need
  separate record types.
- `assertion.asserted_by`: people and bodies responsible inside the institution. The contract's
  `publisher` is a key; this field names the agent.
- `visibility`: `public`, or `sealed` (section 4.2).
- `ext`: an open object for institution extensions, keyed by namespace. Everything else is
  closed, as the Museum's schemas are.

The core leaves out three things the Museum's common payload repeats. The chain holds the hash,
so `payload_sha256` goes. The version names the schema, so `schema_id` goes. Reviewer fields
change every release, and SCOPE.md section 12 moves them to the release manifest.

### 4.2 Families

There are nine record types. Two kinds of claim get separate record types when their authority
differs. The record type is the only meaning a log reader sees, so a reader can tell those claims
apart without fetching a payload. When only the vocabulary differs, two kinds of claim share a
record type and differ by `kind`.

| Record type | What it asserts | Example `kind` values | Subject rule |
| --- | --- | --- | --- |
| `PRV_REGISTRY` | Who runs this registry, its namespace, derivation rules, profile version, key-to-agent bindings, aliases, predecessor and successor | `declaration` | Singleton, `local_id` `declaration` |
| `PRV_ENTITY` | What a thing is: description and identifiers | `work`, `object`, `edition`, `token`, `agent`, `group`, `place`, `collection`, `set`, `program`, `exhibition`, `publication`, `digital_object`, `component`, `environment`, `physical_tag` | One subject per thing, minted ID; versions are revisions |
| `PRV_RELATION` | A typed edge with its own evidence and time | `created_by`, `member_of`, `component_of`, `documents`, `derived_from`, `same_as`, `bound_to`, `held_by` | One subject per edge, minted ID |
| `PRV_EVENT` | Something happened, reported with sources | `creation`, `mint`, `transfer`, `sale`, `loan`, `exhibition_showing`, `treatment`, `loss`, `seizure`, `restitution` | One subject per occurrence |
| `PRV_DECISION` | The institution decided something, which makes it so within its authority | `accession`, `deaccession`, `gift_acceptance`, `governance`, `selection`, `attribution`, `loan_approval`, `policy_adoption`, `claim_resolution`, `grant_award`, `correction`, `deletion` | One subject per decision |
| `PRV_OBSERVATION` | A measurement by a stated method at a stated time | `condition`, `fixity`, `render_capture`, `chain_state`, `api_status`, `market_data`, `technical_analysis` | One subject per observation |
| `PRV_RIGHTS` | Rights status, licence, permission, consent, restriction | `copyright_status`, `licence`, `permission`, `consent`, `restriction`, `takedown` | One subject per (thing, rights scope); versions track changes |
| `PRV_DOCUMENT` | An authored text or media publication | `essay`, `catalogue_entry`, `policy_text`, `report`, `finding_aid`, `translation`, `errata` | One subject per document, minted ID |
| `PRV_ATTESTATION` | A third party's signed statement, held and verified by the institution | `artist_statement`, `authentication`, `rights_grant`, `lender_confirmation`, `claim`, `co_signature` | One subject per statement |

Each split separates claims a reader trusts differently:

- An event is reported and can be wrong: "the work was sold in 1938". A decision is true because
  the institution made it: "the Museum accessioned the work". With the two apart, a reader knows
  from the record type whether a claim is constitutive, without checking `kind`.
- An observation is neither a happening nor a decision, and it ages. A condition grade holds at a
  time, by a method, and the observation family records both.
- In an attestation the publisher is the institution and the asserter is someone else. A log
  reader filtering for the institution's own claims excludes attestations by record type.
- Rights change on a different schedule from descriptions, have legal effect, and are the usual
  target of takedowns. The Stream families already separate them.
- A document's bytes are the thing. An entity record's bytes describe a thing held elsewhere.

Within a family, `kind` separates classes that share fields: entity classes (a work and an agent
share identifiers, names and descriptions), event types, decision types, observation methods.
Each kind gets its own schema literal (`PRV_ENTITY_WORK_V1.0`), which the contract allows because
the schema is per version. A kind must not change across a subject's versions. The contract cannot
enforce this, so readers check it.

A set authored as a whole, such as an exhibition checklist, an accession lot, a catalogue raisonné
volume or a collection snapshot at a date, is a `PRV_ENTITY` with `kind: set` and an ordered
`members` array. Membership that has its own lifecycle and evidence is a relation.

A confidential record keeps its family as a sealed record. Its public payload is the core plus
`"visibility": "sealed"` and a `sealed` object:
`{"digest": "sha256:0x...", "schema": "PRV_OBSERVATION_CONDITION_V1.0", "reason": "insurance_value"}`.
The contract requires a public location (PUB-3), so the stub is the published content. The body
is held off-chain and can be disclosed to an auditor, who checks it against the stub's digest. In
v1 the salt that digest commits to stays off-chain with the body
([gaps.md](../docs/gaps.md#sealed-records)).

### 4.3 Subject-ID derivation

The derivation is one string form, extending the Museum's:

```text
subjectId = keccak256(utf8(ns + ".subject." + lower(recordType) + ".v" + n + ":" + local_id))
```

| Case | Example preimage |
| --- | --- |
| Museum record, existing | `6529networkmuseum.subject.public_entity.v1:6529NM-W-0029` |
| Minted entity | `example.org.subject.prv_entity.v1:EX-W-0042` |
| Decision | `example.org.subject.prv_decision.v1:EX-DEC-2026-0007` |
| Translation, child of a document | `example.org.subject.prv_document.v1:EX-DOC-0013/fr` |
| External-keyed subject | `example.org.subject.prv_rights.v1:caip19:eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031` |
| Registry declaration | `example.org.subject.prv_registry.v1:declaration` |

The rules:

- `ns` is chosen once per institution, stated in the declaration, and kept by a successor
  registry so subject IDs carry over. A domain the institution controls is the usual choice.
- `n` versions the derivation rule. A new schema leaves it as it is.
- `local_id` is printable ASCII without spaces, case-sensitive, assigned once, never reused.
  Prefixed external IDs (`caip19:`, `doi:`, `isbn:`) are normalized before hashing: lowercase hex
  addresses, decimal token IDs, lowercase DOI prefixes.
- External-keyed subjects are allowed only where the external ID is the subject by definition and
  one subject per (type, external thing) is intended, for example "this institution's current
  rights position on token X". Entities always use minted IDs and list external IDs in
  `identifiers`.
- Sensitive subjects, such as a restitution case file, use random local IDs, because sequential
  minted IDs let anyone compute the subject IDs of records not yet published.

The Stream token-subject derivation hashes `abi.encode` of a domain constant, chain ID and
contract fields. A registry that needs Stream-compatible subjects states that derivation in its
declaration as a second rule. The profile leaves Stream's form as it is.

### 4.4 Relations

Embed the reference when the edge is part of the describing record and shares its authority,
time and evidence: an object's `identifiers`, a work's creator, a document's `about`. Changing it
re-versions the record, 475,511 gas, with no new subject.

Make it a `PRV_RELATION` subject when the edge has its own evidence, its own author or its own
lifecycle, or is disputed. Examples are an attribution a committee can revise, a physical-digital
binding that can be broken, and a `same_as` between this registry's entity and another
registry's. A new subject costs 681,478 gas.

Use a set when the list is authored as one act.

The Museum published 233 relations as subjects. Most (`ARTIST_CREATES_WORK`,
`ENTITY_HAS_MEDIA`, `COLLECTION_CONTAINS_WORK`) have no evidence or lifecycle of their own and
would be embedded references under this rule, which would remove most of those subjects from a
new deployment. The existing subjects stay; section 5 says how.

The Museum's `relation_profiles` (allowed source and target types, cardinality, required
qualifiers) are a good model for a profile vocabulary file. They are validation rules that a
schema does not express, so the profile publishes them as a document the declaration pins by
hash.

### 4.5 Third-party assertions

Only the owner and its keys write. Someone else's claim enters in one of three ways, ordered by
what the third party can do:

1. **Signed statement held by the institution.** The third party signs a statement, and the
   institution publishes a `PRV_ATTESTATION` that contains it:

   ```json
   {
     "record_type": "PRV_ATTESTATION",
     "kind": "artist_statement",
     "statement": {"text": {"en": "..."}, "about": [...], "issued_at": "2026-08-01"},
     "statement_digest": "keccak256:0x...",
     "signature": {"scheme": "eip712", "signer": "eip155:1:0xArtistAddress", "value": "0x..."},
     "verification": {"verified_at_block": 21000000, "result": "valid", "method": "ecrecover"},
     "assertion": {"mode": "reported", "asserted_by": [{"agent": {...}, "role": "registrar"}]}
   }
   ```

   `statement_digest` is Keccak-256 of the RFC 8785 bytes of `statement`. The signed EIP-712
   struct is `ProvenanceStatement(bytes32 statementDigest)` with domain name
   `ProvenanceStatement` and version `1`, and no `verifyingContract`, so the statement is not
   bound to one registry. The other schemes are `eip191`, `erc1271` (for a Safe or other contract
   signer), `jws`, `cose`, `c2pa`, and `document_scan` for a wet-ink signature. A wet-ink scan is
   evidence and cannot be checked as a signature. An ERC-1271 result holds only at a block,
   because a Safe's signers change, so the record states the block. The institution's claim is
   "we hold and verified this", in `assertion.mode: reported`. Endorsing the content is a
   separate decision.
2. **A registry of the third party's own.** An estate, authenticator or lab deploys the same
   bytecode and publishes its own records. The institution links to them with a `PRV_RELATION`
   (`kind: corroborates`, `disputes`, `same_as`) carrying a pinned cross-registry reference.
   Deployment cost 35,597,355 gas on Sepolia, which is a real barrier for an individual.
3. **Co-attestation by digest.** Two parties publish records in their own registries with the
   same `statement_digest`. A reader finds agreement by matching digests, with no coordination
   between the registries.

A withdrawal is a new version of the attestation subject with `status: withdrawn` and the signer's
signed withdrawal as evidence.

A registry declaration binds keys to agents: which publisher key belongs to which department,
and which external keys the institution recognizes for which artist or authenticator. A reader
decides trust from that binding and the owner's history. A key on its own settles nothing.

### 4.6 Naming and versioning literals

- Record types are `UPPER_SNAKE`, with profile families prefixed `PRV_` and no version suffix. A
  record type lives as long as its subjects.
- Schemas are `<NAME>_V<major>.<minor>`, for example `PRV_ENTITY_WORK_V1.0`. Literals allow a dot
  (REG-2). A minor version only adds optional fields. A major version removes, renames or changes
  the meaning of a field. Registered bytes are frozen (REG-3), so every change is a new literal.
  A reader validates each version against the schema it names, whatever the newest schema is.
- Canonicalizations are `RFC8785_JCS` for JSON, `RAW_BYTES_LF` for text with LF line endings and
  `RAW_BYTES` for binary content, each registered with a spec CID. The Sepolia test's
  `LF_NORMALIZED`, registered without a spec, is not reused.
- Two registries can register `PRV_ENTITY` with different documents. The profile publishes the
  expected document hash for each of its literals, and a reader compares the registered hash
  before treating a subject as a profile family.
- The declaration can map an institution's own record types to families, for example
  `{"GOVERNANCE_DECISION": {"family": "PRV_DECISION", "kind": "governance"}}`, so generic readers
  can use existing subjects without migration.

### 4.7 What the profile leaves to the institution

- Descriptive vocabularies: work types, materials, techniques, roles. The institution points to
  Getty AAT, ULAN or Wikidata, as it chooses.
- Collection policy, workflow states and approval steps. The Museum's nine `workflow_states` are
  its own.
- Exchange formats: LIDO, CIDOC CRM, PREMIS, IIIF, Linked Art. The profile carries the facts
  those exports need and leaves the export to tooling.
- Valuation, price and insurance fields. They are confidential and jurisdiction-specific.
- Trust: which registries or signers a reader believes.
- Display text and page layout.
- Legal effect. A rights record states a position. It is a license instrument only when the
  referenced document is one.

### 4.8 What generalization costs

- A `PRV_ENTITY` filter on the log returns works, agents and places together. A reader that needs
  a finer filter fetches payloads to read `kind`.
- One `PRV_DECISION` record type covers accession and deletion, acts with different consequences.
  The schemas per kind keep their fields distinct, and a reader that ignores `kind` misreads them.
- A missing or wrongly defaulted `assertion.mode` would change what a record claims. The field is
  required and has no default.
- Disputing an embedded creator means re-versioning the whole work record. Where disputes are
  expected, as in attribution, a relation subject from the start avoids that. Moving an embedded
  edge out later means a new version of the record and a new subject.
- A generic payload can drift into a catch-all object. `ext` never holds anything a profile reader
  needs to interpret the core.

## 5. Mapping the Museum's types

Existing Museum subjects keep their record types, because PUB-6 forbids a change. The declaration
aliases each to a family so generic readers can use them now. New subjects use profile types where
the Museum chooses.

| Museum type | Family and kind | Keep, merge or specialize |
| --- | --- | --- |
| `MUSEUM_POLICY` | `PRV_DOCUMENT` `policy_text`, with adoption as a `PRV_DECISION` | Keep; alias. Its `status` field mixes text status and adoption, which the profile splits for new policies |
| `GOVERNANCE_DECISION` | `PRV_DECISION` `governance` | Keep; alias. Fields fit the decision schema |
| `APPROVED_COLLECTION` | `PRV_DECISION` `approval`, as a status subject | Keep. It is a subject whose versions move between `pending`, `approved` and `revoked`; the profile would model each change as a decision and leave the subject as current status |
| `ACCESSION_PROGRAM` | `PRV_ENTITY` `program` | Alias |
| `PROGRAM_OUTCOME` | `PRV_DECISION` `selection` | Alias. Pre-mint outcome IDs are the reason entities use minted IDs |
| `ACCESSION_LOT` | `PRV_ENTITY` `set` | Alias |
| `GIFT_ACCEPTANCE_AUTHORIZATION` | `PRV_DECISION` `gift_acceptance` | Alias |
| `VISUAL_OBSERVATION` | `PRV_OBSERVATION` `render_capture` | Alias. Its timing discipline (name what was measured) becomes a profile rule for all observations |
| `ACCESSION` | `PRV_DECISION` `accession` | Keep as-is: shared with Stream (`STREAM_ACCESSION_V1`) |
| `WORK_DESCRIPTION` | `PRV_ENTITY` `object` | Keep as-is: Stream `STREAM_WORK_DESCRIPTION_V1` |
| `RIGHTS_STATEMENT` | `PRV_RIGHTS` | Keep as-is: Stream `STREAM_RIGHTS_V1` |
| `CONDITION_REPORT` | `PRV_OBSERVATION` `condition` | Alias. Each new report is a new subject, with no reassessment events inside one subject |
| `PUBLIC_ENTITY` | `PRV_ENTITY`, kind from `public_entity_types` | Alias; it is the public projection subject, separate from registrar subjects |
| `PUBLIC_RELATION` | `PRV_RELATION`, kind from `relation_type` | Alias. New edges without own evidence become embedded references |
| `WAVE_STATUS_OBSERVATION` | `PRV_OBSERVATION` `api_status` | Alias |
| `WAVE_PUBLICATION_OBSERVATION` | `PRV_OBSERVATION` `publication_capture` | Alias |
| `MEDIA_DESCRIPTION_AMENDMENT` | New versions of the affected subjects, plus `PRV_DECISION` `correction` when needed | Retire for new corrections; existing subjects stay |
| `MEDIA_PRESENTATION_AMENDMENT` | Same | Same |
| `PUBLIC_DOCUMENT` (Sepolia draft) | `PRV_DOCUMENT` | Replace: minted document IDs, never paths |

A document is a JSON record whose payload carries the core and a content reference to the
Markdown bytes, a CID and a SHA-256 under `RAW_BYTES_LF`. The payload can carry `about`, language,
authors and `translation_of`, which the test's raw-bytes record cannot. The cost is one extra
fetch, and the on-chain digest is the JSON's. The catalog's SHA-256 of the text is still in the
payload.

A migrated Museum subject that later moves to a profile type needs a new subject. The old subject
gets a final version with `status: superseded` and a reference to the new subject. The new
subject's first version cites the old subject's last version by digest.

## 6. Gaps

The gaps are ranked by how much a real use needs a fix. None needs a contract change for the uses
above.

| # | Gap | Need | Where it can be solved |
| --- | --- | --- | --- |
| 1 | Personal data in a deleted payload stays confirmable through its digest | High: donors, claimants, collectors, erasure requests | Profile: `salt`, sealed records, never personal data in public payloads. Already-published unsalted digests cannot be fixed |
| 2 | No third-party writes; a registry of one's own costs 35.6 million gas to deploy under Glamsterdam | High for artists, authenticators, estates | Profile: attestations, co-attestation by digest. A cheap shared statement-anchoring contract is a separate project, listed below |
| 3 | No on-chain index of what a subject is about | High for every reader | Off-chain indexer over `about`; external-keyed subjects where computability matters |
| 4 | Literals are per registry; the same literal can name different schema bytes in two registries | Medium; grows with adoption | Profile: published expected document hashes, checked by readers |
| 5 | Content hash does not bind the subject or `effectiveAt` | Medium | Profile: `subject` and `effective_at` in the payload, checked by readers |
| 6 | A commitment needs a public location (PUB-3) | Medium for embargoes and confidential reports | Profile: sealed stub as the public content |
| 7 | A record type cannot change, so a subject cannot be re-typed or merged | Medium for adoption and deduplication | Profile: `status: superseded` plus references in both directions |
| 8 | One open release at a time (REL-2) | Low to medium for institutions with many teams publishing | Off-chain coordination of releases |
| 9 | `effectiveAt` is unsigned and non-zero | Low | Event time in the payload as EDTF |
| 10 | The label has one language and no UTF-8 check (PUB-4) | Low | Declaration names the label language; readers validate |

Two contract changes would close gaps 6 and 2 in a later version. Neither is proposed for this
one:

- A version that names no location, for commitments, would remove the stub workaround in gap 6.
  It conflicts with INV-3 and with the design goal that every live version is fetchable.
- A minimal, separate statement-anchoring contract where anyone records `(signer, statementDigest)`
  would give artists a cheap write path for gap 2. It is a different contract with a spam
  problem, which the registry's non-goals exclude.

## 7. Questions the design left to the maintainers

[docs/README.md](../docs/README.md#open-questions) holds the questions still open for v1.

1. Is the `PRV_` prefix acceptable for shared family literals, or does the profile use the
   Museum's unprefixed style and rely on document-hash checks alone?
2. Does the Museum alias its existing types in a declaration record, or migrate subjects to
   profile types in its first mainnet release, before any subject exists there? Mainnet has no
   Museum subjects yet, so this is the cheapest moment to change record types.
3. Are the 233 relations published as subjects on mainnet, or folded into entity records as
   embedded references, at about 681,478 gas saved per relation under Glamsterdam?
4. Are documents JSON wrappers with a content reference, or raw bytes as in the Sepolia test?
5. Is `effectiveAt` for a document its first publication, its last revision or its adoption? This
   design says the adoption of this revision.
6. Is a salted digest of a deleted record with personal data acceptable under the Museum's data
   protection obligations, and what does the Museum do about unsalted digests already public on
   Sepolia?
7. Which external keys does the Museum recognize for artist statements, and where is that list
   published: the registry declaration, or a separate document?
8. Does the profile live in its own repository with its own checker, or as schemas in the Museum
   repository that other institutions copy? v1 lives in `profile/` of this repository.

## Sources

The design draws on these pages of the registry's repository:

- [specification](https://github.com/6529-Collections/6529-provenance/blob/main/docs/specification.md)
- [integrators.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/integrators.md)
- [SCOPE.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/history/SCOPE.md)
- [gas.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/gas.md)
- [deployments.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/deployments.md)

From the Museum repository at commit `92966f2836ebf2af06edfe0fe2cff25041307c92`, it draws on
`docs/onchain-design.md`, `docs/data-architecture.md`, `docs/record-model.md`,
`docs/stream-interoperability.md`, `schemas/controlled-vocabularies.json`,
`schemas/record-envelope.schema.json`, and other schemas and records.
