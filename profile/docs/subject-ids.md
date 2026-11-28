# Subject IDs

A subject ID is the Keccak-256 of a UTF-8 string built from a namespace, the record type and a
local ID, so anyone who knows those three parts computes it without an index:

```text
subjectId = keccak256(utf8(ns + ".subject." + lower(record_type) + ".v1:" + local_id))
```

| Case | Preimage |
| --- | --- |
| A profile entity | `6529networkmuseum.subject.prv_entity.v1:6529NM-W-0001` |
| A decision | `example.org.subject.prv_decision.v1:EX-DEC-2026-0007` |
| A translation | `example.org.subject.prv_document.v1:EX-DOC-0013/fr` |
| One rights scope of a thing | `example.org.subject.prv_rights.v1:EX-W-0001/image_reproduction` |
| The registry declaration | `example.org.subject.prv_registry.v1:declaration` |

This is the 6529 Network Museum's derivation, unchanged. The checker recomputes five subject IDs
that an earlier Sepolia test registry holds from their preimages, in the fixed snapshot
[`examples/sepolia/onchain.json`](../examples/sepolia/onchain.json), among them
`6529networkmuseum.subject.public_entity.v1:6529NM-W-0001`.

The record type is part of the preimage, so one thing has one subject per family that describes
it: CENTURY #31's `PRV_ENTITY` subject and its `PRV_RIGHTS` subjects differ.

## Rules

- `ns` is chosen once per institution and stated in the registry declaration. A successor
  registry keeps it, so subject IDs carry over. A domain the institution controls is the usual
  choice. It holds lowercase letters, digits, dots and hyphens, starts and ends with a letter or
  digit, runs to at most 64 characters, and has no label `subject` after the first.
- `v1` versions the derivation rule. A schema change leaves subject IDs as they are.
- `local_id` is printable ASCII without spaces, case-sensitive, assigned once and never reused.
  The institution mints it: an accession number, a document number, a decision number.
- A local ID is never a path, title, slug or wallet address. These change, and a changed preimage
  starts a new history. The earlier Sepolia test's `PUBLIC_DOCUMENT` subjects use repository paths; a
  profile document uses a minted ID ([PRV_DOCUMENT](families/PRV_DOCUMENT.md)).
- An external ID (`caip19:`, `doi:`, `isbn:`) is a local ID only where the external thing is the
  subject by definition, as in "this institution's rights position on token X". An entity always
  has a minted ID and lists external IDs in `body.identifiers`, because an external ID can turn out
  wrong or move.
- A sensitive subject, such as a restitution case file, uses a random local ID. A sequential ID
  lets anyone compute the subject IDs of records not yet published.

## One preimage, one split

Two different triples of `ns`, record type and local ID never build the same string, so two
subjects never share an ID. The registry accepts any printable ASCII literal as a record type, and
three profile rules close the gap:

1. **A record type matches `^[A-Z][A-Z0-9_]*$`.** Without this rule, `ns = "a.subject.x"` with
   record type `Y` and `ns = "a"` with record type `X.SUBJECT.Y` build the same string, and
   `PRV_Entity` derives the same subject IDs as `PRV_ENTITY`.
2. **`lower()` is ASCII lowercase.** It maps `A` to `Z` onto `a` to `z` and changes no other byte.
   Locale-aware or Unicode lowercasing is never used.
3. **`ns` has no label `subject` after its first.** A label is a dot-separated part, so
   `a.subject.x` and `a.subject` fail and `subject.example.org` passes.

Rules 1 and 2, with `ns` holding no colon, make the split unique. Lowercased, the record type is a
run of `a` to `z`, digits and `_`, and `ns` cannot contain the `.v1:` that ends it. Rule 3 adds
that the first `.subject.` in a preimage is the separator, so a reader splits a preimage without a
search. `local_id` is the rest of the string after `.v1:` and needs no rule for the split.

The schemas enforce rule 3 for every `ns` and rule 1 for every subject reference. The checker
enforces both with the code `SUBJECT_PREIMAGE`, for the payload's subject, every subject reference
and the envelope's record type. It also splits the five Sepolia preimages and rebuilds each from
its parts. They follow the rules, and the Museum's `ns`, `6529networkmuseum`, passes.
