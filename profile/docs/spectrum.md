# Spectrum

Spectrum 5.1, the collections-management standard Collections Trust publishes, divides a museum's
work into 21 procedures. Each procedure ends in facts someone later needs to check: that an
object was accessioned and by whose decision, what condition it was in on a date, which licence
covers its images. The profile records those facts, each in the family that holds its kind of
authority, so a museum running Spectrum publishes the outcome of a procedure as a dated record
anyone can verify. The workflow steps, forms and approval chains stay in the museum's own system;
the profile leaves them to the institution
([history](../history/uses-and-generalization.md#47-what-the-profile-leaves-to-the-institution)).

The procedure names are Spectrum 5.1's, as Collections Trust lists them at
`https://collectionstrust.org.uk/spectrum/procedures/` (read 28 November 2026). The examples are
records in release 1 of the Sepolia Museum registry, `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03`.

## The primary procedures

| Procedure | What records it | In the Museum's catalog |
| --- | --- | --- |
| Object entry | A `PRV_EVENT` of kind `transfer` for a change of custody, and a `PRV_RELATION` of kind `held_by`. Partly: no kind records a deposit's entry receipt. | `6529NM-REL-0001`, the Museum's collection held by the Museum |
| Acquisition and accessioning | `PRV_DECISION` of kind `gift_acceptance` and of kind `accession` with outcome `accessioned`; a `PRV_ENTITY` set as the accession lot; `accession_number` identifiers; `PRV_EVENT` `transfer` or `sale`; supporting `PRV_DOCUMENT`s | `6529NM.2026.001.GAA-01` accepts the gift, `6529NM-ACC-2026-001` accessions lot `6529NM.2026.001`, and `6529NM-DOC-0038` is the accession certificate |
| Location and movement control | Partly. A token's location is its holder on chain, which a `PRV_OBSERVATION` of kind `chain_state` records at a time. No kind records a physical location or a move. | |
| Inventory | Partly, for tokens: a `PRV_OBSERVATION` `chain_state` confirms a token was held at the time it observes; a later transfer is not in it. No kind records a physical inventory check. | |
| Cataloguing | `PRV_ENTITY` for works, objects, agents, groups, places and sets; `PRV_RELATION` of kinds `created_by`, `member_of`, `documents`; `PRV_DOCUMENT` of kinds `catalogue_entry` and `essay` | 29 works, 44 agents and 36 catalogue entries, such as `6529NM-DOC-0031` on CENTURY #31 |
| Object exit | `PRV_DECISION` `deaccession`, and `PRV_EVENT` `transfer` or `sale`. Partly for loans: the return of a borrowed object or of a lent one has no kind of its own; the `loan` event's `when` interval gives the loan's end ([Loans in and Loans out](#the-primary-procedures)). | |
| Loans in (borrowing objects) | `PRV_DECISION` `loan_approval`, `PRV_EVENT` `loan`, a lender's `PRV_ATTESTATION` of kind `lender_confirmation`, and `PRV_RIGHTS` `permission` for what the loan allows | |
| Loans out (lending objects) | The same families, with the museum as lender | |
| Documentation planning | `PRV_DOCUMENT` `policy_text`, and `PRV_DECISION` `policy_adoption` when a body adopts it | 12 policy texts, such as `6529NM-DOC-0002` on contributing to the Museum |

## The other procedures

| Procedure | What records it | In the Museum's catalog |
| --- | --- | --- |
| Use of collections | `PRV_EVENT` `exhibition_showing`; `PRV_ENTITY` of kinds `exhibition`, `program` and `publication`; `PRV_DOCUMENT` `program_text` | The programs `6529NM-AP-ENT-0001`, Gift Acquisitions, and `6529NM-AP-ENT-0002`, Keys and Gates, and the publication `6529NM-RP-0001` |
| Condition checking and technical assessment | `PRV_OBSERVATION` of kinds `condition`, `technical_analysis`, `render_capture` and `fixity`, each with its method and interval | 8 condition reports, such as `6529NM.2026.001.COND.01`, and the render capture `6529NM.2026.001.VO-01` |
| Collections care and conservation | `PRV_EVENT` `treatment` | |
| Valuation | Not covered. The profile has no valuation or price field: they are confidential and depend on the jurisdiction. | |
| Insurance and indemnity | Not covered, for the same reason | |
| Emergency planning for collections | Partly: the plan as a `PRV_DOCUMENT` `policy_text`. No kind records an emergency or the response to it. | |
| Damage and loss | `PRV_EVENT` of kinds `loss`, `seizure` and `restitution`, and a `PRV_OBSERVATION` `condition` for damage | |
| Deaccessioning and disposal | `PRV_DECISION` `deaccession`, and `PRV_EVENT` `transfer` or `sale` | |
| Rights management | `PRV_RIGHTS` of kinds `copyright_status`, `licence`, `permission`, `consent`, `restriction` and `takedown`; a rights holder's `PRV_ATTESTATION` `rights_grant` | 8 licence records, such as `6529NM.2026.001.RIGHTS.01` |
| Reproduction | `PRV_RIGHTS` with scope `image_reproduction`, and an entity's `media` with role `derivative` | |
| Collections review | `PRV_DOCUMENT` `report`, and `PRV_DECISION` `selection` or `governance` | 30 reports, such as `6529NM-DOC-0041`, the curatorial accession review |
| Audit | Partly. `PRV_OBSERVATION` `fixity` and `chain_state` record checks of files and tokens, and the registry dates every version, deletion and key change on chain. No kind records a check of records against physical objects and their locations. | |

## What the profile does not cover

- Valuation, and insurance and indemnity: the profile carries no price, value or insurance field.
- Physical location and movement, physical inventory checks, and audits against physical objects.
- The return of a loaned object, beyond the end of the loan event's interval.
- An object entry receipt for a deposit that is not a change of custody.
- An emergency and the response to it, beyond the plan as a document.
- The procedures' workflow: forms, task states and approval steps. A record states the outcome.

A museum that needs to publish one of these can keep it in `ext` under its own namespace. The core
rules do not read inside `ext`, so no other reader relies on it. `ext` in a public payload is
public: a value, an insurance figure or anything else confidential goes only into a sealed
record's full payload, held off-chain, and stays out of the public stub
([gaps.md](gaps.md#sealed-records)).
