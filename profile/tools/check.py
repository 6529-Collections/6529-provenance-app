# SPDX-License-Identifier: Apache-2.0
"""Conformance checker for the 6529 provenance profile. Standard library and rfc8785 only.

Two modes:

    python tools/check.py                      self-test of this repository
    python tools/check.py --self-test          the same
    python tools/check.py [--evidence-dir DIR] FILE...
                                               validate records you supply
    python tools/check.py --vocabulary POLICY [--evidence-dir DIR] FILE...
                                               the same, plus the optional vocabulary checks
    python tools/check.py --vocabulary-only POLICY FILE...
                                               the vocabulary checks alone, on record files or
                                               bare payloads (docs/vocabularies.md)

A FILE may be a folder; it stands for the .json files directly inside it.

The self-test checks, in order:

1. The generated files (profile.json, and schemas/PRV_*_V1.3.schema.json, V1.3) match
   their sources, and the registered V1.0 to V1.3 schemas still have the hashes their
   registries registered:
   V1.0 the earlier Sepolia Museum profile registry, V1.1 and V1.2 the beta.1 Sepolia registry,
   V1.3 the beta.3 Sepolia registry. Each canonicalization page still has the SHA-256 its spec CID carries, and each schema document
   hash in profile.json uses the algorithm its canonicalization page names.
2. Every schema uses only the JSON Schema keywords this checker enforces.
3. The Sepolia snapshot in examples/sepolia: each subject ID from its preimage, and each preimage
   against the subject-ID rules; each digest's algorithm against the one its canonicalization page
   names; each digest and CID from the local copy of its content; the
   legacy PUBLIC_DOCUMENT_V1 schema hash; the release 3 file index's CID, its JCS form and the
   entries for the local copies; each entry cid in vectors/file-index-cid.json.
4. Each family page lists every kind its schema allows.
5. The integer vectors in vectors/integers.json and the nesting vectors in vectors/depth.json.
6. Hostile and malformed files given as untrusted input each fail with their code, and the files
   after them are still checked; a report, vocabulary findings included, stays within its limits.
7. The record, token map, vocabulary and JSON-LD context checks against their vectors and files,
   and the V1.3 signature code against published vectors.
8. tools/fetch_release.py against two gateways the self-test starts on 127.0.0.1, redirects
   urllib cannot follow and a manifest nested 100,000 deep included.
9. Every example under examples/valid passes, and every example under examples/invalid fails
   with the error code it names in `expect`.

Validating FILE... treats each file as untrusted input: `{"envelope": ..., "payload": ...}`,
optionally with `disclosed` and `files`. An `expect` field is ignored. Each file is reported as
PASS or FAIL with every error, every check that could not be performed, and notes; the exit code
is 1 when any file fails. A file that cannot be parsed fails with PARSE, and one a check fails on
with CHECKER, so no file stops the run. Content files are read only with --evidence-dir, and
only from inside it.

The vocabulary checks are off unless a policy is given. Their findings are reported under their
own codes and never change a verdict or the exit code (docs/vocabularies.md).
"""

from __future__ import annotations

import argparse
import datetime
import json
import re
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import rfc8785  # noqa: E402

import build  # noqa: E402
from prv.crypto import (  # noqa: E402
    cid_string_to_bytes, cid_text_problem, ecrecover, hex0x, keccak256, raw_cid_bytes, raw_cid_from_sha256,
    raw_cid_string, sha256,
)
from prv.abi import encode_call  # noqa: E402
from prv.strictjson import loads  # noqa: E402
from prv.schema import Validator, check_keywords, child_path, json_equal, show  # noqa: E402
from prv import jsonld, vocab  # noqa: E402
from prv import sig as sigs  # noqa: E402

ROOT = build.ROOT
SEPOLIA = ROOT / "examples/sepolia"
ONE_MIB = 1 << 20
# The work one untrusted record file can cause (docs/conformance.md, Limits): the record file
# itself, each content file it names, and all the content files of one record together. With the
# nesting limit these bound the time and memory a hostile file costs.
MAX_RECORD_BYTES = 16 << 20
MAX_EVIDENCE_BYTES = 64 << 20
MAX_EVIDENCE_TOTAL = 256 << 20
MAX_SAFE_INTEGER = (1 << 53) - 1
UINT32_MAX = (1 << 32) - 1
UINT64_MAX = (1 << 64) - 1
# The longest on-chain label a registry takes, in UTF-8 bytes: 256 from v1.0.0-beta.2, 128 in
# earlier builds. The envelope does not name the build, so the larger limit applies.
MAX_LABEL_BYTES = 256
# The deepest arrays and objects may nest in a payload, the payload object being depth 1
# (docs/core.md, Nesting).
MAX_DEPTH = 64
# What one record's report can hold: at most MAX_DIAGNOSTICS entries of each kind and
# MAX_DIAGNOSTIC_BYTES of message text in all, counted in UTF-8 bytes, each message cut to
# MAX_MESSAGE bytes. The first error of each code is always kept, so the verdict and the codes
# survive the cut; the report says how many entries it left out.
MAX_DIAGNOSTICS = 200
MAX_DIAGNOSTIC_BYTES = 64 << 10
MAX_MESSAGE = 1000


def cut(msg: str, limit: int = MAX_MESSAGE) -> str:
    """msg in at most `limit` bytes of UTF-8, cut on a character boundary and marked with an
    ellipsis when cut. A message is first cut to `limit` characters, so a long one is never
    encoded whole. A lone surrogate has no UTF-8 form. The parser refuses one in a record, and one
    that reaches a message another way, such as in a file name, is written as its escape, so every
    message encodes and prints."""
    head = msg[:limit]
    b = head.encode("utf-8", "backslashreplace")
    if len(b) <= limit and len(head) == len(msg):
        return b.decode("utf-8")
    return b[:limit - 3].decode("utf-8", "ignore") + "…"


def load(path: pathlib.Path):
    return loads(path.read_text(encoding="utf-8"))


PROFILE = load(ROOT / "profile.json")
SCHEMAS = {s["literal"]: s for s in PROFILE["schemas"]}
ONCHAIN = load(SEPOLIA / "onchain.json")
KNOWN_VERSIONS = {(ONCHAIN["registry"], r["subjectId"], r["version"]): r["digest"] for r in ONCHAIN["records"]}

# Fields of a PRV_REGISTRY declaration that tell a reader whom to trust or how to read the registry.
# They count only when the registry's owner published the declaration version (docs/families/PRV_REGISTRY.md).
TRUST_POLICY_FIELDS = ("keys", "aliases", "canonicalization_aliases", "recognized_signers", "predecessor", "successor")
# The optional core fields a sealed stub may publish, and only when sealed.public lists them (V1.1).
STUB_OPTIONAL = ("about", "evidence", "ext")


class Result:
    """What one record check found, in the three kinds docs/conformance.md names:

    - local: checks of the record's own bytes and supplied files (`checked`);
    - envelope: comparisons with values the record file's envelope supplies (`compared`), which the
      checker takes as given;
    - chain: facts only the registry can establish (`chain`), never established offline.

    errors are (code, message); not_checked are (code, message) for checks that could not run;
    notes are what a reader should see.

    Every list is bounded (MAX_DIAGNOSTICS, MAX_DIAGNOSTIC_BYTES, MAX_MESSAGE) and deduplicated
    through a set, so a hostile record cannot make the report grow faster than the limits allow.
    `omitted` counts the entries left out."""

    def __init__(self):
        self.errors: list[tuple[str, str]] = []
        self.checked: list[str] = []
        self.compared: list[str] = []
        self.chain: list[str] = []
        self.not_checked: list[tuple[str, str]] = []
        self.notes: list[str] = []
        self.vocabulary: list[tuple[str, str]] = []
        self.info: dict = {}
        self.evidence_read = 0
        self.omitted = 0
        self._seen: set = set()
        self._codes: set = set()
        self._bytes = 0

    def _keep(self, kind: str, entries: list, entry, text: str, always: bool = False) -> None:
        key = (kind, entry)
        if key in self._seen:
            return
        size = len(text.encode("utf-8", "backslashreplace"))
        if not always and (len(entries) >= MAX_DIAGNOSTICS or self._bytes + size > MAX_DIAGNOSTIC_BYTES):
            self.omitted += 1
            return
        self._seen.add(key)
        self._bytes += size
        entries.append(entry)

    def error(self, code: str, msg: str):
        msg = cut(msg)
        first = code not in self._codes
        self._codes.add(code)
        self._keep("error", self.errors, (code, msg), msg, always=first)

    def did(self, what: str):
        self._keep("did", self.checked, what, what)

    def compare(self, what: str):
        self._keep("compare", self.compared, what, what)

    def unestablished(self, fact: str):
        self._keep("chain", self.chain, fact, fact)

    def skip(self, code: str, msg: str):
        msg = cut(msg)
        first = ("skip", code) not in self._codes
        self._codes.add(("skip", code))
        self._keep("skip", self.not_checked, (code, msg), msg, always=first)

    def note(self, msg: str):
        self._keep("note", self.notes, msg, msg)

    def vocab(self, code: str, msg):
        """A vocabulary finding (docs/vocabularies.md). It never changes the verdict. msg may be a
        function that builds the message, called only when the report has room for it."""
        if len(self.vocabulary) >= MAX_DIAGNOSTICS or self._bytes >= MAX_DIAGNOSTIC_BYTES:
            self.omitted += 1
            return
        msg = cut(msg() if callable(msg) else msg)
        self._keep("vocab", self.vocabulary, (code, msg), msg)


# The subject-ID preimage is ns + ".subject." + lower(record_type) + ".v1:" + local_id. An upper-case
# ASCII record type makes lower() one-to-one and keeps dots out of it, so with a colon-free ns the
# preimage splits one way only. No label "subject" in ns after the first makes the first ".subject."
# the separator, so split_preimage needs no search. docs/subject-ids.md gives the argument.
NS_SUBJECT_LABEL = re.compile(r"\.subject(\.|$)")
RECORD_TYPE = re.compile(r"[A-Z][A-Z0-9_]*")
LOCAL_ID = re.compile(r"[!-~]+")
_ASCII_LOWER = str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")
# CAIP-2 caps a chain reference at 32 characters, as the schemas' caip10 and token_key do.
CAIP10 = re.compile(r"eip155:[1-9][0-9]{0,31}:0x[0-9a-f]{40}")
HEX32 = re.compile(r"0x[0-9a-f]{64}")
SCHEMA_LITERAL = re.compile(r"[A-Z][A-Z0-9_]*_V[0-9]+\.[0-9]+")
CONTENT_HASH = re.compile(r"(keccak256|sha256):0x[0-9a-f]{64}")
# The registry hash algorithm each canonicalization page names (profile.json's hashAlgorithm), and
# the algorithm each digest prefix stands for.
NAMED_ALGORITHM = {c["literal"]: c["hashAlgorithm"] for c in PROFILE["canonicalizations"]}
PREFIX_ALGORITHM = {"keccak256": 1, "sha256": 2}
ALGORITHM_NAMES = {1: "Keccak-256", 2: "SHA-256"}


def hash_pair_problem(literal: str, algorithm: int, aliases: dict | None = None) -> str | None:
    """Why a content hash pairs a canonicalization with an algorithm its page does not name, or None
    when the page names it. A literal the profile does not define is read through `aliases`, the
    registry declaration's canonicalization_aliases; one neither gives says nothing either way."""
    profile_literal = literal if literal in NAMED_ALGORITHM else (aliases or {}).get(literal)
    named = NAMED_ALGORITHM.get(profile_literal)
    if named is None or named == algorithm:
        return None
    via = "" if profile_literal == literal else f" (the registry's alias for {profile_literal})"
    return (f"{literal}{via} names algorithm {named}, {ALGORITHM_NAMES[named]}, on its page; this hash uses "
            f"algorithm {algorithm}, {ALGORITHM_NAMES.get(algorithm, 'unknown')}")


def preimage_errors(ns: str, record_type: str, local_id: str) -> list[str]:
    """Why ns, record_type and local_id do not give an unambiguous preimage; empty when they do."""
    out = []
    if NS_SUBJECT_LABEL.search(ns):
        out.append(f"namespace {show(ns)} has a label 'subject' after its first label")
    if not RECORD_TYPE.fullmatch(record_type):
        out.append(f"record type {show(record_type)} is not upper-case ASCII letters, digits and underscores")
    if not LOCAL_ID.fullmatch(local_id):
        out.append(f"local ID {show(local_id)} is not printable ASCII without spaces")
    return out


def preimage(ns: str, record_type: str, local_id: str) -> str:
    return f"{ns}.subject.{record_type.translate(_ASCII_LOWER)}.v1:{local_id}"


def split_preimage(s: str) -> tuple[str, str, str] | None:
    """The (ns, lower(record_type), local_id) a preimage was built from, or None."""
    ns, sep, rest = s.partition(".subject.")
    rt, sep2, local_id = rest.partition(".v1:")
    if not sep or not sep2 or not re.fullmatch(r"[a-z][a-z0-9_]*", rt):
        return None
    return ns, rt, local_id


def subject_id(ns: str, record_type: str, local_id: str) -> str:
    return hex0x(keccak256(preimage(ns, record_type, local_id).encode()))


# The $defs whose values the rules below read: a time, a content reference, a record reference to
# any registry (pinned when it has version and digest) and a subject reference inside one
# registry. They are found by following the schema, never by a member's name, so an institution's
# extension or a free-form object such as an observation's result is never read as one.
SEMANTIC = {"time", "content_ref", "record_ref", "pinned_ref", "subject_ref"}
REF_FORMS = {"uri_ref", "record_ref", "pinned_ref", "subject_ref"}


def _ref_name(s) -> str | None:
    r = s.get("$ref") if isinstance(s, dict) else None
    return r.rsplit("/", 1)[1] if isinstance(r, str) and r.startswith("#/$defs/") else None


def _ref_form_fits(name: str, v) -> bool:
    """Which form of a `ref` a value takes, from its shape: a string is a URI, an object with
    `registry` a record reference, any other object a subject reference."""
    if name == "uri_ref":
        return isinstance(v, str)
    if name in ("record_ref", "pinned_ref"):
        return isinstance(v, dict) and "registry" in v
    return isinstance(v, dict) and "registry" not in v


def semantic_nodes(schema: dict, value, names=SEMANTIC) -> list[tuple[str, str, object]]:
    """Every (def name, path, value) in value at a place the schema types as one of `names`.
    The walk follows properties, items, $ref, allOf, the branches of oneOf and anyOf the value
    fits, and then where if holds. A member name the schema types through propertyNames is a
    value too, at its member's path. The walk does not need a valid payload: it follows the
    schema only where the value has the shape the schema names, and the schema reports the rest."""
    v_ = Validator(schema)
    out: list[tuple[str, str, object]] = []

    def visit(s, v, path, depth):
        if not isinstance(s, dict) or depth > 4 * MAX_DEPTH:
            return
        name = _ref_name(s)
        if name is not None:
            if name in names:
                out.append((name, path, v))
            visit(v_._resolve(s["$ref"]), v, path, depth + 1)
        for sub in s.get("allOf", []):
            visit(sub, v, path, depth + 1)
        for key in ("oneOf", "anyOf"):
            for sub in s.get(key, []):
                n = _ref_name(sub)
                fits = _ref_form_fits(n, v) if n in REF_FORMS else v_.valid(v, sub, path)
                if fits:
                    visit(sub, v, path, depth + 1)
        if "if" in s and "then" in s and v_.valid(v, s["if"], path):
            visit(s["then"], v, path, depth + 1)
        if isinstance(v, dict):
            props = s.get("properties", {})
            if isinstance(s.get("propertyNames"), dict):
                for k in v:
                    visit(s["propertyNames"], k, child_path(path, k), depth + 1)
            for k, x in v.items():
                if k in props:
                    visit(props[k], x, child_path(path, k), depth + 1)
                elif isinstance(s.get("additionalProperties"), dict):
                    visit(s["additionalProperties"], x, child_path(path, k), depth + 1)
        elif isinstance(v, list) and isinstance(s.get("items"), dict):
            for i, x in enumerate(v):
                visit(s["items"], x, child_path(path, i), depth + 1)

    visit(schema, value, "$", 0)
    # A ref the walk reached both through its own $ref and a branch is reported once.
    seen, unique = set(), []
    for n, p, v in out:
        key = (n if n != "pinned_ref" else "record_ref", p)
        if key not in seen:
            seen.add(key)
            unique.append((n, p, v))
    return unique


def walk_all(v, path="$"):
    """Every (path, value) in v, extensions included, for the rules that hold for the whole
    payload as JSON."""
    yield path, v
    if isinstance(v, dict):
        for k, x in v.items():
            yield from walk_all(x, child_path(path, k))
    elif isinstance(v, list):
        for i, x in enumerate(v):
            yield from walk_all(x, child_path(path, i))


def subject_refs(p: dict, nodes):
    """Every (path, ns, record_type, local_id) a payload names a subject by: its own subject and
    each place the schema types as a subject reference, with the payload's ns where the reference
    has none."""
    subj = p.get("subject")
    ns = subj.get("ns") if isinstance(subj, dict) else None
    if (isinstance(subj, dict) and isinstance(ns, str) and isinstance(p.get("record_type"), str)
            and isinstance(subj.get("local_id"), str)):
        yield "$.subject", ns, p["record_type"], subj["local_id"]
    for name, path, v in nodes:
        if (name == "subject_ref" and isinstance(v, dict) and "record_type" in v and "local_id" in v
                and all(isinstance(v.get(k, ""), str) for k in ("ns", "record_type", "local_id"))):
            ref_ns = v.get("ns", ns)
            if isinstance(ref_ns, str):
                yield path, ref_ns, v["record_type"], v["local_id"]


def nesting_depth(v, stop: int | None = None) -> int:
    """How deep arrays and objects nest in v: 0 for a string, number, boolean or null, 1 for an
    array or object of those. Iterative, so a hostile document cannot exhaust Python's stack.
    With stop, returns as soon as the depth passes it."""
    deepest, stack = 0, [(v, 1)]
    while stack:
        x, d = stack.pop()
        if isinstance(x, dict):
            items = x.values()
        elif isinstance(x, list):
            items = x
        else:
            continue
        deepest = max(deepest, d)
        if stop is not None and deepest > stop:
            return deepest
        stack.extend((y, d + 1) for y in items)
    return deepest


def depth_errors(ex: dict) -> list[tuple[str, str]]:
    """The nesting limit, for the payload and a disclosed full payload. The other checks walk the
    payload recursively, so they run only on a record that passes this one."""
    errs = []
    for key in ("payload", "disclosed"):
        if key in ex and nesting_depth(ex[key], MAX_DEPTH) > MAX_DEPTH:
            errs.append(("DEPTH", f"$.{key}: arrays and objects nest deeper than {MAX_DEPTH}"))
    return errs


def number_errors(p) -> list[tuple[str, str]]:
    """The profile's number rule, over the whole payload, extensions included: integers only, each
    within ±(2^53 - 1), so every implementation reads the same value. A larger quantity or an
    identifier goes in a string."""
    errs = []
    for path, v in walk_all(p):
        if isinstance(v, float):
            errs.append(("NUMBER", f"{path}: a number with a fraction or an exponent; the profile allows integers only"))
        elif isinstance(v, int) and not isinstance(v, bool) and abs(v) > MAX_SAFE_INTEGER:
            errs.append(("NUMBER", f"{path}: {show(v)} is outside ±(2^53 - 1); write it as a string"))
    return errs


def unix(t: str) -> int:
    d = datetime.datetime.strptime(t, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.timezone.utc)
    return int(d.timestamp())


# The schema pattern of #/$defs/time checks the shape only, so 2026-02-30 or hour 29 pass it;
# every value the schema types as a time must also be a real UTC calendar time.
TIME_SHAPE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z")


def time_errors(nodes) -> list[tuple[str, str]]:
    """Every value the schema types as a time that has the schema's shape but names no real time.
    A value of the wrong shape is left to the schema."""
    errs = []
    for name, path, t in nodes:
        if name == "time" and isinstance(t, str) and TIME_SHAPE.fullmatch(t):
            try:
                unix(t)
            except ValueError as e:
                errs.append(("TIME", f"{path}: {t} is not a UTC calendar time ({e})"))
    return errs


# The V1.3 schema's eip155 rule gives an ERC token ID 1 to 78 decimal digits with no leading zero,
# CAIP-19's bound. ERC-721 and ERC-1155 type a token ID as uint256, and 78 digits reach past
# 2^256 - 1, so the checker bounds the value, as it does a time's calendar.
ERC_TOKEN = re.compile(r"eip155:[1-9][0-9]{0,31}/erc(?:721|1155):0x[0-9a-f]{40}/(0|[1-9][0-9]{0,77})")
UINT256_MAX = 2**256 - 1


def token_id_errors(schema: dict, p) -> list[tuple[str, str]]:
    """Every value the schema types as a CAIP-19 ID or a reference that is an eip155 ERC token in
    the schema's form with a token ID above 2^256 - 1. A value of another form is left to the
    schema."""
    errs = []
    for _, path, v in semantic_nodes(schema, p, {"caip19", "uri_ref"}):
        m = ERC_TOKEN.fullmatch(v) if isinstance(v, str) else None
        if m and int(m.group(1)) > UINT256_MAX:
            errs.append(("TOKEN_ID", f"{path}: token ID {m.group(1)} is above 2^256 - 1, the largest uint256"))
    return errs


# A value that looks like an eip155 ERC token, with the asset namespace in any case and the chain ID,
# address and token ID in any form. token_key keys one only in the form the token index reads.
ERC_LOOKALIKE = re.compile(r"eip155:[^/]*/erc(?:20|721|1155):[^/]*/.*", re.ASCII | re.IGNORECASE)
# A Bitcoin CAIP-10 account whose address is Bech32 (bc1, tb1 or bcrt1), in any case.
BECH32_SIGNER = re.compile(r"bip122:[0-9a-f]{32}:(?:bc|tb|bcrt)1.*", re.ASCII | re.IGNORECASE)


def match_notes(schema: dict, p: dict) -> list[str]:
    """Notes on values a valid payload can hold that match nothing a reader looks up. They never
    change the verdict. A value that looks like an eip155 ERC token, in a reference or a caip19
    identifier, but that token_key gives no key, such as one with the asset namespace ERC721, names
    no token in the token index; a V1.3 token ID above 2^256 - 1 is left to TOKEN_ID. A
    declaration's recognized signer with a Bech32 address in upper or mixed case matches no bip137 or
    bip322 signer: signers match as exact strings, and those schemes take Bech32 in lower case."""
    out = []
    v13 = p.get("profile") == "PRV_PROFILE_V1.3"
    values = [(path, v) for _, path, v in semantic_nodes(schema, p, {"caip19", "uri_ref"})]
    body = p.get("body")
    if p.get("record_type") == "PRV_ENTITY" and isinstance(body, dict) and isinstance(body.get("identifiers"), list):
        for i, item in enumerate(body["identifiers"]):
            if isinstance(item, dict) and item.get("scheme") == "caip19":
                values.append((child_path(child_path(child_path(child_path("$", "body"), "identifiers"), i), "value"),
                               item.get("value")))
    seen = set()
    for path, v in values:
        if path in seen or not isinstance(v, str) or not ERC_LOOKALIKE.fullmatch(v) or token_key(v) is not None:
            continue
        seen.add(path)
        if v13 and ERC_TOKEN.fullmatch(v):
            continue
        out.append(f"{path}: {show(v)} looks like an eip155 ERC token and names no token: the token index keys "
                   f"only erc721 and erc1155, in lower case, with a decimal chain ID and token ID and a 20-byte "
                   f"address (docs/token-index.md)")
    if p.get("record_type") == "PRV_REGISTRY" and isinstance(body, dict) and isinstance(body.get("recognized_signers"), list):
        for i, item in enumerate(body["recognized_signers"]):
            signer = item.get("signer") if isinstance(item, dict) else None
            if isinstance(signer, str) and BECH32_SIGNER.fullmatch(signer) and signer != signer.lower():
                path = child_path(child_path(child_path(child_path("$", "body"), "recognized_signers"), i), "signer")
                out.append(f"{path}: {show(signer)} has a Bech32 address in upper or mixed case and matches no "
                           f"signature: signers match as exact strings, and the bip137 and bip322 schemes take a "
                           f"Bech32 address in lower case only (docs/core.md)")
    return out


def envelope_errors(env) -> list[tuple[str, str]]:
    """The envelope a record is checked against: the registry's view of the version. Each field
    must have the type and range the registry stores, or the comparisons that use it mean nothing."""
    if not isinstance(env, dict):
        return [("ENVELOPE", "the envelope is not an object")]
    errs = []

    def need(key, ok, what):
        if key not in env:
            errs.append(("ENVELOPE", f"{key} is missing"))
        elif not ok(env[key]):
            errs.append(("ENVELOPE", f"{key} {show(env[key])} is not {what}"))

    def may(key, ok, what):
        if key in env and not ok(env[key]):
            errs.append(("ENVELOPE", f"{key} {show(env[key])} is not {what}"))

    def is_int(lo, hi):
        return lambda v: isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi

    def is_str(rx):
        return lambda v: isinstance(v, str) and rx.fullmatch(v) is not None

    need("registry", is_str(CAIP10), "a lower-case CAIP-10 account ID")
    need("recordType", is_str(RECORD_TYPE), "an upper-case literal")
    need("schema", is_str(SCHEMA_LITERAL), "a schema literal")
    need("version", is_int(1, UINT32_MAX), "a version number from 1 to 2^32 - 1")
    need("effectiveAt", is_int(1, UINT64_MAX), "a Unix time from 1 to 2^64 - 1")
    may("subjectId", is_str(HEX32), "a 32-byte hex subject ID")
    may("contentHash", is_str(CONTENT_HASH), "keccak256: or sha256: and 32 bytes of hex")
    may("publisher", is_str(CAIP10), "a lower-case CAIP-10 account ID")
    may("owner", is_str(CAIP10), "a lower-case CAIP-10 account ID")
    may("label", lambda v: isinstance(v, str) and len(v.encode("utf-8")) <= MAX_LABEL_BYTES,
        f"a label of at most {MAX_LABEL_BYTES} bytes")
    known = {"registry", "recordType", "schema", "version", "effectiveAt", "subjectId", "contentHash",
             "publisher", "owner", "label"}
    for k in sorted(set(env) - known):
        errs.append(("ENVELOPE", f"unknown envelope field {show(k)}"))
    return errs


STATEMENT_TYPE_V1 = b"ProvenanceStatement(string text,string about,string issuedAt,bytes32 statementDigest)"
STATEMENT_TYPE_V2 = (b"ProvenanceStatement(string format,string claim,string text,string about,"
                     b"string issuedAt,bytes32 statementDigest)")
STATEMENT_V2 = "PRV_STATEMENT_V2"


def eip712_statement_message(statement: dict) -> dict:
    """The EIP-712 message a signer sees, derived from the statement alone: each field as a
    string a wallet can show (text and about as their RFC 8785 serializations), and the statement
    digest. A PRV_STATEMENT_V2 statement adds its format and its claim."""
    m = {
        "text": rfc8785.dumps(statement["text"]).decode("utf-8"),
        "about": rfc8785.dumps(statement["about"]).decode("utf-8"),
        "issuedAt": statement["issued_at"],
        "statementDigest": keccak256(rfc8785.dumps(statement)),
    }
    if statement.get("format") == STATEMENT_V2:
        m = {"format": statement["format"], "claim": statement["claim"], **m}
    return m


def eip712_statement_hash(statement: dict) -> bytes:
    m = eip712_statement_message(statement)
    v2 = "format" in m
    domain = keccak256(keccak256(b"EIP712Domain(string name,string version)")
                       + keccak256(b"ProvenanceStatement") + keccak256(b"2" if v2 else b"1"))
    fields = (["format", "claim"] if v2 else []) + ["text", "about", "issuedAt"]
    struct = keccak256(keccak256(STATEMENT_TYPE_V2 if v2 else STATEMENT_TYPE_V1)
                       + b"".join(keccak256(m[f].encode("utf-8")) for f in fields) + m["statementDigest"])
    return keccak256(b"\x19\x01" + domain + struct)


def unsafe_evidence_path(rel: str) -> str | None:
    """Why a files entry may not be resolved at all, or None. Checked before the filesystem is
    touched: an absolute path, a Windows drive (C:, C:foo), a rooted path (\\foo) and a network
    share (\\\\host\\share, //host/share) never name a file under the record's directory, and on
    Windows resolving a share path would make the system contact that host."""
    if "\x00" in rel:
        return "contains a NUL character"
    w = pathlib.PureWindowsPath(rel)
    if w.drive or w.root or pathlib.PurePosixPath(rel).is_absolute():
        return "is absolute, or names a drive or a network share"
    return None


def evidence_path(rel: str, base: pathlib.Path, root: pathlib.Path) -> pathlib.Path | None:
    """rel resolved against base, symbolic links followed, when the result stays inside root.
    None for a path `unsafe_evidence_path` refuses, which is never resolved."""
    if unsafe_evidence_path(rel):
        return None
    try:
        p = (base / rel).resolve(strict=True)
    except (OSError, RuntimeError):
        return None
    r = root.resolve()
    return p if p == r or r in p.parents else None


def content_consistency(ref: dict, where: str, r: Result):
    """What a content reference's own fields establish without the bytes: content of at most
    1 MiB is one raw block (docs/core.md, References), so its CID is the raw CIDv1 of its SHA-256.
    A reference of the wrong shape is left to the schema."""
    cid, sha, n = ref.get("cid"), ref.get("sha256"), ref.get("bytes")
    if not (isinstance(cid, str) and isinstance(sha, str) and HEX32.fullmatch(sha)
            and isinstance(n, int) and not isinstance(n, bool) and n >= 0):
        return
    r.did("content reference CIDs against their SHA-256")
    if n <= ONE_MIB:
        want = raw_cid_from_sha256(bytes.fromhex(sha[2:]))
        if cid != want:
            r.error("CONTENT", f"{where}: content of {n} bytes is one raw block, so its CID is {want}, not {cid}")
    else:
        r.skip("CONTENT_CHUNKED", f"{where}: content over 1 MiB has a chunked CID, which the checker does not recompute")
        # No schema up to V1.3 bounds or decodes the cid, and a registered schema cannot change, so
        # the checker notes what the file index's rule would refuse and leaves the verdict alone.
        problem = cid_text_problem(cid)
        if problem:
            r.note(f"{where}.cid: {show(cid)} is not a CID the registry could hold: {problem} "
                   f"(the file index's rule, docs/file-index.md)")


def check_content(ref: dict, files: dict, base: pathlib.Path, root: pathlib.Path | None, where: str, r: Result):
    """A content reference against the local copy of its bytes, when the record supplies one and
    the caller allows reading it. Files are read only from inside root, within the per-file and
    per-record budgets."""
    rel = files.get(ref["sha256"])
    if rel is None:
        r.skip("CONTENT_FILE", f"{where}: no local copy of the content, so the bytes were not hashed")
        return
    if root is None:
        r.skip("CONTENT_FILE", f"{where}: local copy {rel!r} not read (pass --evidence-dir to allow reading content files)")
        return
    if not isinstance(rel, str):
        r.error("CONTENT_PATH", f"{where}: the files entry is not a path")
        return
    unsafe = unsafe_evidence_path(rel)
    if unsafe:
        r.error("CONTENT_PATH", f"{where}: {show(rel)} {unsafe}; a files entry is relative to the record")
        return
    path = evidence_path(rel, base, root)
    if path is None or not path.is_file():
        r.error("CONTENT_PATH", f"{where}: {show(rel)} is not a file inside the evidence directory {root}")
        return
    room = min(MAX_EVIDENCE_BYTES, MAX_EVIDENCE_TOTAL - r.evidence_read)
    with path.open("rb") as fh:
        b = fh.read(room + 1)  # one read, so a file growing meanwhile cannot pass the limit
    r.evidence_read += len(b)
    if len(b) > room:
        r.error("CONTENT_PATH", f"{where}: {rel!r} passes the evidence budget ({MAX_EVIDENCE_BYTES} bytes per file, "
                                f"{MAX_EVIDENCE_TOTAL} per record)")
        return
    r.did("content files against their references")
    if hex0x(sha256(b)) != ref["sha256"]:
        r.error("CONTENT", f"{where}: sha256 of {rel} is {hex0x(sha256(b))}")
    if len(b) != ref["bytes"]:
        r.error("CONTENT", f"{where}: {rel} is {len(b)} bytes, not {ref['bytes']}")
    if ref["canonicalization"] == "RAW_BYTES_LF":
        if b"\r" in b or b.startswith(b"\xef\xbb\xbf"):
            r.error("CONTENT", f"{where}: {rel} has a carriage return or a byte-order mark")
        try:
            b.decode("utf-8", errors="strict")
        except UnicodeDecodeError as e:
            r.error("CONTENT", f"{where}: {rel} is not UTF-8 ({e.reason} at byte {e.start})")
    # The CID needs no second check here: content_consistency compares it with the reference's
    # sha256, which the bytes have just matched, or failed to.


def sealed_checks(p: dict, env: dict, disclosed, files, base, root, r: Result, depth: int):
    """A sealed stub against the rules the schema cannot state, and against its disclosed full
    payload when the record supplies one. The disclosed payload gets every check a public record
    gets, with the record's files and evidence directory."""
    if p.get("visibility") != "sealed":
        return
    r.did("sealed stub rules")
    if "salt" in p:
        r.error("SEALED_SALT", "a sealed stub carries a salt; the salt sealed.digest commits to "
                               "must stay with the full payload, off-chain")
    sealed = p.get("sealed")
    if not isinstance(sealed, dict):
        return
    present = [k for k in STUB_OPTIONAL if k in p]
    listed = sealed.get("public", [])
    if env.get("schema", "").endswith("_V1.0"):
        if present:
            r.note(f"this V1.0 sealed stub also publishes {present}; V1.0 has no list of published fields, "
                   f"so check that each was meant to be public")
    elif isinstance(listed, list) and all(isinstance(k, str) for k in listed):
        # These checks run before the schema's, so a sealed.public of another shape is left to it.
        unlisted = [k for k in present if k not in listed]
        absent = [k for k in listed if k not in p]
        if unlisted:
            r.error("SEALED_STUB", f"the stub publishes {unlisted} without listing them in sealed.public")
        if absent:
            r.error("SEALED_STUB", f"sealed.public lists {absent}, which the stub does not carry")
    lit = sealed.get("schema")
    if not isinstance(lit, str):
        lit = None  # the schema reports a sealed.schema that is not a string
    if lit in SCHEMAS and SCHEMAS[lit]["recordType"] != p.get("record_type"):
        r.error("SEALED_SCHEMA", f"sealed.schema {lit} is for {SCHEMAS[lit]['recordType']}, not {p.get('record_type')}")
    if disclosed is None:
        r.skip("SEALED_UNDISCLOSED", "the sealed payload was not disclosed, so only the public stub was checked")
        return
    if not isinstance(disclosed, dict):
        r.error("SEALED_DIGEST", "the disclosed payload is not an object")
        return
    bad_numbers = number_errors(disclosed)
    if bad_numbers:
        # RFC 8785 has no form for these numbers, so the disclosed payload has no digest to compare.
        for code, msg in bad_numbers:
            r.error(code, f"the disclosed payload: {msg}")
        return
    full_digest = "sha256:" + hex0x(sha256(rfc8785.dumps(disclosed)))
    if full_digest != sealed.get("digest"):
        r.error("SEALED_DIGEST", f"the disclosed payload hashes to {full_digest}, sealed.digest is {sealed.get('digest')}")
    if disclosed.get("visibility") != "public" or "salt" not in disclosed or "body" not in disclosed:
        r.error("SEALED_DIGEST", "the disclosed payload is public and carries a salt and a body")
    for k, v in p.items():
        # JSON equality, not Python's: true is not 1 and false is not 0, at any depth, extensions
        # included, so the public stub says exactly what the committed payload says.
        if k not in ("visibility", "sealed") and (k not in disclosed or not json_equal(disclosed[k], v)):
            r.error("SEALED_DIGEST", f"the disclosed payload's {k} differs from the stub's")
    extra = set(disclosed) - set(p) - {"visibility", "salt", "body", *STUB_OPTIONAL}
    if extra:
        r.error("SEALED_DIGEST", f"the disclosed payload adds fields the stub lacks: {sorted(extra)}")
    r.did("the disclosed payload against sealed.digest and the stub")
    if lit not in SCHEMAS:
        r.skip("SEALED_SCHEMA_UNKNOWN", f"the disclosed payload's schema {lit} is not one this checker has; its "
                                        f"commitment was checked, its content was not")
        return
    if depth > 0:
        # A disclosed payload is public (checked above), so it holds no sealed payload of its own;
        # one level of disclosure is all a record can have.
        return
    inner_env = {k: v for k, v in env.items() if k not in ("contentHash", "schema")}
    inner = check_record({"envelope": {**inner_env, "schema": lit}, "payload": disclosed, "files": files},
                         base, root, depth + 1, evidence_spent=r.evidence_read)
    r.evidence_read = inner.evidence_read
    for code, msg in inner.errors:
        r.error(code, f"the disclosed payload: {msg}")
    for code, msg in inner.not_checked:
        r.skip(code, f"the disclosed payload: {msg}")
    for what in inner.checked:
        r.did(f"the disclosed payload: {what}")
    for msg in inner.notes:
        r.note(f"the disclosed payload: {msg}")


def attestation_checks(p: dict, body: dict, r: Result):
    st = body["statement"]
    d = keccak256(rfc8785.dumps(st))
    if body["statement_digest"] != "keccak256:" + hex0x(d):
        r.error("STATEMENT_DIGEST", f"statement digest is keccak256:{hex0x(d)}")
    v2 = st.get("format") == STATEMENT_V2
    if v2 and st["claim"] != p["kind"]:
        r.error("ATTESTATION_CLAIM", f"the signed claim is {st['claim']}, the record's kind is {p['kind']}")
    if not v2:
        r.skip("LEGACY_STATEMENT", "legacy statement format: the signed bytes name neither the registry of what "
                                   "the statement is about nor its claim, so the signature does not identify the "
                                   "referent or the kind")
    r.did("attestation statement digest")
    sig = body["signature"]
    if sig["scheme"] == "eip712":
        got = ecrecover(eip712_statement_hash(st), bytes.fromhex(sig["value"][2:]))
        want = sig["signer"].rsplit(":", 1)[1]
        ok = got == want
        if not ok:
            r.error("SIGNATURE", f"signature recovers to {got}, not {want}")
        if (body["verification"]["result"] == "valid") != ok:
            r.error("SIGNATURE", "verification.result disagrees with the signature check")
        r.did("eip712 signature")
        return
    # V1.3 defines the bytes each further scheme signs (docs/signature-schemes.md). Earlier
    # versions name jws and cose without saying what they sign, so their signatures stay unchecked.
    verdict = v13_signature(st, body) if p.get("profile") == "PRV_PROFILE_V1.3" else None
    if verdict is None or verdict[0] is None:
        why = f" ({verdict[1]})" if verdict else ""
        r.skip("SIGNATURE_SCHEME", f"{sig['scheme']} signatures are not verified by this checker{why}, so "
                                   f"verification.result was not checked")
        return
    ok, what = verdict
    if not ok:
        r.error("SIGNATURE", f"{sig['scheme']}: {what}")
    elif (body["verification"]["result"] == "valid") != ok:
        r.error("SIGNATURE", "verification.result disagrees with the signature check")
    r.did(f"{sig['scheme']} signature")
    if str(sig["signer"]).startswith("did:web:"):
        # The checker verified against the key the record carries; that the DID document named it is
        # the institution's word, as of the time it resolved the document.
        r.unestablished(f"that the DID document of {sig['signer']} gave public_key as {sig['key_id']}, an "
                        f"assertionMethod key, when the institution resolved it at "
                        f"{body['verification'].get('resolved_at')}; the signature was checked against public_key")


def v13_signature(st: dict, body: dict):
    """(verdict, message) for a V1.3 signature under a scheme other than eip712: True or False
    when the checker verified it, None when it does not check that scheme or form. The statement
    bytes are the RFC 8785 serialization of the statement, which statement_digest hashes."""
    sig = body["signature"]
    s_bytes = rfc8785.dumps(st)
    scheme, signer = sig["scheme"], sig["signer"]
    if scheme == "solana":
        return sigs.verify_solana(s_bytes, signer, sig["value"])
    if scheme == "tezos":
        return sigs.verify_tezos(s_bytes, signer, sig["public_key"], sig["value"])
    if scheme == "bip137":
        return sigs.verify_bip137(s_bytes, signer, sig["value"])
    if scheme == "jws":
        return sigs.verify_jws(s_bytes, signer, sig["key_id"], sig["value"], sig.get("public_key"))
    if scheme == "cose":
        return sigs.verify_cose(s_bytes, signer, sig["key_id"], sig["value"], sig.get("public_key"))
    if scheme == "webauthn":
        return sigs.verify_webauthn(keccak256(s_bytes), signer, sig["key_id"], sig["value"],
                                    sig["authenticator_data"], sig["client_data_json"], sig.get("public_key"))
    return None, UNCHECKED_SCHEMES.get(scheme, "the checker has no rule for this scheme")


# Why each V1.3 scheme the checker does not verify stays unchecked (docs/signature-schemes.md).
UNCHECKED_SCHEMES = {
    "eip191": "the checker verifies eip712 alone among the Ethereum message schemes",
    "erc1271": "an erc1271 signature needs a call to the signer contract, and the checker reads no chain",
    "bip322": "a BIP-322 signature needs a Bitcoin script interpreter",
    "c2pa": "the checker does not read C2PA manifests",
    "document_scan": "a scan of a wet-ink signature has nothing a machine can verify",
}


def declaration_checks(p: dict, env: dict, body: dict, r: Result):
    if body["registry"] != env["registry"] or body["ns"] != p["subject"]["ns"]:
        r.error("DECLARATION", "body.registry and body.ns must be the registry and namespace it declares")
    r.compare("declaration registry and namespace")
    policy = [k for k in TRUST_POLICY_FIELDS if k in body]
    if not policy:
        return
    # docs/families/PRV_REGISTRY.md, Who may set trust policy: the owner is the one in effect at the
    # declaration's RecordPublished event, ordered by block, transaction index and log index. The
    # checker compares the two accounts the envelope supplies; the event order is a chain fact.
    if "publisher" in env and "owner" in env:
        r.compare("declaration publisher against the owner")
        if env["publisher"] != env["owner"]:
            r.error("DECLARATION_AUTHORITY", f"{policy} are trust policy and count only from the registry's owner; "
                                             f"this version was published by {env['publisher']}, the owner was {env['owner']}")
    else:
        r.skip("DECLARATION_AUTHORITY", f"who published this declaration: its {policy} count only if the registry's "
                                        f"owner published it; supply envelope publisher and owner to compare them")
    r.unestablished("the owner in effect at the declaration's RecordPublished event, ordered by block, transaction "
                    "index and log index, and so whether its trust policy counts")


def chain_facts(env: dict, r: Result):
    """The facts a record file cannot establish offline, however much its envelope supplies. The
    checker reads no chain; docs/conformance.md, Checking against the chain, gives the reads."""
    lit, row = env["schema"], SCHEMAS.get(env["schema"])
    r.unestablished(f"that {env['registry']} holds version {env['version']} of this subject with this content hash, "
                    f"record type, schema and effective time")
    if "publisher" in env:
        r.unestablished(f"the version's publisher (the envelope says {env['publisher']}; taken as given)")
    else:
        r.unestablished("the version's publisher")
    r.unestablished("the release that holds the version, and whether it is sealed and reconciled with its manifest")
    if row is not None:
        r.unestablished(f"that the registry registered {lit} with the document hash {row['documentHash']['digest']}; "
                        f"the checker used its own copy of the schema")


def check_record(ex, base: pathlib.Path, root: pathlib.Path | None, depth: int = 0,
                 evidence_spent: int = 0) -> Result:
    r = Result()
    r.evidence_read = evidence_spent
    if not isinstance(ex, dict) or not isinstance(ex.get("payload"), dict):
        r.error("ENVELOPE", "a record is an object with an envelope and a payload object")
        return r
    for e in depth_errors(ex):
        r.error(*e)
    if r.errors:
        return r
    env, p = ex.get("envelope"), ex["payload"]
    for e in envelope_errors(env):
        r.error(*e)
    if r.errors:
        return r  # every later check compares the payload with the envelope
    lit = env["schema"]
    if lit not in SCHEMAS:
        r.error("SCHEMA_LITERAL", f"{lit} is not a profile schema")
        return r
    schema = load(ROOT / SCHEMAS[lit]["file"])
    nodes = semantic_nodes(schema, p)
    # These run before the schema, so their own codes show even where the schema also refuses.
    for path, ns, rt, lid in subject_refs(p, nodes):
        for m in preimage_errors(ns, rt, lid):
            r.error("SUBJECT_PREIMAGE", f"{path}: {m}")
    for e in time_errors(nodes) + number_errors(p):
        r.error(*e)
    r.did("nesting depth, numbers, times and subject-ID rules")
    # V1.2 and earlier are registered, and their schemas leave the token ID's range open.
    if SCHEMAS[lit]["profile"] == "PRV_PROFILE_V1.3":
        for e in token_id_errors(schema, p):
            r.error(*e)
        r.did("ERC token IDs within uint256")
    files = ex.get("files", {})
    if not isinstance(files, dict):
        r.error("CONTENT_PATH", "files is not an object")
        files = {}
    sealed_checks(p, env, ex.get("disclosed"), files, base, root, r, depth)
    if SCHEMAS[lit]["recordType"] != env["recordType"]:
        r.error("SCHEMA_LITERAL", f"{lit} is for {SCHEMAS[lit]['recordType']}, not {env['recordType']}")
    schema_errors = Validator(schema).errors(p, limit=MAX_DIAGNOSTICS + 1)
    for e in schema_errors[:MAX_DIAGNOSTICS]:
        r.error("SCHEMA", e)
    if len(schema_errors) > MAX_DIAGNOSTICS:
        r.note(f"the schema check stopped after {MAX_DIAGNOSTICS} errors")
    r.did(f"schema {lit}")
    if r.errors:
        return r  # the remaining checks assume a payload of the right shape
    for n in match_notes(schema, p):
        r.note(n)

    b = rfc8785.dumps(p)
    r.info["digest"] = "keccak256:" + hex0x(keccak256(b))
    r.info["cid"] = raw_cid_string(b) if len(b) <= ONE_MIB else "chunked (over 1 MiB)"
    r.info["bytes"] = len(b)
    r.info["canonicalSha256"] = hex0x(sha256(b))
    if "contentHash" in env:
        r.compare("contentHash")
        prefix = env["contentHash"].split(":")[0]
        # Every payload is hashed under RFC8785_JCS, whose page names Keccak-256; a SHA-256 digest of
        # the same bytes still identifies them, so it is compared too, and flagged as its own fault.
        pair = hash_pair_problem("RFC8785_JCS", PREFIX_ALGORITHM[prefix])
        if pair:
            r.error("HASH_PAIR", f"envelope contentHash: {pair}")
        digest = r.info["digest"] if prefix == "keccak256" else "sha256:" + r.info["canonicalSha256"]
        if env["contentHash"] != digest:
            r.error("PAYLOAD_DIGEST", f"payload digest is {digest}, envelope says {env['contentHash']}")
    r.compare("recordType")
    if p["record_type"] != env["recordType"]:
        r.error("RECORD_TYPE", f"payload record_type {p['record_type']} differs from {env['recordType']}")
    sid = subject_id(p["subject"]["ns"], p["record_type"], p["subject"]["local_id"])
    r.info["subjectId"] = sid
    if "subjectId" in env:
        r.compare("subjectId")
        if env["subjectId"] != sid:
            r.error("SUBJECT_ID", f"subject derives to {sid}, envelope says {env['subjectId']}")
    r.compare("effectiveAt")
    if unix(p["effective_at"]) != env["effectiveAt"]:
        r.error("EFFECTIVE_AT", f"effective_at {p['effective_at']} is {unix(p['effective_at'])}, "
                                f"envelope effectiveAt is {env['effectiveAt']}")
    version, rev = env["version"], p["revision"]
    r.compare("version and revision")
    # Version 1 is a first statement, or a subject carried in from another registry or system,
    # which keeps its ns and so its subject ID and starts again at version 1.
    if (version == 1 and rev["reason"] not in ("initial", "migration")) or (version > 1 and rev["reason"] == "initial"):
        r.error("REVISION", f"version {version} with revision reason {rev['reason']}")
    if "corrects" in rev:
        c = rev["corrects"]
        if c["registry"] != env["registry"] or c["subject"] != sid or c["version"] >= version:
            r.error("REVISION", "corrects must name an earlier version of this subject in this registry")

    body = p.get("body", {})
    fam = p["record_type"]
    if fam == "PRV_REGISTRY" and body:
        declaration_checks(p, env, body, r)
    if fam == "PRV_OBSERVATION" and body:
        r.did("observation interval")
        # The registry stores effective_at as a Unix time from 1 up, 1970-01-01T00:00:01Z. From V1.3,
        # an observation that ended before then takes effective_at as the time of the institution's
        # statement, later than observed_to, as an event does (docs/families/PRV_OBSERVATION.md).
        ended_before_registry = SCHEMAS[lit]["profile"] == "PRV_PROFILE_V1.3" and unix(body["observed_to"]) < 1
        if body["observed_to"] != p["effective_at"] and not ended_before_registry:
            r.error("OBSERVATION_TIME", "effective_at must equal body.observed_to")
        if unix(body["observed_from"]) > unix(body["observed_to"]):
            r.error("OBSERVATION_TIME", "observed_from is after observed_to")
    if fam == "PRV_ATTESTATION" and body:
        attestation_checks(p, body, r)

    other_registries = False
    for name, path, v in nodes:
        if name == "content_ref" and isinstance(v, dict) and isinstance(v.get("sha256"), str):
            content_consistency(v, path, r)
            check_content(v, files, base, root, path, r)
        if name in ("record_ref", "pinned_ref") and isinstance(v, dict) and {"version", "digest"} <= v.keys():
            known = KNOWN_VERSIONS.get((v["registry"], v["subject"], v["version"]))
            if known is None:
                other_registries = True
            elif known != v["digest"]:
                r.error("REF_DIGEST", f"{path}: the registry holds {known} for that version")
    if other_registries:
        r.skip("PINNED_REF", "pinned references to versions this checker has no copy of were not checked "
                             "against the chain")
    chain_facts(env, r)
    return r


def check_example(ex: dict, base: pathlib.Path) -> tuple[list[tuple[str, str]], dict]:
    """The errors and info for one record, reading content files from inside the profile
    directory. Kept for scripts written against the earlier interface; check_record reports
    what was not checked as well."""
    r = check_record(ex, base, ROOT)
    return r.errors, r.info


def check_generated() -> list[str]:
    out = []
    for rel, text in build.generated().items():
        f = ROOT / rel
        if not f.exists() or f.read_text(encoding="utf-8") != text:
            out.append(f"{rel} is out of date; run python tools/build.py")
    for lit, digest in build.REGISTERED.items():
        f = ROOT / f"schemas/{lit}.schema.json"
        got = hex0x(keccak256(rfc8785.dumps(load(f)))) if f.exists() else "missing"
        if got != digest:
            out.append(f"{f.name} is frozen but its document hash is {got}, not the registered {digest}")
        file_sha = hex0x(sha256(f.read_bytes())) if f.exists() else "missing"
        if file_sha != build.FROZEN_FILES[lit]:
            out.append(f"{f.name} is frozen but its bytes changed (SHA-256 {file_sha}); a formatting edit "
                       f"keeps the registered hash, so the file's own bytes are pinned too")
    for lit, want in build.FROZEN_CANONICALIZATION_PAGES.items():
        f = ROOT / build.CANONICALIZATIONS[lit]
        got = hex0x(sha256(f.read_bytes())) if f.exists() else "missing"
        if got != want:
            out.append(f"{build.CANONICALIZATIONS[lit]} is frozen but its SHA-256 is {got}, not {want}: registries "
                       f"registered {lit} with the CID of the old bytes. Put a correction on "
                       f"docs/canonicalization-errata.md")
    for row in PROFILE["schemas"]:
        h = row["documentHash"]
        pair = hash_pair_problem(h["canonicalization"], h["algorithm"])
        if pair:
            out.append(f"profile.json: {row['literal']} document hash: {pair}")
    for t in PROFILE["recordTypes"]:
        page = (ROOT / "docs/families" / f"{t['literal']}.md").read_text(encoding="utf-8")
        missing = [k for k in t["kinds"] if f"`{k}`" not in page]
        if missing:
            out.append(f"docs/families/{t['literal']}.md does not list kinds {missing}")
    for f in sorted((ROOT / "schemas").glob("*.schema.json")):
        bad = check_keywords(load(f))
        if bad:
            out.append(f"{f.name} uses keywords this checker does not enforce: {bad}")
    for f in sorted((ROOT / "schemas").glob(f"PRV_*_V{build.CURRENT}.schema.json")):
        for p in build.lookaround_patterns(load(f)):
            out.append(f"{f.name}: a pattern uses lookahead or lookbehind, which RE2-based validators cannot compile: {p}")
    if not build.lookaround_patterns({"pattern": "^a(?=b)"}) or build.lookaround_patterns({"pattern": "^(?:ab)$"}):
        out.append("the lookahead check does not tell a lookahead from a group")
    return out


def check_integer_vectors() -> list[str]:
    out = []
    vec = load(ROOT / "vectors/integers.json")
    for c in vec["cases"]:
        try:
            v = loads('{"n":' + c["token"] + "}")
            errs = number_errors(v)
        except ValueError as e:
            errs = [("NUMBER", str(e))]
        if bool(errs) == c["valid"]:
            out.append(f"integer vector {c['token']}: expected {'valid' if c['valid'] else 'invalid'}")
        elif c["valid"] and rfc8785.dumps(v["n"]).decode() != c["canonical"]:
            out.append(f"integer vector {c['token']}: canonical form {rfc8785.dumps(v['n']).decode()}, expected {c['canonical']}")
    return out


def check_depth_vectors() -> list[str]:
    out = []
    for c in load(ROOT / "vectors/depth.json")["cases"]:
        try:
            v = loads(c["text"])
        except RecursionError:
            # Python's parser gives up on a document nested thousands deep; the checker reports it as PARSE.
            if c["valid"]:
                out.append(f"depth vector {c['name']}: expected valid, Python could not parse it")
            continue
        d = nesting_depth(v)
        if d != c["depth"]:
            out.append(f"depth vector {c['name']}: depth {d}, expected {c['depth']}")
        if (not depth_errors({"payload": v})) != c["valid"]:
            out.append(f"depth vector {c['name']}: expected {'valid' if c['valid'] else 'refused'}")
    return out


def check_vocabulary_vectors() -> list[str]:
    """The vocabulary checks against vectors/vocabulary.json, and the example policies in
    vocabularies/ load (docs/vocabularies.md)."""
    out = []
    vec = load(ROOT / "vectors/vocabulary.json")
    for c in vec["shapes"]:
        if vocab.shape_ok(c["scheme"], c["value"]) != c["ok"]:
            out.append(f"vocabulary shape {c['scheme']} {c['value']!r}: expected {'ok' if c['ok'] else 'refused'}")
    for c in vec["values"]:
        got = [code for code, _ in vocab.value_findings(c["def"], c["value"])]
        if got != c["expect"]:
            out.append(f"vocabulary value {c['def']} {c['value']!r}: findings {got}, expected {c['expect']}")
    for case in vec["policies"]:
        policy = vocab.load_policy(case["policy"])
        results, missing = vocab.check_payloads(case["payloads"], policy, vocabulary_nodes)
        got = [[c for c, _ in r] for r in results]
        if got != case["expect"]:
            out.append(f"vocabulary policy {case['name']!r}: findings {got}, expected {case['expect']}")
        want_missing = {tuple(m) for m in case.get("missing", [])}
        if missing != want_missing:
            out.append(f"vocabulary policy {case['name']!r}: unresolved {sorted(map(str, missing))}, "
                       f"expected {sorted(map(str, want_missing))}")
    for case in vec["bad_policies"]:
        try:
            vocab.load_policy(case["policy"])
            out.append(f"vocabulary bad policy {case['policy']}: accepted")
        except vocab.PolicyError as e:
            if case["error"] not in str(e):
                out.append(f"vocabulary bad policy {case['policy']}: {e!s}, expected {case['error']!r}")
    for f in sorted((ROOT / "vocabularies").glob("*.json")):
        try:
            vocab.load_policy(load(f))
        except (vocab.PolicyError, ValueError) as e:
            out.append(f"{display(f)}: {e}")
    return out


def schema_fields(version: str = "1.1") -> set:
    """Every property name the schemas of one version use, at any depth."""
    names: set = set()

    def walk(o):
        if isinstance(o, dict):
            if isinstance(o.get("properties"), dict):
                names.update(o["properties"])
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    for f in sorted((ROOT / "schemas").glob(f"PRV_*_V{version}.schema.json")):
        walk(load(f))
    return names


# The JSON-LD contexts (docs/json-ld.md): each file's schema version, the SHA-256 its bytes keep or
# None, and the containers its membership terms map to or None. The first two map a set's members to
# one RDF list; the r2 contexts give each member its own la:has_member triple and the order its own
# property. Those four are kept byte for byte, so a reader can reproduce a graph made with them.
CONTEXTS = {
    "prv-v1.1.context.jsonld": ("1.1", "0x628be5f55354eb57b7655ad0b99594e7699b3103402ed58bfa33b0a2cda13a23", None),
    "prv-v1.2.context.jsonld": ("1.2", "0xcf13b44f3585d030c93081dcf8e5bdf1b1ca013a4cbf530e9d42dfae627f20dc", None),
    "prv-v1.1-r2.context.jsonld": ("1.1", "0x3f256af942d5af50ec7624cae14a9789eb0314de6bcafa585d2b68b74986fe10",
                                   {"members": "@set", "member_order": "@list"}),
    "prv-v1.2-r2.context.jsonld": ("1.2", "0x588981b4001096511ccfbf24b1be3e51b21ace76c64e6941916c7819984a0fc3",
                                   {"members": "@set", "member_order": "@list"}),
    "prv-v1.1-r3.context.jsonld": ("1.1", None, {"members": "@set", "member_order": "@list"}),
    "prv-v1.2-r3.context.jsonld": ("1.2", None, {"members": "@set", "member_order": "@list"}),
    "prv-v1.3.context.jsonld": ("1.3", None, {"members": "@set", "member_order": "@list"}),
}
# Where the profile's own terms resolve in the V1.3 context and the r3 editions of the V1.1 and V1.2
# ones: 6529.io serves the pages of profile/docs/ under this base, so prv:effective_at is the
# JSON-LD page's anchor effective_at there (docs/json-ld.md). The earlier V1.1 and V1.2 contexts
# keep the GitHub base they were published with.
TERM_BASE = "https://6529.io/provenance/terms/"
TERM_PAGE = ROOT / "docs/json-ld.md"


def term_base_contexts() -> list[str]:
    return [n for n, (version, _, _) in CONTEXTS.items() if version == "1.3" or "-r3." in n]


def prv_terms(doc) -> set:
    """The local names of the prv: IRIs a context's terms map to: each term's own name under
    @vocab, or the name after prv: in its @id."""
    out = set()
    for term, v in doc.get("@context", {}).items():
        if term.startswith("@") or term == "prv":
            continue
        iri = v if isinstance(v, str) else v.get("@id") if isinstance(v, dict) else None
        if isinstance(iri, str) and iri.startswith("prv:"):
            out.add(iri[len("prv:"):])
    return out


def check_jsonld_context() -> list[str]:
    """The files in CONTEXTS are well-formed JSON-LD 1.1 contexts, each with a term for every
    field of its version's schemas. The first two and the r2 ones keep their bytes; the r2, r3 and V1.3 ones map
    a set's members one triple each, and the r3 and V1.3 ones put the profile's terms under
    TERM_BASE, where docs/json-ld.md has an anchor for each term and each record type."""
    out = []
    page = TERM_PAGE.read_text(encoding="utf-8")
    anchors = set(re.findall(r'<a id="([A-Za-z0-9_]+)"></a>', page))
    for name, (version, sha, containers) in CONTEXTS.items():
        f = ROOT / "context" / name
        doc = load(f)
        out += [f"JSON-LD context {name}: {m}" for m in jsonld.context_problems(doc, schema_fields(version))]
        if sha is not None and hex0x(sha256(f.read_bytes())) != sha:
            out.append(f"JSON-LD context {name}: its bytes changed; it is kept as published, so a new context gets a new file")
        if containers is not None:
            out += [f"JSON-LD context {name}: {m}" for m in jsonld.container_problems(doc, containers)]
        ctx = doc.get("@context", {})
        if name in term_base_contexts():
            if not (ctx.get("@vocab") == ctx.get("prv") == TERM_BASE + "json-ld.md#"):
                out.append(f"JSON-LD context {name}: prv and @vocab are not {TERM_BASE}json-ld.md#")
            missing = sorted((prv_terms(doc) | {t["literal"] for t in PROFILE["recordTypes"]}) - anchors)
            if missing:
                out.append(f"JSON-LD context {name}: docs/json-ld.md has no anchor for {missing}")
    return out


RECORD_VECTORS = ROOT / "vectors/records.json"


def record_vectors() -> dict:
    """What this checker concludes for every example, for a second implementation to compare
    with: each valid record's subject ID, digest, canonical bytes' SHA-256, length and CID, each
    invalid record's error codes, and for both the codes of the checks it reported as not checked.
    Content files are read from inside the profile directory, as the self-test reads them."""
    cases = []
    for f in sorted((ROOT / "examples/valid").glob("*.json")) + sorted((ROOT / "examples/invalid").glob("*.json")):
        ex = load(f)
        r = check_record(ex, f.parent, ROOT)
        env = ex.get("envelope") if isinstance(ex.get("envelope"), dict) else {}
        case = {"file": f.relative_to(ROOT).as_posix(), "schema": env.get("schema"), "expect": ex.get("expect", "valid")}
        if r.errors:
            case["errorCodes"] = sorted({c for c, _ in r.errors})
        else:
            case.update({k: r.info[k] for k in ("subjectId", "digest", "canonicalSha256", "bytes", "cid")})
        case["notChecked"] = sorted({c for c, _ in r.not_checked})
        cases.append(case)
    return {
        "description": ("The checker's conclusion for every example under examples/. A valid case gives the "
                        "subject ID, the Keccak-256 digest and SHA-256 of the payload's RFC 8785 bytes, their "
                        "length and raw CID. An invalid case gives the error codes. notChecked gives the codes "
                        "of the checks that could not run (docs/conformance.md). Content files are read from "
                        "inside profile/. Regenerate with python tools/check.py --write-vectors."),
        "cases": cases,
    }


def check_record_vectors() -> list[str]:
    if not RECORD_VECTORS.exists():
        return ["vectors/records.json is missing; run python tools/check.py --write-vectors"]
    if load(RECORD_VECTORS) != record_vectors():
        return ["vectors/records.json differs from what the checker concludes; run python tools/check.py --write-vectors"]
    return []


# The token map a release manifest may carry (docs/token-index.md). A token is a CAIP-19 asset ID,
# which names one token of a contract and so ends in a token ID, or the profile's reference to a
# Counterparty asset.
CAIP19_ASSET_ID = re.compile(r"[-a-z0-9]{3,8}:[-_a-zA-Z0-9]{1,32}/[-a-z0-9]{3,8}:[-.%a-zA-Z0-9]{1,128}/[-.%a-zA-Z0-9]{1,78}")
# The V1.3 schema's counterparty: form, with the asset name's 250 characters bounded by length, as
# the schema bounds them with maxLength rather than a lookahead.
COUNTERPARTY_REF = re.compile(r"counterparty:([B-Z][A-Z]{3,11}|A[1-9][0-9]{16,19})(\.[a-zA-Z0-9_@!-]+)*")
COUNTERPARTY_REF_MAX = len("counterparty:") + 250
TOKEN_VECTORS = ROOT / "vectors/tokens.json"


def is_counterparty_ref(v) -> bool:
    return isinstance(v, str) and len(v) <= COUNTERPARTY_REF_MAX and bool(COUNTERPARTY_REF.fullmatch(v))


def is_token_id(v) -> bool:
    return isinstance(v, str) and bool(CAIP19_ASSET_ID.fullmatch(v) or is_counterparty_ref(v))


# An eip155 ERC token as any profile version may write it: the address in either case, and a token
# ID in any form CAIP-19 allows. token_key reduces it to the one key the index uses.
ERC_ANY = re.compile(r"eip155:([^/]*)/(erc20|erc721|erc1155):([^/]*)/(.*)", re.ASCII)


def token_key(v) -> str | None:
    """The one key a token takes in the token index, or None when the value names no token. An
    eip155 ERC-721 or ERC-1155 token is keyed with its address in lower case, its chain ID and token
    ID in decimal without leading zeros, and the token ID at most 2^256 - 1; one written otherwise,
    and an ERC-20 with a token ID, names no token. A counterparty: reference and a token in another
    CAIP-19 namespace are keyed as written."""
    if is_counterparty_ref(v):
        return v
    if not isinstance(v, str) or not CAIP19_ASSET_ID.fullmatch(v):
        return None
    m = ERC_ANY.fullmatch(v)
    if m is None:
        return v
    chain, standard, address, token = m.groups()
    if (standard == "erc20" or not re.fullmatch(r"[1-9][0-9]{0,31}", chain)
            or not re.fullmatch(r"0x[0-9a-fA-F]{40}", address) or not re.fullmatch(r"0|[1-9][0-9]{0,77}", token)
            or int(token) > UINT256_MAX):
        return None
    return f"eip155:{chain}/{standard}:{address.lower()}/{token}"


def token_ids(p) -> list[str]:
    """The tokens a payload names, sorted, each by its key (token_key): each value its own schema
    types as a URI reference that is a token, and each value of an entity identifier of scheme
    caip19 or counterparty that is one, the second written as counterparty: and the asset name.
    Values under ext and in objects the schema leaves free are never read. A payload of no profile
    version names none."""
    if not isinstance(p, dict) or not isinstance(p.get("record_type"), str) or not isinstance(p.get("profile"), str):
        return []
    lit = f"{p['record_type']}_V{PROFILE_VERSIONS.get(p['profile'])}"
    if lit not in SCHEMAS:
        return []
    if lit not in _SCHEMA_DOCS:
        _SCHEMA_DOCS[lit] = load(ROOT / SCHEMAS[lit]["file"])
    found = {token_key(v) for _, _, v in semantic_nodes(_SCHEMA_DOCS[lit], p, {"uri_ref"})}
    body = p.get("body")
    if p["record_type"] == "PRV_ENTITY" and isinstance(body, dict) and isinstance(body.get("identifiers"), list):
        for item in body["identifiers"]:
            if (not isinstance(item, dict) or not isinstance(item.get("value"), str)
                    or not isinstance(item.get("scheme"), str)):
                continue
            value = {"caip19": item["value"], "counterparty": "counterparty:" + item["value"]}.get(item["scheme"])
            if value is not None and (item["scheme"] != "caip19" or CAIP19_ASSET_ID.fullmatch(value)):
                found.add(token_key(value))
    return sorted(found - {None})


def token_map(rows) -> dict:
    """The map from each token to the subjects whose payloads name it, from (subject ID, payload)
    pairs, one per version the release holds."""
    out: dict = {}
    for sid, p in rows:
        for t in token_ids(p):
            out.setdefault(t, set()).add(sid.lower())
    return {t: sorted(out[t]) for t in sorted(out)}


def token_map_errors(manifest, rows=None) -> list[str]:
    """What is wrong with a manifest's tokens member; empty when nothing is or when there is none.
    Without rows, the form, and that every subject ID is one of the manifest's rows. With the
    (subject ID, payload) of every version the release holds, also that the map is the one those
    payloads give, no token more and no subject less. A map value is lower case, and a manifest row
    may write its subject_id's hex in either case, so a value matches a row after the row's
    subject_id is lower-cased (docs/token-index.md)."""
    if not isinstance(manifest, dict):
        return ["manifest: not a JSON object"]
    if "tokens" not in manifest:
        return []
    tokens = manifest["tokens"]
    if not isinstance(tokens, dict):
        return ["tokens: not an object"]
    records = manifest.get("records")
    # Each row's subject_id, lower-cased: the form every map value takes.
    listed = {r["subject_id"].lower() for r in records if isinstance(r, dict) and isinstance(r.get("subject_id"), str)} \
        if isinstance(records, list) else set()
    out = []
    for t, subjects in tokens.items():
        erc = ERC_TOKEN.fullmatch(t)
        if not is_token_id(t):
            out.append(f"tokens: {show(t)} is not a CAIP-19 asset ID or a counterparty: reference")
        elif erc and int(erc.group(1)) > UINT256_MAX:
            out.append(f"tokens: {show(t)} has a token ID above 2^256 - 1, the largest uint256")
        elif token_key(t) != t:
            out.append(f"tokens: {show(t)} is not in the one form the index keys a token on: "
                       f"{token_key(t) or 'it names no token'}")
        if (not isinstance(subjects, list) or not subjects
                or not all(isinstance(s, str) and HEX32.fullmatch(s) for s in subjects)):
            out.append(f"tokens[{show(t)}]: not a non-empty array of lower-case subject IDs")
            continue
        if subjects != sorted(set(subjects)):
            out.append(f"tokens[{show(t)}]: the subject IDs are not in ascending order, or one repeats")
        stray = [s for s in subjects if s not in listed]
        if stray:
            out.append(f"tokens[{show(t)}]: {stray[0]} is the subject of no row of the manifest")
    if rows is not None:
        want = token_map(rows)
        for t in sorted(set(want) | set(tokens)):
            if want.get(t) != tokens.get(t):
                out.append(f"tokens[{show(t)}]: the release's records give {want.get(t, 'no entry')}")
    return out


# A V1.2 record may write an ERC token's address in EIP-55 mixed case; the index keys it in lower case.
LEGACY_TOKEN_SOURCE = "examples/valid/entity.century-31.v1-2.json"
CHECKSUM_ADDRESS = "0xa7d8d9ef8D8Ce8992Df33D8b8CF4Aebabd5bD270"


def legacy_token_record() -> dict:
    """A V1.2 entity whose references write its token's address in EIP-55 mixed case, which V1.2
    allows: CENTURY #31's V1.2 example under the subject EX-W-0007 of example.org."""
    ex = json.loads(json.dumps(load(ROOT / LEGACY_TOKEN_SOURCE)))
    p = ex["payload"]
    p["subject"] = {"ns": "example.org", "local_id": "EX-W-0007"}
    for item in p["about"] + p["evidence"]:
        if isinstance(item.get("ref"), str):
            item["ref"] = item["ref"].replace(CHECKSUM_ADDRESS.lower(), CHECKSUM_ADDRESS)
    env = {k: v for k, v in ex["envelope"].items() if k != "subjectId"}
    return {"envelope": env, "payload": p}


def token_vectors() -> dict:
    """The token IDs each valid example names, and manifests whose token maps are right or wrong,
    built from four of the examples and one V1.2 record that writes its token in mixed case
    (docs/token-index.md)."""
    records = []
    for f in sorted((ROOT / "examples/valid").glob("*.json")):
        records.append({"file": f.relative_to(ROOT).as_posix(), "tokens": token_ids(load(f)["payload"])})
    files = ["examples/valid/attestation.example-bip137.v1-3.json", "examples/valid/decision.example-accession-1938.v1-3.json",
             "examples/valid/entity.century-31.v1-3.json", "examples/valid/entity.example-counterparty.v1-3.json"]
    legacy = legacy_token_record()["payload"]
    rows, pairs = [], []
    for p in [load(ROOT / name)["payload"] for name in files] + [legacy]:
        sid = subject_id(p["subject"]["ns"], p["record_type"], p["subject"]["local_id"])
        rows.append({"subject_id": sid, "digest": hex0x(keccak256(rfc8785.dumps(p))), "version": 1})
        pairs.append((sid, p))
    right = token_map(pairs)
    cp, erc = "counterparty:RAREPEPE", next(t for t in right if t.startswith("eip155:"))

    def case(name, change=None, upper_rows=False):
        tokens = json.loads(json.dumps(right))
        records = [{**r, "subject_id": "0x" + r["subject_id"][2:].upper()} for r in rows] if upper_rows else rows
        manifest = {"kind": "6529-provenance release manifest v1", "records": records, "tokens": tokens}
        if change == "drop":
            del manifest["tokens"]
        elif change:
            change(tokens)
        return {"name": name, "manifest": manifest, "valid": not token_map_errors(manifest, pairs)}

    return {
        "description": ("The tokens each valid example names, and the tokens member of release manifests built "
                        "from four examples and one V1.2 payload that writes its token's address in mixed case, "
                        "with whether each map is right. A token is a CAIP-19 asset ID or a counterparty: "
                        "reference, keyed in one form (docs/token-index.md). Regenerate with python "
                        "tools/check.py --write-vectors."),
        "records": records,
        "manifests": {"files": files, "payloads": [legacy], "cases": [
            case("the map the records give"),
            case("rows in upper-case hex, the map in lower case", upper_rows=True),
            case("no tokens member", "drop"),
            case("a token no record names", lambda t: t.update({"eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/1": [rows[2]["subject_id"]]})),
            case("a subject left out", lambda t: t.update({cp: t[cp][1:]})),
            case("subject IDs out of order", lambda t: t.update({cp: t[cp][::-1]})),
            case("a subject that is no row's", lambda t: t.update({erc: sorted(t[erc] + ["0x" + "ab" * 32])})),
            case("an upper-case subject ID", lambda t: t.update({erc: [t[erc][0].upper().replace("0X", "0x")]})),
            case("a contract in place of a token", lambda t: t.update({erc.rsplit("/", 1)[0]: t.pop(erc)})),
            case("a token keyed as the V1.2 record writes it",
                 lambda t: t.update({erc.replace(CHECKSUM_ADDRESS.lower(), CHECKSUM_ADDRESS): t.pop(erc)})),
            case("a token ID above 2^256 - 1",
                 lambda t: t.update({erc.rsplit("/", 1)[0] + "/" + str(2**256): [rows[2]["subject_id"]]})),
        ]},
    }


def check_token_vectors() -> list[str]:
    if not TOKEN_VECTORS.exists():
        return ["vectors/tokens.json is missing; run python tools/check.py --write-vectors"]
    out = []
    # The V1.2 payload the manifests use is a valid V1.2 record, so its mixed-case address is a form
    # a registry can hold.
    legacy = check_record(legacy_token_record(), ROOT / "examples/valid", ROOT)
    if legacy.errors:
        out.append(f"the V1.2 token record of vectors/tokens.json is not valid: {legacy.errors[0]}")
    if load(TOKEN_VECTORS) != token_vectors():
        out.append("vectors/tokens.json differs from what the checker concludes; run python tools/check.py --write-vectors")
    return out


# Published vectors for the V1.3 signature code in tools/prv/sig.py: RFC 8032, section 7.1, tests 1
# to 3 (public key, message, signature); the RIPEMD-160 values of its authors' test strings; and a
# valid BIP 173 address with its witness program.
ED25519_VECTORS = (
    ("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "",
     "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
    ("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72",
     "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"),
    ("fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025", "af82",
     "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a"),
)
RIPEMD160_VECTORS = {
    b"": "9c1185a5c5e9fc54612808977ee8f548b2258d31",
    b"abc": "8eb208f7e05d987a9b044a8e98c6b087f15a0bfc",
    b"message digest": "5d0689ef49d2fae572b881b123a85ffa21595f36",
    b"abcdefghijklmnopqrstuvwxyz": "f71c27109c692c1b56bbdceb5b9d2865b3708dbc",
}
BECH32_VECTOR = ("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4", "751e76e8199196d454941c45d1b3a323f1433bd6")
# The twelve cases of ed25519-speccheck (cases.json of github.com/novifinancial/ed25519-speccheck, from
# "Taming the many EdDSAs"): message, public key, signature, and the verdict the profile's Ed25519
# rule gives (docs/signature-schemes.md, Ed25519). Cases 2 to 5 pass: R of small or mixed order, and
# a signature that only the cofactored equation accepts. Cases 0 and 1 fail on a key of small order,
# 6 and 7 on S of L or more, 8 to 11 on a non-canonical R or key.
ED25519_SPECCHECK = (
    ("8c93255d71dcab10e8f379c26200f3c7bd5f09d9bc3068d3ef4edeb4853022b6", "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa",
     "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a0000000000000000000000000000000000000000000000000000000000000000", False),
    ("9bd9f44f4dcc75bd531b56b2cd280b0bb38fc1cd6d1230e14861d861de092e79", "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa",
     "f7badec5b8abeaf699583992219b7b223f1df3fbbea919844e3f7c554a43dd43a5bb704786be79fc476f91d3f3f89b03984d8068dcf1bb7dfc6637b45450ac04", False),
    ("aebf3f2601a0c8c5d39cc7d8911642f740b78168218da8471772b35f9d35b9ab", "f7badec5b8abeaf699583992219b7b223f1df3fbbea919844e3f7c554a43dd43",
     "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa8c4bd45aecaca5b24fb97bc10ac27ac8751a7dfe1baff8b953ec9f5833ca260e", True),
    ("9bd9f44f4dcc75bd531b56b2cd280b0bb38fc1cd6d1230e14861d861de092e79", "cdb267ce40c5cd45306fa5d2f29731459387dbf9eb933b7bd5aed9a765b88d4d",
     "9046a64750444938de19f227bb80485e92b83fdb4b6506c160484c016cc1852f87909e14428a7a1d62e9f22f3d3ad7802db02eb2e688b6c52fcd6648a98bd009", True),
    ("e47d62c63f830dc7a6851a0b1f33ae4bb2f507fb6cffec4011eaccd55b53f56c", "cdb267ce40c5cd45306fa5d2f29731459387dbf9eb933b7bd5aed9a765b88d4d",
     "160a1cb0dc9c0258cd0a7d23e94d8fa878bcb1925f2c64246b2dee1796bed5125ec6bc982a269b723e0668e540911a9a6a58921d6925e434ab10aa7940551a09", True),
    ("e47d62c63f830dc7a6851a0b1f33ae4bb2f507fb6cffec4011eaccd55b53f56c", "cdb267ce40c5cd45306fa5d2f29731459387dbf9eb933b7bd5aed9a765b88d4d",
     "21122a84e0b5fca4052f5b1235c80a537878b38f3142356b2c2384ebad4668b7e40bc836dac0f71076f9abe3a53f9c03c1ceeeddb658d0030494ace586687405", True),
    ("85e241a07d148b41e47d62c63f830dc7a6851a0b1f33ae4bb2f507fb6cffec40", "442aad9f089ad9e14647b1ef9099a1ff4798d78589e66f28eca69c11f582a623",
     "e96f66be976d82e60150baecff9906684aebb1ef181f67a7189ac78ea23b6c0e547f7690a0e2ddcd04d87dbc3490dc19b3b3052f7ff0538cb68afb369ba3a514", False),
    ("85e241a07d148b41e47d62c63f830dc7a6851a0b1f33ae4bb2f507fb6cffec40", "442aad9f089ad9e14647b1ef9099a1ff4798d78589e66f28eca69c11f582a623",
     "8ce5b96c8f26d0ab6c47958c9e68b937104cd36e13c33566acd2fe8d38aa19427e71f98a473474f2f13f06f97c20d58cc3f54b8bd0d272f42b695dd7e89a8c22", False),
    ("9bedc267423725d473888631ebf45988bad3db83851ee85c85e241a07d148b41", "f7badec5b8abeaf699583992219b7b223f1df3fbbea919844e3f7c554a43dd43",
     "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff03be9678ac102edcd92b0210bb34d7428d12ffc5df5f37e359941266a4e35f0f", False),
    ("9bedc267423725d473888631ebf45988bad3db83851ee85c85e241a07d148b41", "f7badec5b8abeaf699583992219b7b223f1df3fbbea919844e3f7c554a43dd43",
     "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffca8c5b64cd208982aa38d4936621a4775aa233aa0505711d8fdcfdaa943d4908", False),
    ("e96b7021eb39c1a163b6da4e3093dcd3f21387da4cc4572be588fafae23c155b", "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
     "a9d55260f765261eb9b84e106f665e00b867287a761990d7135963ee0a7d59dca5bb704786be79fc476f91d3f3f89b03984d8068dcf1bb7dfc6637b45450ac04", False),
    ("39a591f5321bbe07fd5a23dc2f39d025d74526615746727ceefd6e82ae65c06f", "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
     "a9d55260f765261eb9b84e106f665e00b867287a761990d7135963ee0a7d59dca5bb704786be79fc476f91d3f3f89b03984d8068dcf1bb7dfc6637b45450ac04", False),
)


def check_match_notes() -> list[str]:
    """A valid V1.3 entity whose about names eip155:1/ERC721:..., and a valid V1.3 declaration with
    an upper-case Bech32 recognized signer, each pass and carry the note that says the value matches
    nothing. The examples they are made from carry no such note."""
    def run(name: str, change) -> list[str]:
        ex = load(ROOT / "examples/valid" / name)
        before = check_record(ex, ROOT / "examples/valid", None)
        env = {k: v for k, v in ex["envelope"].items() if k not in ("subjectId", "contentHash")}
        changed = {"envelope": env, "payload": json.loads(json.dumps(ex["payload"]))}
        change(changed["payload"])
        after = check_record(changed, ROOT / "examples/valid", None)
        return [n for n in before.notes if "matches no" in n or "names no token" in n], after.errors, after.notes

    out = []
    erc = "eip155:1/ERC721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/100000031"
    bech32 = "bip122:000000000019d6689c085ae165831e93:BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4"
    cases = (
        ("entity.century-31.v1-3.json", lambda p: p["about"][0].update(ref=erc), "$.about[0].ref", "names no token"),
        ("registry-declaration.example-signers.v1-3.json",
         lambda p: p["body"]["recognized_signers"][2].update(signer=bech32),
         "$.body.recognized_signers[2].signer", "matches no signature"))
    for name, change, path, words in cases:
        before, errors, notes = run(name, change)
        if before:
            out.append(f"{name}: the example itself carries {before}")
        if errors:
            out.append(f"{name} changed at {path}: refused with {errors}, not passed with a note")
        if not any(n.startswith(path + ":") and words in n for n in notes):
            out.append(f"{name} changed at {path}: no note says it {words}; notes {notes}")
    # Content over 1 MiB whose cid, 200 base32 characters, passes the schema's pattern but is no CID.
    ex = load(ROOT / "examples/valid/document.policies-readme.v1-3.json")
    env = {k: v for k, v in ex["envelope"].items() if k not in ("subjectId", "contentHash")}
    payload = json.loads(json.dumps(ex["payload"]))
    content = payload["body"]["content"]
    content.update(cid="b" + "a" * 200, bytes=ONE_MIB + 1)
    long_cid = check_record({"envelope": env, "payload": payload}, ROOT / "examples/valid", None)
    if long_cid.errors or not any(".content.cid:" in n and "is not a CID the registry could hold" in n
                                  for n in long_cid.notes):
        out.append(f"a chunked content cid of 201 characters: errors {long_cid.errors}, notes {long_cid.notes}")
    return out


def check_signature_primitives() -> list[str]:
    """The V1.3 signature code against published vectors, and the forms it must refuse: each RFC
    8032 signature verifies, and fails with one bit of the message, the key or R flipped, or with S
    raised by the group order L; the twelve ed25519-speccheck cases get the verdicts the profile's
    Ed25519 rule gives; JWS and COSE signatures under RFC 9864's Ed25519 verify;
    RIPEMD-160 gives its published values; a BIP 173 address decodes
    to its program, and fails with one character of its checksum changed; a Base58Check string
    fails with one character changed; the did:key of RFC 8032's third key decodes to that key. The
    V1.3 schema's counterparty: form, bounded by maxLength, and the checker's take a 250-character
    asset name and refuse 251; an ERC-20 takes no token ID; a did:web port is written %3A only; the
    longest did:key has a key_id; a price's currency is three capitals, a CAIP-19 ID or a
    counterparty: reference."""
    out = []
    for pk_hex, msg_hex, sig_hex in ED25519_VECTORS:
        pk, msg, sig = bytes.fromhex(pk_hex), bytes.fromhex(msg_hex), bytes.fromhex(sig_hex)
        if not sigs.ed25519_verify(pk, msg, sig):
            out.append(f"Ed25519: RFC 8032 signature by {pk_hex[:16]}… does not verify")
        s_plus_l = (int.from_bytes(sig[32:], "little") + sigs._EL).to_bytes(32, "little")
        forged = {
            "another message": (pk, msg + b"\x00", sig),
            "another key": (bytes([pk[0] ^ 1]) + pk[1:], msg, sig),
            "another R": (pk, msg, bytes([sig[0] ^ 1]) + sig[1:]),
            "S + L": (pk, msg, sig[:32] + s_plus_l),
        }
        for what, args in forged.items():
            if sigs.ed25519_verify(*args):
                out.append(f"Ed25519: the signature by {pk_hex[:16]}… verifies with {what}")
    for data, want in RIPEMD160_VECTORS.items():
        if sigs.ripemd160(data).hex() != want:
            out.append(f"RIPEMD-160 of {data!r} is not {want}")
    address, program = BECH32_VECTOR
    if (sigs.segwit_v0_program(address, "bc") or b"").hex() != program:
        out.append(f"Bech32: {address} does not decode to {program}")
    if sigs.segwit_v0_program(address[:-1] + "5", "bc") is not None:
        out.append("Bech32: an address with a changed checksum decodes")
    tz1 = "tz1MJx9vhaNRSimcuXPK2rW4fLccQnDAnVKJ"
    if sigs.b58check_decode(tz1, sigs.TEZOS["tz1"]["address"]) is None:
        out.append(f"Base58Check: {tz1} does not decode")
    if sigs.b58check_decode(tz1[:-1] + "K", sigs.TEZOS["tz1"]["address"]) is not None:
        out.append("Base58Check: a string with one character changed decodes")
    did = "did:key:z6MkwSD8dBdqcXQzKJZQFPy2hh2izzxskndKCjdmC2dBpfME"
    if sigs.did_key_ed25519(did) != bytes.fromhex(ED25519_VECTORS[2][0]):
        out.append(f"did:key: {did} does not decode to RFC 8032's third key")
    # A key of small order: the identity point, with R the identity and S = 0, satisfies the
    # cofactored equation for any message.
    identity = b"\x01" + b"\x00" * 31
    if sigs.ed25519_verify(identity, b"any statement", identity + b"\x00" * 32):
        out.append("Ed25519: a key of small order verifies")
    for i, (msg_hex, pk_hex, sig_hex, ok) in enumerate(ED25519_SPECCHECK):
        if sigs.ed25519_verify(bytes.fromhex(pk_hex), bytes.fromhex(msg_hex), bytes.fromhex(sig_hex)) != ok:
            out.append(f"Ed25519: ed25519-speccheck case {i} is {'refused' if ok else 'accepted'}")
    out += malformed_signature_problems() + rfc9864_problems()
    schema = load(ROOT / SCHEMAS["PRV_ENTITY_V1.3"]["file"])
    v, defs = Validator(schema), schema["$defs"]
    for name, ok in (("RAREPEPE." + "a" * 241, True), ("RAREPEPE." + "a" * 242, False)):
        if v.valid("counterparty:" + name, defs["uri_ref"]) != ok:
            out.append(f"counterparty: a {len(name)}-character asset name is {'refused' if ok else 'accepted'}")
        if is_counterparty_ref("counterparty:" + name) != ok:
            out.append(f"is_counterparty_ref: a {len(name)}-character asset name is {'refused' if ok else 'accepted'}")
    erc20 = "eip155:1/erc20:0x" + "ab" * 20
    for value, ok in ((erc20, True), (erc20 + "/5", False), ("eip155:1/erc1155:0x" + "ab" * 20 + "/5", True)):
        for where in ("uri_ref", "caip19"):
            if v.valid(value, defs[where]) != ok:
                out.append(f"{where}: {value} is {'refused' if ok else 'accepted'}")
    for value, ok in (("did:web:example.com%3A8443", True), ("did:web:example.com%3a8443", False)):
        if v.valid(value, defs["did"]) != ok or v.valid(value + "#key-1", defs["did_url"]) != ok:
            out.append(f"did: {value} is {'refused' if ok else 'accepted'}")
    # A did:key's fragment is its own identifier, so the longest did:key has a key_id.
    long_key = "did:key:z" + "1" * 128
    if not v.valid(long_key, defs["did"]) or not v.valid(long_key + "#z" + "1" * 128, defs["did_url"]):
        out.append("did_url: a did:key with a 128-character key and its own identifier as fragment is refused")
    event = load(ROOT / SCHEMAS["PRV_EVENT_V1.3"]["file"])
    currency = event["$defs"]["body"]["properties"]["price"]["properties"]["currency"]
    for value, ok in (("GBP", True), ("eip155:1/slip44:60", True), ("counterparty:PEPECASH", True),
                      ("counterparty:pepecash", False), ("eth", False)):
        if Validator(event).valid(value, currency) != ok:
            out.append(f"price currency: {value} is {'refused' if ok else 'accepted'}")
    chain33 = "1" * 33
    for value, where in ((f"eip155:{chain33}:0x" + "ab" * 20, "evm_account"),
                         (f"eip155:{chain33}/erc721:0x" + "ab" * 20 + "/1", "uri_ref")):
        if v.valid(value, defs[where]):
            out.append(f"{where}: an eip155 chain ID of 33 digits is accepted")
    if token_ids({"profile": "PRV_PROFILE_V1.3", "record_type": "PRV_ENTITY",
                  "body": {"identifiers": [{"scheme": [], "value": "RAREPEPE"}]}}) != []:
        out.append("token_ids: an identifier whose scheme is not a string names a token")
    return out


# Signatures by RFC 8032's third key over the statement bytes {}, made with @noble/curves 1.9.1, of
# inputs the V1.3 rules refuse: a JWS whose header is UTF-16, a JWS header with b64, a COSE_Sign1
# with crit, one with kid in both headers, and WebAuthn assertions with the attested-credential
# flag, with extension data but no extension flag, from a cross-origin frame, and without the
# user-verified flag. Then a JWS header that repeats alg, a COSE protected header that keys alg
# under the CBOR value true, which is not label 1, and WebAuthn client data that repeats origin.
# Each signature is valid, so only the rule refuses it.
MALFORMED_SIGNED = {
    "jws_utf16": "edf536c9e89ba65bcf516421ea0fdf2f11d76aa3ddc6b5e186437c282d8e393442de59b4d0100c077940c663f7ae0dc582d52b0ed092602cee76615cbdb7cb0b",
    "jws_b64": "c84f522a0b24d443f8b37ab2457e592bbca75d99f1475bf50b9ae3fc730b5f6e666d8a9baae062cb2700173d0cb78f67b772f68c5a8cb6deeabdc2c70532de05",
    "cose_crit": "3fb7afad9576aaa3e3cb39729b879d7f611d38873f6e3832eb9392d3068da8db8c9fca905b32382e9119c1463cff10e798061162fa4a6e4768b28af473897e06",
    "cose_both_kid": "4b1faa46ff4a4a518355df965bde906016acece4ee7427348843c591d9f124e91a0fc2f27e13d62b2629489d0703b283a676fa508a9b829bfe261f5fabd8e30c",
    "webauthn_at": "0c7b4288a669e778cdc00830c9a54bc9abae3dd4a725b1ca0cab84c41461120ff3b62b262b52227818f226f44f26165cc71c13f5f84e92f3104b00644303240c",
    "webauthn_ed": "a7ebee03e8baafb5fc17024b529ff87879d299594f6c25ffad4c8b14c0ffde89bbe8f160c17f0360a94b06a43dab6c113a6f737d26c8149eeaa162a3564a6b05",
    "webauthn_cross_origin": "4cfe3f6832d0827446c3bddb4d92fd30ab1f5cf82f120f910b9a0996e5a2afb3ba376fc8363e36560cfcaf28017d98dcc7e0c7afd795ffdb6c688ecf25773e0c",
    "webauthn_top_origin": "af6d2ae74f9101c95405271ad2109e10469caae57e406e80e2bc35534f45fce273064186a384ed1c203a36833fcb3f3935876f3007e830a48cb706a0896a9f03",
    "webauthn_no_uv": "2f7c1a0b26820eda4ad7cbaf48c05b6f8d45498bf782492fbc90e471748d13f304cf8400ec8b03177f58b6c6a72c32b1976e977ade04fd17c4cde6b08216e30a",
    "jws_duplicate": "1a76a3c7f77daaa6e8d8a8b8abf332f765d4a631cfb85a3e9636f1d413fa7769e27c97d421afb65085e70c6b6c0f2a067cf63e7949ec73a4afb400deb326e406",
    "cose_bool_label": "5972fd9d23a562731ce9ed3793469d7b31268d95618ce4f0a3bf77bf03bd23d6f99b4bb8b8b0391dbd7ec33561fd57143e0a2598c89b79f2533a9fac3e47670d",
    "webauthn_duplicate": "7b10d39c51fa35f750f87dfdc334516aa1dd3e131c6970b9178d6bf50637e65b337a7919ff99f65e55513127d2e3efea3038ee7edaa63c8ff8cbc3e5a037c108",
}
# Signatures by the same key, made the same way, under RFC 9864's fully specified Ed25519: a JWS
# with alg Ed25519 and a COSE_Sign1 with alg -19. Each verifies.
RFC9864_SIGNED = {
    "jws_ed25519": "a83065bfcea2b318d3f27ce20303afa4603ee840e5fe1831054fe510e26b27223ac9406f2f8b57f2e8f71689a02a0278208345b740715612e31cbd45cce88008",
    "cose_ed25519": "9f35493b1bca0d371363899b157a9fbee8c976870d8889f53a53670c50d791df1ade974944f403f59e3484d95f64785c4ebc05a241673abc909ba4eb23046c06",
}
SELF_TEST_DID = "did:key:z6MkwSD8dBdqcXQzKJZQFPy2hh2izzxskndKCjdmC2dBpfME"
SELF_TEST_KID = SELF_TEST_DID + "#" + SELF_TEST_DID[len("did:key:"):]
SELF_TEST_KID_CBOR = b"\x04\x58" + bytes([len(SELF_TEST_KID)]) + SELF_TEST_KID.encode()


def self_test_jws(header, sig: bytes = b"\x00" * 64) -> str:
    raw = header if isinstance(header, bytes) else json.dumps(header).encode()
    return sigs.b64url_encode(raw) + ".." + sigs.b64url_encode(sig)


def self_test_cose(protected: bytes, unprotected: bytes = b"\xa0", sig: bytes = b"\x00" * 64) -> str:
    head = bytes([0x40 + len(protected)]) if len(protected) < 24 else bytes([0x58, len(protected)])
    return sigs.b64url_encode(b"\x84" + head + protected + unprotected + b"\xf6\x58\x40" + sig)


def rfc9864_problems() -> list[str]:
    """A JWS with alg Ed25519 and a COSE_Sign1 with alg -19, signed by the did:key of RFC 8032's
    third key over the statement bytes {}, each verify."""
    signed = {k: bytes.fromhex(v) for k, v in RFC9864_SIGNED.items()}
    did, kid = SELF_TEST_DID, SELF_TEST_KID
    out = []
    for what, verdict in (
            ("a JWS with alg Ed25519", sigs.verify_jws(b"{}", did, kid, self_test_jws(
                {"alg": "Ed25519", "kid": kid}, signed["jws_ed25519"]))),
            ("a COSE_Sign1 with alg -19", sigs.verify_cose(b"{}", did, kid, self_test_cose(
                b"\xa2\x01\x32" + SELF_TEST_KID_CBOR, sig=signed["cose_ed25519"])))):
        if verdict[0] is not True:
            out.append(f"{what}: the verifier returned {verdict}, not True")
    return out


def malformed_signature_problems() -> list[str]:
    """JWS, COSE and WebAuthn signatures of the did:key of RFC 8032's third key, over the statement
    bytes {}, that the V1.3 rules refuse: each verifier returns False, and none raises."""
    did, kid = SELF_TEST_DID, SELF_TEST_KID
    signed = {k: bytes.fromhex(v) for k, v in MALFORMED_SIGNED.items()}
    valid = {k: bytes.fromhex(v) for k, v in RFC9864_SIGNED.items()}
    jws, cose, kid_cbor = self_test_jws, self_test_cose, SELF_TEST_KID_CBOR
    digest = b"\x11" * 32
    b64url = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

    def off_bits(text: str) -> str:
        # A 64-byte signature leaves four bits of its last Base64url character unused.
        return text[:-1] + b64url[b64url.index(text[-1]) ^ 1]

    def client_data(**extra) -> str:
        return sigs.b64url_encode(json.dumps({"type": "webauthn.get", "challenge": sigs.b64url_encode(digest),
                                              "origin": "https://example.org", **extra}).encode())

    client = sigs.b64url_decode(client_data())

    def auth(flags: int, extra: bytes = b"") -> str:
        return sigs.b64url_encode(sha256(b"example.org") + bytes([flags]) + b"\x00\x00\x00\x01" + extra)

    cases = {
        "a JWS header with b64": lambda: sigs.verify_jws(
            b"{}", did, kid, jws({"alg": "EdDSA", "kid": kid, "b64": True}, signed["jws_b64"])),
        "a JWS with alg ES256 and an Ed25519 did:key": lambda: sigs.verify_jws(
            b"{}", did, kid, jws({"alg": "ES256", "kid": kid})),
        "a COSE kid in both the protected and the unprotected header": lambda: sigs.verify_cose(
            b"{}", did, kid, cose(b"\xa2\x01\x27" + kid_cbor, b"\xa1" + kid_cbor, signed["cose_both_kid"])),
        "a COSE_Sign1 with alg -7 and an Ed25519 did:key": lambda: sigs.verify_cose(
            b"{}", did, kid, cose(b"\xa2\x01\x26" + kid_cbor)),
        "a WebAuthn assertion from a cross-origin frame": lambda: sigs.verify_webauthn(
            digest, did, kid, sigs.b64url_encode(signed["webauthn_cross_origin"]), auth(0x05),
            client_data(crossOrigin=True)),
        "a WebAuthn assertion with a topOrigin": lambda: sigs.verify_webauthn(
            digest, did, kid, sigs.b64url_encode(signed["webauthn_top_origin"]), auth(0x05),
            client_data(topOrigin="https://other.example")),
        "a WebAuthn assertion without the user-verified flag": lambda: sigs.verify_webauthn(
            digest, did, kid, sigs.b64url_encode(signed["webauthn_no_uv"]), auth(0x01), client_data()),
        "a JWS with no alg": lambda: sigs.verify_jws(b"{}", did, kid, jws({"kid": kid})),
        "a JWS with alg none": lambda: sigs.verify_jws(b"{}", did, kid, jws({"alg": "none", "kid": kid})),
        "a JWS header in UTF-16": lambda: sigs.verify_jws(
            b"{}", did, kid, jws(json.dumps({"alg": "EdDSA", "kid": kid}).encode("utf-16"), signed["jws_utf16"])),
        "a JWS header nested 100,000 deep": lambda: sigs.verify_jws(b"{}", did, kid, jws(b"[" * 100_000 + b"]" * 100_000)),
        "a COSE header with crit": lambda: sigs.verify_cose(
            b"{}", did, kid, cose(b"\xa3\x01\x27\x02\x81\x01" + kid_cbor, sig=signed["cose_crit"])),
        "a COSE header with no alg": lambda: sigs.verify_cose(b"{}", did, kid, cose(b"\xa1" + kid_cbor)),
        "a COSE header with a text string that is not UTF-8": lambda: sigs.verify_cose(
            b"{}", did, kid, cose(b"\xa2\x01\x27\x03\x62\xff\xfe", b"\xa1" + kid_cbor)),
        "a WebAuthn assertion with the attested-credential flag": lambda: sigs.verify_webauthn(
            digest, did, kid, sigs.b64url_encode(signed["webauthn_at"]), auth(0x45), sigs.b64url_encode(client)),
        "a WebAuthn assertion with extension data and no extension flag": lambda: sigs.verify_webauthn(
            digest, did, kid, sigs.b64url_encode(signed["webauthn_ed"]), auth(0x05, b"\xa0"),
            sigs.b64url_encode(client)),
        "a JWS header that repeats alg": lambda: sigs.verify_jws(
            b"{}", did, kid, jws(f'{{"alg": "EdDSA", "kid": "{kid}", "alg": "EdDSA"}}'.encode(),
                                 signed["jws_duplicate"])),
        "a COSE protected header with alg under the key true": lambda: sigs.verify_cose(
            b"{}", did, kid, cose(b"\xa2\xf5\x27" + kid_cbor, sig=signed["cose_bool_label"])),
        "a WebAuthn assertion whose client data repeats origin": lambda: sigs.verify_webauthn(
            digest, did, kid, sigs.b64url_encode(signed["webauthn_duplicate"]), auth(0x05),
            sigs.b64url_encode(client[:-1] + b', "origin": "https://example.org"}')),
        # RFC 9864's valid signatures, spelled another way that decodes to the same bytes.
        "a valid JWS whose signature's Base64url has its unused bits set": lambda: sigs.verify_jws(
            b"{}", did, kid, off_bits(jws({"alg": "Ed25519", "kid": kid}, valid["jws_ed25519"]))),
        "a valid COSE_Sign1 whose array head takes two bytes": lambda: sigs.verify_cose(
            b"{}", did, kid, sigs.b64url_encode(b"\x98\x04" + sigs.b64url_decode(
                cose(b"\xa2\x01\x32" + kid_cbor, sig=valid["cose_ed25519"]))[1:])),
    }
    out = []
    for what, run in cases.items():
        try:
            verdict = run()[0]
        except Exception as e:  # noqa: BLE001 - the failure this test looks for
            out.append(f"{what}: the verifier raised {type(e).__name__}")
            continue
        if verdict is not False:
            out.append(f"{what}: the verifier returned {verdict}, not False")
    return out


def check_bootstrap() -> list[str]:
    """bootstrap.py recomputes every hash and CID it prints from the files: each schema version's
    calls build from the repository, and a profile.json whose hash for one schema differs from the
    file stops it before it prints a call. A HashRef with an algorithm past uint16 or a short digest
    is refused, also under python -O."""
    import shutil
    import tempfile

    import bootstrap

    out = []
    for version in ("1.0", "1.1", "1.2", "1.3"):
        try:
            bootstrap.calls(True, set(), version)
        except SystemExit as e:
            out.append(f"bootstrap --schema-version {version}: {e}")
    with tempfile.TemporaryDirectory() as tmp:
        d = pathlib.Path(tmp)
        shutil.copytree(ROOT / "schemas", d / "schemas")
        shutil.copytree(ROOT / "docs", d / "docs")
        changed = json.loads((ROOT / "profile.json").read_text(encoding="utf-8"))
        next(s for s in changed["schemas"] if s["literal"] == "PRV_ENTITY_V1.3")["documentHash"]["digest"] = "0x" + "00" * 32
        (d / "profile.json").write_text(json.dumps(changed), encoding="utf-8")
        root, bootstrap.ROOT = bootstrap.ROOT, d
        try:
            bootstrap.calls(False, set(), "1.3")
            out.append("bootstrap: a profile.json whose PRV_ENTITY_V1.3 hash is not the file's printed calls")
        except SystemExit as e:
            if "PRV_ENTITY_V1.3" not in str(e):
                out.append(f"bootstrap: stopped on a changed PRV_ENTITY_V1.3 hash without naming it: {e}")
        finally:
            bootstrap.ROOT = root
    for alg, digest in ((1 << 16, b"\x00" * 32), (1, b"\x00" * 31)):
        try:
            encode_call(bootstrap.SIG_SCHEMA, ["X", (alg, digest, b"\x00" * 32), b"", b""])
            out.append(f"encode_call: a HashRef with algorithm {alg} and a {len(digest)}-byte digest was encoded")
        except ValueError:
            pass
    return out


def check_hostile_files() -> list[str]:
    """Validating untrusted files: a file nested 100,000 deep, a payload nested past the limit,
    text that is not JSON and a check that raises each fail with their code, and the valid record
    named after them still passes."""
    import contextlib
    import io
    import tempfile

    out = []
    good = ROOT / "examples/valid/entity.century-31.json"
    with tempfile.TemporaryDirectory() as tmp:
        d = pathlib.Path(tmp)
        files = {
            "deep.json": "[" * 100_000 + "]" * 100_000,
            "payload-65.json": json.dumps({"envelope": {}, "payload": {"a": json.loads("[" * 64 + "]" * 64)}}),
            "not-json.json": "{",
            "too-big.json": " " * (MAX_RECORD_BYTES + 1),
            "huge-number.json": '{"envelope": {}, "payload": {"a": 1e400}}',
            "surrogate.json": '{"envelope": {}, "payload": {"a": "\\ud800"}}',
        }
        for name, text in files.items():
            (d / name).write_text(text, encoding="utf-8")
        paths = [d / n for n in files] + [good]
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = validate(paths, None)
        text = buf.getvalue()
        for name, want in (("deep.json", "PARSE"), ("payload-65.json", "DEPTH"), ("not-json.json", "PARSE"),
                           ("too-big.json", "INPUT_SIZE"), ("huge-number.json", "PARSE"), ("surrogate.json", "PARSE")):
            if f"FAIL {display(d / name)}\n     error {want}:" not in text:
                out.append(f"untrusted input: {name} did not fail with {want}")
        if f"PASS {display(good)}" not in text or code != 1:
            out.append("untrusted input: the valid record after the hostile files was not checked, or the exit code is not 1")
        declared = ROOT / "examples/valid/registry-declaration.sepolia-museum.json"
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            validate([declared], None)
        shown = buf.getvalue()
        if ("not established offline: the version's publisher (the envelope says" not in shown
                or "not established offline: the owner in effect at the declaration's RecordPublished event" not in shown):
            out.append("untrusted input: a record whose envelope supplies publisher and owner did not list the chain "
                       "facts it cannot establish")

        def raises(*_args):
            raise RuntimeError("planted fault")

        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = validate([good, good], None, check=raises)
        if buf.getvalue().count("error CHECKER:") != 2 or code != 1:
            out.append("untrusted input: a check that raises did not fail each file with CHECKER")
        # A policy file that names a key twice is refused, as a record file is.
        dup = d / "duplicate-policy.json"
        dup.write_text(f'{{"policy": "{vocab.POLICY_LITERAL}", "licence": [], "licence": ["https://x.org/"]}}',
                       encoding="utf-8")
        try:
            vocab.load_policy_file(dup)
            out.append("untrusted input: a policy file that names licence twice was read")
        except ValueError:
            pass
        # A 33-digit chain ID is past CAIP-2's 32 characters.
        long_chain = {"registry": "eip155:1" + "0" * 32 + ":0x" + "00" * 20, "recordType": "PRV_ENTITY",
                      "schema": "PRV_ENTITY_V1.3", "version": 1, "effectiveAt": 1}
        if not any(code == "ENVELOPE" and "registry" in msg for code, msg in envelope_errors(long_chain)):
            out.append("untrusted input: an envelope registry with a 33-digit chain ID was accepted")
        if envelope_errors({**long_chain, "registry": "eip155:1" + "0" * 31 + ":0x" + "00" * 20}):
            out.append("untrusted input: an envelope registry with a 32-digit chain ID was refused")
        # A label takes 256 bytes of UTF-8, the limit from v1.0.0-beta.2.
        label_256 = {**long_chain, "registry": "eip155:1:0x" + "00" * 20, "label": "é" * 128}
        if envelope_errors(label_256):
            out.append("untrusted input: an envelope label of 256 bytes was refused")
        if not any(code == "ENVELOPE" and "label" in msg
                   for code, msg in envelope_errors({**label_256, "label": "x" * 257})):
            out.append("untrusted input: an envelope label of 257 bytes was accepted")
        # CID text in upper case, or with bits left over after its last byte, names no CID.
        good_cid = raw_cid_string(b"")
        alphabet = "abcdefghijklmnopqrstuvwxyz234567"
        off_bits = good_cid[:-1] + alphabet[alphabet.index(good_cid[-1]) ^ 1]
        for text in (good_cid.upper().replace("B", "b", 1), off_bits):
            try:
                cid_string_to_bytes(text)
                out.append(f"untrusted input: CID text {text} was decoded")
            except ValueError:
                pass
        out += check_evidence_budget(d)
        out += check_bounded_report(d)
        out += check_bounded_vocabulary(d)
        out += check_lone_surrogates(d)
        out += check_unsafe_paths(d)
    return out


def check_lone_surrogates(d: pathlib.Path) -> list[str]:
    """A language map whose first key is a lone surrogate, written in JSON as \\ud800, and a label
    whose text is one. I-JSON forbids both, and UTF-8 cannot encode them, so the parser refuses the
    file: --vocabulary-only skips it, validation fails it with PARSE, and no raw surrogate reaches
    the report."""
    import contextlib
    import io

    def payload(label: dict) -> dict:
        return {"profile": "PRV_PROFILE_V1.2", "record_type": "PRV_ENTITY", "kind": "agent",
                "subject": {"ns": "example", "local_id": "A1"}, "body": {"label": label}}

    policy = vocab.load_policy({"policy": vocab.POLICY_LITERAL})
    out = []
    for where, label in (("member name", {"\ud800": "x", "en-a": "y"}), ("string", {"en": "x\udc00"})):
        bare = d / "surrogate.json"
        bare.write_text(json.dumps(payload(label)), encoding="utf-8")
        record = d / "surrogate-record.json"
        record.write_text(json.dumps({"envelope": {"registry": "eip155:1:0x" + "00" * 20, "recordType": "PRV_ENTITY",
                                                   "schema": "PRV_ENTITY_V1.2", "version": 1, "effectiveAt": 1},
                                      "payload": payload(label)}), encoding="utf-8")
        for mode, run, want in (("--vocabulary-only", lambda: vocabulary_only([bare], policy), "SKIP "),
                                ("--vocabulary", lambda: validate([record], None, policy=policy), "error PARSE:")):
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                run()
            text = buf.getvalue()
            if (want not in text or "lone surrogate" not in text or "\ud800" in text or "\udc00" in text
                    or "error CHECKER" in text):
                out.append(f"lone surrogate in a {where} ({mode}): not refused when parsed: {text.strip()[:200]!a}")
    return out


def check_bounded_vocabulary(d: pathlib.Path) -> list[str]:
    """A payload with 20,000 malformed language tags, each three bytes a character, gives 20,000
    vocabulary findings. Both vocabulary modes count all of them in the summary, list only what the
    per-record limits allow, measured in UTF-8 bytes, and say how many they left out. An accession
    decision in one file still finds the entity it names in another."""
    import contextlib
    import io

    out = []
    n = 20_000
    payload = {"profile": "PRV_PROFILE_V1.2", "record_type": "PRV_ENTITY", "kind": "agent",
               "subject": {"ns": "example", "local_id": "A1"},
               "body": {"label": {"€" * 70 + f"{i:05d}": "x" for i in range(n)}}}
    bare = d / "many-tags.json"
    bare.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    record = d / "many-tags-record.json"
    record.write_text(json.dumps({"envelope": {"registry": "eip155:1:0x" + "00" * 20, "recordType": "PRV_ENTITY",
                                               "schema": "PRV_ENTITY_V1.2", "version": 1, "effectiveAt": 1},
                                  "payload": payload}, ensure_ascii=False), encoding="utf-8")
    decision = {"record_type": "PRV_DECISION", "kind": "accession", "subject": {"ns": "example", "local_id": "ACC-1"},
                "about": [{"role": "primary", "ref": {"record_type": "PRV_ENTITY", "local_id": "A1"}}],
                "body": {"outcome": "accessioned"}}
    (d / "zz-decision.json").write_text(json.dumps(decision), encoding="utf-8")
    policy = vocab.load_policy({"policy": vocab.POLICY_LITERAL, "accession_number": {}})
    for mode, run in (("--vocabulary-only", lambda: vocabulary_only([bare, d / "zz-decision.json"], policy)),
                      ("--vocabulary", lambda: validate([record, d / "zz-decision.json"], None, policy=policy))):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            run()
        text = buf.getvalue()
        listed = [line for line in text.splitlines() if line.startswith("     vocabulary VOCAB_LANG: ")]
        size = sum(len(line.split(": ", 1)[1].encode("utf-8")) for line in listed)
        if not listed or size > MAX_DIAGNOSTIC_BYTES or len(listed) >= MAX_DIAGNOSTICS:
            out.append(f"bounded vocabulary report ({mode}): {len(listed)} findings listed in {size} bytes; "
                       f"the byte limit is {MAX_DIAGNOSTIC_BYTES}")
        if "more findings not shown" not in text and "more entries not shown" not in text:
            out.append(f"bounded vocabulary report ({mode}): no count of the findings left out")
        if f"VOCAB_LANG {n} in 1 files" not in text or "VOCAB_ACCESSION 1 in 1 files" not in text:
            out.append(f"bounded vocabulary report ({mode}): the summary does not count every finding: "
                       f"{text.splitlines()[-1][:200]}")
    return out


def check_fetch_release() -> list[str]:
    """tools/fetch_release.py against two gateways on this machine. It follows a redirect only to an
    approved origin, at most five in a request, and reads no redirect's body. It stops when its byte
    or time budget runs out, even while a gateway sends its headers a byte at a time, and reads no
    byte past the byte budget of a body whose length is stated. A second run resumes, checking the
    records already written again and fetching only the rest, and a run past its deadline is not
    recorded complete. A folder another run holds is refused."""
    import contextlib
    import http.server
    import io
    import tempfile
    import threading
    import time

    import fetch_release as fr

    records = [json.dumps({"record": i}).encode() for i in range(3)]
    rows = [{"cid": raw_cid_string(b), "digest": hex0x(keccak256(b)), "local_id": f"R{i}"} for i, b in enumerate(records)]
    manifest = json.dumps({"records": rows}).encode()
    # A manifest that hashes to its CID and nests 100,000 arrays deep, past Python's recursion limit.
    deep = b'{"records":' + b"[" * 100_000 + b"]" * 100_000 + b"}"
    blobs = {raw_cid_string(b): b for b in [*records, manifest, deep]}
    mcid = raw_cid_string(manifest)
    # Redirect targets urllib cannot request: a broken IPv6 host, a host and a path that are not
    # ASCII, and a control character. Each is refused, and the run goes on.
    bad_locations = {"v6": "http://[::1", "host": "http://ü.example/x", "path": "/ipfs/ü",
                     "ctrl": "/ipfs/a\x01b"}
    total = len(manifest) + sum(map(len, records))
    hits: dict = {}

    class Gateway(http.server.BaseHTTPRequestHandler):
        def drip(self, data: bytes) -> None:  # one byte every 0.2 seconds
            for i in range(len(data)):
                self.wfile.write(data[i:i + 1])
                self.wfile.flush()
                time.sleep(0.2)

        def do_GET(self):  # noqa: N802 - http.server's name
            parts = self.path.strip("/").split("/")
            route, cid = parts[0], parts[-1]
            hits[cid] = hits.get(cid, 0) + 1
            try:
                if route == "away":
                    self.redirect(f"{self.server.other}/ipfs/{cid}")
                elif route == "home":
                    self.redirect(f"/ipfs/{cid}")
                elif route == "slowredirect":  # a redirect whose 100-byte body would take 20 seconds
                    self.send_response(302)
                    self.send_header("Location", f"/ipfs/{cid}")
                    self.send_header("Content-Length", "100")
                    self.end_headers()
                    self.drip(b"x" * 100)
                elif route == "hops" and int(parts[1]):  # /hops/N/cid: N more redirects, between the gateways
                    self.redirect(f"{self.server.other}/hops/{int(parts[1]) - 1}/{cid}")
                elif route == "flip":  # back and forth between the gateways, without end
                    self.redirect(f"{self.server.other}/flip/{cid}")
                elif route == "badloc" and (cid != mcid or parts[1].endswith("-all")):
                    # /badloc/KIND/cid: records only, or /badloc/KIND-all/cid: the manifest too
                    self.redirect(bad_locations[parts[1].removesuffix("-all")])
                elif route == "stallhead":  # the status line and headers one byte at a time
                    self.drip(b"HTTP/1.0 200 OK\r\nContent-Length: 10\r\nX-Slow: " + b"y" * 40 + b"\r\n\r\n")
                elif cid in blobs:
                    body = blobs[cid]
                    self.send_response(200)
                    if route != "nolen":  # nolen: no Content-Length; the body ends when the connection does
                        self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    if route == "drip":
                        self.drip(body)
                    else:
                        self.wfile.write(body)
                else:
                    self.send_error(404)
            except OSError:
                pass

        def redirect(self, location: str) -> None:
            self.send_response(302)
            self.send_header("Location", location)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *_args):
            pass

    servers = [http.server.ThreadingHTTPServer(("127.0.0.1", 0), Gateway) for _ in range(2)]
    a_url, b_url = (f"http://127.0.0.1:{s.server_address[1]}" for s in servers)
    servers[0].other, servers[1].other = b_url, a_url
    for s in servers:
        threading.Thread(target=s.serve_forever, daemon=True).start()

    def run(*args, budget=None):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = fr.main([mcid, *map(str, args)], budget)
        return code, buf.getvalue()

    def short(text: str) -> str:
        return text.strip()[:200]

    out = []
    try:
        with tempfile.TemporaryDirectory() as tmp:
            t = pathlib.Path(tmp)
            code, text = run(t / "away", "--gateway", f"{a_url}/away/")
            if code != 1 or "not an approved origin" not in text or (t / "away").exists():
                out.append(f"fetch_release: a redirect to another origin was followed: {short(text)}")
            code, text = run(t / "allowed", "--gateway", f"{a_url}/away/", "--allow-origin", b_url)
            if code != 0 or len(list((t / "allowed").glob("*.json"))) != 3:
                out.append(f"fetch_release: a redirect to an allowed origin failed: {short(text)}")
            code, text = run(t / "home", "--gateway", f"{a_url}/home/")
            if code != 0:
                out.append(f"fetch_release: a redirect within the gateway's origin failed: {short(text)}")
            code, text = run(t / "slowredirect", "--gateway", f"{a_url}/slowredirect/", "--max-seconds", 5)
            if code != 0:
                out.append(f"fetch_release: a redirect's body was read: {short(text)}")
            code, text = run(t / "hops5", "--gateway", f"{a_url}/hops/5/", "--allow-origin", b_url)
            if code != 0:
                out.append(f"fetch_release: five redirects in a request were refused: {short(text)}")
            code, text = run(t / "hops6", "--gateway", f"{a_url}/hops/6/", "--allow-origin", b_url)
            if code != 1 or "more than 5" not in text:
                out.append(f"fetch_release: a sixth redirect was followed: {short(text)}")
            code, text = run(t / "flip", "--gateway", f"{a_url}/flip/", "--allow-origin", b_url)
            if code != 1 or "more than 5" not in text:
                out.append(f"fetch_release: redirects between two approved URLs did not stop: {short(text)}")

            # A redirect urllib cannot follow refuses that row, or the manifest, and the run ends
            # with its report, never a traceback.
            for kind in bad_locations:
                try:
                    code, text = run(t / f"badloc-{kind}", "--gateway", f"{a_url}/badloc/{kind}/")
                except Exception as e:  # noqa: BLE001 - the failure this test looks for
                    out.append(f"fetch_release: a redirect to {bad_locations[kind]!a} raised {type(e).__name__}: {e!a}")
                    continue
                if (code != 1 or text.count("; skipped") != 3 or "0 of 3 records written" not in text
                        or any((t / f"badloc-{kind}").glob("*.json"))):
                    out.append(f"fetch_release: a redirect to {bad_locations[kind]!a} did not skip the row: {short(text)!a}")
                try:
                    code, text = run(t / f"badloc-{kind}-all", "--gateway", f"{a_url}/badloc/{kind}-all/")
                except Exception as e:  # noqa: BLE001 - the failure this test looks for
                    out.append(f"fetch_release: a manifest redirect to {bad_locations[kind]!a} raised {type(e).__name__}")
                    continue
                if code != 1 or "the manifest:" not in text or "nothing written" not in text:
                    out.append(f"fetch_release: a manifest redirect to {bad_locations[kind]!a} was not refused: {short(text)!a}")

            # A manifest nested past the recursion limit is refused, not a traceback.
            buf = io.StringIO()
            try:
                with contextlib.redirect_stdout(buf):
                    code = fr.main([raw_cid_string(deep), str(t / "deep"), "--gateway", f"{a_url}/ipfs/"])
            except RecursionError:
                out.append("fetch_release: a manifest nested 100,000 deep raised RecursionError")
            else:
                if code != 1 or "nothing written" not in buf.getvalue() or (t / "deep").exists():
                    out.append(f"fetch_release: a manifest nested 100,000 deep was not refused: {short(buf.getvalue())}")

            # Byte budgets: an exact fit passes, with and without a stated length, and a budget that
            # runs out on the third record reads nothing of it.
            for route in ("ipfs", "nolen"):
                code, text = run(t / f"exact-{route}", "--gateway", f"{a_url}/{route}/", "--max-bytes", total)
                if code != 0:
                    out.append(f"fetch_release: a {route} run that fits its byte budget exactly failed: {short(text)}")
            part = t / "part"
            cap = len(manifest) + len(records[0]) + len(records[1])
            spent = fr.Budget(fr.DEFAULT_MAX_SECONDS, cap)
            code, text = run(part, "--gateway", f"{a_url}/ipfs/", budget=spent)
            names = sorted(p.name for p in part.glob("*.json"))
            if (code != 1 or "byte budget" not in text or "--max-bytes must cover" not in text
                    or names != ["0000-R0.json", "0001-R1.json"] or spent.used > cap):
                out.append(f"fetch_release: the byte budget did not stop the run after two records, or read past "
                           f"it ({spent.used} of {cap} bytes): {names}, {short(text)}")
            else:
                (part / "0001-R1.json").write_bytes(b"{}")  # a file changed since: fetched again
                (part / f"{fr.TEMP_PREFIX}left.tmp").write_bytes(b"partial")  # a stopped write: removed
                before = hits.get(rows[0]["cid"], 0)
                code, text = run(part, "--gateway", f"{a_url}/ipfs/")
                state = fr.read_state(part)
                if (code != 0 or "1 of them already there" not in text or hits.get(rows[0]["cid"], 0) != before
                        or (part / "0001-R1.json").read_bytes() != records[1] or any(part.glob("*.tmp"))
                        or not state or state.get("complete") is not True):
                    out.append(f"fetch_release: the second run did not resume: {short(text)}")

                # The deadline passes once the manifest is read, while the records are checked
                # again: the run is not recorded complete, and the records stay.
                holder: dict = {}

                def late_clock():
                    b = holder.get("budget")
                    past = (b is not None and b.used >= len(manifest)
                            and threading.current_thread() is threading.main_thread())
                    return 1e9 if past else 0.0

                late = fr.Budget(fr.DEFAULT_MAX_SECONDS, fr.DEFAULT_MAX_BYTES, clock=late_clock)
                holder["budget"] = late
                code, text = run(part, "--gateway", f"{a_url}/ipfs/", budget=late)
                state = fr.read_state(part)
                if (code != 1 or "time budget" not in text or not state or state.get("complete") is not False
                        or len(list(part.glob("*.json"))) != 3):
                    out.append(f"fetch_release: a run past its deadline was recorded complete: {short(text)}")

            # A folder another run holds, then the same folder once it is free: the lock file a run
            # leaves behind does not block the next.
            busy = t / "busy"
            busy.mkdir()
            other_run = fr.Claim(busy)
            if not other_run.acquire():
                out.append("fetch_release: could not take a free folder's claim")
            code, text = run(busy, "--gateway", f"{a_url}/ipfs/")
            if code != 1 or "another fetch_release.py run" not in text or any(busy.glob("*.json")):
                out.append(f"fetch_release: a folder another run holds was written to: {short(text)}")
            other_run.release()
            code, text = run(busy, "--gateway", f"{a_url}/ipfs/")
            if code != 0 or not (busy / fr.LOCK).exists():
                out.append(f"fetch_release: a released claim blocked the next run: {short(text)}")

            # A folder another manifest's run started, and one with foreign .json files.
            other = t / "other"
            other.mkdir()
            (other / fr.STATE).write_text(json.dumps({"tool": fr.STATE_TOOL, "manifest": "bafkreiother"}))
            code, text = run(other, "--gateway", f"{a_url}/ipfs/")
            if code != 1 or "another manifest" not in text:
                out.append("fetch_release: a folder of another manifest was not refused")
            foreign = t / "foreign"
            foreign.mkdir()
            (foreign / "x.json").write_text("{}")
            code, text = run(foreign, "--gateway", f"{a_url}/ipfs/")
            if code != 1 or "already holds .json files" not in text:
                out.append("fetch_release: a folder with other .json files was not refused")

            # Gateways that send a body, or the status line and headers, one byte every 0.2 seconds,
            # under a 1-second budget.
            for route in ("drip", "stallhead"):
                start = time.monotonic()
                code, text = run(t / route, "--gateway", f"{a_url}/{route}/", "--max-seconds", 1)
                took = time.monotonic() - start
                if code != 1 or "time budget" not in text or took > 3:
                    out.append(f"fetch_release: a gateway that sends its {route} slowly was not stopped by the "
                               f"time budget ({took:.1f} s): {short(text)}")
    finally:
        for s in servers:
            s.shutdown()
            s.server_close()
    return out


def check_bounded_report(d: pathlib.Path) -> list[str]:
    """A record with 20,000 members the schema refuses, each with a 200-character name, fails with
    a report held to the limits, which says how much it left out."""
    import contextlib
    import io

    out = []
    ex = load(ROOT / "examples/valid/entity.century-31.json")
    ex.pop("expect", None)
    for i in range(20_000):
        ex["payload"][f"x{i:05d}" + "y" * 194] = i
    f = d / "many-errors.json"
    f.write_text(json.dumps(ex), encoding="utf-8")
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        code = validate([f], None)
    text = buf.getvalue()
    if code != 1 or f"FAIL {display(f)}" not in text:
        out.append("bounded report: a record with 20,000 refused members did not fail")
    cut = "more entries not shown" in text or f"the schema check stopped after {MAX_DIAGNOSTICS} errors" in text
    if not cut or len(text.encode("utf-8")) > 2 * MAX_DIAGNOSTIC_BYTES:
        out.append(f"bounded report: {len(text)} characters of report, or no count of the entries left out")
    return out


def check_unsafe_paths(d: pathlib.Path) -> list[str]:
    """files entries that are absolute, name a drive or a network share each fail CONTENT_PATH with
    the reason, before any of them is resolved."""
    out = []
    ex = load(ROOT / "examples/valid/entity.century-31.v1-1.json")
    ex.pop("expect", None)
    text = b"alpha\n"
    sha = hex0x(sha256(text))
    ex["payload"]["evidence"].append({"class": "C", "content": {
        "cid": raw_cid_string(text), "sha256": sha, "bytes": len(text),
        "media_type": "text/plain", "canonicalization": "RAW_BYTES_LF"}})
    for rel in ("/etc/passwd", "C:\\x.txt", "C:x.txt", "\\x.txt", "\\\\203.0.113.7\\share\\x.txt",
                "//203.0.113.7/share/x.txt"):
        ex["files"] = {sha: rel}
        r = check_record(ex, d, d)
        if not any(c == "CONTENT_PATH" and "is absolute, or names a drive or a network share" in m
                   for c, m in r.errors):
            out.append(f"unsafe paths: files entry {rel!r} did not fail CONTENT_PATH before resolution")
    return out


def check_evidence_budget(d: pathlib.Path) -> list[str]:
    """The per-record content budget, with the limit lowered so the test reads a few bytes: two
    content files of one record fail once their sum passes it, and what a disclosed payload reads
    counts against the stub's reads."""
    global MAX_EVIDENCE_TOTAL
    out = []
    ex = load(ROOT / "examples/valid/entity.century-31.v1-1.json")
    ex.pop("expect", None)
    ex["files"] = {}
    for name, text in (("a.txt", b"alpha\n"), ("b.txt", b"bravo\n")):
        (d / name).write_bytes(text)
        sha = hex0x(sha256(text))
        ex["files"][sha] = name
        ex["payload"]["evidence"].append({"class": "C", "content": {
            "cid": raw_cid_string(text), "sha256": sha, "bytes": len(text),
            "media_type": "text/plain", "canonicalization": "RAW_BYTES_LF"}})
    # A sealed document whose stub publishes an evidence item with the same content its disclosed
    # body names: the disclosed payload reads the file twice, then the stub once.
    sealed = load(ROOT / "examples/valid/document.example-sealed-content.v1-1.json")
    sealed.pop("expect", None)
    stub, full = sealed["payload"], sealed["disclosed"]
    full["evidence"] = [{"class": "B", "content": full["body"]["content"]}]
    stub["evidence"] = full["evidence"]
    stub["sealed"]["public"] = [*stub["sealed"].get("public", []), "evidence"]
    stub["sealed"]["digest"] = "sha256:" + hex0x(sha256(rfc8785.dumps(full)))
    size = full["body"]["content"]["bytes"]
    saved = MAX_EVIDENCE_TOTAL
    try:
        for total, want in ((12, []), (11, ["CONTENT_PATH"])):
            MAX_EVIDENCE_TOTAL = total
            got = [c for c, _ in check_record(ex, d, d).errors]
            if got != want:
                out.append(f"evidence budget: two 6-byte files under a {total}-byte budget gave {got}, not {want}")
        for total, want in ((3 * size, []), (3 * size - 1, ["CONTENT_PATH"])):
            MAX_EVIDENCE_TOTAL = total
            got = [c for c, _ in check_record(sealed, ROOT / "examples/valid", ROOT).errors]
            if got != want:
                out.append(f"evidence budget: a sealed record reading {3 * size} bytes under a {total}-byte "
                           f"budget gave {got}, not {want}")
    finally:
        MAX_EVIDENCE_TOTAL = saved
    return out


def check_sepolia() -> list[str]:
    out = []
    # The snapshot's registry maps its own literals in its declaration, as a reader does.
    declaration = load(ROOT / "examples/valid/registry-declaration.sepolia-museum.v1-2.json")["payload"]["body"]
    aliases = declaration["canonicalization_aliases"] if declaration["registry"] == ONCHAIN["registry"] else {}
    for r in ONCHAIN["records"]:
        pair = hash_pair_problem(r["canonicalization"], PREFIX_ALGORITHM[r["digest"].split(":")[0]], aliases)
        if pair:
            out.append(f"{r['preimage']}: {pair}")
        if hex0x(keccak256(r["preimage"].encode())) != r["subjectId"]:
            out.append(f"{r['preimage']} does not derive to {r['subjectId']}")
        parts = split_preimage(r["preimage"])
        if parts is None or preimage_errors(parts[0], r["recordType"], parts[2]) \
                or preimage(parts[0], r["recordType"], parts[2]) != r["preimage"]:
            out.append(f"{r['preimage']} does not follow the subject-ID rule for {r['recordType']}")
        if "file" not in r:
            continue
        b = (SEPOLIA / r["file"]).read_bytes()
        if r["canonicalization"] == "RFC8785_JCS":
            content = rfc8785.dumps(json.loads(b)["payload"])
            digest = "keccak256:" + hex0x(keccak256(content))
        else:
            content = b
            digest = "sha256:" + hex0x(sha256(content))
        if digest != r["digest"]:
            out.append(f"{r['file']}: digest {digest}, registry holds {r['digest']}")
        if hex0x(raw_cid_bytes(content)) != r["cid"]:
            out.append(f"{r['file']}: CID differs from the registry's")
    for s in ONCHAIN["schemas"]:
        if hex0x(keccak256(s["literal"].encode())) != s["id"]:
            out.append(f"{s['literal']}: ID differs")
        d = "keccak256:" + hex0x(keccak256(rfc8785.dumps(load(SEPOLIA / s["file"]))))
        if d != s["documentDigest"]:
            out.append(f"{s['literal']}: document digest {d}, registry holds {s['documentDigest']}")
    for c in ONCHAIN["canonicalizations"]:
        if hex0x(keccak256(c["literal"].encode())) != c["id"]:
            out.append(f"{c['literal']}: ID differs")
    rc = ONCHAIN["registrationCalls"]
    doc = rfc8785.dumps(load(SEPOLIA / ONCHAIN["schemas"][0]["file"]))
    jcs = keccak256(b"RFC8785_JCS")
    sent = {
        "registerCanonicalization": encode_call("registerCanonicalization(string,bytes)", [rc["registerCanonicalization"]["literal"], b""]),
        "registerRecordType": encode_call("registerRecordType(string)", [rc["registerRecordType"]["literal"]]),
        "registerSchema": encode_call("registerSchema(string,(uint16,bytes32,bytes32),bytes,bytes)",
                                      [rc["registerSchema"]["literal"], (1, keccak256(doc), jcs), raw_cid_bytes(doc), doc]),
    }
    for name, data in sent.items():
        if hex0x(data) != rc[name]["data"]:
            out.append(f"{name}: the ABI encoder does not reproduce the calldata release 2 sent")
    fi = ONCHAIN["fileIndex"]
    b = (SEPOLIA / fi["file"]).read_bytes()
    if raw_cid_string(b) != fi["rootCid"] or hex0x(cid_string_to_bytes(fi["rootCid"])) != fi["rootCidHex"]:
        out.append("file index bytes do not match release 3's rootCid")
    idx = json.loads(b)
    if rfc8785.dumps(idx) != b:
        out.append("file index is not in RFC 8785 form")
    out += file_index_errors(idx, fi["files"])
    files = idx.get("files") if isinstance(idx, dict) else None
    for path, local in fi["localCopies"].items():
        lb = (SEPOLIA / local).read_bytes()
        e = files.get(path) if isinstance(files, dict) else None
        if (not isinstance(e, dict) or e.get("sha256") != sha256(lb).hex() or e.get("bytes") != len(lb)
                or e.get("cid") != raw_cid_string(lb)):
            out.append(f"file index entry for {path} does not match {local}")
    return out + check_file_index_rules() + check_hash_pairs()


def check_hash_pairs() -> list[str]:
    """hash_pair_problem against each page's algorithm, an alias, and literals it cannot judge."""
    out = []
    for lit, algorithm, aliases, flagged in (
        ("RFC8785_JCS", 1, None, False), ("RFC8785_JCS", 2, None, True),
        ("RAW_BYTES_LF", 2, None, False), ("RAW_BYTES_LF", 1, None, True),
        ("RAW_BYTES", 2, None, False), ("RAW_BYTES", 1, None, True),
        ("LF_NORMALIZED", 2, {"LF_NORMALIZED": "RAW_BYTES_LF"}, False),
        ("LF_NORMALIZED", 1, {"LF_NORMALIZED": "RAW_BYTES_LF"}, True),
        ("LF_NORMALIZED", 1, None, False), ("SOMETHING_ELSE", 1, {"SOMETHING_ELSE": "NOT_A_PROFILE_LITERAL"}, False),
    ):
        if (hash_pair_problem(lit, algorithm, aliases) is not None) != flagged:
            out.append(f"hash pairs: {lit} with algorithm {algorithm} and aliases {aliases} "
                       f"{'was not' if flagged else 'was'} flagged")
    if {c["literal"]: c["hashAlgorithm"] for c in PROFILE["canonicalizations"]} != {
            "RFC8785_JCS": 1, "RAW_BYTES_LF": 2, "RAW_BYTES": 2}:
        out.append("hash pairs: profile.json does not give the algorithms the canonicalization pages name")
    return out


def check_file_index_rules() -> list[str]:
    """file_index_errors reports an index of the wrong shape, never raises on it: a top-level array,
    files as an array, and an entry that is not an object."""
    kind = PROFILE["fileIndex"]["kind"]
    out = []
    for name, idx in (("a top-level array", []), ("a top-level string", "x"),
                      ("files as an array", {"kind": kind, "files": []}),
                      ("an entry that is not an object", {"kind": kind, "files": {"a.txt": []}})):
        try:
            errs = file_index_errors(idx)
        except Exception as e:  # noqa: BLE001 - the failure this test looks for
            out.append(f"file index rules: {name} raised {type(e).__name__}")
            continue
        if not errs:
            out.append(f"file index rules: {name} was accepted")
    # Each cid in vectors/file-index-cid.json, in an entry over 1 MiB, whose cid does not follow
    # from its sha256: the entry passes exactly when the vector says the cid is valid.
    for c in load(ROOT / "vectors/file-index-cid.json")["cases"]:
        idx = {"kind": kind, "files": {"a.bin": {"sha256": "00" * 32, "bytes": 2 * ONE_MIB, "cid": c["cid"]}}}
        if (not file_index_errors(idx)) != c["valid"]:
            out.append(f"file index rules: cid {c['name']!a} was {'refused' if c['valid'] else 'accepted'}")
    return out


def file_index_path_ok(path: str) -> bool:
    """A relative path with / between non-empty segments, none of them . or .., and no backslash or
    control character (profile/docs/file-index.md)."""
    return (path != "" and "\\" not in path and not re.search(r"[\x00-\x1f\x7f]", path)
            and not path.startswith("/") and all(seg not in ("", ".", "..") for seg in path.split("/")))


def file_index_errors(idx, expected_files: int | None = None) -> list[str]:
    """What is wrong with a parsed file index (docs/file-index.md); empty when nothing is. A value
    of the wrong shape is reported, never raised on."""
    if not isinstance(idx, dict):
        return ["file index: not a JSON object"]
    out = []
    if (set(idx) - {"kind", "catalog", "files"} or idx.get("kind") != PROFILE["fileIndex"]["kind"]
            or not isinstance(idx.get("catalog", ""), str)):
        out.append("file index: wrong kind, catalog not a string, or unknown top-level field")
    files = idx.get("files")
    if not isinstance(files, dict):
        return out + ["file index: files is not an object"]
    if expected_files is not None and len(files) != expected_files:
        out.append(f"file index: {len(files)} files, expected {expected_files}")
    for path, e in files.items():
        if (not file_index_path_ok(path) or not isinstance(e, dict)
                or set(e) != {"sha256", "bytes", "cid"}
                or not isinstance(e["sha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", e["sha256"])
                or type(e["bytes"]) is not int or not 0 <= e["bytes"] <= 2**53 - 1
                or cid_text_problem(e["cid"]) is not None):
            out.append(f"file index: bad entry {path}")
        elif e["bytes"] <= ONE_MIB and e["cid"] != raw_cid_from_sha256(bytes.fromhex(e["sha256"])):
            out.append(f"file index: {path} is one raw block but its CID does not match its sha256")
    return out


def display(f: pathlib.Path) -> str:
    try:
        return f.relative_to(ROOT).as_posix()
    except ValueError:
        return f.as_posix()


def run_fixtures(paths: list[pathlib.Path]) -> tuple[int, list[str]]:
    """The repository's own examples. Each names its expected result in `expect`, and the
    examples may read content files inside the profile directory."""
    failures, lines = 0, []
    for f in paths:
        ex = load(f)
        r = check_record(ex, f.parent, ROOT)
        expect = ex.get("expect", "valid")
        if expect == "valid":
            if r.errors:
                failures += 1
                lines.append(f"FAIL {display(f)}: expected valid")
                lines += [f"     {c}: {m}" for c, m in r.errors]
            else:
                lines.append(f"ok   {display(f)}  subject {r.info['subjectId'][:12]}  {r.info['digest'][:22]}  "
                             f"{r.info['bytes']} bytes")
        else:
            codes = {c for c, _ in r.errors}
            if expect["error"] in codes:
                lines.append(f"ok   {display(f)}  rejected: {expect['error']}")
            else:
                failures += 1
                lines.append(f"FAIL {display(f)}: expected {expect['error']}, got {sorted(codes) or 'no error'}")
    return failures, lines


def read_record(f: pathlib.Path):
    """One untrusted record file, read within MAX_RECORD_BYTES in a single read."""
    with f.open("rb") as fh:
        b = fh.read(MAX_RECORD_BYTES + 1)
    if len(b) > MAX_RECORD_BYTES:
        raise OverflowError(f"the file is larger than {MAX_RECORD_BYTES} bytes")
    return loads(b.decode("utf-8"))


def report(f: pathlib.Path, r: Result) -> list[str]:
    """The lines validate prints for one record: the verdict, errors, then what was checked
    locally, what was compared with the envelope, what only the chain can establish, what could
    not be checked, and notes."""
    out = [f"{'FAIL' if r.errors else 'PASS'} {display(f)}"]
    out += [f"     error {c}: {m}" for c, m in r.errors]
    if r.checked:
        out.append(f"     checked locally: {'; '.join(r.checked)}")
    if r.compared:
        out.append(f"     compared with the envelope (taken as given): {', '.join(r.compared)}")
    out += [f"     not established offline: {m}" for m in r.chain]
    out += [f"     not checked {c}: {m}" for c, m in r.not_checked]
    out += [f"     note: {m}" for m in r.notes]
    out += [f"     vocabulary {c}: {m}" for c, m in r.vocabulary]
    if r.omitted:
        out.append(f"     {r.omitted} more entries not shown (limits: {MAX_DIAGNOSTICS} per kind, "
                   f"{MAX_DIAGNOSTIC_BYTES} bytes per record)")
    return out


def _payload_of(ex):
    """The payload of a record file, or the file itself when it is a bare payload."""
    if isinstance(ex, dict) and isinstance(ex.get("payload"), dict):
        return ex["payload"]
    return ex if isinstance(ex, dict) and "record_type" in ex else None


PROFILE_VERSIONS = {f"PRV_PROFILE_V{v}": v for v in ("1.0", "1.1", "1.2", "1.3")}
_SCHEMA_DOCS: dict = {}


def vocabulary_nodes(p) -> list[tuple[str, str, object]]:
    """The places a payload's schema types as one of vocab.NODE_DEFS. The payload names its schema
    by `profile` and `record_type`; one with no known profile is read with its record type's
    current schema. A record type the profile does not define gives none."""
    if not isinstance(p, dict) or not isinstance(p.get("record_type"), str):
        return []
    version = PROFILE_VERSIONS.get(p.get("profile")) if isinstance(p.get("profile"), str) else None
    lit = f"{p['record_type']}_V{version or build.CURRENT}"
    if lit not in SCHEMAS:
        return []
    if lit not in _SCHEMA_DOCS:
        _SCHEMA_DOCS[lit] = load(ROOT / SCHEMAS[lit]["file"])
    return semantic_nodes(_SCHEMA_DOCS[lit], p, set(vocab.NODE_DEFS))


def accession_pass(paths: list[pathlib.Path], policy: dict) -> tuple[set, set, str | None]:
    """The accessioned entities named across all the files, and those none of them holds, read in
    a first pass that keeps subject keys only. A file that cannot be read adds nothing here; the
    second pass reports it. The third value is a note when the pass stopped."""
    if policy.get("accession_number") is None:
        return set(), set(), None
    index = vocab.AccessionIndex()
    for f in paths:
        try:
            index.add(_payload_of(read_record(f)))
        except (OSError, ValueError, OverflowError, RecursionError):
            continue
        except Exception as e:  # noqa: BLE001 - an optional check never stops the run
            return set(), set(), f"the accession check stopped ({type(e).__name__}); it is not reported"
    named, missing = index.resolve()
    return named, missing, None


def vocabulary_findings(payload, policy: dict, named: set, r: Result) -> dict:
    """Run the vocabulary checks on one payload, keeping what r has room for. Returns the count of
    each code, every finding counted, kept or not."""
    counts: dict = {}
    try:
        for code, msg in vocab.iter_findings(payload, policy, named, vocabulary_nodes(payload)):
            counts[code] = counts.get(code, 0) + 1
            r.vocab(code, msg)
    except Exception as e:  # noqa: BLE001 - an optional check never stops the run
        r.note(f"the vocabulary checks stopped on this file ({type(e).__name__}); later findings are not reported")
    return counts


def _vocabulary_summary(counts: dict, records: dict, n: int) -> str:
    """The run's totals: every finding counted, whether or not a file's report had room to list it."""
    if not counts:
        return f"vocabulary: no findings in {n} files"
    parts = ", ".join(f"{c} {counts[c]} in {records[c]} files" for c in sorted(counts))
    return f"vocabulary: {sum(counts.values())} findings: {parts}"


def _tally(found: dict, counts: dict, records: dict) -> None:
    for c, n in found.items():
        counts[c] = counts.get(c, 0) + n
        records[c] = records.get(c, 0) + 1


def validate(paths: list[pathlib.Path], evidence: pathlib.Path | None, check=None,
             policy: dict | None = None) -> int:
    """Records a caller supplies, as untrusted input. Every file gets PASS or FAIL, whatever it
    holds: a file the checker cannot read or check fails with INPUT_SIZE, PARSE or CHECKER, and the
    files after it are still checked. `check` replaces check_record, for the self-test. With a
    vocabulary policy, each report also lists the vocabulary findings, which never change it."""
    check = check or check_record
    failed = 0
    named, _, stopped = accession_pass(paths, policy) if policy else (set(), set(), None)
    if stopped:
        print(f"note: {stopped}")
    counts: dict = {}
    records: dict = {}
    for f in paths:
        try:
            ex = read_record(f)
        except OverflowError as e:
            failed += 1
            print(f"FAIL {display(f)}\n     error INPUT_SIZE: {e}")
            continue
        except RecursionError:
            failed += 1
            print(f"FAIL {display(f)}\n     error PARSE: arrays and objects nest too deep to parse; "
                  f"a payload may nest {MAX_DEPTH} deep")
            continue
        except (OSError, ValueError) as e:
            failed += 1
            print(f"FAIL {display(f)}\n     error PARSE: {e}")
            continue
        try:
            r = check(ex, f.parent, evidence)
        except Exception as e:  # noqa: BLE001 - a fault in a check must fail the file, never pass it or stop the run
            failed += 1
            print(f"FAIL {display(f)}\n     error CHECKER: the checker stopped on this file "
                  f"({type(e).__name__}: {str(e)[:200]}); the file is not accepted")
            continue
        if isinstance(ex, dict) and "expect" in ex:
            r.note("the file's expect field was ignored; it applies only to the repository's own examples")
        if policy:
            _tally(vocabulary_findings(_payload_of(ex), policy, named, r), counts, records)
        if r.errors:
            failed += 1
        print("\n".join(report(f, r)))
    if policy:
        print(_vocabulary_summary(counts, records, len(paths)))
    return 1 if failed else 0


def vocabulary_only(paths: list[pathlib.Path], policy: dict) -> int:
    """The vocabulary checks alone, on record files or bare payloads. Each file with findings is
    listed with them, within the report limits of one record, and a summary counts every finding
    by code. The files are read twice: once for the keys the accession check needs, then one at a
    time for the checks, so no more than one payload is held at once. The exit code is 0 unless a
    file cannot be read; findings never fail a file."""
    named, missing, stopped = accession_pass(paths, policy)
    if stopped:
        print(f"note: {stopped}")
    counts: dict = {}
    records: dict = {}
    unread = 0
    for f in paths:
        try:
            x = _payload_of(read_record(f))
        except (OSError, ValueError, OverflowError, RecursionError) as e:
            unread += 1
            print(f"SKIP {display(f)}: {cut(str(e), 200)}")
            continue
        r = Result()
        _tally(vocabulary_findings(x, policy, named, r), counts, records)
        if not (r.vocabulary or r.notes or r.omitted):
            continue
        print(display(f))
        for c, m in r.vocabulary:
            print(f"     vocabulary {c}: {m}")
        for m in r.notes:
            print(f"     note: {m}")
        if r.omitted:
            print(f"     {r.omitted} more findings not shown (limits: {MAX_DIAGNOSTICS} per file, "
                  f"{MAX_DIAGNOSTIC_BYTES} bytes per file)")
    shown = sorted(missing, key=lambda k: (k[0] or "", k[1], k[2]))[:MAX_DIAGNOSTICS]
    for k in shown:
        print(f"note: an accession decision names {cut(vocab.show_key(k), 400)}, which is not among the files")
    if len(missing) > len(shown):
        print(f"note: {len(missing) - len(shown)} more names not among the files are not shown")
    print(_vocabulary_summary(counts, records, len(paths)))
    return 1 if unread else 0


def self_test() -> int:
    problems = check_generated()
    print(f"generated files, registered V1.0 to V1.3 schemas, frozen canonicalization pages, schema keywords "
          f"and family pages: {'ok' if not problems else 'FAIL'}")
    sepolia = [f"sepolia: {m}" for m in check_sepolia()]
    n_records = len(ONCHAIN["records"])
    print(f"Sepolia snapshot ({n_records} records, 1 schema, 3 registration calls, release 3 file index): "
          f"{'ok' if not sepolia else 'FAIL'}")
    vectors = check_integer_vectors()
    print(f"integer vectors: {'ok' if not vectors else 'FAIL'}")
    depth = check_depth_vectors()
    print(f"nesting vectors: {'ok' if not depth else 'FAIL'}")
    hostile = check_hostile_files()
    print(f"untrusted input that is hostile or malformed: {'ok' if not hostile else 'FAIL'}")
    records = check_record_vectors()
    print(f"record vectors: {'ok' if not records else 'FAIL'}")
    tokens = check_token_vectors()
    print(f"token map vectors: {'ok' if not tokens else 'FAIL'}")
    notes = check_match_notes()
    print(f"notes on token references, signers and content CIDs that match nothing: {'ok' if not notes else 'FAIL'}")
    primitives = check_signature_primitives()
    print(f"V1.3 signature primitives against published vectors: {'ok' if not primitives else 'FAIL'}")
    vocabulary = check_vocabulary_vectors()
    print(f"vocabulary vectors and example policies: {'ok' if not vocabulary else 'FAIL'}")
    context = check_jsonld_context()
    print(f"JSON-LD contexts: {'ok' if not context else 'FAIL'}")
    fetch = check_fetch_release()
    print(f"fetch_release.py against gateways on this machine: {'ok' if not fetch else 'FAIL'}")
    boot = check_bootstrap()
    print(f"bootstrap.py against the files it registers: {'ok' if not boot else 'FAIL'}")
    problems += (sepolia + vectors + depth + hostile + records + tokens + notes + primitives + vocabulary + context
                 + fetch + boot)
    for m in problems:
        print("  " + m)
    valid = sorted((ROOT / "examples/valid").glob("*.json"))
    invalid = sorted((ROOT / "examples/invalid").glob("*.json"))
    n, lines = run_fixtures(valid + invalid)
    print("\n".join(lines))
    print(f"{len(valid)} valid examples, {len(invalid)} invalid examples, {n} unexpected results")
    return 1 if (problems or n) else 0


def main(argv: list[str]) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Conformance checker for the 6529 provenance profile.")
    ap.add_argument("--self-test", action="store_true", help="check this repository (the default with no files)")
    ap.add_argument("--evidence-dir", type=pathlib.Path, metavar="DIR",
                    help="allow reading content files named in a record's files map, from inside DIR only")
    ap.add_argument("--write-vectors", action="store_true",
                    help="rewrite vectors/records.json and vectors/tokens.json from the examples")
    ap.add_argument("--vocabulary", type=pathlib.Path, metavar="POLICY",
                    help="also run the optional vocabulary checks of this policy (docs/vocabularies.md)")
    ap.add_argument("--vocabulary-only", type=pathlib.Path, metavar="POLICY",
                    help="run only the vocabulary checks, on record files or bare payloads")
    ap.add_argument("files", nargs="*", type=pathlib.Path, metavar="FILE",
                    help="a record file, or a folder of them")
    a = ap.parse_args(argv)
    # A folder stands for the .json files directly inside it, in name order, so a whole release
    # fits on one command line.
    a.files = [g for f in a.files for g in (sorted(f.glob("*.json")) if f.is_dir() else [f])]
    policy = None
    if a.vocabulary and a.vocabulary_only:
        ap.error("give --vocabulary or --vocabulary-only, not both")
    if a.vocabulary or a.vocabulary_only:
        try:
            policy = vocab.load_policy_file(a.vocabulary or a.vocabulary_only)
        except (OSError, ValueError) as e:
            ap.error(f"policy {a.vocabulary or a.vocabulary_only}: {e}")
        if not a.files:
            ap.error("a vocabulary policy needs files to check")
    if a.vocabulary_only:
        return vocabulary_only([f.resolve() for f in a.files], policy)
    if a.write_vectors:
        for path, build_vectors in ((RECORD_VECTORS, record_vectors), (TOKEN_VECTORS, token_vectors)):
            path.write_text(json.dumps(build_vectors(), indent=2, ensure_ascii=False) + "\n",
                            encoding="utf-8", newline="\n")
            print(f"wrote {display(path)}")
        return 0
    if a.self_test or not a.files:
        if a.files:
            ap.error("--self-test takes no files")
        return self_test()
    evidence = a.evidence_dir.resolve() if a.evidence_dir else None
    if evidence is not None and not evidence.is_dir():
        ap.error(f"--evidence-dir {a.evidence_dir} is not a directory")
    return validate([f.resolve() for f in a.files], evidence, policy=policy)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
