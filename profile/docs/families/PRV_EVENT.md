# PRV_EVENT

A `PRV_EVENT` record reports that something happened, with its sources. The schema is
`PRV_EVENT_V1.2`.
Records under `PRV_EVENT_V1.1` and `PRV_EVENT_V1.0` follow the earlier schemas ([V1.2](../README.md#v12), [V1.1](../README.md#v11)).
The proposed `PRV_EVENT_V1.3` adds the date as recorded and EDTF's sub-year codes 25 to 41 ([V1.3](../README.md#v13-proposed)).

The kinds are `creation`, `mint`, `transfer`, `sale`, `loan`, `exhibition_showing`, `treatment`,
`loss`, `seizure` and `restitution`.

Each occurrence is one subject. A second sale is a new subject. A new version corrects the same
occurrence.

`effective_at` is when the institution's statement takes effect. The event's own time is
`body.when`, an EDTF string, because a 1938 sale cannot be a Unix time the registry accepts.

## Body

| Field | Required | Meaning |
| --- | --- | --- |
| `when` | yes | EDTF: `1938-11~` is about November 1938, and under V1.3 `1938-29` is the southern spring of 1938 ([core.md](../core.md#sub-year-groupings-in-v13)) |
| `when_as_recorded` | no | The date as the source wrote it, as a language map ([core.md](../core.md#dates-as-recorded)). From V1.3. |
| `objects` | yes | What the event concerned |
| `participants` | no | Agents with roles: seller, buyer, lender, conservator |
| `where` | no | A place reference |
| `summary` | no | A language map |

V1.2 has no field for a price. A sale gives the price paid in `summary` and in the label of the
payment's evidence ([recording.md](../recording.md#a-price-paid)).

Public events carry `evidence`. An event is a claim about the world and can be wrong, so
`assertion.mode` is usually `reported`, or `asserted` with a `certainty`. An act that is true
because the institution did it is a [PRV_DECISION](PRV_DECISION.md).

## Example

[`event.example-sale.json`](../../examples/valid/event.example-sale.json) is an invented sale with
a summary in two languages.
[`event.example-sale-southern-spring.v1-3.json`](../../examples/valid/event.example-sale-southern-spring.v1-3.json)
is a sale in the southern spring of 1938, its date as the ledger wrote it in Portuguese.
