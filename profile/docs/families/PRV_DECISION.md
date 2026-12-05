# PRV_DECISION

A `PRV_DECISION` record states that the institution decided something, which makes it so within the
institution's authority. The schema is `PRV_DECISION_V1.2`.
Records under `PRV_DECISION_V1.1` and `PRV_DECISION_V1.0` follow the earlier schemas ([V1.2](../README.md#v12), [V1.1](../README.md#v11)).
`PRV_DECISION_V1.3` adds the decision's own date ([V1.3](../README.md#v13)).

The kinds are `accession`, `deaccession`, `gift_acceptance`, `governance`, `selection`,
`attribution`, `approval`, `loan_approval`, `policy_adoption`, `claim_resolution`, `grant_award`,
`correction` and `deletion`.

Each decision is one subject. A new version corrects the record of the decision. A new decision
that reverses an earlier one is a new subject.

`effective_at` is when the decision took effect. Under V1.3, a decision can give that date in
`body.when` instead, as an EDTF date, and `effective_at` is then when the institution's statement
of it takes effect, as for an event. The registry stores `effective_at` as a Unix time after
1 January 1970, so a decision taken earlier, such as an accession in a migrated paper register, has
its date in `body.when`. An export dates the decision by `body.when` when the record has one, and by
`effective_at` otherwise.

With `body.when` present, `effective_at` dates the statement, not the decision, so two versions of
one decision, a V1.2 one without `when` and a V1.3 one with it, date different things by
`effective_at`. A reader dates a decision by its newest version alone: by that version's
`body.when` when it has one, and otherwise by its `effective_at`. It never takes one date from one
version and the other from another.

`assertion.mode` is `asserted`, because a decision is the institution's own act.

## Body

| Field | Required | Meaning |
| --- | --- | --- |
| `decided_by` | yes | The bodies or people who decided, with roles |
| `text` | yes | What was decided, as a language map |
| `outcome` | yes | A lowercase word: `accessioned`, `approved`, `declined` |
| `when` | no | When the decision took effect, as EDTF ([core.md](../core.md#times)): `1938-11-05`. From V1.3. |
| `when_as_recorded` | no, and only with `when` | The date as the source wrote it, as a language map ([core.md](../core.md#dates-as-recorded)). From V1.3. |
| `authority` | no | The policy or mandate the decision rests on |
| `vote` | no | `{for, against, abstain}` counts |

A `deletion` decision is the record a registry deletion's `reasonDigest` points to. A
`correction` decision is the authority for a correction that spans many subjects; each corrected
subject gets a new version that cites it.

## Examples

[`decision.accession-2026-001.json`](../../examples/valid/decision.accession-2026-001.json) is the
6529 Network Museum's accession of lot 6529NM.2026.001, seven works by Casey Reas, with the
Museum's Sepolia `ACCESSION` record pinned as evidence.
[`decision.example-accession-1938.v1-3.json`](../../examples/valid/decision.example-accession-1938.v1-3.json)
is an invented accession of 5 November 1938, carried over from a paper register with revision
reason `migration`, its date in `body.when` and as the register wrote it.
