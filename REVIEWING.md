# Reviewing the provenance core and profile

6529 provenance keeps an institution's curatorial record on Ethereum, where any front end can read
and check it without a 6529 server. Its off-chain half has two parts: the TypeScript package that
a front end can use to read, verify, govern and publish a `ProvenanceRegistry`, and the draft record
profile in `profile/`.
The contract runs on Ethereum mainnet and Sepolia and has not been audited, with no audit planned.
The package is not on npm, and the profile is a draft. The contract has its own reading order in
[6529-provenance](https://github.com/6529-Collections/6529-provenance/blob/main/REVIEWING.md).

Read the rows below in order. Each one names the page or file that owns a fact.

## The package

| Read                                                                                                                                           | Then check                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [README.md](README.md)                                                                                                                         | What the package does and what it does not, and its status                                                                                                                                                                                                                    |
| [SECURITY.md](SECURITY.md#what-the-package-is-trusted-with)                                                                                    | What a caller trusts the package with, and its [known limits](SECURITY.md#known-limits)                                                                                                                                                                                       |
| [`src/jcs.ts`](src/jcs.ts), [`src/cid.ts`](src/cid.ts), [`src/verify.ts`](src/verify.ts)                                                       | RFC 8785, the hashes and CIDs, and the verification result. [docs/verifying.md](docs/verifying.md) states [what a match covers](docs/verifying.md#records-inside-a-wrapper) and the [limits](docs/verifying.md#limits)                                                        |
| [vectors/](vectors)                                                                                                                            | Inputs and expected outputs as plain JSON, for a second implementation. [`test/vectors.test.ts`](test/vectors.test.ts) runs all nine files                                                                                                                                    |
| [`src/reconcile.ts`](src/reconcile.ts)                                                                                                         | How a release is checked against its manifest, in the format [docs/release-manifest.md](docs/release-manifest.md) defines ([verifying.md](docs/verifying.md#releases-and-their-manifests))                                                                                    |
| [`src/safe.ts`](src/safe.ts), [`src/governance.ts`](src/governance.ts)                                                                         | The EIP-712 SafeTx, the calls the owner Safe can make, and how they decode back into named calls ([publishing.md](docs/publishing.md#governance-safetxs))                                                                                                                     |
| [`src/publish.ts`](src/publish.ts), [`src/senders.ts`](src/senders.ts), [`src/simulate.ts`](src/simulate.ts), [`src/dryrun.ts`](src/dryrun.ts) | How a release is split into transactions, each simulated with `eth_simulateV1` on the chain before it goes to a sender, with gas from the chain, and the senders that carry the transactions to the chain ([Gas under Glamsterdam](docs/publishing.md#gas-under-glamsterdam)) |
| [docs/standards/](docs/standards)                                                                                                              | The optional Linked Art, IIIF, LIDO and PREMIS exports: what each maps and leaves out. They read no chain and check no digest ([SECURITY.md](SECURITY.md#what-the-package-is-trusted-with))                                                                                   |
| [`src/abi/`](src/abi) and [`src/config/`](src/config)                                                                                          | The ABI pinned to a contract tag, the known builds by code hash, and the registry pins. `pnpm abi:check` compares the files with `src/abi/pin.json`, as CI does. With `CONTRACT_REPO` it also compares them with the tag ([The ABI pin](docs/development.md#the-abi-pin))     |
| [docs/development.md](docs/development.md#checks)                                                                                              | Every check CI runs, and the [fork tests](docs/development.md#fork-tests) on an Anvil fork of Sepolia                                                                                                                                                                         |
| [docs/review-dispositions.md](docs/review-dispositions.md)                                                                                     | Each finding of an external review, and whether it was fixed or why it stays                                                                                                                                                                                                  |

## The profile

| Read                                                                                                                                         | Then check                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| [profile/README.md](profile/README.md)                                                                                                       | What the profile adds to the registry, and its status                                                                        |
| [profile/docs/core.md](profile/docs/core.md)                                                                                                 | The payload every record shares, and what a reader checks against the registry                                               |
| [profile/docs/subject-ids.md](profile/docs/subject-ids.md)                                                                                   | How a subject ID is derived, and why the preimage splits one way only                                                        |
| [profile/docs/canonicalization/](profile/docs/canonicalization)                                                                              | The three ways bytes are hashed                                                                                              |
| [profile/schemas/](profile/schemas) and [profile/profile.json](profile/profile.json)                                                         | One JSON Schema per family, and every literal, ID, hash and CID, generated by `profile/tools/build.py`                       |
| [profile/docs/gaps.md](profile/docs/gaps.md)                                                                                                 | What the profile cannot do, including [sealed records](profile/docs/gaps.md#sealed-records) and digests that confirm guesses |
| [profile/docs/conformance.md](profile/docs/conformance.md)                                                                                   | What the checker tests, the error codes, and the examples it must accept and reject                                          |
| [profile/docs/museum-standards.md](profile/docs/museum-standards.md)                                                                         | How the families line up with CIDOC CRM, Linked Art, LIDO, Spectrum, PREMIS and IIIF, with sources                           |
| [profile/docs/vocabularies.md](profile/docs/vocabularies.md), [json-ld.md](profile/docs/json-ld.md), [spectrum.md](profile/docs/spectrum.md) | The optional vocabulary checks, the JSON-LD contexts and the Spectrum guide                                                  |
| [profile/docs/README.md](profile/docs/README.md#open-questions)                                                                              | The open questions                                                                                                           |

The 6529 Network Museum's registry on Ethereum mainnet, `0x03412407fB9B9c38fFBA1046712a6d8cd9D52707`,
runs contract `v1.0.0` and holds the Museum's catalog under profile V1.3, in release 1
([deployments](https://github.com/6529-Collections/6529-provenance/blob/main/docs/deployments.md#ethereum-mainnet-museum-registry)).
Its registry on Sepolia, `0xD21b24aE64D82685B0752db11Fe6af473999A55C`, runs the same code,
deployed from tag `v1.0.0-beta.3`, and holds the catalog under profile V1.2. The earlier Sepolia
Museum registry, `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03` of `v1.0.0-beta.1`, keeps releases 1
to 3 as history. Its release 1 holds 589 records under profile V1.1, and release 2 holds version 2
of each under profile V1.2
([Sepolia registries](https://github.com/6529-Collections/6529-provenance/blob/main/docs/sepolia-registries.md#earlier-test-registries)).
`node examples/verify-release.mjs --files`, after `pnpm build`, checks every record and file of
every sealed release of the Museum's mainnet registry from the chain and IPFS. `CHAIN_ID=11155111`
checks the Sepolia registry, `REGISTRY` picks another registry, and `RELEASE` one release
([README](README.md#check-the-live-release-yourself)). The Museum at
[6529.io/museum/network](https://6529.io/museum/network) reads the Sepolia registry
`0xD21b24aE64D82685B0752db11Fe6af473999A55C`, not the mainnet one, as its `version` meta tag
showed on 12 December 2026 ([README](README.md)). Its server
checks each record against the chain and builds the pages from the records that match. The browser
checks each still image against the release's file index before showing it, and checks every
record again when you press Verify. Its registry reader and record verifier are its
own; it copies this package's v0.5.5 code for the file index, CID parsing and the IIIF, LIDO and
Linked Art exports.

## Run it

```bash
pnpm install --frozen-lockfile
pnpm check
pip install --require-hashes -r profile/requirements.txt
python profile/tools/check.py
```

## Report what you find

Report a security issue privately, as [SECURITY.md](SECURITY.md#report-a-vulnerability) describes.
Anything else is an issue or a pull request, under the rules in [CONTRIBUTING.md](CONTRIBUTING.md).
