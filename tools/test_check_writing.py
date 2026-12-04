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
    STRICT = {"opening", "defensive-heading", "mind-reading", "self-reference", "what-why", "opt-out",
              "opening-caveat", "slogan-opener", "pointer-ending", "disclaimer-pile", "negative-close"}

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
    # The contract README's opening before the rewrite of 28 November 2026, as written.
    OLD_README_OPENING = (
        '# 6529 Provenance\n'
        '\n'
        "`ProvenanceRegistry` puts a museum's curatorial record on Ethereum. What the institution holds,\n"
        'what it says about each work, and every change it makes to those statements live on a public\n'
        "chain. Its hashes, versions and history do not depend on the institution's website, on 6529, or\n"
        'on any service staying online. The content those hashes name is another matter: on IPFS it stays\n'
        'fetchable only while someone keeps a copy. Arweave has no delete, so content stored there cannot\n'
        'be taken down, by the institution or anyone else; it stays fetchable while the Arweave network\n'
        'keeps serving it. A superseded version stays readable, and a takedown stays on the record with its\n'
        'time and the digest of its stated reason.\n'
        '\n'
        'Nobody grants access. Any museum, collection or archive can deploy its own registry. Anyone can\n'
        'read every record from an Ethereum node, fetch the content from IPFS or Arweave, and check it\n'
        'against the hash the institution published.\n'
        '\n'
        'The institution keeps the authority to curate. Only its owner account, normally a Safe, and the\n'
        'publisher keys the owner authorizes can write. Each record is a series of versions, and each\n'
        'version commits to its content by hash and says where the content is stored.\n'
        '\n'
        "The record is as trustworthy as the owner's key management. A deletion removes a version's\n"
        "content locations from state, but the publishing transaction stays in Ethereum's history.\n"
        '[SECURITY.md](SECURITY.md#known-limits) lists every limit.\n'
        '\n'
        '**Status: release `v1.0.0-beta.1`, pre-audit, not deployed on Ethereum mainnet.** One Sepolia\n'
        "test registry runs it and holds the 6529 Network Museum's publication catalog as records of the\n"
        'draft provenance profile ([deployments](docs/deployments.md)).\n'
        '[6529.io/museum/network-onchain](https://6529.io/museum/network-onchain) shows the catalog as a\n'
        'preview on the Sepolia test network ([which registry it reads](docs/deployments.md)); it is not the\n'
        "Museum's record. Read [SECURITY.md](SECURITY.md) before\n"
        'you rely on any of it.\n'
        '\n'
        '## What it does\n'
        '\n'
        '- Publishes versions in numbered releases, each with a manifest of its files. A release can span\n'
        '  several transactions; [publishing.md](docs/publishing.md#batch-size) gives how many records fit\n'
        '  in one.\n'
        '- Keeps every version: content hash, schema, locations, an optional title of up to 128 bytes,\n'
        '  the publishing account and the time.\n'
        '- Names schemas, record types and canonical forms by registered literals, such as\n'
        '  `PUBLIC_ENTITY_V1`, and can store schema documents on-chain.\n'
        '- Keeps its records, releases, registrations and deletion, publisher and owner logs in state\n'
        '  with read functions, and emits every stored field in events, so an indexer can also rebuild\n'
        '  the whole registry from logs. A few facts are in the logs only, such as ownership nominations\n'
        '  and the order of writes within one block ([integrators.md](docs/integrators.md#what-needs-the-logs)).\n'
        '- Deploys through the CREATE2 deployer at `0x4e59b44847b379578588920cA78FbF26c0B4956C`. With the\n'
        '  same owner, salt and build, a registry gets the same address on every chain where that deployer\n'
        '  exists and the address is unused ([deploying.md](docs/deploying.md)).\n'
        '\n'
        'It has no function that receives or moves ether or tokens, makes no call to another contract, and cannot be upgraded. [design.md](docs/design.md)\n'
        'explains each choice, and ends with a comparison with the Ethereum Attestation Service.\n'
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

    def test_old_readme_opening_hits_the_paragraph_rules(self):
        rules = self._rules(self.OLD_README_OPENING, "README.md")
        for rule in ("opening-caveat", "slogan-opener", "pointer-ending", "disclaimer-pile", "negative-close"):
            self.assertIn(rule, rules)

    def test_opening_caveat(self):
        limits = ("The registry stores hashes. The content is another matter: it stays fetchable only while "
                  "someone pins it. Content on Arweave cannot be taken down.")
        self.assertIn("opening-caveat", self._rules(self._page(limits, ["A"])))
        claim = ("The registry stores each version's hash. Anyone can read it from a node. A deleted version "
                 "cannot be restored.")
        self.assertNotIn("opening-caveat", self._rules(self._page(claim, ["A"])))

    def test_slogan_opener(self):
        page = self._page("The registry stores a hash.", ["A"])
        slogans = "Nobody grants access. Any museum can deploy a registry.\n\nThe owner keeps control. Only its Safe can write.\n"
        self.assertIn("slogan-opener", self._rules(page + slogans))
        one = ("Nobody grants access. Any museum can deploy a registry.\n\n"
               "Anyone can read every record from a node and check it. Each version names its schema.\n")
        self.assertNotIn("slogan-opener", self._rules(page + one))

    def test_pointer_ending(self):
        one_section = ("# T\n\nThe registry stores a hash.\n\n## A\n\n"
                       "The owner signs releases. [SECURITY.md](SECURITY.md) lists every limit.\n\n"
                       "A key publishes versions. Read [publishing.md](publishing.md) before you sign.\n")
        self.assertIn("pointer-ending", self._rules(one_section))
        apart = ("# T\n\nThe registry stores a hash.\n\n## A\n\n"
                 "The owner signs releases. [SECURITY.md](SECURITY.md) lists every limit.\n\n"
                 "## B\n\nA key publishes versions. Read [publishing.md](publishing.md) before you sign.\n\n"
                 "## C\n\n[gas.md](gas.md) gives the costs.\n\n[testing.md](testing.md) lists the tests.\n")
        self.assertNotIn("pointer-ending", self._rules(apart))
        # A paragraph that is only the pointer is a link line, however many a section has.
        links = ("# T\n\nThe registry stores a hash.\n\n## A\n\n[gas.md](gas.md) gives the costs.\n\n"
                 "Read [testing.md](testing.md) before you run the suite.\n")
        self.assertNotIn("pointer-ending", self._rules(links))

    def test_disclaimer_pile(self):
        page = self._page("The registry stores a hash.", ["A"])
        pile = "Status: pre-audit, and not deployed on mainnet. Do not rely on it for a public record.\n"
        self.assertIn("disclaimer-pile", self._rules(page + pile))
        two = "Release 1.0 runs on Sepolia only and has not been audited, with no audit planned.\n"
        self.assertNotIn("disclaimer-pile", self._rules(page + two))

    def test_negative_close(self):
        negative = ("# T\n\nThe registry stores a hash.\n\n## A\n\nThe owner signs releases.\n\n"
                    "It has no payable function, makes no external call and cannot be upgraded.\n\n## B\n\nText.\n")
        self.assertIn("negative-close", self._rules(negative))
        given = ("# T\n\nThe registry stores a hash.\n\n## A\n\nIt holds no money, makes no call and cannot be "
                 "upgraded, so the rules a reader checks are the rules it runs. Each registry has one owner. "
                 "Anyone can read it.\n\n## B\n\nText.\n")
        self.assertNotIn("negative-close", self._rules(given))
        instructions = ("# T\n\nThe registry stores a hash.\n\n## Report\n\nDo not open a public issue, and do not "
                        "post details. Never include real keys or seed phrases.\n")
        self.assertNotIn("negative-close", self._rules(instructions))
        # A code block after the paragraph is skipped, so the paragraph still closes the section; a
        # list after it closes the section instead.
        fenced = negative.replace("upgraded.\n\n## B", "upgraded.\n\n```text\nforge test\n```\n\n## B")
        self.assertIn("negative-close", self._rules(fenced))
        listed = negative.replace("upgraded.\n\n## B", "upgraded.\n\n- It stores hashes.\n\n## B")
        self.assertNotIn("negative-close", self._rules(listed))
        # "lacks" negates like "has no".
        lacks = negative.replace("It has no payable function", "It lacks a payable function")
        self.assertIn("negative-close", self._rules(lacks))

    # The DCO paragraph of the contract repository's CONTRIBUTING.md at release v1.0.0-beta.1, as
    # written. It ends on the step that fixes a missing sign-off.
    OLD_DCO_PARAGRAPH = (
        "The DCO check is the CI job named `DCO`, which runs\n"
        "[`tools/check_dco.py`](tools/check_dco.py); it replaced the DCO GitHub app, which never reported a\n"
        "status here. It fails a pull request with any commit, other than a merge, whose `Signed-off-by:`\n"
        "line does not carry the email of its author or committer. Commits by GitHub bot accounts, such as\n"
        "Dependabot, are listed but not counted, because a bot cannot certify the DCO; a maintainer reviews\n"
        "them. To fix earlier commits on your branch, run `git rebase --signoff main` and force-push your\n"
        "branch.\n"
    )

    def test_negative_close_ending_on_a_step(self):
        page = ("# T\n\nThe registry stores a hash.\n\n## Sign your work\n\n" + self.OLD_DCO_PARAGRAPH
                + "\n## How a change is merged\n\nText.\n")
        self.assertNotIn("negative-close", self._rules(page))
        # Without the step, the same paragraph closes the section on three negations.
        cut = page.replace(" To fix earlier commits on your branch, run `git rebase --signoff main` and force-push your\nbranch.", "")
        self.assertNotEqual(cut, page)
        self.assertIn("negative-close", self._rules(cut))
        # A step that is itself a negation does not end the check.
        never = page.replace("To fix earlier commits on your branch, run", "Never skip the check; run")
        self.assertIn("negative-close", self._rules(never))
        self.assertTrue(check_writing.instruction("If a commit lacks a sign-off, run `git rebase --signoff main`."))
        self.assertFalse(check_writing.instruction("When the owner deletes a version, the registry keeps its hash."))
        # A negation in the leading condition is not in the step.
        lacks = page.replace("To fix earlier commits on your branch, run", "If a commit lacks a sign-off, run")
        self.assertNotEqual(lacks, page)
        self.assertNotIn("negative-close", self._rules(lacks))
        # An adverb can sit between the leading clause and the step.
        adverb = page.replace("on your branch, run", "on your branch, carefully run")
        self.assertNotEqual(adverb, page)
        self.assertNotIn("negative-close", self._rules(adverb))
        self.assertEqual(check_writing.action("To fix it, carefully run the check."), "run the check.")
        # A step that negates after the leading clause still counts as a negation.
        refuse = page.replace("To fix earlier commits on your branch, run `git rebase --signoff main` and force-push your\nbranch.",
                              "If a commit lacks a sign-off, never merge it.")
        self.assertNotEqual(refuse, page)
        self.assertIn("negative-close", self._rules(refuse))

    def test_reworded_caveat_and_disclaimers(self):
        caveat = ("The registry stores hashes. The content lacks that guarantee: it stays fetchable while someone "
                  "pins it. The institution is unable to take down content on Arweave.")
        self.assertIn("opening-caveat", self._rules(self._page(caveat, ["A"])))
        page = self._page("The registry stores a hash.", ["A"])
        pile = "Status: no independent audit yet, and not yet on Ethereum mainnet. Do not use it in production.\n"
        self.assertIn("disclaimer-pile", self._rules(page + pile))
        two = "It has had no independent audit, and it runs only on a test network.\n"
        self.assertNotIn("disclaimer-pile", self._rules(page + two))

    def test_irregular_past_tense_is_a_verb(self):
        for opening in ("NFTs made digital art permanent.", "The registry kept every version."):
            self.assertNotIn("opening-fragment", self._rules(self._page(opening, ["A"])), opening)
        # The same words as nouns: no subject before them, or no object after.
        for opening in ("A clean cut.", "The salt and the set.", "A clean cut of the record."):
            self.assertIn("opening-fragment", self._rules(self._page(opening, ["A"])), opening)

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
        self.assertIn("docs/glossary.md", found)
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
