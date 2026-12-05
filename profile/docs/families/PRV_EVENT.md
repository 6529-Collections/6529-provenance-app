# PRV_EVENT

A `PRV_EVENT` record reports that something happened, with its sources. The schema is
`PRV_EVENT_V1.2`.
Records under `PRV_EVENT_V1.1` and `PRV_EVENT_V1.0` follow the earlier schemas ([V1.2](../README.md#v12), [V1.1](../README.md#v11)).
`PRV_EVENT_V1.3` adds the date as recorded, EDTF's sub-year codes 25 to 41 and a price ([V1.3](../README.md#v13)).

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
| `price` | no | `{amount, currency, amount_as_recorded}`: the amount paid in or for the event, if any ([Price](#price)). From V1.3. |

## Price

V1.2 has no field for a price. A V1.2 sale gives the price paid in `summary` and in the label of the
payment's evidence ([recording.md](../recording.md#a-price-paid)), and no export reads it as a
number.

V1.3 adds `body.price`, optional, on an event of any kind: the amount paid in or for the event, if
any. A sale's price, a mint's price and a restitution payment each fit it:

| Field | Required | Meaning |
| --- | --- | --- |
| `amount` | yes | A decimal string: up to 78 digits before an optional `.` and up to 18 after it, no leading zero before a digit, no sign and no exponent, such as `0.5` or `1200` |
| `currency` | yes | An ISO 4217 code in capitals, such as `GBP`; the CAIP-19 ID of a crypto asset, such as `eip155:1/slip44:60` for ether on Ethereum mainnet; or a Counterparty asset as its `counterparty:` reference, such as `counterparty:PEPECASH` ([core.md](../core.md#tokens-and-accounts)) |
| `amount_as_recorded` | no | The price as the source wrote it, as a language map, such as `{"en": "£1,200"}` |

The schema checks an ISO 4217 code's shape only, three capital letters, so `ETH` and `ZZZ` pass it
too. A crypto asset is named by its CAIP-19 ID or its `counterparty:` reference, never by a ticker,
so one currency has one form: ether is `eip155:1/slip44:60`, not `ETH`, and PEPECASH is
`counterparty:PEPECASH`. A Counterparty currency follows the asset name rules of a `counterparty`
identifier, at most 250 characters after the prefix.

The amount is a string, so a price of any size or precision keeps its digits: a number in a payload
is an integer within plus or minus 2^53 - 1 ([Numbers](../core.md#numbers)). 18 fraction digits hold
an amount in wei written in ether. The summary and the payment's evidence can still state the
price in words. The toolkit's Linked Art export writes `body.price` as a Payment part of the
acquisition ([linked-art.md](../../../docs/standards/linked-art.md)). The token index does not read
`currency`: a currency is what was paid, not what the
record is about ([token-index.md](../token-index.md)).

Public events carry `evidence`. An event is a claim about the world and can be wrong, so
`assertion.mode` is usually `reported`, or `asserted` with a `certainty`. An act that is true
because the institution did it is a [PRV_DECISION](PRV_DECISION.md).

## Example

[`event.example-sale.json`](../../examples/valid/event.example-sale.json) is an invented sale with
a summary in two languages.
[`event.example-sale-southern-spring.v1-3.json`](../../examples/valid/event.example-sale-southern-spring.v1-3.json)
is a sale in the southern spring of 1938, its date as the ledger wrote it in Portuguese.
[`event.example-token-purchase-price.v1-3.json`](../../examples/valid/event.example-token-purchase-price.v1-3.json)
is a token bought for 0.5 ETH, with `body.price`, and
[`event.example-sale-price.v1-3.json`](../../examples/valid/event.example-sale-price.v1-3.json) a
1938 sale for 1200 GBP with the price as the catalogue printed it.
[`event.example-mint-price.v1-3.json`](../../examples/valid/event.example-mint-price.v1-3.json) is a
mint for 0.1 ETH, and
[`event.example-sale-pepecash.v1-3.json`](../../examples/valid/event.example-sale-pepecash.v1-3.json)
a RAREPEPE bought for 1000 `counterparty:PEPECASH`.
