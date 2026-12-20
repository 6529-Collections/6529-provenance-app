# Agent guide

An automated coding agent in this repository follows [CONTRIBUTING.md](CONTRIBUTING.md) like any
contributor, and the rules below as well.

## Scope

- The repository holds the framework-agnostic core package, `@6529-collections/provenance-core`,
  and the provenance profile in `profile/`: schemas, specification pages, examples and its
  Python checker, which uses the standard library plus `rfc8785` only. The package never imports
  the profile.
- The package's optional exports are part of it: Linked Art (`src/linkedArt/`, entry point
  `/linked-art`), IIIF (`src/iiif.ts`, `/iiif`), LIDO (`src/lido.ts`, `/lido`) and PREMIS
  (`src/premis.ts`, `/premis`). The main entry point does not load them. Each has a page in
  `docs/standards/`, and none adds a dependency.
- Screens live in `6529seize-frontend` and 6529 Desktop. Do not add React, Next.js, wagmi or other
  UI code here. The contract and its specification live in `6529-Collections/6529-provenance`.
- **Maturity: not audited, no audit planned.** The 6529 Network Museum's registry runs on Ethereum
  mainnet, and its test registries on Sepolia. The contract's SECURITY.md gives why the risk stays
  small. Never write that the contract or this package is audited, or that an audit is coming. <!-- writing: allow false-claim: the sentence forbids these claims -->
- Record types, schemas and canonicalizations are data read from each registry. Do not hard-code an
  institution's names into the package.

## Rules for code

- TypeScript strict, ESM (`NodeNext`), viem as the only dependency. Relative imports end in `.js`.
- A behavior change that a second implementation would see updates `vectors/` (`pnpm vectors:write`)
  in the same change, with the diff reviewed.
- Governance SafeTxs follow the 6529 Desktop SafeTx schema. A rule change there changes
  `src/governance.ts`, its tests and `vectors/governance.json` together.
- The ABI comes only from `src/abi/`, pinned to a contract tag, and `pnpm abi:check` must pass.
- Never sign, send or propose a transaction from tests or scripts against a live network. Test
  admin flows on an Anvil fork or by simulation.
- No secrets in code.
- Gas comes from the chain (`eth_simulateV1`, `eth_estimateGas`), never from a local simulation.

## Rules for the profile

- `python profile/tools/build.py` generates `profile/profile.json` and
  `profile/schemas/PRV_*_V1.3.schema.json`. Never edit them by hand. Hashes in `profile.json` cover
  the exact bytes of the schemas and spec pages, so Prettier skips `profile/`.
- `profile/schemas/PRV_*_V1.0.schema.json`, `profile/schemas/PRV_*_V1.1.schema.json`,
  `profile/schemas/PRV_*_V1.2.schema.json` and `profile/docs/canonicalization/*.md` are frozen:
  Sepolia registries registered their hashes, and a registration cannot change. `build.py` pins
  their hashes and bytes, and `check.py` fails if one changes. A change to a registered schema gets
  a new literal, such as `_V1.4`. The beta.3 Sepolia registry registered the V1.3 schemas at block
  12,277,164. `build.py` still builds them from `schemas/src/` and pins their hashes and bytes as
  well, so a source change that alters one fails `check.py`. `build.py` pins each canonicalization page's SHA-256 too; a
  correction to one goes on `profile/docs/canonicalization-errata.md`, and a change of meaning is a
  new literal.
- A change to a schema or spec page reruns `build.py` and `check.py` in the same change.

## Writing

Before writing or editing any text, run `6529-writer guide --voice <voice>` and follow it; run
`6529-writer check --diff origin/main` before you hand over.

[`.6529-writer.json`](.6529-writer.json) gives each page its voice:

- `developer`: AGENTS.md, CONTRIBUTING.md, `docs/development.md`, and the pages under `.github/`,
  `.claude/` and `test/`. JSDoc, code comments, error messages, commit messages and pull request
  descriptions use it too; the check reads only Markdown, so read them against the guide yourself.
- `technical`: every other page, `profile/` included.

Install the release CI pins with
`pip install "git+https://github.com/6529-Collections/6529-writer@v0.10.2"`. The
[6529-writer skill](.claude/skills/6529-writer/SKILL.md) gives the same steps.

## Rules for text

- Numbers come from a run, with the network, date and tool. Run a command before you write it down.

## Before you hand over

Run every check in [development.md](docs/development.md#checks) and report each result, including
failures, with the output.

## Merging into main

One eligible maintainer can merge a pull request, including their own.
A request to merge covers the maintainer's PR permission. A review request
alone does not authorize a merge. Keep all release and deployment limits.

If GitHub says `BLOCKED`, check the reason. Stop for conflicts, unresolved
feedback, a stale branch, pending or failed required checks, or a change
in policy. When the live rules require zero approvals and the maintainer
has permission to update `main` through a PR, do not ask for a second reviewer.

Review the diff and feedback. Run `seize-merge NUMBER` to check the actor,
rules and head. For an authorized merge, run
`seize-merge NUMBER --merge REVIEWED_HEAD_SHA` with the full commit ID you
reviewed. Report an actual rejection with its reason. Never push directly
to `main`, invent an approval or change protections to land a PR.

If the command is missing, review the [shared helper][merge-helper] and
verify the file's SHA-256 before running it. Use Python 3.10 or later,
Git and an authenticated GitHub CLI. From this repository, run
`python /path/to/merge_6529.py NUMBER` with the same options.

Expected SHA-256 of the linked file is
`f039dfd9f2ffc31f172c61463f3c8a06275301f2010cdf3c16176b52529a86e8`.

[merge-helper]: https://github.com/6529-Collections/6529seize-frontend/blob/9c5898787e625fa22c343b9a619dbab7499a515f/ops/scripts/maintainer-merge/merge_6529.py
