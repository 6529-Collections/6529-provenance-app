#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""The DCO check: every commit of a pull request is signed off.

Standard library only (Python 3.10 or later). Usage:

    python tools/check_dco.py BASE HEAD

It reads the commits in BASE..HEAD, merge commits aside, and exits 1 unless each one has a
`Signed-off-by:` trailer whose email is its author's or its committer's, in any letter case. A
commit by GitHub's Dependabot passes with a sign-off by `dependabot[bot]`, which GitHub writes
with the address support@github.com. CI runs it on each pull request as the check named DCO,
with the pull request's base and head commits. It exits 2 when git cannot read the range.
"""

from __future__ import annotations

import re
import subprocess
import sys
from dataclasses import dataclass

# The author Dependabot's commits carry, and the name it signs off with.
DEPENDABOT_EMAIL = "49699333+dependabot[bot]@users.noreply.github.com"
DEPENDABOT_NAME = "dependabot[bot]"

# Field and record separators git writes between the parts of each commit (%x1f, %x1e), and the
# separator between sign-offs (%x1d).
FIELD, RECORD, SIGNOFFS = "\x1f", "\x1e", "\x1d"
FORMAT = "%x1f".join(
    ["%H", "%an", "%ae", "%cn", "%ce", "%s", "%(trailers:key=Signed-off-by,valueonly,unfold,separator=%x1d)"]
) + "%x1e"

SIGNOFF = re.compile(r"^\s*(?P<name>[^<>]*?)\s*<(?P<email>[^<>\s]+)>\s*$")


@dataclass(frozen=True)
class Commit:
    sha: str
    author_name: str
    author_email: str
    committer_name: str
    committer_email: str
    subject: str
    signoffs: tuple[str, ...]


def parse(log: str) -> list[Commit]:
    """Commits from `git log --format=FORMAT` output."""
    out = []
    for record in log.split(RECORD):
        record = record.strip("\n")
        if not record:
            continue
        sha, an, ae, cn, ce, subject, trailers = record.split(FIELD)
        signoffs = tuple(s.strip() for s in trailers.replace("\n", SIGNOFFS).split(SIGNOFFS) if s.strip())
        out.append(Commit(sha, an, ae, cn, ce, subject, signoffs))
    return out


def problem(c: Commit) -> str | None:
    """Why the commit fails the check, or None when a sign-off matches its author or committer."""
    if not c.signoffs:
        return "no Signed-off-by trailer"
    emails = {c.author_email.lower(), c.committer_email.lower()}
    for s in c.signoffs:
        m = SIGNOFF.match(s)
        if not m:
            continue
        if m["email"].lower() in emails:
            return None
        if c.author_email.lower() == DEPENDABOT_EMAIL and m["name"] == DEPENDABOT_NAME:
            return None
    return (
        f"no Signed-off-by matches the author <{c.author_email}> or the committer "
        f"<{c.committer_email}>; it has {', '.join(c.signoffs)}"
    )


def commits(base: str, head: str) -> list[Commit]:
    run = subprocess.run(
        ["git", "log", "--no-merges", f"--format={FORMAT}", f"{base}..{head}"],
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if run.returncode != 0:
        print(f"git log {base}..{head} failed: {run.stderr.strip()}", file=sys.stderr)
        sys.exit(2)
    return parse(run.stdout)


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: python tools/check_dco.py BASE HEAD", file=sys.stderr)
        return 2
    base, head = argv
    found = commits(base, head)
    failed = [(c, p) for c in found if (p := problem(c))]
    for c, p in failed:
        print(f"{c.sha[:12]} {c.subject}: {p}")
    print(f"{len(found)} commits in {base}..{head}, merges aside; {len(failed)} not signed off.")
    if failed:
        print(
            "Sign off each commit with `git commit -s`; for commits already made, run "
            "`git rebase --signoff` onto the base branch and force-push. CONTRIBUTING.md has the details."
        )
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
