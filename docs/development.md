# Development

The package is TypeScript compiled to ESM (`module` and `moduleResolution` `NodeNext`), so it loads
in Node, in a bundler such as Next.js's, and in a browser. Relative imports end in `.js`. ESLint
refuses imports of React, Next.js, wagmi and Safe's SDKs in `src/`.

## Toolchain

- Node.js 22.12 or later (`engines` in [package.json](../package.json)) and pnpm 10
  (`packageManager` pins the version).
- For the fork tests: Foundry's `anvil` (tested with 1.7.1).
- For the writing check: Python 3.10 or later.

On Windows, some paths under `test/fixtures/` pass Git's default limit of 260 characters when the
clone sits in a deep folder. Clone to a short path, or turn on long paths for that clone:

```bash
git -c core.longpaths=true clone https://github.com/6529-Collections/6529-provenance-app.git
```

## Checks

Run every check before you open a pull request. CI runs the same commands.

```bash
pnpm install --frozen-lockfile
```

| Command                                                                                                                                                                                                                             | Fails when                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm abi:check`                                                                                                                                                                                                                    | The vendored ABI or code snapshot differs from `src/abi/pin.json` (with `--with-contract`, from the pinned tag), the TypeScript ABI differs from the snapshot, a selector or the interface ID does not match, or `src/config/builds.ts` lacks the pinned build |
| `pnpm lint`                                                                                                                                                                                                                         | ESLint finds an error, including a UI or wallet import in `src/`                                                                                                                                                                                               |
| `pnpm format:check`                                                                                                                                                                                                                 | A file is not formatted by Prettier                                                                                                                                                                                                                            |
| `pnpm typecheck`                                                                                                                                                                                                                    | TypeScript finds an error                                                                                                                                                                                                                                      |
| `pnpm test`                                                                                                                                                                                                                         | A unit test or a vector fails, or a golden IIIF, Linked Art, LIDO or PREMIS export leaves its official schema ([standards-schemas.mjs](../scripts/standards-schemas.mjs), which fetches the pinned schemas on the first run)                                   |
| `pnpm build`                                                                                                                                                                                                                        | The package does not compile to `dist/`                                                                                                                                                                                                                        |
| `python tools/check_writing.py --strict banned,emdash,exclaim,emoji,ids,process,glossary,opening,defensive-heading,mind-reading,self-reference,what-why,opening-caveat,slogan-opener,pointer-ending,disclaimer-pile,negative-close` | A page, profile pages included, breaks a strict rule of [WRITING.md](WRITING.md#the-check): a word fault such as a banned word, or a structural fault such as an opening that describes the page                                                               |
| `python tools/test_check_writing.py`                                                                                                                                                                                                | The writing check misses a fault its tests plant, or hits a sentence they mark as fine                                                                                                                                                                         |
| `python profile/tools/check.py`                                                                                                                                                                                                     | A profile example is accepted or rejected wrongly, a generated file differs from `build.py`'s output, or a Sepolia record no longer hashes to its on-chain value. Needs `pip install --require-hashes -r profile/requirements.txt`                             |
| `pnpm test:fork`                                                                                                                                                                                                                    | A fork flow fails                                                                                                                                                                                                                                              |

`pnpm check` runs the first six.

## The ABI pin

`src/abi/` holds `ProvenanceRegistry.abi.json` and `ProvenanceRegistry.code.json`, byte for byte
from the contract repository's `test/snapshots/` at tag `v1.0.0-beta.1`, and `pin.json` with the tag,
its commit and the SHA-256 of both files. `src/abi/provenanceRegistry.ts` is generated from the
snapshot, so viem types every read and write from it.

The package also reads three earlier test builds from before `v1.0.0-beta.1`, listed by code hash
in [src/config/builds.ts](../src/config/builds.ts). Three earlier Sepolia test registries run test
builds 1 and 2; no registry runs test build 3. Test builds 1 and 2 have no `sealedBy` in
`getRelease` and `ReleaseSealed` and no declaration time in `SuccessorDeclared`. Test builds 1 to 3
have no `findCurrent` and emit the owner and publisher log indexes in `OwnerChanged` and
`PublisherSet` as `uint32`, where `v1.0.0-beta.1` emits `uint256`. `src/abi/legacy.ts` holds the
fragments of `getRelease`, `ReleaseSealed` and `SuccessorDeclared` for test builds 1 and 2, and the
`uint32` forms of the two log events. `readReleases` and `planPublish` pick the fragment by the
registry's runtime code hash (`sealedBy` in `builds.ts`), and the simulator parses the events of
every known build. A release read from a registry of test build 1 or 2 has `sealedBy` set to the
zero address, because those builds do not record it. `readCurrentVersion` calls `current` on a
build without `findCurrent` (`findCurrent` in the same file).

Without the contract repository, `pnpm abi:check` compares the files with the hashes in `pin.json`,
and the XOR of the ABI's function selectors with the interface ID in the code snapshot. That catches
a changed signature. A selector leaves out parameter names, though. An ABI in which two members of
a tuple trade names, such as `subjectId` and `arweaveId` of `RecordInput`, passes once `pin.json`
carries its hash. The calldata viem then encodes puts each value in the other's place. Only the
comparison with the tag catches it. With a clone of the contract repository, the check compares
both files byte for byte with the tag's `test/snapshots/`, and `--with-contract` makes it fail when
`CONTRACT_REPO` is not set:

```bash
CONTRACT_REPO=../6529-provenance pnpm abi:check --with-contract
```

CI clones `6529-Collections/6529-provenance` at the tag `pin.json` names and runs the check that
way. On 4 December 2026, an ABI with those two names swapped, its hash in `pin.json` and
`provenanceRegistry.ts` rendered from it, passed `pnpm abi:check` and `pnpm test`, and failed
`pnpm abi:check --with-contract` against a clone of `v1.0.0-beta.1`.

To move to a new tag, sync from a clone, add the tag's build to
[src/config/builds.ts](../src/config/builds.ts), and run the checks:

```bash
pnpm abi:sync --repo ../6529-provenance --tag v1.0.0-beta.1
```

## Unit tests and vectors

`test/*.test.ts` run with Vitest in Node.

| Area                                             | Checked against                                       |
| ------------------------------------------------ | ----------------------------------------------------- |
| RFC 8785                                         | The RFC's own examples                                |
| CIDs, hashing, verification                      | The contract repository's Museum test vectors         |
| Locations and records files                      | Their documented formats and error messages           |
| Batch building, MultiSend, Safe transaction hash | A transaction the test Safe executed on Sepolia       |
| Governance SafeTxs                               | Each rule of the Desktop SafeTx schema                |
| Gas planner, calldata limits                     | A gas model shaped like the Glamsterdam figures       |
| Seal counts, chain and record checks             | A stub client that records `eth_simulateV1` calldata  |
| Senders                                          | A mock EIP-1193 provider                              |
| Current version                                  | A model of the registry's `findCurrent` and `current` |
| SafeTx signatures                                | Keys made for each run with viem                      |
| Manifest reconciliation                          | A stub client, with forged and malformed rows         |
| File indexes                                     | The Museum catalog's index, and test-built indexes    |
| Publish plan validation, opened release ID       | Hand-built plans, and a mock provider's receipt logs  |
| Registry iterators, fetch size limits, redirects | A stub client and a stubbed `fetch`                   |
| Codec decoding of single-block CIDs              | Hand-built DAG-CBOR, DAG-JSON and JSON blocks         |
| Read block tag, reads without Multicall3         | A stub client that answers each call alone            |
| Label limits per build                           | Plans and records over 128 and 256 bytes              |
| A shared fork's revert                           | A stubbed JSON-RPC node that answers `evm_revert`     |

`vectors/*.json` hold plain JSON inputs and outputs, and `test/vectors.test.ts` checks this code
against them. Each file starts with a description of its fields. Cases with a `source` field have
outputs from outside this code: RFC 8785, FIPS 180-4, the Museum vectors, or a Safe execution on
Sepolia. After a deliberate change, rewrite them and review the diff:

```bash
pnpm vectors:write
```

`test/live/` runs against Sepolia when `LIVE=1` (`pnpm test:live`). It runs a dry run through the
test Safe, a failing call, and the planner packing 120 records. It also fetches the first and last
record of the Museum catalog's first two releases on the earlier catalog registry by their own
CIDs from 6529's IPFS and verifies them. It reconciles release 1 of the beta.1 Museum registry and
of the earlier profile registry with their manifests. It reads a Museum record's current version
on the beta.1 registry and on the earlier catalog registry and compares each with `current`. It
runs the README's fetch-then-verify example and reads a release label's bytes. It
sends nothing. `SEPOLIA_RPC_URL` replaces the endpoint.

## Fork tests

`pnpm test:fork` runs the files in `test/fork/` one at a time. Each starts its own Anvil on a free
port the operating system picks. Every file but one forks the latest Sepolia block with chain ID 31337. It forks the latest block because some servers behind the public endpoint have pruned state
a few hundred blocks back. Set `SEPOLIA_RPC_URL` to use another endpoint. Each of those files checks with
`anvil_nodeInfo` that the node on its port forks the block it asked for, and stops only that
process. Owners it impersonates stop being impersonated in a `finally` block.

`test/fork/current.fork.test.ts` deploys its own registry of contract tag `v1.0.0-beta.1` on the
fork, owned by an Anvil dev account that publishes and deletes there. Its creation code is in
[`test/fixtures/ProvenanceRegistry.v1.0.0-beta.1.creation.json`](../test/fixtures/ProvenanceRegistry.v1.0.0-beta.1.creation.json),
compiled from the tag with `forge build` (Foundry 1.7.1). The test checks that the deployed runtime
code hashes to the tag's `runtimeCodeHash` in `src/config/builds.ts`, so a wrong file fails. To
rebuild it, compile `src/` of the tag in the contract repository and take `bytecode.object` from
`out/ProvenanceRegistry.sol/ProvenanceRegistry.json`.

`test/fork/anychain.fork.test.ts` starts a fresh Anvil chain with chain ID 424242, which forks
nothing and has no Multicall3. It deploys the same build there and publishes a record. It then
reads the record with `makeClient(424242, url)`: at the finalized block before and after 70 blocks
are mined, and at the latest. It reaches no public network.

A node you already run is used only when `FORK_SHARED_URL` names it. Each file then takes an
`evm_snapshot` before its tests and reverts to it afterwards, and it still sets balances,
impersonates the test Safe's owners and sends transactions on that node in between.

In CI the `fork` job runs on every pull request and is meant to be a required check. When the pull
request changes nothing under `src/`, `test/`, `vectors/` or `scripts/`, nor `package.json` or the
lockfile, the job reports success without starting Anvil.

The `test:fork`, `test:live` and `vectors:write` scripts set their environment variable through
[`scripts/vitest-env.mjs`](../scripts/vitest-env.mjs), which takes `NAME=value` arguments, sets
them, and runs Vitest with the rest. They work the same in the Windows command prompt, PowerShell
and a POSIX shell. On 29 November 2026, on Windows Server 2025 with Node 24.16.0 and Anvil 1.7.1,
`pnpm test:fork` and `pnpm test:live` passed when run from `cmd.exe`, pnpm's default script shell
on Windows. To run another Vitest command with a variable set:

```bash
node scripts/vitest-env.mjs FORK=1 run test/fork/flows.fork.test.ts
```

## The writing check

`tools/check_writing.py` reads every Markdown page git lists, `profile/` included, except the
frozen ones: CHANGELOG.md, CLAUDE.md, the copies of content under `test/fixtures/` and
`profile/examples/`, and `profile/docs/canonicalization/`, whose hashes are registered on a
Sepolia registry. [WRITING.md](WRITING.md#the-check) describes its rules, its output and how to
opt a line out. `tools/test_check_writing.py` tests it; it is a copy of the contract repository's
checker with this repository's page list, and the two change together.
