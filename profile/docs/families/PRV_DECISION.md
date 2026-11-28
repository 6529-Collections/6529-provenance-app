# PRV_DECISION

A `PRV_DECISION` record states that the institution decided something, which makes it so within the
institution's authority. The schema is `PRV_DECISION_V1.2`.
Records under `PRV_DECISION_V1.1` and `PRV_DECISION_V1.0` follow the earlier schemas ([V1.2](../README.md#v12), [V1.1](../README.md#v11)).

The kinds are `accession`, `deaccession`, `gift_acceptance`, `governance`, `selection`,
`attribution`, `approval`, `loan_approval`, `policy_adoption`, `claim_resolution`, `grant_award`,
`correction` and `deletion`.

Each decision is one subject. A new version corrects the record of the decision. A new decision
that reverses an earlier one is a new subject.

`effective_at` is when the decision took effect.

`assertion.mode` is `asserted`, because a decision is the institution's own act.

## Body

| Field | Required | Meaning |
| --- | --- | --- |
| `decided_by` | yes | The bodies or people who decided, with roles |
| `text` | yes | What was decided, as a language map |
| `outcome` | yes | A lowercase word: `accessioned`, `approved`, `declined` |
| `authority` | no | The policy or mandate the decision rests on |
| `vote` | no | `{for, against, abstain}` counts |

A `deletion` decision is the record a registry deletion's `reasonDigest` points to. A
`correction` decision is the authority for a correction that spans many subjects; each corrected
subject gets a new version that cites it.

## Example

[`decision.accession-2026-001.json`](../../examples/valid/decision.accession-2026-001.json) is the
6529 Network Museum's accession of lot 6529NM.2026.001, seven works by Casey Reas, with the
Museum's Sepolia `ACCESSION` record pinned as evidence.
