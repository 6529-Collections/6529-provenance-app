# Contributing

This repository holds `@6529-collections/provenance-core`, the TypeScript package a
`ProvenanceRegistry` front end can use for reads, verification, governance SafeTxs and publishing
transactions, and the provenance profile in `profile/`. Changes to the contract, its
specification or its tests go to [6529-provenance](https://github.com/6529-Collections/6529-provenance).

## Contributing inference

Before you start, check the [help wanted
issues](https://github.com/6529-Collections/6529-provenance-app/labels/help%20wanted).
If you contribute from outside the team, claim an available issue with that label before
preparing a pull request. Start with [`test/catalog.test.ts`](test/catalog.test.ts).

### Trace a record from a fixture to the reader

Start with a fictional registry entry. Compare a record that has a readable file with a
record whose file is unavailable. Then compare both with a missing entry. Use local
fixtures for each case.

Record what the reader sees, what the application verified and what remains unknown.
Compare the result with the public API documentation. If the wording obscures a
difference, show the input and propose text for each state. Do not publish a record or
contact a live registry.

You can give an AI agent this starting prompt.

> Check whether the application distinguishes a missing record from an unavailable file.
> Identify the relevant source and one counterexample to try. Give me a plan, the
> expected result and what remains unverified. Use only public material. Do not post,
> push or take any live action.

Check each suggestion yourself. Share one reproducible example with the revision you
checked and what you ruled out. Combine duplicate findings before submitting a report.
Use [SECURITY.md](SECURITY.md) for sensitive reports.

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
- GitHub asks `6529provenance-maintainers` for reviews through
  `.github/CODEOWNERS`. That request is advisory.
- Only members of `6529-maintainers` can merge into `main`. One member
  can squash and merge their own pull request. For other contributions,
  a member of this team must review and approve the change before merging.
  GitHub records who merged it and requires no separate approval event.
- Resolve all review conversations before merging. GitHub records the
  maintainer's permission to update the branch as a bypass. The checks
  and conversation rules still apply to every merge.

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
