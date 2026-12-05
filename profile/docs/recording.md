# A price, a Safe's signers and an essay

Profile V1.2 records the price an institution paid in a sale's summary and the evidence it cites.
It records the signers of the institution's Safe in an observation of the chain, and an essay as a
document or publication linked to the work. Each is a record the exports read or cite. A field under `ext` is
read by no export ([Extensions](core.md#extensions)).

## A price paid

A [`PRV_EVENT`](families/PRV_EVENT.md) of kind `sale` records the purchase. Name the institution's
agent record as the `buyer` and the seller as the `seller`. Give the price in `body.summary`, and
cite the payment as `evidence`, with the amount in its `label`:

```json
"evidence": [
  {
    "class": "A",
    "ref": "https://etherscan.io/tx/0x3333333333333333333333333333333333333333333333333333333333333333",
    "supports": "payment",
    "label": "Payment of 0.5 ETH from the institution's Safe to the artist"
  }
],
"body": {
  "when": "2026-12-03",
  "objects": [{ "record_type": "PRV_ENTITY", "local_id": "EX-T-0005" }],
  "participants": [
    { "agent": { "record_type": "PRV_ENTITY", "local_id": "EX-A-0005" }, "role": "seller" },
    { "agent": { "record_type": "PRV_ENTITY", "local_id": "EX-I-0001" }, "role": "buyer" }
  ],
  "summary": {
    "en": "Bought from the artist for 0.5 ETH, paid from the institution's Safe eip155:1:0x2222222222222222222222222222222222222222 in transaction 0x3333333333333333333333333333333333333333333333333333333333333333."
  }
}
```

[`event.example-token-purchase.v1-2.json`](../examples/valid/event.example-token-purchase.v1-2.json)
is the whole record. The 6529 Network Museum's catalog records its payments to artists the same
way. On the earlier Sepolia Museum registry `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03`, the sale
`6529NM-AP-01-OUT-001.PAYMENT` says in its summary that the Museum Safe paid 0.5 ETH, and cites the
Safe's transaction.

The Linked Art export carries the summary as the sale's description, and maps a sale whose buyer is
an agent in the export as that buyer's acquisition
([linked-art.md](../../docs/standards/linked-art.md#what-each-record-becomes)). V1.2 has no field
for an amount with its currency, so no export reads the price as a number. V1.3 adds
`body.price` on any event, the amount paid in or for it: an amount as a decimal string and a
currency ([PRV_EVENT](families/PRV_EVENT.md#price)):

```json
"price": { "amount": "0.5", "currency": "eip155:1/slip44:60" }
```

The currency is an ISO 4217 code, the CAIP-19 ID of a crypto asset, or a Counterparty asset as
`counterparty:` and its name, such as `counterparty:PEPECASH`. A crypto asset is named by that ID or
reference, never by a ticker such as `ETH`.
[`event.example-token-purchase-price.v1-3.json`](../examples/valid/event.example-token-purchase-price.v1-3.json)
is the purchase above with it, and
[`event.example-mint-price.v1-3.json`](../examples/valid/event.example-mint-price.v1-3.json) a mint
with its mint price. The Linked Art export writes the price as a Payment part of the
acquisition ([linked-art.md](../../docs/standards/linked-art.md)). The LIDO export writes no sale
event, so no price ([lido.md](../../docs/standards/lido.md)), and PREMIS leaves it in the payload
as record content ([premis.md](../../docs/standards/premis.md)). A
[`PRV_OBSERVATION`](families/PRV_OBSERVATION.md) of kind `chain_state` can record the payment as
read from the chain, with the amount in its `result`. The exports cite an observation and do not
map its result.

## A Safe's signers

The registry declaration's `keys` say which agent each owner and publisher key belongs to
([`PRV_REGISTRY`](families/PRV_REGISTRY.md)). A Safe that owns the registry is the owner key, with
the institution's agent record as its agent. `keys` has the roles `owner` and `publisher` only.

The Safe's signers and threshold are the Safe's own state, and its own transactions change them.
Record them as a `PRV_OBSERVATION` of kind `chain_state` whose `target` is the Safe's account and
whose `result` holds the owners and the threshold read at one block:

```json
"body": {
  "method": {
    "name": "safe_get_owners",
    "version": "1.4.1",
    "ref": "https://github.com/safe-fndn/safe-smart-account/blob/v1.4.1/contracts/base/OwnerManager.sol"
  },
  "observed_from": "2026-12-04T12:00:00Z",
  "observed_to": "2026-12-04T12:00:00Z",
  "target": "eip155:1:0x2222222222222222222222222222222222222222",
  "result": {
    "block": 23950000,
    "owners": [
      "eip155:1:0x4444444444444444444444444444444444444444",
      "eip155:1:0x5555555555555555555555555555555555555555",
      "eip155:1:0x6666666666666666666666666666666666666666"
    ],
    "threshold": 2
  }
}
```

[`observation.example-safe-signers.v1-2.json`](../examples/valid/observation.example-safe-signers.v1-2.json)
is the whole record. A later reading, after the signers change, is a new subject, as a second
condition report is.

An agent record can list the accounts it holds in `identifiers`, as
`{"scheme": "caip10", "value": "eip155:1:0x2222222222222222222222222222222222222222"}`. List the Safe's account on the institution's
record, and each signer's account on that signer's record. The Linked Art export reads an account
named as a participant, or as an observation's target, as the one agent whose record lists it. A
transfer into the Safe, recorded with the Safe's account as the receiver, then maps as a transfer
to the institution, and the observation is cited on the institution.

## An essay

An essay the institution publishes is a [`PRV_DOCUMENT`](families/PRV_DOCUMENT.md) of kind
`essay`: the text's bytes go in `content`, by CID and SHA-256, and `about` names the work.

An essay published on another site is a `PRV_ENTITY` of kind `publication` that names it by its
address in `identifiers`, with its author in `created_by`. A [`PRV_RELATION`](families/PRV_RELATION.md)
of kind `documents`, from the publication to the work, links them:

```json
"body": {
  "label": { "en": "Light as a material" },
  "identifiers": [{ "scheme": "url", "value": "https://example.org/essays/light-as-a-material" }],
  "created_by": [{ "agent": { "record_type": "PRV_ENTITY", "local_id": "EX-A-0006" }, "role": "author" }],
  "date": "2026-11"
}
```

[`entity.example-essay-link.v1-2.json`](../examples/valid/entity.example-essay-link.v1-2.json)
and [`relation.example-essay-documents-work.v1-2.json`](../examples/valid/relation.example-essay-documents-work.v1-2.json)
are the two records. The Linked Art export makes the publication a `LinguisticObject` about the
work, with the address as an identifier.

## Tests

The checker accepts all four example records (`python profile/tools/check.py`). The package's
Linked Art test maps them with records of the token, the artist, the author and the institution. It
checks the acquisition, the observation's citation and the essay's link, and checks each document
against the Linked Art class schemas.
