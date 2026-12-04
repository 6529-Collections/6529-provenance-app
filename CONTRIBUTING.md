# Contributing

This repository holds `@6529-collections/provenance-core`, the TypeScript package a
`ProvenanceRegistry` front end can use for reads, verification, governance SafeTxs and publishing
transactions, and the draft provenance profile in `profile/`. Changes to the contract, its
specification or its tests go to [6529-provenance](https://github.com/6529-Collections/6529-provenance).

## Reporting a bug

Report bugs, ideas and documentation problems as
[issues](https://github.com/6529-Collections/6529-provenance-app/issues/new/choose).

- Search the open and closed issues first. If the bug is already there,
  add a thumbs-up, or a comment with details the issue lacks.
- Report one bug per issue.
- Report only bugs you have seen happen yourself. A report written with
  an AI tool is welcome when you have reproduced the bug and checked
  every step and detail in it. Do not file unverified findings from an
  AI or automated audit of the code, alone or in bulk.
- Do not post keys, tokens, seed phrases, private messages or other
  people's personal data.
- Report security problems privately, as [SECURITY.md](SECURITY.md)
  describes, never in a public issue.
- Not on GitHub? Post in the
  [6529 Tech Feedback wave](https://6529.io/waves/e933d8d6-0c78-4e8f-aa12-f67d8c11b4dc)
  on 6529.io.

## Pull requests from outside the team

For now, maintainers accept pull requests from outside the team only for
issues labelled
[`help wanted`](https://github.com/6529-Collections/6529-provenance-app/labels/help%20wanted).

1. Comment on the issue to claim it before you start, and check that
   nobody else has claimed it.
2. Sign off every commit (see [Sign your work](#sign-your-work)).
3. Add tests that cover the change, as
   [Tests come with the code](#tests-come-with-the-code) describes.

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
another person.

The project's rule is that every commit carries a `Signed-off-by:` trailer with its author's name
and email, at the end of the message, where `git commit -s` puts it. A patch you apply for someone
else keeps their sign-off, and yours goes below it.

GitHub's [DCO app](https://github.com/apps/dco) reports the required `DCO` check on every pull
request, and checks less than the rule. Its
[published source](https://github.com/dcoapp/app/blob/1f76e915889f250f194c72e896957aaf4ab066f7/lib/dco.js)
skips merge commits and commits by GitHub bot accounts. It accepts a sign-off that matches the
commit's committer as well as its author, and finds a `Signed-off-by:` line anywhere in the
message. A commit that passes the app and breaks the rule still gets fixed.

To add a missing sign-off to your own commits on your branch, run `git rebase --signoff main` and
force-push your branch. The rebase signs off as you, so it cannot fix another author's commit: ask
that author to sign it off.

## How a change is merged

- `main` takes changes only through pull requests. Nobody pushes to it directly, and its history
  is never rewritten.
- Every merge needs the required CI checks to pass on a branch that is up to date with `main`:
  `checks`, `fork`, `viem floor` and `profile on Python 3.10`, and the DCO app's `DCO`. Nobody can
  skip them. They
  sit in their own rule set on `main`, "main: required checks, no bypass", which has no bypass
  for anyone, administrators included.
- A second rule set, "main: maintainer review and merge", asks for one approval from a member of
  the `6529provenance-maintainers` team, every review conversation resolved, and a new approval
  after a later push. It lets only maintainers update `main`, with a squash merge.
- The maintainers team can bypass the second rule set when it merges a pull request. The bypass
  covers the whole rule set: the approval, the resolved conversations, the new approval after a
  push and the limit on who updates `main`. Only the team can update `main`, so every merge goes
  through the bypass and shows as one in the rule history, reviewed or not. The required checks
  still apply to every merge.
- GitHub does not let the author of a pull request approve it, and the team has one active
  reviewer today, so maintainers merge their own pull requests through the bypass. Every update of
  `main` in the rule history up to 29 November 2026 used it. A maintainer reviews a pull request
  from anyone else before merging it.

## Tests come with the code

- A change in `src/` comes with unit tests. A change to verification, JCS or CIDs uses published
  vectors where they exist.
- A change to governance or publishing keeps `pnpm test:fork` passing.
- A gas or batch-size figure in a page comes from a run, with the network, date and tool.

## Commit messages

A commit's first line names the area and what changed, in under 72 characters.

## Security

Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes, never in an issue or a
pull request. Never commit private keys, seed phrases, RPC credentials or API keys.

## License

By contributing, you agree that your contribution is licensed under the Apache License 2.0, the
license of this repository.
