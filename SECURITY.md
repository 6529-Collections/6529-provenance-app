# Security

`@6529-collections/provenance-core` holds no key and stores nothing. What it can get wrong is an
answer: a match for content that does not match, or a SafeTx or transaction that differs from what a
signer means to approve. The package is version 0.8.0. It has not been audited, and no audit is
planned.

## Report a vulnerability

Report it privately, by either route:

- GitHub's private vulnerability reporting: the **Report a vulnerability** button on this
  repository's Security tab.
- A direct message to the owner, `@punk6529`, on 6529.io. This route works at all times, and is the
  one to use if the GitHub form is missing or fails.

Do not open a public issue or pull request, and do not post details in a wave. Include what you
found, how to reproduce it, the commit you tested and what it lets an attacker do. Never include
real keys or seed phrases. Use throwaway Sepolia keys.

## What the package is trusted with

Governance SafeTxs are signed in the signer's own wallet through EIP-1193. Publishing transactions
are sent by a sender the caller injects. The package holds no key for either.

The optional exports, from the entry points `/linked-art`, `/iiif`, `/lido` and `/premis`, read
neither the chain nor the network, and check no digest. The caller passes payloads whose bytes
already matched their registry digests, and each export writes documents from them. A flaw in an
export misstates a record in the document it writes; it cannot change a record or sign anything.
The examples in `examples/` that drive them read the chain and IPFS and verify every version first.

A digest says nothing of a payload's shape: the registry stores whatever bytes the publisher sends.
Each export first checks the JSON type of every payload field it reads (`payloadShapeProblem`).
It leaves out a payload that fails and says why, so a value of a record reaches a document only as
text, a number or a structure the export builds. That stops a payload from naming an XML element in
LIDO or PREMIS, adding a JSON-LD keyword such as `@context` to Linked Art, or giving a file CID
that names a path. The XML writer also refuses any element or attribute name that is not an XML
name, and any child that is not text or an element it made. The check covers types only, not the
profile's other rules, so a payload that passes can still fail the profile checker and still say
something false.

IIIF clients read a `summary`, `metadata` or `requiredStatement` value that starts with `<` and
ends with `>` as HTML. The IIIF export ends such a value with a space, as section 4.5 of
Presentation 3.0 recommends for text. The examples write a Linked Art document only at a path
built from its class, its subject ID and a CID read with `parseCidV1`. They write an IIIF file only
at a path of the form the build gives.

## Known limits

The registry's own limits are in the contract repository's
[SECURITY.md](https://github.com/6529-Collections/6529-provenance/blob/main/SECURITY.md), and the
profile's, sealed records among them, in [profile/docs/gaps.md](profile/docs/gaps.md). The
package's are these:

- Every fact about a registry comes from the RPC endpoint the caller's client uses. An endpoint that
  lies can return a wrong owner, wrong versions or a wrong digest, and a verification then compares
  against that wrong digest. The code-hash check does not help, because the same endpoint answers
  it. Use your own node for a check that matters.
- A read with no block number uses the finalized block the endpoint reports, so a result cannot be
  undone by a reorg unless the chain's finality fails or the endpoint lies about it. A client set to
  read the latest block (`blockTag: "latest"`) can show state a reorg later removes. Publishing,
  governance and the simulations read the latest block, since a transaction runs on it.
- Gateways, URLs and locations files decide only where bytes come from. A match needs the fetched
  bytes to hash to the digest from the chain and to be in canonical form, so a host cannot make
  other content pass.
  A host can withhold content or serve content that fails. `acceptVerified` refuses a body whose
  digest does not match on its hash, before anything parses it. `verifyBytes` canonicalizes the
  bytes it is given even when their digest does not match, to name their form. For JSON that costs
  many times their size in memory, so a server that checks bodies from untrusted hosts passes them
  through `acceptVerified` first. `fetchContent` on its own checks every
  body, from any location, against the version's CID when the package can check that CID from the
  bytes, and never the digest. `cidChecked` says whether it did; with no CID, or one it cannot
  check, a body is returned unchecked. Before showing bytes as the published ones, a caller passes
  it `acceptVerified` or calls `verifyBytes` on what it returns.
- `fetchBytes` follows at most 5 redirects, each only to the same scheme, port and host or a
  subdomain of that host, so a location cannot send a server's fetch to another host. The host's
  own DNS still decides where its name and its subdomains point. Every hop is checked against the
  URL first asked for. A browser hides a redirect's target from script and cannot be stopped
  before one. There the browser follows the redirects by its own rules and limit, and the hops in
  between are unchecked. Only the final URL is checked, after the requests were made, and with no
  final URL the fetch fails.
- A canonicalization literal means what one registry registered. `canonicalizationKindFor` reads a
  profile literal by its profile meaning only when the registry registered it with the profile
  page's CID, and any other literal only through the registry's alias map. Given a literal alone,
  `verifyBytes` reads the profile's three literals by name, without that check. The entries of
  `canonicalizationAliases` are the maintainers' reading of two earlier Sepolia test registries,
  each with its evidence; a caller that passes its own map trusts whoever wrote it.
- The code-hash and ERC-165 checks confirm a registry's code. They do not show who deployed it. The
  pins in `src/config/registries.ts` say only that the maintainers deployed those addresses: the
  Museum's mainnet registry and its Sepolia test registries. A 1-of-1 Safe v1.5.0,
  `MAINNET_MUSEUM_REGISTRY_SAFE`, owns the mainnet registry: it has one owner and a threshold of 1,
  so one signer's key controls the registry's registrations, publisher keys, deletions, successor
  and ownership. `checkBeforeSigning` checks a SafeTx before that signer signs it, and adds no
  second approver.
- With `pointer` or `tryMembers`, `verifyBytes` checks one JSON member of a file and reports
  `member-match`. That covers the member only. An envelope around a published payload can be forged
  and still give `member-match`, so its fields are unchecked
  ([verifying.md](docs/verifying.md#records-inside-a-wrapper)).
- With `acceptCanonicalForm`, `verifyBytes` reports `canonical-match` for bytes whose canonical
  form equals the published bytes while the bytes themselves differ. A screen that shows it as a
  plain match tells the reader they hold the published file when they do not. `verified` is false
  for every verdict but `match`.
- `verified` needs the version's CID to address the fetched bytes, or the version to have none. A
  CID the package cannot check from the bytes gives verdict `cid-unchecked` and `verified` false.
  Such a CID is a dag-pb CID made with other import settings than 1 MiB raw-leaf chunks. It can
  also be a CID whose hash function is not SHA-256, Keccak-256 or identity, or whose codec the
  package does not know. A dag-cbor, dag-json or json CID is one too when its multihash names bytes
  that do not decode under its codec. `contentVerified` is then true: the bytes are the published bytes, but whether that
  CID's location holds them is unchecked. A screen that shows `contentVerified` as a plain match says the IPFS location was
  checked when it was not.
- For a dag-cbor, dag-json or json CID, the package decodes the bytes by the codec's strict rules
  (`blockDecodeProblem`) before it reports `match`. It does not decode a dag-json link or bytes
  member, the `/` name, and it refuses dag-cbor that is not in its strict form, so a block another
  decoder reads can give `not-checkable` here. `fetchContent` refuses a body a dag-pb CID's 1 MiB
  raw-leaf rebuild does not give, so content added with other import settings is not fetched.
- `verifyBytes` reports in `pairing` whether the canonicalization's page names the version's hash
  algorithm. The registry accepts any pair, and a pair the page does not name still gives `match`
  when the bytes hash to the digest. A screen shows `not-named` beside the verdict.
- The contract stores a label's bytes without checking that they are UTF-8, and the readers that
  return a version or a release decode a label with U+FFFD for each invalid sequence. Only
  `readVersionLabel`, `readReleaseLabel` and `decodeLabel` show the bytes and whether they are
  valid UTF-8.
- A sealed release shows how many records it holds. `reconcileRelease` checks which records they
  are against the release's manifest, and until a reader runs it, a release's membership is
  unchecked. It accepts a manifest whose header CID it cannot check, since the manifest's digest
  decides which records it lists, and reports that CID's status as `headerCid`. A row's CID for a
  deleted version cannot be compared from state (`locator` `unavailable`), so that row's location
  is unchecked while its membership holds.
- `readCurrentVersion` calls `current` on a registry of a build before `v1.0.0-beta.1`, the earlier
  Sepolia test registries included. That call reads every deleted version above the live one, so a
  subject with thousands of them can pass an RPC endpoint's gas cap, and the read then throws.
- `checkBeforeSigning` and `planPublish` check the client's chain, and `checkRegistry` and
  `readOverview` check it when given `chainId`. The other read functions trust the client to be on
  the chain the caller means. A registry and a Safe can sit at the same addresses on two chains.
  `makeClient` builds a client for any chain ID it is given, and the endpoint answers for that
  chain only when `chainId` is checked.
- The planner refuses a label over the build's limit only for builds `src/config/builds.ts` lists;
  code that matches none gets the smallest known limit, 128 bytes.
- A plan is simulated against the latest block, and state can change before a transaction runs. If
  another publish reaches a subject first, the registry's `expectedVersion` check makes yours
  revert. `sendPlan` sends only a validated, frozen copy of the plan, to the plan's registry, and
  stops before any publish when the registry opens another release than the plan's. The Safe dry run sets the threshold to 1 inside the simulation only, so it says nothing
  about whether enough signers approve.
- `eip1193Sender` takes a receipt only when its `transactionHash` is the hash the wallet returned
  and its `to` is the plan's registry, and refuses an answer to `eth_sendTransaction` that is not
  32 bytes of hex. It trusts the wallet's provider for the receipt's status and logs: a provider
  that lies about them can make a failed transaction look mined.
- `eip1193Sender` reads the wallet's chain before gas estimation, again immediately before each
  send and once more after the receipt. A `chainChanged` event that names another chain at any time
  in between fails the send. A wallet can still change chain after the read before the send and
  before it signs. Except through 6529 Desktop forwarding, the transaction names the plan's chain
  in `chainId`, so a wallet that checks that field refuses it. Through Desktop forwarding, the
  listener and the read after the receipt catch a change in that interval, and the send throws a
  `ReceiptError` with the hash
  instead of recording the step. A wallet that answers `eth_chainId` falsely and emits no
  `chainChanged` event is not caught.
- `decodeGovernanceSafeTx` decodes a SafeTx into named calls for the signing screen, and
  `checkBeforeSigning` decides from that decoding, not from the calls listed with the SafeTx.
  `signCheckedSafeTx` signs only after those checks pass. A front end that shows something else,
  or calls `signSafeTx` without the checks, can still mislead a signer. The package cannot prevent
  that.
- `declareSuccessor` names a successor once, and the contract checks only that the address holds
  code and is not the registry itself (rule AUT-5). The guard against a wrong successor is
  `checkBeforeSigning`, which lists a successor whose code hash matches no known build, whose
  `owner()` cannot be read or is not the pinned Safe, or that is frozen, and names its build and
  owner. A signer who signs through another tool, or without the checks, has no such guard.
- `signCheckedSafeTx` does not sign a `transferOwnership` to an address with no code, an EIP-7702
  delegation, or a `VERSION()` below 1.3.0. It reads that version, which any contract can return,
  so a contract that is not a Safe and returns 1.3.0 or later passes as one.
- `signCheckedSafeTx` and `proposeToTxService` accept only an ECDSA signature of the SafeTx's hash
  that recovers to the expected owner, with v of 27 or 28 (0 and 1 become 27 and 28). A wallet that
  signs with another account, or returns something else, is refused before anything is posted. An
  owner that is a contract, such as a nested Safe, signs under EIP-1271, which these functions do
  not accept; `signSafeTx` does not check the signature at all.
- A Safe Transaction Service API key passed to `proposeToTxService` is sent only to the service URL
  passed with it. The package asks `fetch` not to follow a redirect from that URL and throws on
  one, so with the platform's `fetch` neither the key nor the proposal goes to another URL. A
  `fetchImpl` that follows a redirect anyway can send both on before the package sees the answer.
  The package then throws if the response says it was redirected, and cannot tell otherwise.
- `safeExecutionGas` takes its estimate and its check from the RPC endpoint, at one block. An
  endpoint that answers wrongly, or state that changes before the transaction runs, can leave the
  limit too low, and the transaction then reverts and spends its gas. It refuses to estimate while
  a call that carries data, or a delegatecall's target, has no code, so it cannot price a registry
  that is not deployed yet. A call with no data, such as a plain transfer of ETH, is not checked.
  The estimate and the check both run with the threshold set to 1 and one owner's approval, so they
  say nothing about the signatures. `SAFE_SIGNATURE_GAS` prices an ECDSA signature; an owner that is
  a contract signs under EIP-1271, whose check can cost more, and a limit that is short reverts,
  spends its gas and leaves the Safe's nonce.
