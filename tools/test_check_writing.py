# SPDX-License-Identifier: Apache-2.0
"""Unit tests for the writing check. Run: python tools/test_check_writing.py

The structural cases are the same as in the contract repository's tools/test_tools.py, which tests
the other copy of the checker.
"""

from __future__ import annotations

import contextlib
import io
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import check_writing  # noqa: E402


class WritingTest(unittest.TestCase):
    def _hits(self, text):
        with tempfile.TemporaryDirectory() as d:
            path = pathlib.Path(d) / "page.md"
            path.write_text(text, encoding="utf-8")
            return {h["rule"] for h in check_writing.check(path, "docs/page.md")}

    def test_faults_are_found(self):
        self.assertIn("emdash", self._hits("The registry — a contract.\n"))
        self.assertIn("banned", self._hits("A robust registry.\n"))
        self.assertIn("glossary", self._hits("The owner can retract a version.\n"))
        self.assertIn("hedge", self._hits("The registry will support signatures.\n"))

    def test_code_and_rule_ids_are_not_faults(self):
        hits = self._hits("Rule REL-1 holds.\n\n```\nrobust — code\n```\n\nCall `leverage()`.\n")
        self.assertEqual(hits, set())

    def test_owner_as_a_role_is_not_process_talk(self):
        self.assertNotIn("process", self._hits("The owner deletes a version.\n"))
        self.assertIn("process", self._hits("The owner decided to add deletion.\n"))


class StructureTest(unittest.TestCase):
    """The structural rules. The same cases run against the app repository's copy of the checker."""

    # The structural rules CI runs with --strict, next to the word rules.
    STRICT = {"opening", "defensive-heading", "mind-reading", "self-reference", "what-why", "opt-out"}

    # An earlier opening of the contract repository's docs/design.md, as written.
    DESIGN_OPENING = (
        "# Design\n\n"
        "Why `ProvenanceRegistry` is built the way it is. The [specification](specification.md) says\n"
        "what the contract does, rule by rule; this page gives the reasons for the choices a reviewer is\n"
        "most likely to question. [SCOPE.md](SCOPE.md) is the longer design record written before the\n"
        "code.\n\n## What the registry has to do\n\nAn institution publishes its public record.\n"
    )
    # The same opening, leading with the subject.
    DESIGN_REWRITTEN = (
        "# Design\n\n"
        "Each institution deploys its own `ProvenanceRegistry`, owned by its Safe, with no proxy and no\n"
        "upgrade path. The code you verify on a block explorer is the code that runs, and only the owner\n"
        "and the publisher keys it authorizes can write to it.\n\n"
        "## What the registry has to do\n\nAn institution publishes its public record.\n"
    )

    def _hits(self, text, rel="docs/page.md"):
        with tempfile.TemporaryDirectory() as d:
            path = pathlib.Path(d) / "page.md"
            path.write_text(text, encoding="utf-8")
            return check_writing.check(path, rel)

    def _rules(self, text, rel="docs/page.md"):
        return {h["rule"] for h in self._hits(text, rel)}

    def _page(self, opening, sections):
        return "# Title\n\n" + opening + "\n\n" + "".join(f"## {s}\n\nThe registry stores a hash.\n\n" for s in sections)

    def test_design_opening_fails_strict(self):
        rules = self._rules(self.DESIGN_OPENING)
        for rule in ("opening", "self-reference", "mind-reading", "what-why", "filler"):
            self.assertIn(rule, rules)

    def test_design_opening_rewritten_passes(self):
        rules = self._rules(self.DESIGN_REWRITTEN)
        self.assertEqual(rules & (self.STRICT | set(check_writing.STRUCTURAL)), set(), rules)

    def test_alternatives_as_second_section_fails(self):
        page = self._page("The registry stores a hash.", ["What it does", "Alternatives", "Deletion", "Gas"])
        hits = [h for h in self._hits(page) if h["rule"] == "defensive-heading"]
        self.assertEqual(len(hits), 1)
        self.assertIn("section 2 of 4", hits[0]["text"])

    def test_comparison_in_the_last_third_passes(self):
        page = self._page("The registry stores a hash.", ["What it does", "Deletion", "Gas", "Compared with EAS"])
        self.assertNotIn("defensive-heading", self._rules(page))

    def test_defensive_headings(self):
        for heading in ("Why not EAS", "Alternatives considered", "EAS vs. a registry", "Instead of a proxy",
                        "Unlike EAS", "Comparison with other systems", "### Why not one shared contract"):
            page = "# T\n\nThe registry stores a hash.\n\n## " + heading + "\n\nText.\n\n## A\n\nText.\n\n## B\n\nText.\n"
            self.assertIn("defensive-heading", self._rules(page), heading)

    def test_any_defensive_heading_in_a_readme(self):
        page = self._page("The registry stores a hash.", ["Build", "Test", "License", "Why not EAS"])
        self.assertIn("defensive-heading", self._rules(page, "README.md"))
        self.assertNotIn("defensive-heading", self._rules(page, "docs/page.md"))

    def test_openings_that_describe_the_page(self):
        for opening in (
            "This page explains how the registry stores versions.",
            "The sections below list each error.",
            "Below, you find each error.",
            "The following table lists the errors.",
            "Here you find the errors.",
            "Why the registry has no proxy.",
            "How to deploy a registry.",
            "What the registry stores, and what it does not.",
            "Why does the registry have no proxy?",
            "Start with [integrators](integrators.md), then [publishing](publishing.md) and [gas](gas.md).",
            "- [Integrators](integrators.md)\n- [Publishing](publishing.md)",
        ):
            self.assertIn("opening", self._rules(self._page(opening, ["A"])), opening)

    def test_opening_that_repeats_the_title(self):
        self.assertIn("opening", self._rules("# Gas costs\n\nGas costs.\n\n## A\n\nText.\n"))

    def test_openings_that_state_a_fact(self):
        for opening in (
            "The registry stores each version's content hash, schema and publisher.",
            "You deploy a registry once per institution.",
            "`ProvenanceRegistry` reverts with `NotPublisher` unless the caller is a publisher key.",
            "When the owner deletes a version, the registry clears its CID and keeps its hash.",
            "Every mutant that compiles and survives has a row in the triage table.",
            "Run the checks before you push.",
            "Each institution deploys one registry; [deploying.md](deploying.md) has the steps.",
            "Pages, NatSpec and comments use one name for each idea.",
            "You publish a release from the Safe. The steps below assume the registry is deployed.",
        ):
            rules = self._rules(self._page(opening, ["A"]))
            self.assertNotIn("opening", rules, opening)
            self.assertNotIn("opening-fragment", rules, opening)

    def test_opening_without_a_verb_is_flagged(self):
        self.assertIn("opening-fragment", self._rules(self._page("The registry contract, its interface and one library.", ["A"])))

    def test_opening_is_the_first_paragraph_only(self):
        page = "# T\n\n> Status: a draft.\n\nThe registry stores a hash.\n\nHow to deploy is in the next section.\n"
        self.assertNotIn("opening", self._rules(page))

    def test_mind_reading(self):
        for text in (
            "A reviewer is most likely to question the counters.",
            "Readers are likely to ask about proxies.",
            "You might wonder why there is no proxy.",
            "The obvious question is why.",
            "Reviewers often ask about EAS.",
            "It's natural to ask about upgrades.",
            "You may be thinking of EAS.",
        ):
            self.assertIn("mind-reading", self._rules(self._page("The registry stores a hash.", ["A"]) + text + "\n"), text)

    def test_self_reference(self):
        for text in ("Read this document first.", "This section lists the errors.", "The figures on this page come from Anvil."):
            self.assertIn("self-reference", self._rules(self._page("The registry stores a hash.", ["A"]) + text + "\n"), text)

    def test_quotes_code_and_block_quotes_are_skipped(self):
        body = (
            '- Bad: "This page gives the reasons a reviewer is likely to question."\n\n'
            "> This page explains the registry.\n\n"
            "Call `this page()` here.\n\n"
            "```text\nThis document covers a reviewer is likely to ask.\n```\n"
        )
        rules = self._rules(self._page("The registry stores a hash.", ["A"]) + body)
        self.assertEqual(rules & {"self-reference", "mind-reading"}, set(), rules)

    def test_what_why_contrast(self):
        text = "The specification says what the registry does; the design page gives the reasons.\n"
        self.assertIn("what-why", self._rules(self._page("The registry stores a hash.", ["A"]) + text))

    def test_flagged_rhythm(self):
        page = self._page("The registry stores a hash.", ["A"])
        self.assertIn("parallel", self._rules(page + "The owner signs releases; the publisher signs batches.\n"))
        self.assertNotIn("parallel", self._rules(page + "Fuzzing runs long (10,000 runs; 2,000 runs).\n"))
        self.assertIn("triplet", self._rules(page + "It is simple, auditable and portable.\n"))
        self.assertIn("triplet", self._rules(page + "Read [a](a.md), [b](b.md) and [c](c.md) first.\n"))
        self.assertIn("filler", self._rules(page + "The specification lists every check rule by rule.\n"))
        self.assertIn("contrast", self._rules(page + "It is not a list but a log.\n"))
        self.assertIn("section-opening", self._rules("# T\n\nThe registry stores a hash.\n\n## A\n\nThe following table lists them.\n"))

    def test_rebuttal_density(self):
        dense = "Use a Safe instead of a key. Unlike EAS it has one owner. Why not a proxy? It reads state rather than logs.\n"
        self.assertIn("rebuttal", self._rules(self._page("The registry stores a hash.", ["A"]) + dense))
        sparse = dense + ("The registry stores each version's hash and schema. " * 150) + "\n"
        self.assertNotIn("rebuttal", self._rules(self._page("The registry stores a hash.", ["A"]) + sparse))

    def test_opt_out_with_a_reason(self):
        page = self._page("The registry stores a hash.", ["What it does", "Alternatives", "Deletion", "Gas"])
        kept = page.replace("## Alternatives", "<!-- writing: allow defensive-heading, the owner asked for it here -->\n## Alternatives")
        self.assertNotIn("defensive-heading", self._rules(kept))
        inline = page.replace("## Alternatives", "## Alternatives <!-- writing: allow defensive-heading, compared on purpose -->")
        self.assertNotIn("defensive-heading", self._rules(inline))
        self.assertNotIn("opt-out", self._rules(inline))

    def test_malformed_opt_out_is_reported_on_its_own_line(self):
        page = "# T\n\nThe registry stores a hash.\n\nFirst line of a paragraph,\nsecond line. <!-- writing: allow filler -->\n"
        hits = [h for h in self._hits(page) if h["rule"] == "opt-out"]
        self.assertEqual([h["line"] for h in hits], [6])

    def test_opt_out_needs_a_reason_and_a_known_rule(self):
        page = self._page("The registry stores a hash.", ["What it does", "Alternatives", "Deletion", "Gas"])
        bare = page.replace("## Alternatives", "<!-- writing: allow defensive-heading -->\n## Alternatives")
        rules = self._rules(bare)
        self.assertIn("opt-out", rules)
        self.assertIn("defensive-heading", rules)
        self.assertIn("opt-out", self._rules(page + "<!-- writing: allow everything, because -->\nText.\n"))
        with tempfile.TemporaryDirectory() as d:
            path = pathlib.Path(d) / "page.md"
            path.write_text(bare, encoding="utf-8")
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                # A malformed opt-out fails any strict run, whichever rules it lists.
                self.assertEqual(check_writing.main(["--summary", "--strict", "emdash", str(path)]), 1)
                self.assertEqual(check_writing.main(["--summary", str(path)]), 0)
                self.assertEqual(check_writing.main(["--summary", "--strict", "nosuchrule", str(path)]), 2)

    def test_word_lists_get_the_structural_rules_only(self):
        text = "# Writing\n\nEvery page leads with its subject.\n\nNever write robust. This page covers it.\n"
        rules = self._rules(text, "docs/WRITING.md")
        self.assertNotIn("banned", rules)
        self.assertIn("self-reference", rules)

    def test_frozen_pages_are_not_read(self):
        found = {p.relative_to(check_writing.ROOT).as_posix() for p in check_writing.pages(check_writing.ROOT)}
        self.assertEqual({rel for rel in found if check_writing.frozen(rel)}, set())
        self.assertIn("docs/WRITING.md", found)
        self.assertTrue(check_writing.frozen("CHANGELOG.md"))
        # A frozen directory is frozen at any depth.
        self.assertTrue(check_writing.frozen("node_modules/pkg/README.md"))
        self.assertTrue(check_writing.frozen("tools/node_modules/pkg/README.md"))
        self.assertFalse(check_writing.frozen("docs/my_node_modules/README.md"))
        self.assertTrue(check_writing.frozen("profile/docs/canonicalization/RAW_BYTES.md"))
        self.assertTrue(check_writing.frozen("profile/examples/sepolia/policies-README.md"))
        self.assertTrue(check_writing.frozen("test/fixtures/content/page.md"))

    def test_ci_and_development_md_run_the_same_strict_rules(self):
        root = check_writing.ROOT
        ci = (root / ".github/workflows/ci.yml").read_text(encoding="utf-8")
        line = next(x for x in ci.splitlines() if "check_writing.py --strict" in x).split("run: ", 1)[1].strip()
        self.assertIn(line, (root / "docs/development.md").read_text(encoding="utf-8"))
        rules = set(line.split("--strict ", 1)[1].split(","))
        self.assertLessEqual(self.STRICT - {"opt-out"}, rules)


if __name__ == "__main__":
    unittest.main()
