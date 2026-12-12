# Governance and publishing

A registry has two kinds of writes. Governance calls change who can do what and what the registry
recognizes, and only the owner, normally the institution's Safe, can make them. Publishing calls add
releases and versions, and the owner or an authorized publisher key can make them. The package
builds governance calls as SafeTxs that the Safe's signers sign. It builds publishing calls as
ordinary transactions that a publisher key sends. What each call does on-chain is in the contract
repository's
[publishing.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/publishing.md).

Each version records as its publisher the account that sent it. A version a publisher key sends
names the key, not the owner Safe. To name the institution a key publishes for, list the key and the
Safe in the registry declaration's `keys`, published from the owner
([verifying.md](verifying.md#who-published-a-version)).

## Governance SafeTxs

`buildGovernanceSafeTxs(pin, actions, nonce)` turns governance calls into SafeTxs for one pinned
registry, in order, with consecutive nonces. It refuses a first nonce below 0 and a run whose last
nonce would pass 2^53 - 1. A pin is a network, a registry and the Safe that owns it.
`registryPins` holds three pins. The first is the Museum's registry on Ethereum mainnet
(`v1.0.0`), owned by `MAINNET_MUSEUM_REGISTRY_SAFE`, a 1-of-1 Safe v1.5.0: one owner and a
threshold of 1, so one signer controls that registry. The Sepolia test Safe, 2 of 3, owns the other
two: the Sepolia Museum registry (`v1.0.0`, deployed from tag `v1.0.0-beta.3`) and the earlier
Museum registry (`v1.0.0-beta.1`), which keeps the Sepolia catalog's releases 1 to 3. `findPin`
returns only these three. `legacyRegistries` holds the earlier Sepolia test registries: the
package reads them and builds no SafeTx for them. The contract repository's
[sepolia-registries.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/sepolia-registries.md#earlier-test-registries)
lists them.

| Call                                                                  | Risk   | Batchable |
| --------------------------------------------------------------------- | ------ | --------- |
| `registerCanonicalization`, `registerRecordType`                      | normal | yes       |
| `registerSchema`, by document hash and CID, with no on-chain document | normal | yes       |
| `setPublisher(key, false)`                                            | normal | yes       |
| `setPublisher(key, true)`                                             | high   | yes       |
| `deleteVersion`, `deleteVersions`, `deleteSubject`                    | high   | no        |
| `freeze`, `declareSuccessor`, `transferOwnership`, `acceptOwnership`  | high   | no        |

The package follows 6529 Desktop's SafeTx signing schema, so Desktop signs any SafeTx the package
builds:

- A call that is not batchable is a SafeTx of its own: operation 0, to the registry.
- Consecutive batchable calls share a batch of 2 to 16 calls through MultiSendCallOnly v1.4.1
  (`0x9641d764fc13c8B624c04430C7356C1C7C8102e2`), operation 1. A lone call goes directly. A batch
  that grants a publisher key is marked high impact.
- `value`, `safeTxGas`, `baseGas` and `gasPrice` are 0, and `gasToken` and `refundReceiver` are the
  zero address. The contract repository's
  [publishing.md](https://github.com/6529-Collections/6529-provenance/blob/main/docs/publishing.md)
  gives the reason `safeTxGas` and `gasPrice` are 0.
- The typed data for `eth_signTypedData_v4` is at most 16,384 characters of JSON, and the nonce at
  most 2^53 - 1. A batch splits before it passes the size limit. Sixteen `registerSchema` calls
  with 24-character literals and 64-byte CIDs fit one SafeTx. With 128-character literals, 13 fit.
- A schema's document digest is not zero. A SafeTx cannot carry a schema's document, so a schema
  registered from one has a CID (rule REG-4). Every CID follows the registry's rule CID-1: 34 to
  64 bytes starting with `0x01`. `cidProblem` checks it.
- A deletion's subject ID is not zero and its versions start at 1. The publisher and successor are
  not the zero address.
- `transferOwnership` to the zero address cancels a pending transfer (rule AUT-2), and
  `decodeGovernanceSafeTx` shows it as "Cancel the pending ownership transfer", high impact. No
  test has sent the cancel through 6529 Desktop's signing schema.
- `openRelease`, `publish` and `sealRelease` are publishing calls, and the package refuses them in
  a SafeTx.

`checkGovernanceSafeTx(pin, tx)` lists every rule a SafeTx breaks. `decodeGovernanceSafeTx(pin, tx)`
returns its named calls with their arguments, for the signing screen. It refuses calldata that does
not re-encode to the same bytes: the outer `multiSend(bytes)` call, the packed calls inside it, and
each registry call. A signer's screen shows those calls, never the hex data.

### Sign and propose

1. `checkBeforeSigning(client, pin, signer, g)` throws `ChainMismatchError` when the client is on
   another chain than the pin's. It decodes `g.tx`, the SafeTx whose hash is signed, and decides
   everything from that decoding: whether the SafeTx accepts ownership, its risk, and the calls
   (`decoded`) a screen shows. `g.actions` and `g.risk` are only compared with it, and a difference
   is a problem. It then reads, at one block, the registry's owner (its pending owner for
   `acceptOwnership`), the Safe's owners, nonce and `VERSION()`, and the registry's code. It lists a
   problem when the code matches no build in `knownBuilds`, or when `g.hash` is not the hash of
   `g.tx`. It also lists a Safe older than 1.3.0, whose EIP-712 domain differs from the typed
   data's. A problem, or an RPC failure, blocks signing.

   At the same block it reads the address a call points to:

   - For `declareSuccessor`, the successor's code, `owner()` and `frozen()`, returned in
     `successor`. The registry checks only that a successor holds code and is not the registry
     itself (rule AUT-5), and a successor is declared once. `checkBeforeSigning` lists a problem
     when the successor has no code, when its code hash matches no build in `knownBuilds`, when its
     `owner()` cannot be read or is not the pinned Safe, and when `frozen()` is true or cannot be
     read. Anyone can deploy a known build and own it, so the owner check is the one that ties the
     successor to the institution. The decoded call's description ends with the successor's build
     and owner, such as "Declare successor 0x… and freeze; the successor runs v1.0.0, and its
     owner is 0x…", or with "the successor has no code".
   - For `transferOwnership` to an address other than zero, the new owner's code and `VERSION()`,
     returned in `newOwner`. `checkBeforeSigning` lists a problem when the new owner is already
     the registry's owner, has no code, has an EIP-7702 delegation, or has a `VERSION()` below 1.3.0
     or that cannot be read; the problem quotes the version, cut to 32 characters. The contract
     repository's deploy script also refuses an owner with no code, except on a test network. Any
     contract can return a version string, so a contract that is not a Safe and returns 1.3.0 or
     later passes. The cancel, `transferOwnership` to the zero address, reads nothing more.

2. `signCheckedSafeTx(client, provider, pin, signer, g)` runs those checks and asks the wallet for a
   signature only when they pass, over the SafeTx it checked. A problem throws
   `GovernanceCheckError`, which carries the check, and nothing reaches the wallet. The signature is
   `eth_signTypedData_v4` over `safeTxTypedDataJson(...)`. The domain is exactly
   `{chainId, verifyingContract}`, with the chain ID as a JSON number and every integer in the
   message as a decimal string. The wallet's answer must recover, over the SafeTx's hash, to
   `signer` (`checkSafeTxSignature`): a signature by another account, or anything that is not a
   65-byte signature with v of 27 or 28, throws `SafeTxSignatureError`. A v of 0 or 1, which some
   hardware wallets return, comes back as 27 or 28. `signSafeTx(provider, signer, chainId, safe, tx)`
   signs without checking anything, for a caller that has run the checks itself immediately
   before.
3. `proposeToTxService({ serviceUrl, pin, g, sender, signature, apiKey })` checks the SafeTx
   again, recomputes its hash, and checks that `signature` recovers to `sender`. Only then does it
   post the SafeTx to the Safe Transaction Service, where the other signers find it in
   Safe{Wallet}'s queue. Some service hosts need an API key, which the package sends only to the
   service URL, as a bearer token. It writes the Safe, the sender and the SafeTx's addresses in
   EIP-55 checksum form. On 10 December 2026 the Sepolia service answered HTTP 422 to a Safe
   address in lower case, which an EIP-1193 wallet can give. A redirect from the service throws,
   and nothing is proposed: following it would post to another URL, and `fetch` drops the bearer
   token when a redirect crosses origins. Outside a browser the error names the redirect's target,
   which a browser hides. A `fetchImpl` that follows a redirect despite `redirect: "manual"` can
   send the proposal and the token on before the package sees the answer. The call then throws if
   the response says it was redirected. `defaultTxServices` gives the service URLs for mainnet
   and Sepolia, `https://api.safe.global/tx-service/eth` and
   `https://api.safe.global/tx-service/sep`. On 10 December 2026 the earlier hosts,
   `safe-transaction-mainnet.safe.global` and `safe-transaction-sepolia.safe.global`, answered
   with an HTTP 308 redirect to these.

### Gas to execute a SafeTx

Once the signers have signed, one account sends `execTransaction` to the Safe. Safe{Wallet}
estimates that transaction's gas itself. A script that sends it takes the limit from
`safeExecutionGas(client, safe, tx, { minBlock })`:

1. It reads at one numbered block: the latest, or `blockNumber`. When that block is before
   `minBlock`, it throws `SafeGasError` with problem `behind`. Pass as `minBlock` the block of the
   receipt of a transaction the SafeTx depends on, such as the registry's deployment.
2. It throws `SafeGasError` with problem `no-code` when a call in the SafeTx that carries data, or
   a delegatecall's target, has no code at that block. A call to such an address succeeds and runs
   nothing, so an estimate made before the registry's deployment is mined prices the Safe's own
   work alone.
3. It runs `eth_estimateGas` of the real `execTransaction`, from the Safe's first owner, with that
   owner's approval as the signature and the threshold set to 1. The check in step 4 runs the same
   way, so neither says anything about the signatures. It adds
   `SAFE_SIGNATURE_GAS`, 15,000 gas, for each signature of the Safe's real threshold, then
   `marginPercent`, 30 by default. That prices an ECDSA signature. An owner that is a contract,
   such as a nested Safe, signs under EIP-1271, whose check runs the owner's code and can cost
   more. A limit that is short makes `execTransaction` revert and spend its gas; the Safe's nonce
   stays, so the SafeTx can be sent again with a higher limit.
4. An `eth_call` at that limit, at the same block, must execute the SafeTx and return true. A
   limit that fails is doubled, up to three times and never past the chain's cap. When none
   executes, it throws `SafeGasError` with problem `reverts` and the decoded revert, such as
   `GS013: a call in the Safe transaction reverted`.

It returns the block, the estimate, the threshold, the gas it added for signatures, and
`gasLimit`.

On Sepolia on 4 December 2026, a 1-of-1 Safe sent a batch of `registerCanonicalization`,
`registerRecordType`, `registerSchema` and `setPublisher(key, true)` to a registry deployed in block
12,267,843. Its gas limit, 219,807, was 30% over an estimate of 169,083 gas made against block
12,267,842, before the registry had code, and the transaction reverted. Read through Tenderly's
public Sepolia endpoint on the same day:

| At block   | Read                                                         |       Gas |
| ---------- | ------------------------------------------------------------ | --------: |
| 12,267,842 | `eth_estimateGas` of the signed transaction                  |   169,083 |
| 12,267,843 | `eth_estimateGas` of the signed transaction                  | 2,830,576 |
| 12,267,843 | Smallest limit at which `eth_call` succeeds, to within 1,000 | 2,823,088 |
| 12,267,842 | `safeExecutionGas`                                           | `no-code` |
| 12,267,843 | `safeExecutionGas` `gasLimit`, from an estimate of 2,819,259 | 3,678,036 |

The same transaction, sent again with an 11,309,816 gas limit, used 2,735,242. An estimate made on
state that holds the registry, plus 30%, would have been enough; the estimate made a block early
left out the registrations themselves.

## Publishing transactions

`planPublish(...)` plans a release for one sending account:

1. It stops when the client's chain is not `chainId`, or when the gas limit is over the chain's
   cap. `maxTransactionGas(1)` is 2^24, EIP-7825's cap on mainnet; Sepolia runs the Glamsterdam
   rules and has none here.
2. It reads the latest block number and the registry's build at that block. A plan is built on the
   latest block, whatever block the client's reads use.
3. It stops at a record or release header the registry would refuse for its shape.
   `recordProblem` and `releaseHeaderProblem` check the zero subject, the hash rule, CID-1, the
   32-byte Arweave ID, a location, and the label. A label counts in UTF-8 bytes against the build's
   `maxLabelBytes` in [builds.ts](../src/config/builds.ts): 128 up to `v1.0.0-beta.1`, 256 from
   `v1.0.0-beta.2`, and the smallest known limit, `DEFAULT_MAX_LABEL_BYTES`, for code that matches
   none. One label over it reverts a whole `publish` call with `LabelTooLong`, so planning stops
   first. The plan records the limit as `maxLabelBytes`, and `sendPlan` checks every label against
   it again.
4. `checkPublisher` reads `isPublisher` and `owner` at that block. Any other account would revert
   with `NotPublisher` (rule REL-1), so planning stops.
5. Each `publish` call takes as many records as fit the sender's calldata limit and record limit.
6. Each candidate transaction is simulated with `eth_simulateV1` after the calls it depends on, with
   the gas limit it is sent with. It fits only when it succeeds at that limit. Every read and
   simulation of one plan uses the same block, which the plan records as `block`.

The plan is an `openRelease` for a new release, the `publish` calls and a `sealRelease`, each with
its calldata and simulated gas. `releaseId` is the release the plan publishes to; for a new
release, the ID the registry is expected to give it. For a release that is already open, the
planner reads how many records it holds, and the seal's expected count, in the plan and in each
simulation, includes them.

### Sender limits

| Sender                                                                 | Calldata per call | Records per call | Gas fields                 |
| ---------------------------------------------------------------------- | ----------------: | ---------------: | -------------------------- |
| `STANDARD_SENDER`: a browser or phone wallet, or a script              |            64 KiB |              100 | set from `eth_estimateGas` |
| `DESKTOP_FORWARDED_SENDER`: a browser wallet forwarded by 6529 Desktop |            10 KiB |               20 | left to the wallet         |

`openRelease` is limited to 4 KiB for both. With the Museum's record shape, a 36-byte CID and a
label of about 40 bytes, 17 records fit in 10 KiB. `vectors/publish-limits.json` has the case.

`readSenderCapability(provider, chainId)` reads the limits from the wallet. 6529 Desktop's
forwarding connector answers `wallet_getCapabilities` with its calldata cap
(`{"0xaa36a7": {"desktopForwarding": {"maxTransactionDataBytes": 10240}}}`). Any other wallet is a
standard sender.

### Senders

A `PublishSender` sends one transaction and resolves when it is mined, with its hash or with its
hash and receipt logs, and throws when it reverts. `eip1193Sender` checks the receipt's status. A
`callbackSender` passes on what its function returns, and `sendPlan` records that transaction as
mined. So the function throws for a reverted receipt itself: viem's `waitForTransactionReceipt`
returns one without throwing. `sendPlan(plan, sender, options)` sends the plan in order and stops at the
first failure. Before the first wallet prompt, `validatePublishPlan` checks the whole plan and
returns a frozen copy, and `sendPlan` sends only that copy, so a plan changed while it sends
changes nothing sent. The check refuses:

- a transaction to an address other than the plan's `registry`, or with a value other than 0;
- an action other than `openRelease`, `publish` and `sealRelease`, since governance calls go
  through the owner Safe;
- an `openRelease` anywhere but first, or a `sealRelease` anywhere but last;
- a `publish` or `sealRelease` for a release other than the plan's `releaseId`;
- calldata that is not the encoding of its action.

The copy's `description` and `records` come from the actions, not from the plan, so a screen that
shows them shows what is sent. `sendPlan` then checks each transaction's calldata against the
sender's limits (`senderLimitProblem`): `openRelease` against `maxOpenReleaseBytes`, every call
against `maxCalldataBytes`, and a `publish` call's records against `maxRecordsPerCall`.

`sendPlan` returns `{ hashes, steps, releaseId }`. For a plan that opens a release, it reads the
release ID from the opener's `ReleaseOpened` event, emitted by the plan's registry. It finds the
event in the receipt logs the sender returns or, for a sender that returns none, through
`options.client`. A plan that
opens a release with neither is refused before anything is sent. When another release was opened
and sealed after the plan was made, the registry gives this one a later ID; `sendPlan` then stops
before any publish.

- `eip1193Sender(provider, capability)` works with any EIP-1193 provider: an injected browser
  wallet, WalletConnect, or Desktop forwarding. When the wallet takes gas fields, gas comes from
  `eth_estimateGas` immediately before each send, after the previous transaction is mined, and is
  never capped at 2^24. It waits for each receipt, returns its logs, and throws on a revert or a
  wrong chain. Its third
  argument, `{ pollMs, timeoutMs, signal, onSubmitted }`, bounds the wait: after `timeoutMs`,
  600,000 ms by default, counted from submission, or when `signal` aborts, it throws a
  `ReceiptError` with the transaction hash. The deadline holds while a receipt request is still
  outstanding, so a provider that never answers does not extend it. `onSubmitted` receives the hash
  as soon as the wallet returns it; store it there. If it throws, the send still waits for the
  receipt and returns the error with the hash, and `sendPlan` stops after that transaction. The
  transaction can still be mined, dropped or replaced, so read the subjects' version counts before
  you plan again; a repeated `publish` reverts on `expectedVersion`.

  An answer to `eth_sendTransaction` that is not 32 bytes of hex throws before any wait. The wallet
  can have sent the transaction all the same, so check its activity before you send again. A
  receipt counts only when its `transactionHash` is the hash sent and its `to` is the plan's
  registry. Any other receipt throws a `ReceiptError` with the hash, so the logs `sendPlan` reads,
  such as an opener's `ReleaseOpened`, are that transaction's.

  The sender reads `eth_chainId` before gas estimation, again immediately before
  `eth_sendTransaction` and once more after the receipt. When the provider has `on` and
  `removeListener`, a `chainChanged` event that names another chain fails the send at any time from
  the first read to the receipt; one that names the plan's chain does not. A change before the send
  cancels it. A change after the wallet returned the hash, or another chain
  after the receipt, throws a `ReceiptError` with the hash, and `sendPlan` records no step for it.
  The wallet answers the receipt request on the chain it is on. On another chain the registry's
  address can hold no code, and a call to it succeeds without running anything. A provider that
  emits no `chainChanged` event is covered by the three reads only. A change while the receipt is
  pending stops the wait at the next poll. The read after the receipt waits up to 30 s and stops on
  the wait's `signal`, so a wallet that answers the receipt and then nothing cannot hold the send.
  When the capability's `setsChainId` is not `false`, the transaction also carries the plan's
  chain as `chainId`, so a wallet that checks that field refuses it on another chain.
  `DESKTOP_FORWARDED_SENDER` sets it to `false`, since Desktop forwarding documents no `chainId`
  field.

- `callbackSender(capability, fn)` wraps a function a UI layer already has, such as wagmi's
  `sendTransaction`.
- `exportForScript(plan)` gives the calldata and simulated gas of each transaction as JSON, for a
  script to send. It checks the plan with `validatePublishPlan` first, as `sendPlan` does, and
  exports the checked copy.
- `collectingSender()` collects the transactions without sending.

### When sending stops

Any failure after `sendPlan` starts sending throws a `PublishError`:

- `steps` lists the transactions mined before the failure, each with its index, description and
  hash;
- `failedIndex` is the transaction that failed;
- `hash` is that transaction's hash when the wallet returned one, including a transaction whose
  receipt the sender failed to read (a `ReceiptError` underneath, in `cause`);
- `releaseId` is the release the records were going to, or the one the registry opened instead.

`onSent` and a sender's `onSubmitted` are observers. `sendPlan` records each mined step, and reads
an opener's release ID, before it calls `onSent`. An observer that throws stops sending after the
transaction it observed, with a `PublishError` whose `steps` include that transaction and its
hash, whose `failedIndex` is the next transaction, and whose `cause` is the observer's error. A
throw of `undefined` stops sending too. A sender of your own whose observer threw returns
`observerFailed: true` with `observerError` in its `SentTx`.

A transaction with a `hash` can still be mined, dropped or replaced. Look it up before you plan
again. Then:

- To go on, read the subjects' version counts, leave out the records already published, and plan
  the rest with `target: { kind: "existing", releaseId }`. The planner reads how many records the
  release holds. A record already published that is left in with the `expectedVersion` it was first
  planned with fails its simulation (the contract's rule PUB-5), so planning stops. With
  `expectedVersion` set from the new counts, by `assignExpectedVersions` or by hand, only rule PUB-7
  refuses a record identical to its subject's latest version. From `v1.0.0-beta.2` the comparison
  includes `effectiveAt`; in `v1.0.0-beta.1` it does not. A subject listed twice in the release has
  another version after it, so its first record would be published again: leave out every record
  already published.
- To close the release with the records it holds, plan with no records and `seal: true`. The plan
  is one `sealRelease` whose expected count is the records already in the release.
- A release that is never sealed stays open, and while it is open the registry refuses any other
  `openRelease` with `ReleaseStillOpen` (the contract's rule REL-2). Any publisher key or the
  owner can seal it (rule REL-7).

### Gas under Glamsterdam

Sepolia runs the Glamsterdam rules, which charge new storage as state gas that the gas limit has to
pay for. On 22 November 2026 a simulated Safe transaction publishing 30 new subjects to an earlier
Sepolia test registry used 30,514,576 gas. It reverted with a 40,000,000 gas limit and succeeded
with 60,000,000. The planner therefore sizes calls by success at the limit, never by gas used. It
never sizes them from a local simulation, which runs older rules.

The planner's checks run each transaction after a compact prefix: every earlier call that is not a
publish, and earlier versions of the subjects it touches or an earlier deletion names. A deletion
reverts without the versions it deletes, so those stay. Each earlier transaction keeps its own
boundary, so a publisher key's plan, one call per transaction, stays one call per transaction when
a subject's versions span two batches. Some servers behind the public Sepolia
endpoint cap one `eth_simulateV1` request at 50,000,000 gas in total, and a whole release in one
request passes that. `dryRun` also runs the whole plan in one sequence. When that run fails after
45,000,000 gas or more while every compact run succeeded, `dryRun` reports that it probably hit the
cap.

For a Safe, the simulation signs with one owner's approval, which passes whatever nonce a SafeTx
carries, while `execTransaction` uses the Safe's own nonce. So `dryRun` reads the Safe's nonce at
the block it simulates on. When the plan's SafeTxs start below it, every transaction fails with an
error that says so, since signatures over a used nonce never execute. `readSafe(client, address,
blockNumber)` reads the owners, threshold and nonce at one block, the latest when `blockNumber` is
left out. These reads, at a fixed block, are retried when they reach an endpoint's lagging server,
as the simulation's are.

## Importing records

`parseRecordRows(text)` reads a records file with the package's strict JSON parser, so a member
named twice, which `JSON.parse` would read as the last one, and a lone surrogate in a string are
refused. A `subjectId` is exactly 32 bytes of hex, and `subject` is the text a subject ID is the
keccak256 of; a row gives both only when they agree. So it is for `schemaId` and `schema`, and for
`canonicalizationId` and `canonicalization`. A record type, schema or canonicalization that
starts with `0x` must be the full 32 bytes. A digest of 32 zero bytes is refused, as the registry
refuses it. Every field has one JSON type and nothing is converted: a text field is a string, and
`algorithm` and `expectedVersion` are numbers, so `"5"` or `true` is refused, never read as 5 or 1.
An optional field can be `null`, which counts as left out. A label is refused over
`maxLabelBytes`, the build's limit, which defaults to `DEFAULT_MAX_LABEL_BYTES`; `recordFromFile`
cuts a label to the same limit at a code point. Each error names its row, and each row returned
also passes `recordProblem`.

An `arweaveId` is 32 bytes of hex or Arweave's text form, 43 base64url characters without padding
or whitespace, which can itself start with `0x`. The last of the 43 characters leaves the 2 bits
past the 32 bytes at zero, so it is one of `AEIMQUYcgkosw048`. Any other last character is
refused, since `atob` would read it as the same bytes as one of those, and so are standard
base64's `+` and `/`.

An effective time is Unix seconds, from 1 to 2^40 - 1 (`MAX_EFFECTIVE_AT`), or an RFC 3339
date-time with a time zone; 0 and times before 1970 are refused. From `v1.0.0-beta.2` the registry
reverts above the bound (rule PUB-2). A time in milliseconds from 2004-11-03T19:53:47.776Z on is
above it, so it is refused. An earlier time in milliseconds is below the bound and reads as a time
in seconds far in the future, which the package cannot tell from an intended time. Earlier builds
take any non-zero uint64, but there rule PUB-7 leaves `effectiveAt` out when it compares a version
with the latest. A version whose only change is its `effectiveAt` reverts with `UnchangedRecord`, so a wrong
time cannot be corrected on its own. The package holds every build to the bound, in
`recordProblem` and so in `planPublish`.

`recordFromFile` puts the file name into `subjectTemplate` as it is: `$'`, `$&` and `$$` in a name
are text, so two names never give one subject ID. It refuses a template without `{name}`, such as
`museum:{Name}`, which would give every file the same subject ID. It refuses a name or template
that holds a lone surrogate, and `recordProblem`, `releaseHeaderProblem` and so `planPublish`
refuse such a label.
UTF-8 has no encoding for a lone surrogate and writes U+FFFD in its place, so two texts would give
the same bytes.

`recordFromFile(name, bytes, options)` builds a record from a file. It returns the canonical bytes
it committed to (`canonical`). Pin exactly those bytes with CIDv1, raw leaves and a 1 MiB chunker (`ipfs add --cid-version=1 --raw-leaves --chunker=size-1048576`). The pinned CID then equals the record's CID, which `unixfsFileCidV1` computes: one raw block up to 1 MiB, a dag-pb root over 1 MiB raw leaves above it. It refuses a file over 174 MiB, where the layout adds a second level,
and a canonicalization it does not know.

A file up to 32 MiB can be published, fetched and checked with the package's defaults. Above
that, `fetchContent` refuses the content unless the reader passes `maxBytes`, which goes up to
174 MiB (`MAX_FETCH_BYTES`), so a file from 32 MiB to 174 MiB is checked only by readers that
raise it.

## Test ETH and files on Sepolia

### Test ETH

Every transaction on Sepolia pays gas in Sepolia ETH, which has no market value. On 4 December
2026, 11 transactions deployed a registry, made seven registrations, and opened, filled and sealed a
17-record release. They used 56,479,238 gas and cost 0.000068 ETH, at 0.0010 to 0.0017 gwei per
gas.

A faucet sends Sepolia ETH to an address; ethereum.org lists Sepolia faucets
([Sepolia](https://ethereum.org/en/developers/docs/networks/#sepolia)). Each faucet sets its own
conditions. On 4 December 2026, the PoW Faucet at `sepolia-faucet.pk910.de` asked for an address
and proof-of-work mining in the browser, and for no account. An Anvil fork of Sepolia needs no test
ETH: Anvil's dev accounts are funded on the fork, and the fork tests run the Safe and publishing
flows there ([development.md](development.md#fork-tests)).

### Pinning and serving files

A reader fetches each record by its CID through an IPFS gateway, and checks the bytes against the
registry. The files have to be reachable before anyone checks a release:

- On your own IPFS node, add each file with the settings that give the record's CID,
  `ipfs add --cid-version=1 --raw-leaves --chunker=size-1048576` in Kubo
  ([Importing records](#importing-records)). Kubo offers the file to the IPFS network while the node
  runs, and serves it through its own gateway, which listens on `http://127.0.0.1:8080` by default,
  for the same machine only.
- A pinning service keeps a copy online on its own servers, under its own account terms.
- A public gateway fetches a CID from the IPFS network and serves it over HTTP. The package's
  default gateways are 6529's `media.6529.io` and `ipfs.6529.io`, then `ipfs.io` and `dweb.link`;
  6529 pins the content of its own registries.

The examples fetch through the package's default gateways. `IPFS_GATEWAYS`, a comma-separated
list of gateway URLs, replaces them, tried in the order given. To check a registry whose files only
your node holds:

```bash
IPFS_GATEWAYS=http://127.0.0.1:8080 REGISTRY=0x… node examples/verify-release.mjs
```

In code, `fetchContent` and `fetchFileIndex` take the list as `ipfsGateways`, and
`parseIpfsGateways` reads the same comma-separated text.

## What is tested

- Unit tests and `vectors/governance.json` cover each schema rule. They include accepted SafeTxs,
  and SafeTxs refused for value, gas fields, gas token, nonce, target or batch size. Others are
  refused for a high-impact call in a batch, an inner call's target or value, or a publishing call.
  The rest are refused for an on-chain schema document, a schema without a CID, a CID that breaks
  CID-1, or a zero publisher.
  The ownership-transfer cancel is accepted.
- A stub client that records `eth_simulateV1` calldata checks two things. The simulated seal of a partly filled release expects the records it already holds. A key's plan that publishes two versions of one subject in two transactions of a new release simulates, every run on one block.
- Unit tests check that the signing checks decide from the calldata, and ignore the actions
  listed with it. They check that `signCheckedSafeTx` sends nothing to the wallet when a check
  fails, and that the receipt wait keeps its deadline while a receipt request hangs. With keys
  made for each run, they check that `signCheckedSafeTx` and `proposeToTxService` refuse a
  signature by another account, another chain's signature and a bad v or length, and that
  `proposeToTxService` then posts nothing.
- Unit tests check each problem `checkBeforeSigning` lists for a successor or a new owner, with a
  stub client that answers by address, and that every read is at the check's block. They also check
  the cases that pass: a successor of a known build that the pinned Safe owns, and a new owner whose
  `VERSION()` is 1.3.0 or 1.4.1. A fork test checks the Sepolia Museum registry as a successor and
  the Safe v1.4.1 singleton as a new owner, which pass, and the registry's current owner as a new
  owner and an address with no code as each, which fail. It signs and sends nothing.
- The SafeTx hash matches a transaction the test Safe executed on Sepolia.
- A fork test batches the four registrations and the publisher key above through the test Safe,
  for a registry an Anvil dev account has not deployed yet. After the deployment, the transaction
  reverts at the estimate made before it plus 30%, and executes at `safeExecutionGas`'s limit,
  which refused to estimate before the deployment. Unit tests check, with a stub client, that every
  read uses one block, the refusals, the gas per signature and the doubling of a limit that fails.
- The senders are tested with a mock EIP-1193 provider.
- `pnpm test:fork` runs the flows on an Anvil fork of Sepolia with the real test Safe. The Safe
  grants a publisher key and batches three registrations, each SafeTx executed after two
  impersonated owners approve its hash. The key publishes a 40-record release in calls of at most
  10 KiB through `eip1193Sender`. The key then resumes a partly filled release and seals it, and
  the Safe deletes a version. Anvil runs Foundry's Osaka rules,
  so gas on the fork is lower than on Sepolia.

No test proposes to a live Safe Transaction Service, signs in a real wallet, goes through Desktop
forwarding or sends on Sepolia.
