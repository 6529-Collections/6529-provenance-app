# SPDX-License-Identifier: Apache-2.0
"""Optional vocabulary checks for profile payloads (docs/vocabularies.md).

A policy names the authority files an institution wants its records to point to: Getty ULAN, AAT
and TGN, Wikidata, CAIP-19 tokens and its own accession numbers. The checks never change whether
a record conforms to the profile. They report what a record lacks against the policy, each as its
own finding code, so an institution can measure and fill the gaps on its own schedule.

The checks read a payload where its schema types a value, never by a member's name: the caller
passes the (def name, path, value) of each place the schema types as a URI reference
(`uri_ref`), a vocabulary term (`vocab_term`), an EDTF date (`edtf`) or a language tag
(`lang_tag`). An institution's extension, and any object the schema leaves free, such as an
observation's `result`, is never read.

Findings come from a generator, each with a function that builds its message, so a caller that
keeps a bounded number of them formats only those. Standard library only."""

from __future__ import annotations

import re
import urllib.parse

from prv.schema import show
from prv.strictjson import loads

POLICY_LITERAL = "PRV_VOCABULARY_POLICY_V1"

# The identifier shapes the checks recognize, in ASCII digits only: Python's \d also matches
# other scripts' digits. A Getty ID is the bare number or its URI; the URI may use http or https
# and the /page/ form Getty serves to browsers.
SHAPES = {
    "ulan": re.compile(r"(?:500[0-9]{6}|https?://vocab\.getty\.edu/(?:page/)?ulan/500[0-9]{6})"),
    "aat": re.compile(r"(?:300[0-9]{6}|https?://vocab\.getty\.edu/(?:page/)?aat/300[0-9]{6})"),
    "tgn": re.compile(r"(?:[1-9][0-9]{6}|https?://vocab\.getty\.edu/(?:page/)?tgn/[1-9][0-9]{6})"),
    "wikidata": re.compile(r"(?:Q[1-9][0-9]*|https?://(?:www\.)?wikidata\.org/(?:entity|wiki)/Q[1-9][0-9]*)"),
    # CAIP-19: chain ID / asset namespace : asset reference, with an optional token ID.
    "caip19": re.compile(
        r"[-a-z0-9]{3,8}:[-_a-zA-Z0-9]{1,32}/[-a-z0-9]{3,8}:[-.%a-zA-Z0-9]{1,128}(?:/[-.%a-zA-Z0-9]{1,78})?"
    ),
}
# A V1.2 vocabulary term on Getty's host is the linked-data URI Getty publishes for the concept:
# http, no /page/, and the numeric ID (docs/core.md, Vocabulary terms).
TERM_SHAPES = {
    "aat": re.compile(r"http://vocab\.getty\.edu/aat/300[0-9]{6}"),
    "ulan": re.compile(r"http://vocab\.getty\.edu/ulan/500[0-9]{6}"),
    "tgn": re.compile(r"http://vocab\.getty\.edu/tgn/[1-9][0-9]{6}"),
}
GETTY_HOST = "vocab.getty.edu"
GETTY_VOCABULARIES = ("aat", "ulan", "tgn")
WIKIDATA_HOSTS = ("wikidata.org", "www.wikidata.org")
WIKIDATA_URI = re.compile(r"https?://(?:www\.)?wikidata\.org/(?:entity|wiki)/Q[1-9][0-9]*")
# A character RFC 3986 allows nowhere in a URI, or a % not followed by two hex digits.
URI_FORBIDDEN = re.compile(r"[^A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]|%(?![0-9A-Fa-f]{2})")

# EDTF: a whole calendar date, with an optional time, inside one end of a date or interval.
EDTF_DAY = re.compile(r"-?([0-9X]{4})-([0-9]{2})-([0-9]{2})(?:T([0-9]{2}):([0-9]{2}):([0-9]{2})Z)?")
# A date and time whose date has unspecified digits. EDTF gives a time only to a complete date
# (level 0); the V1.2 and V1.3 patterns accept an X in the date before it all the same.
EDTF_TIME_ON_X = re.compile(r"-?[0-9X]{4}-[0-9X]{2}-[0-9X]{2}T.*")
# BCP 47 language tags, well-formed under RFC 5646 section 2.1: language, script, region,
# variants, extensions, private use. The registry of subtags is not consulted.
LANG_TAG = re.compile(
    r"(?:[a-z]{2,3}(?:-[a-z]{3}){0,3}|[a-z]{4,8})"
    r"(?:-[a-z]{4})?"
    r"(?:-(?:[a-z]{2}|[0-9]{3}))?"
    r"(?:-(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*"
    r"(?:-[0-9a-wyz](?:-[a-z0-9]{2,8})+)*"
    r"(?:-x(?:-[a-z0-9]{1,8})+)?",
    re.ASCII | re.IGNORECASE,
)
# Irregular grandfathered tags from RFC 5646 section 2.1 that the profile schemas accept.
LANG_GRANDFATHERED = {"en-gb-oed", "sgn-be-fr", "sgn-be-nl", "sgn-ch-de"}

ENTITY_KINDS = ("work", "object", "edition", "token", "agent", "group", "place", "collection", "set",
                "program", "exhibition", "publication", "digital_object", "component", "environment",
                "physical_tag")
POLICY_KEYS = {"policy", "description", "authority", "classification", "token", "accession_number", "roles", "licence"}
# The schemes a classification term can be from (V1.2): a Getty AAT concept, a Wikidata item, or
# any other http or https URI.
TERM_SCHEMES = ("aat", "wikidata", "uri")
# Fields whose items are {agent, role} pairs, wherever a family's body has them.
AGENT_ROLE_FIELDS = ("created_by", "participants", "decided_by", "authors", "holders", "observer")
# The schema definitions whose values the checks read.
NODE_DEFS = ("uri_ref", "vocab_term", "edtf", "lang_tag")
# A subject reference's parts, as the schemas bound them. A key of any other form is no subject's,
# so the cross-file index never keeps it.
RECORD_TYPE = re.compile(r"[A-Z][A-Z0-9_]{0,127}")
LOCAL_ID = re.compile(r"[!-~]{1,200}")
NS = re.compile(r"[a-z0-9][a-z0-9.-]{0,63}")


class PolicyError(ValueError):
    pass


def shape_ok(scheme: str, value: str) -> bool:
    return bool(SHAPES[scheme].fullmatch(value))


def load_policy(doc) -> dict:
    """Check a policy document and return it. Raise PolicyError on anything the checks could
    misread, so a typo never turns a check off without a word."""
    if not isinstance(doc, dict) or doc.get("policy") != POLICY_LITERAL:
        raise PolicyError(f'a policy is a JSON object with "policy": "{POLICY_LITERAL}"')
    unknown = set(doc) - POLICY_KEYS
    if unknown:
        raise PolicyError(f"unknown policy keys: {sorted(unknown)}")
    auth = doc.get("authority", {})
    if not isinstance(auth, dict):
        raise PolicyError("authority maps entity kinds to lists of schemes")
    for kind, schemes in auth.items():
        if kind not in ENTITY_KINDS:
            raise PolicyError(f"authority: {kind!r} is not a PRV_ENTITY kind")
        if not isinstance(schemes, list) or not schemes or any(not isinstance(s, str) or s not in SHAPES for s in schemes):
            raise PolicyError(f"authority.{kind}: a non-empty list of {sorted(SHAPES)}")
    cls = doc.get("classification", {})
    if not isinstance(cls, dict):
        raise PolicyError("classification maps entity kinds to lists of term schemes")
    for kind, schemes in cls.items():
        if kind not in ENTITY_KINDS:
            raise PolicyError(f"classification: {kind!r} is not a PRV_ENTITY kind")
        if not isinstance(schemes, list) or not schemes or any(s not in TERM_SCHEMES for s in schemes):
            raise PolicyError(f"classification.{kind}: a non-empty list of {list(TERM_SCHEMES)}")
    tok = doc.get("token")
    if tok is not None:
        if not isinstance(tok, dict) or set(tok) != {"kinds"} or not isinstance(tok["kinds"], list) \
                or not tok["kinds"] or any(not isinstance(k, str) or k not in ENTITY_KINDS for k in tok["kinds"]):
            raise PolicyError('token is {"kinds": [PRV_ENTITY kinds]}')
    acc = doc.get("accession_number")
    if acc is not None:
        if not isinstance(acc, dict) or set(acc) - {"pattern"}:
            raise PolicyError('accession_number is {} or {"pattern": REGEX}')
        if "pattern" in acc:
            try:
                re.compile(acc["pattern"])
            except (re.error, TypeError) as e:
                raise PolicyError(f"accession_number.pattern: {e}") from None
    roles = doc.get("roles")
    if roles is not None:
        if not isinstance(roles, dict) or not roles:
            raise PolicyError("roles maps each allowed role to an AAT ID or URI, or to null")
        for role, aat in roles.items():
            if not re.fullmatch(r"[a-z][a-z0-9_]*", role):
                raise PolicyError(f"roles: {role!r} is not a role token")
            if aat is not None and not (isinstance(aat, str) and shape_ok("aat", aat)):
                raise PolicyError(f"roles.{role}: {aat!r} is not an AAT ID or URI")
    lic = doc.get("licence")
    if lic is not None:
        if not isinstance(lic, list) or not lic or not all(isinstance(p, str) and re.match(r"https?://", p) for p in lic):
            raise PolicyError("licence is a non-empty list of URI prefixes")
    return doc


def _getty_vocabulary(path: str) -> str | None:
    """The Getty vocabulary a path on Getty's host names, whatever its case or a /page/ prefix:
    /aat/300033618 and /page/aat/300033618 both name AAT."""
    segs = [s.lower() for s in path.split("/") if s]
    if segs and segs[0] == "page":
        segs = segs[1:]
    return segs[0] if segs and segs[0] in GETTY_VOCABULARIES else None


def uri_findings(value: str, where: str, term: bool):
    """Findings for an http or https URI at a reference (term False) or a V1.2 vocabulary term
    (term True). Any other scheme, such as a CAIP-19 ID or a doi:, is left alone.

    - VOCAB_URI: the URI has no host, an invalid port, or a character RFC 3986 does not allow.
    - VOCAB_ID_SHAPE: a URI on Getty's host naming AAT, ULAN or TGN, or on Wikidata's, that is not
      in its scheme's form. A reference may use https and /page/; a term is Getty's linked-data
      URI, http://vocab.getty.edu/aat/ and the ID. Host and path are compared in any case, so
      http://VOCAB.getty.edu/aat/... is recognized and reported too."""
    scheme = value.split(":", 1)[0].lower() if ":" in value else ""
    if scheme not in ("http", "https"):
        return
    try:
        u = urllib.parse.urlsplit(value)
        host = u.hostname
        u.port  # noqa: B018 - raises ValueError for a port that is not a number in range
    except ValueError:
        yield "VOCAB_URI", lambda: f"{where}: {show(value)} is not a URI: its host or port does not parse"
        return
    if not host:
        yield "VOCAB_URI", lambda: f"{where}: {show(value)} has no host"
        return
    bad = URI_FORBIDDEN.search(value)
    if bad:
        yield "VOCAB_URI", lambda: f"{where}: {show(value)} holds {bad.group()!r}, which a URI does not allow"
    host = host.lower()
    if host == GETTY_HOST:
        v = _getty_vocabulary(u.path)
        if v is None:
            return
        if term and not TERM_SHAPES[v].fullmatch(value):
            yield "VOCAB_ID_SHAPE", lambda: (f"{where}: {show(value)} is not a {v} term: http://vocab.getty.edu/{v}/ "
                                             f"and the ID")
        elif not term and not SHAPES[v].fullmatch(value):
            yield "VOCAB_ID_SHAPE", lambda: f"{where}: {show(value)} is not a {v} URI"
    elif host in WIKIDATA_HOSTS and not WIKIDATA_URI.fullmatch(value):
        yield "VOCAB_ID_SHAPE", lambda: f"{where}: {show(value)} is not a wikidata URI"


def _days_in_month(year: str, month: int) -> int:
    if month == 2:
        if "X" in year:
            return 29
        y = int(year)
        return 29 if y % 4 == 0 and (y % 100 != 0 or y % 400 == 0) else 28
    return 30 if month in (4, 6, 9, 11) else 31


def date_findings(value: str, where: str):
    """VOCAB_DATE: an EDTF value the V1.2 schema accepts that names no date or time: `..` with no
    date at either end, a day its month does not have, a clock time past 23:59:59, or a time on a
    date with unspecified digits. Refusing them in the schema takes a new literal (docs/core.md, The
    EDTF forms V1.2 accepts)."""
    if all(part == ".." for part in value.split("/")):
        yield "VOCAB_DATE", lambda: f"{where}: {show(value)} has no date: '..' is an open end of an interval"
        return
    for part in value.split("/"):
        if EDTF_TIME_ON_X.fullmatch(part) and "X" in part.split("T", 1)[0]:
            yield "VOCAB_DATE", lambda part=part: (f"{where}: {show(part)} has a time on a date with unspecified "
                                                   f"digits; EDTF gives a time only to a complete date")
        m = EDTF_DAY.fullmatch(part.rstrip("?~%"))
        if not m:
            continue
        year, month, day = m.group(1), int(m.group(2)), int(m.group(3))
        if 1 <= month <= 12 and day > _days_in_month(year, month):
            yield "VOCAB_DATE", lambda part=part: f"{where}: {show(part)} names a day its month does not have"
        if m.group(4) is not None and (int(m.group(4)) > 23 or int(m.group(5)) > 59 or int(m.group(6)) > 59):
            yield "VOCAB_DATE", lambda part=part: f"{where}: {show(part)} has a time past 23:59:59"


def lang_findings(value: str, where: str):
    """VOCAB_LANG: a language tag the schema's pattern accepts that is not a well-formed BCP 47 tag,
    such as en-a, whose extension has no subtag. The schema's pattern is the profile's subset of
    BCP 47 (docs/core.md, Language)."""
    if not LANG_TAG.fullmatch(value) and value.lower() not in LANG_GRANDFATHERED:
        yield "VOCAB_LANG", lambda: f"{where}: {show(value)} is not a well-formed BCP 47 language tag"


def value_findings(name: str, value, where: str = "$"):
    """The findings for one value the schema types as `name`, one of NODE_DEFS."""
    if not isinstance(value, str):
        return
    if name == "uri_ref":
        yield from uri_findings(value, where, term=False)
    elif name == "vocab_term":
        yield from uri_findings(value, where, term=True)
    elif name == "edtf":
        yield from date_findings(value, where)
    elif name == "lang_tag":
        yield from lang_findings(value, where)


def _agent_roles(body: dict):
    for field in AGENT_ROLE_FIELDS:
        items = body.get(field)
        items = items if isinstance(items, list) else [items] if isinstance(items, dict) else []
        for item in items:
            if isinstance(item, dict) and isinstance(item.get("role"), str):
                yield field, item


def _ns(p) -> str | None:
    """A payload's own namespace, `subject.ns`, or None when it has none."""
    subj = p.get("subject") if isinstance(p, dict) else None
    ns = subj.get("ns") if isinstance(subj, dict) else None
    return ns if isinstance(ns, str) else None


def _key(ref, ns: str | None = None) -> tuple | None:
    """A subject reference as (ns, record_type, local_id), the key a release uses for its records,
    when each part has the form the schemas allow. A reference without `ns` names a subject in the
    referring record's own namespace, passed as `ns` (docs/core.md, References), so the same
    local ID in two namespaces gives two keys."""
    if not isinstance(ref, dict):
        return None
    rt, lid = ref.get("record_type"), ref.get("local_id")
    ref_ns = ref["ns"] if "ns" in ref else ns
    if (isinstance(rt, str) and isinstance(lid, str) and RECORD_TYPE.fullmatch(rt) and LOCAL_ID.fullmatch(lid)
            and (ref_ns is None or (isinstance(ref_ns, str) and NS.fullmatch(ref_ns)))):
        return ref_ns, rt, lid
    return None


def _own_key(p) -> tuple | None:
    """A payload's own (ns, record_type, local_id)."""
    if isinstance(p, dict) and isinstance(p.get("subject"), dict):
        return _key({"record_type": p.get("record_type"), "local_id": p["subject"].get("local_id")}, _ns(p))
    return None


def show_key(k: tuple) -> str:
    """A key for a message: the record type and local ID, and the namespace when there is one."""
    return f"{k[1]} {k[2]}" + (f" in {k[0]}" if k[0] else "")


def term_scheme(uri: str) -> str:
    """The scheme of a vocabulary term: aat for Getty's AAT linked-data URI, wikidata for a
    Wikidata item's URI, else uri. A term in another AAT form is uri, and reported."""
    if TERM_SHAPES["aat"].fullmatch(uri):
        return "aat"
    if WIKIDATA_URI.fullmatch(uri):
        return "wikidata"
    return "uri"


def aat_id(value: str) -> str | None:
    """The numeric ID of an AAT ID or URI in a policy, so its forms compare equal."""
    return value.rsplit("/", 1)[-1] if isinstance(value, str) and shape_ok("aat", value) else None


def term_aat_id(value) -> str | None:
    """The numeric ID of a vocabulary term in AAT's linked-data form."""
    return value.rsplit("/", 1)[-1] if isinstance(value, str) and TERM_SHAPES["aat"].fullmatch(value) else None


class AccessionIndex:
    """What the accession check needs from a whole release, gathered one payload at a time: the
    entities the payloads hold, the members of each set, and the entities an `accession` decision
    with outcome `accessioned` names in `about`. It keeps subject keys, never payloads, so a
    caller can read a release once to build it and again to check each file."""

    def __init__(self):
        self.held: set = set()
        self.sets: dict = {}
        self.about: set = set()

    def add(self, p) -> None:
        if not isinstance(p, dict):
            return
        body = p.get("body") if isinstance(p.get("body"), dict) else {}
        ns = _ns(p)
        k = _own_key(p)
        if k is not None and k[1] == "PRV_ENTITY":
            self.held.add(k)
            if p.get("kind") == "set" and isinstance(body.get("members"), list):
                members = self.sets.setdefault(k, set())
                for m in body["members"]:
                    mk = _key(m, ns)
                    if mk is not None and mk[1] == "PRV_ENTITY":
                        members.add(mk)
        if p.get("record_type") == "PRV_DECISION" and p.get("kind") == "accession" \
                and body.get("outcome") == "accessioned" and isinstance(p.get("about"), list):
            for a in p["about"]:
                k = _key(a.get("ref"), ns) if isinstance(a, dict) else None
                if k is not None and k[1] == "PRV_ENTITY":
                    self.about.add(k)

    def resolve(self) -> tuple[set, set]:
        """The accessioned entities, with the members of each set a decision names, and the
        names no payload holds."""
        named = set(self.about)
        for k in self.about:
            named |= self.sets.get(k, set())
        return named, {k for k in named if k not in self.held}


def accessioned(payloads) -> tuple[set, set]:
    idx = AccessionIndex()
    for p in payloads:
        idx.add(p)
    return idx.resolve()


def iter_findings(p, policy: dict, accessioned_keys: set | None = None, nodes=()):
    """Each finding for one payload under a loaded policy, as (code, message function). `nodes`
    are the (def name, path, value) the payload's schema types as one of NODE_DEFS. The shape
    checks read them on any payload, a sealed stub's published fields included; the policy checks
    need a public body."""
    if not isinstance(p, dict):
        return
    body = p.get("body") if isinstance(p.get("body"), dict) else None
    raw = body.get("identifiers") if body is not None else None
    # Only {scheme, value} pairs of strings count; the schema check reports anything else.
    ids = [i for i in (raw if isinstance(raw, list) else [])
           if isinstance(i, dict) and isinstance(i.get("scheme"), str) and isinstance(i.get("value"), str)]
    for i in ids:
        s, v = i["scheme"], i["value"]
        if s in SHAPES and not shape_ok(s, v):
            yield "VOCAB_ID_SHAPE", lambda s=s, v=v: f"identifier {s} {show(v)} is not a {s} ID"
    for name, path, v in nodes:
        yield from value_findings(name, v, path)
    if body is None:
        return

    rt, kind = p.get("record_type"), p.get("kind")
    if not isinstance(kind, str):
        kind = None
    # A scheme counts only with a well-formed value: a malformed ULAN ID is no ULAN ID.
    schemes = {i["scheme"] for i in ids if i["scheme"] not in SHAPES or shape_ok(i["scheme"], i["value"])}
    if rt == "PRV_ENTITY":
        need = policy.get("authority", {}).get(kind)
        if need and not schemes & set(need):
            yield "VOCAB_AUTHORITY", lambda: f"{kind} has no {' or '.join(need)} identifier"
        wanted = policy.get("classification", {}).get(kind)
        if wanted:
            terms = body.get("classified_as")
            have = {term_scheme(t) for t in (terms if isinstance(terms, list) else []) if isinstance(t, str)}
            if not have & set(wanted):
                yield "VOCAB_CLASSIFICATION", lambda: f"{kind} has no {' or '.join(wanted)} term in classified_as"
        tok = policy.get("token")
        if tok and kind in tok["kinds"] and "caip19" not in schemes:
            yield "VOCAB_TOKEN", lambda: f"{kind} has no caip19 token identifier"
        acc = policy.get("accession_number")
        key = _own_key(p)
        if acc is not None and accessioned_keys and key in accessioned_keys:
            numbers = [i["value"] for i in ids if i["scheme"] == "accession_number"]
            if not numbers:
                yield "VOCAB_ACCESSION", lambda: f"accessioned {kind} has no accession_number identifier"
            elif "pattern" in acc:
                for n in numbers:
                    if not re.fullmatch(acc["pattern"], n):
                        yield "VOCAB_ACCESSION", lambda n=n: f"accession number {show(n)} does not match the policy's pattern"

    roles = policy.get("roles")
    if roles:
        for field, item in _agent_roles(body):
            role = item["role"]
            if role not in roles:
                yield "VOCAB_ROLE", lambda field=field, role=role: (
                    f"{field} role {show(role)} is not in the policy's role list")
            # A role that also carries terms (V1.2) carries the AAT concept the policy maps it to.
            if isinstance(item.get("role_classified_as"), list):
                concept = aat_id(roles.get(role) or "")
                if concept and concept not in {term_aat_id(t) for t in item["role_classified_as"]}:
                    yield "VOCAB_ROLE", lambda field=field, role=role, concept=concept: (
                        f"{field} role {show(role)} is classified without AAT {concept}, the concept the policy maps it to")

    lic = policy.get("licence")
    if lic and rt == "PRV_RIGHTS" and kind == "licence":
        licence = body.get("licence")
        uri = licence.get("uri") if isinstance(licence, dict) else None
        if not isinstance(uri, str):
            yield "VOCAB_LICENCE", lambda: "licence has no uri"
        elif not any(uri.startswith(prefix) for prefix in lic):
            yield "VOCAB_LICENCE", lambda: f"licence uri {show(uri)} is not under {', '.join(lic)}"


def check_payload(p, policy: dict, accessioned_keys: set | None = None, nodes=()) -> list[tuple[str, str]]:
    """Every finding for one payload, with its message, for small inputs such as the vectors."""
    return [(code, msg()) for code, msg in iter_findings(p, policy, accessioned_keys, nodes)]


def check_payloads(payloads: list, policy: dict, nodes_of=lambda p: ()) -> tuple[list[list[tuple[str, str]]], set]:
    """Findings for each payload, in order, with the accession check resolved across all of them,
    and the accessioned names the payloads do not hold. `nodes_of` gives a payload's schema nodes."""
    named, missing = accessioned(payloads) if policy.get("accession_number") is not None else (set(), set())
    return [check_payload(p, policy, named, nodes_of(p)) for p in payloads], missing


def load_policy_file(path) -> dict:
    """A policy file, read with the strict parser: a key named twice, which json.load would read as
    its last value, is refused."""
    with open(path, encoding="utf-8") as fh:
        return load_policy(loads(fh.read()))
