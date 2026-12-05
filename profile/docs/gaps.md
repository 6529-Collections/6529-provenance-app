# Gaps

Eight problems stay open under the registry and the profile. The profile limits each one where it
can.

## Retained digests confirm guesses

A deletion clears a version's CID, Arweave ID and label and keeps its digest (the registry's rule
DEL-2). If a deleted payload is short and predictable, such as a donor's name and a date, anyone
can hash candidate payloads and confirm one against the kept digest.

A payload that holds personal or confidential data carries a `salt` of 16 random bytes, so its
digest cannot be confirmed by guessing the rest. Personal data goes in a sealed body and never in
a public payload.

A salt protects only payloads published with one. The Sepolia Museum records carry no salt, and
their digests stay on-chain. Whether a salted digest of personal data is still personal data under
data-protection law is a legal question this profile does not answer.

## Sealed records

The registry requires a public location for every version (rule PUB-3), so a confidential record
cannot be published as a hash alone. A sealed record has two payloads:

- The full payload, held off-chain: the payload core with `visibility: public`, the `body`, and a
  `salt` of 16 bytes from a cryptographically secure random generator, used for this payload only.
  It conforms to `sealed.schema`.
- The stub, published as the version: the required core fields of the full payload, with
  `visibility: sealed` and `sealed`, and the optional fields `sealed.public` lists
  ([What a sealed stub publishes](#what-a-sealed-stub-publishes)):
  - `sealed.digest`: `sha256:` and the SHA-256 of the RFC 8785 bytes of the full payload;
  - `sealed.schema`: the schema the full payload conforms to;
  - `sealed.reason`: a lowercase word, such as `insurance_value` or `personal_data`;
  - `sealed.public`: the optional fields the stub also publishes, from `about`, `evidence` and
    `ext`, each exactly as in the full payload.

**The stub never carries a salt.** Every field the stub carries is public. A public salt would let anyone test a
guessed body against `sealed.digest`. An insurance value from a short list of round numbers, or a
condition from a list of five words, either hashes to the digest or does not. With a secret
128-bit salt, each guess has to include the salt too, one of 2^128 values. The schemas refuse a
stub with a salt, and the checker reports it as `SEALED_SALT`.

The stub needs no salt of its own for the deletion case above. Its `sealed.digest` already holds 32
bytes nobody can guess without the full payload, so the stub's own digest cannot be confirmed by
guessing either.

The institution discloses the full payload to whoever it chooses, such as an auditor, who checks
it against `sealed.digest`. A subject whose existence is itself confidential needs a random local
ID ([subject-ids.md](subject-ids.md)).

### What a sealed stub publishes

A minimal stub states that a record exists, with its family, kind, subject, effective time,
revision, status, assertion and language, and the reason it is sealed. Everything else stays in
the full payload: which work it concerns (`about`), its sources (`evidence`) and the institution's
own fields (`ext`). The institution chooses to publish any of those three by listing it in
`sealed.public`, and the stub then carries it exactly as the full payload does. A field in the
stub that `sealed.public` does not list is an error (`SEALED_STUB`), and so is a
listed field the stub lacks. A tool that builds a stub by copying the full payload therefore cannot
publish a confidential field unless the list says so.

Two parts of a sealed version are public whatever the payload says. One is the registry's own
fields, such as the record type and the publishing key. The other is the on-chain label, which the
institution writes when it publishes and the registry stores beside the version. Give a sealed
record a neutral label.

The V1.0 schemas have no `sealed.public`, and a V1.0 stub may carry `about`, `evidence` and `ext`.
The checker accepts such a stub and notes each optional field it publishes, so a reader can see
what a V1.0 stub disclosed.

[`observation.example-sealed-minimal.json`](../examples/valid/observation.example-sealed-minimal.json)
holds a minimal stub as `payload` and its full payload as `disclosed`;
[`observation.example-sealed-public-about.json`](../examples/valid/observation.example-sealed-public-about.json)
publishes `about`. When a record comes with `disclosed`, the checker recomputes `sealed.digest`
from it. It checks that the full payload carries a salt and a body, and that each stub field equals
the full payload's as JSON, so `true` and `1` differ, and reports a failure as `SEALED_DIGEST`. It
then checks the full payload as it checks any public record: its schema, `sealed.schema`, and every
rule of that schema's family, such as an observation's interval or an attestation's signature. It
reads the full payload's content through the record's `files`. When `sealed.schema` is not a schema
the checker has, it reports the content as not checked, since only the commitment was. A published
stub comes without its full payload, so for a real record only the holder of the full payload can
run these checks.

A sealed record has these limits:

- The salt protects the body only while it stays secret. Each disclosure gives the recipient the
  salt and the body, and the recipient can show both to anyone, with `sealed.digest` as proof that
  they are the institution's. Disclose only to someone allowed to hold the content.
- A salt used in two sealed records protects neither once one is disclosed: the recipient knows
  the salt, and the other body is open to guessing again. A salt from a weak random generator is
  guessable.
- The stub is public and stays in the chain's history after a deletion. Its family, kind, subject,
  effective time, `assertion`, `sealed.reason` and any field `sealed.public` lists tell a reader
  what kind of confidential record exists, and when.
- Whether a salted digest of personal data is still personal data under data-protection law is a
  legal question this profile does not answer.

## Content on Arweave cannot be taken down

Deletion clears the registry's pointer to Arweave content, and the copy on Arweave stays. Content
an institution can be asked to remove, including third-party media whose rights do not allow
permanent copies, goes to IPFS only.

## Third parties cannot write

Only the owner and its keys publish. A third party's statement enters in one of three ways, given
in [attestations.md](attestations.md). A shared contract where anyone anchors a signed digest would
give artists a cheap write path. It is a different contract, outside the registry's scope.

## Attestation signatures

Under the `eip712` scheme the wallet shows the signer the statement's format, claim, text, what it
is about and when it was issued, beside the statement digest
([attestations.md](attestations.md#1-a-signed-statement-the-institution-holds)). A referent shows
as a registry and a 32-byte subject ID, which a person cannot recognize, so the statement's text
has to name the work. A V1.0 statement's signature does not bind its referent to a registry or its
kind ([V1.0 statements](attestations.md#v10-statements)). An earlier draft of the typed data was
`ProvenanceStatement(bytes32 statementDigest)`, so the signer saw a 32-byte hash and no readable
text; a signature made over it verifies under neither current type. An `eip191` signer still
signs the bare 32-byte digest and sees only the hash.

The reference checker verifies `eip712` signatures, and for records under the proposed V1.3 it
verifies the schemes [signature-schemes.md](signature-schemes.md) lists as checked. For `eip191`
and `erc1271` it reports the signature and `verification.result` as not checked; for those schemes
the result is the institution's word. Checking an `erc1271` signature needs a call to the signer
contract at `at_block`, and the checker reads no chain. It does not check `c2pa` signatures or the
V1.3 `bip322` scheme. A V1.3 `did:web` signature carries the key the institution resolved, and the
checker verifies against that key. That the domain's DID document named the key when the
institution resolved it is the institution's word, as an `erc1271` result is.

## No index of what a subject is about

The registry indexes subject, record type and release in its events. Finding every record about a
token needs an off-chain indexer over `about`. The proposed V1.3 adds a map from each token to its
subjects in each release's manifest ([token-index.md](token-index.md)). A reader can confirm each
subject the map lists by fetching that record. Only the release's every record shows that the map
leaves none out.

## Literals are per registry

Two registries can register `PRV_ENTITY_V1.0` with different documents. A reader compares the
registered document hash with the one in [`profile.json`](../profile.json) before treating a
subject as a profile record.

## Empty labels in `ns`

The V1.0 `ns` pattern, `^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$`, accepts an empty label (`a..b`) and a
label that starts or ends with a hyphen (`a.-b`). Each such `ns` still gives one subject ID per
preimage, so no two subjects collide. From V1.1, the schemas require each label to start and end with a
letter or digit. The V1.0 schemas keep the looser pattern, because the Sepolia Museum profile
registry registered them as they are.

## Kind and history

A subject's `kind` must not change across versions, and a correction's `corrects` must name a real
earlier version. The checker tests one payload at a time against its envelope. It checks
`corrects` against the envelope and cannot see a subject's earlier versions. An indexer that reads
the whole history checks both.
