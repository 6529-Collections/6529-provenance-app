# Contributing

This repository holds `@6529-collections/provenance-core`, the TypeScript package that
`ProvenanceRegistry` front ends use for reads, verification, governance SafeTxs and publishing
transactions, and the draft provenance profile in `profile/`. Changes to the contract, its
specification or its tests go to [6529-provenance](https://github.com/6529-Collections/6529-provenance).

## Before you start

1. Set up the toolchain in [development.md](docs/development.md).
2. Open an issue before you change how the package verifies content, builds a Safe transaction or
   sizes a batch. A mistake there can show a false match or put a wrong transaction in front of
   signers.

## A pull request

- One focused change, branched from `main`.
- The description says what changed and why, which checks you ran, and the security impact.
- Every check in [development.md](docs/development.md#checks) passes.
- A change that alters an output updates `vectors/` in the same pull request.
- Every commit is signed off.

## Sign your work

This repository uses the [Developer Certificate of Origin](https://developercertificate.org/)
(DCO). A sign-off states that you wrote the commit, or otherwise have the right to submit it under
the repository's license. Add it with `-s`:

```bash
git commit -s -m "verify: name the JSON Pointer that matched"
```

Git adds a `Signed-off-by:` line with the `user.name` and `user.email` you configured. Check them
first with `git config --get user.name` and `git config --get user.email`. Never sign off for
another person. To add a missing sign-off to the commits on your branch, run
`git rebase --signoff main` and force-push your branch.

The CI job named `DCO` checks every pull request, in place of the DCO GitHub app. It runs
[`tools/check_dco.py`](tools/check_dco.py), which fails unless each commit, merge commits aside, has
a `Signed-off-by:` trailer with its author's email. Git decides what counts as a trailer: the
sign-off has to be in the block of trailers at the end of the message, where `git commit -s` puts
it. A commit that Dependabot authors passes with Dependabot's own sign-off, `dependabot[bot]
<support@github.com>`, but only in a pull request that GitHub records as opened by Dependabot. The
check takes that from GitHub, not from the commits, so no commit can claim it by its author name or
email. Run the same check before you push:

```bash
python tools/check_dco.py origin/main HEAD
```

## How a change is merged

- `main` takes changes only through pull requests. Nobody pushes to it directly, and its history
  is never rewritten.
- Every merge needs the required CI checks to pass on a branch that is up to date with `main`:
  `checks`, `DCO`, `fork`, `viem floor` and `profile on Python 3.10`. Nobody can skip them. They
  sit in their own rule set on `main`, "main: required checks, no bypass", which has no bypass
  for anyone, administrators included.
- A pull request also needs every review conversation resolved and one approval from a member of
  the `6529provenance-maintainers` team. A push after the approval needs a new one. These rules,
  and the rule that only maintainers update `main`, are in a second rule set, "main: maintainer
  review and merge".
- Only maintainers merge, with a squash merge.
- GitHub does not let the author of a pull request approve it, and the team has one active
  reviewer today. While that holds, the second rule set lets the maintainers team skip the
  approval, and only the approval: the required checks still decide. Each such merge shows as a
  bypass in the rule history. Pull requests from anyone else need a maintainer's approval.

## Tests come with the code

- A change in `src/` comes with unit tests. A change to verification, JCS or CIDs uses published
  vectors where they exist.
- A change to governance or publishing keeps `pnpm test:fork` passing.
- A gas or batch-size figure in a page comes from a run, with the network, date and tool.

## Writing

Pages, comments and commit messages follow [WRITING.md](docs/WRITING.md). A commit's first line
names the area and what changed, in under 72 characters.

## Security

Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes, never in an issue or a
pull request. Never commit private keys, seed phrases, RPC credentials or API keys.

## License

By contributing, you agree that your contribution is licensed under the Apache License 2.0, the
license of this repository.
