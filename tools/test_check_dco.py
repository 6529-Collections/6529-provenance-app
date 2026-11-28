# SPDX-License-Identifier: Apache-2.0
"""Unit tests for the DCO check. Run: python tools/test_check_dco.py

They build a git repository in a temporary directory, so they need git on the path.
"""

from __future__ import annotations

import contextlib
import io
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import check_dco  # noqa: E402

ME = ("Ada Lovelace", "ada@example.org")
OTHER = ("Grace Hopper", "grace@example.org")
DEPENDABOT = ("dependabot[bot]", check_dco.DEPENDABOT_EMAIL)


class RepoTest(unittest.TestCase):
    def setUp(self):
        self._dir = tempfile.TemporaryDirectory()
        self.repo = self._dir.name
        self.git("init", "-q", "-b", "main")
        self.commit("base, not signed off")
        self.base = self.git("rev-parse", "HEAD")

    def tearDown(self):
        self._dir.cleanup()

    def git(self, *args, author=ME, committer=ME):
        env = {
            **os.environ,
            "GIT_AUTHOR_NAME": author[0],
            "GIT_AUTHOR_EMAIL": author[1],
            "GIT_COMMITTER_NAME": committer[0],
            "GIT_COMMITTER_EMAIL": committer[1],
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_CONFIG_NOSYSTEM": "1",
        }
        run = subprocess.run(
            ["git", "-C", self.repo, *args], capture_output=True, text=True, env=env, check=True
        )
        return run.stdout.strip()

    def commit(self, subject, signoff=None, author=ME, committer=ME):
        message = subject if signoff is None else f"{subject}\n\nSigned-off-by: {signoff[0]} <{signoff[1]}>"
        self.git("commit", "-q", "--allow-empty", "-m", message, author=author, committer=committer)

    def check(self, pr_author=None):
        out = io.StringIO()
        old = os.getcwd()
        os.chdir(self.repo)
        try:
            with contextlib.redirect_stdout(out):
                extra = [] if pr_author is None else ["--pr-author", pr_author]
                code = check_dco.main([self.base, "HEAD", *extra])
        finally:
            os.chdir(old)
        return code, out.getvalue()

    def test_signed_off_by_the_author_passes(self):
        self.commit("feature", signoff=ME)
        self.assertEqual(self.check()[0], 0)

    def test_a_sign_off_by_the_committer_alone_fails(self):
        # The sign-off certifies the author's contribution, so it must be the author's.
        self.commit("feature", signoff=OTHER, author=ME, committer=OTHER)
        code, out = self.check()
        self.assertEqual(code, 1)
        self.assertIn("no Signed-off-by matches the author <ada@example.org>", out)

    def test_email_case_does_not_matter(self):
        self.commit("feature", signoff=(ME[0], ME[1].upper()))
        self.assertEqual(self.check()[0], 0)

    def test_a_commit_without_a_sign_off_fails(self):
        self.commit("feature", signoff=ME)
        self.commit("unsigned")
        code, out = self.check()
        self.assertEqual(code, 1)
        self.assertIn("unsigned: no Signed-off-by trailer", out)
        self.assertIn("2 commits", out)

    def test_a_sign_off_by_someone_else_fails(self):
        self.commit("feature", signoff=OTHER)
        code, out = self.check()
        self.assertEqual(code, 1)
        self.assertIn("no Signed-off-by matches the author <ada@example.org>", out)

    def test_a_merge_commit_is_not_checked(self):
        self.commit("feature", signoff=ME)
        self.git("checkout", "-q", "-b", "side", self.base)
        self.commit("side", signoff=ME)
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "--no-ff", "-m", "merge side, not signed off", "side")
        code, out = self.check()
        self.assertEqual(code, 0, out)
        self.assertIn("2 commits", out)

    def test_dependabot_signs_off_with_its_support_address_on_its_own_pull_request(self):
        self.commit("deps: bump", signoff=("dependabot[bot]", "support@github.com"), author=DEPENDABOT)
        self.assertEqual(self.check(pr_author="dependabot[bot]")[0], 0)
        self.commit("deps: bump", signoff=("someone", "support@github.com"), author=DEPENDABOT)
        self.assertEqual(self.check(pr_author="dependabot[bot]")[0], 1)

    def test_a_dependabot_identity_without_the_platform_s_word_fails(self):
        # Anyone can write Dependabot's name and email into a commit; only the pull request event
        # says who opened the pull request.
        self.commit("deps: bump", signoff=("dependabot[bot]", "support@github.com"), author=DEPENDABOT)
        self.assertEqual(self.check()[0], 1)
        self.assertEqual(self.check(pr_author="ada")[0], 1)

    def test_a_sign_off_outside_the_trailer_block_does_not_count(self):
        message = "feature\n\nSigned-off-by: Ada Lovelace <ada@example.org>\n\nA closing paragraph."
        self.git("commit", "-q", "--allow-empty", "-m", message)
        self.assertEqual(self.check()[0], 1)

    def test_only_the_signed_off_by_key_counts(self):
        self.commit("feature", signoff=None)
        self.git(
            "commit", "-q", "--allow-empty", "-m", "co-authored\n\nCo-Authored-By: Ada Lovelace <ada@example.org>"
        )
        self.assertEqual(self.check()[0], 1)

    def test_an_unknown_range_exits_2(self):
        old = os.getcwd()
        os.chdir(self.repo)
        try:
            with self.assertRaises(SystemExit) as e, contextlib.redirect_stderr(io.StringIO()):
                check_dco.main(["no-such-ref", "HEAD"])
        finally:
            os.chdir(old)
        self.assertEqual(e.exception.code, 2)


class ParseTest(unittest.TestCase):
    def test_several_sign_offs(self):
        log = check_dco.FIELD.join(
            ["abc", "A", "a@x", "C", "c@x", "s", "B <b@x>\x1dA <a@x>"]
        ) + check_dco.RECORD
        [c] = check_dco.parse(log)
        self.assertEqual(c.signoffs, ("B <b@x>", "A <a@x>"))
        self.assertIsNone(check_dco.problem(c))


if __name__ == "__main__":
    unittest.main()
