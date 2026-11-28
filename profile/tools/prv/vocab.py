# SPDX-License-Identifier: Apache-2.0
"""Optional vocabulary checks for profile payloads (docs/vocabularies.md).

A policy names the authority files an institution wants its records to point to: Getty ULAN, AAT
and TGN, Wikidata, CAIP-19 tokens and its own accession numbers. The checks never change whether
a record conforms to the profile. They report what a record lacks against the policy, each as its
own finding code, so an institution can measure and fill the gaps on its own schedule.

Standard library only."""

from __future__ import annotations

import json
import re

POLICY_LITERAL = "PRV_VOCABULARY_POLICY_V1"

# The identifier shapes the checks recognize. A Getty ID is the bare number or its URI; the URI
# may use http or https and the /page/ form Getty serves to browsers.
SHAPES = {
    "ulan": re.compile(r"(?:500\d{6}|https?://vocab\.getty\.edu/(?:page/)?ulan/500\d{6})"),
    "aat": re.compile(r"(?:300\d{6}|https?://vocab\.getty\.edu/(?:page/)?aat/300\d{6})"),
    "tgn": re.compile(r"(?:[1-9]\d{6}|https?://vocab\.getty\.edu/(?:page/)?tgn/[1-9]\d{6})"),
    "wikidata": re.compile(r"(?:Q[1-9]\d*|https?://(?:www\.)?wikidata\.org/(?:entity|wiki)/Q[1-9]\d*)"),
    # CAIP-19: chain ID / asset namespace : asset reference, with an optional token ID.
    "caip19": re.compile(
        r"[-a-z0-9]{3,8}:[-_a-zA-Z0-9]{1,32}/[-a-z0-9]{3,8}:[-.%a-zA-Z0-9]{1,128}(?:/[-.%a-zA-Z0-9]{1,78})?"
    ),
}

# A reference given as a URI on one of these hosts names an authority record, so its shape is
# checked too: `created_by[].agent` as a ULAN URI, an event's `where` as a TGN URI.
URI_SCHEMES = (
    ("ulan", re.compile(r"https?://vocab\.getty\.edu/(?:page/)?ulan/")),
    ("aat", re.compile(r"https?://vocab\.getty\.edu/(?:page/)?aat/")),
    ("tgn", re.compile(r"https?://vocab\.getty\.edu/(?:page/)?tgn/")),
    ("wikidata", re.compile(r"https?://(?:www\.)?wikidata\.org/")),
)

ENTITY_KINDS = ("work", "object", "edition", "token", "agent", "group", "place", "collection", "set",
                "program", "exhibition", "publication", "digital_object", "component", "environment",
                "physical_tag")
POLICY_KEYS = {"policy", "description", "authority", "classification", "token", "accession_number", "roles", "licence"}
# The schemes a classification term can be from (V1.2): a Getty AAT concept, a Wikidata item, or
# any other http or https URI.
TERM_SCHEMES = ("aat", "wikidata", "uri")
# The V1.2 fields that hold vocabulary terms: an entity body's three lists, and each agent role's
# role_classified_as.
TERM_FIELDS = ("classified_as", "materials", "techniques")
# Fields whose items are {agent, role} pairs, wherever a family's body has them.
AGENT_ROLE_FIELDS = ("created_by", "participants", "decided_by", "authors", "holders", "observer")
# The references a body may give as a URI, and so as an authority URI. A set's `members` are
# subject references, never URIs, so they are not among them.
REF_FIELDS = ("agent", "where", "source", "target", "ref", "objects")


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


def _refs(v):
    """Every string reference under a reference-holding field, at any depth of a body."""
    if isinstance(v, dict):
        for k, x in v.items():
            if k in REF_FIELDS and isinstance(x, str):
                yield k, x
            elif k in REF_FIELDS and isinstance(x, list):
                for i in x:
                    if isinstance(i, str):
                        yield k, i
            yield from _refs(x)
    elif isinstance(v, list):
        for x in v:
            yield from _refs(x)


def _agent_roles(body: dict):
    for field in AGENT_ROLE_FIELDS:
        items = body.get(field)
        items = items if isinstance(items, list) else [items] if isinstance(items, dict) else []
        for item in items:
            if isinstance(item, dict) and isinstance(item.get("role"), str):
                yield field, item["role"]


def _own_key(p) -> tuple | None:
    """A payload's own (record_type, local_id), when both are strings."""
    if isinstance(p, dict) and isinstance(p.get("subject"), dict):
        rt, lid = p.get("record_type"), p["subject"].get("local_id")
        if isinstance(rt, str) and isinstance(lid, str):
            return rt, lid
    return None


def term_scheme(uri: str) -> str:
    """The scheme of a vocabulary term URI: aat or wikidata when it has that scheme's shape, else uri."""
    for s in ("aat", "wikidata"):
        if shape_ok(s, uri):
            return s
    return "uri"


def aat_id(value: str) -> str | None:
    """The numeric ID of an AAT ID or URI, so its two forms compare equal."""
    return value.rsplit("/", 1)[-1] if isinstance(value, str) and shape_ok("aat", value) else None


def _terms(body: dict):
    """Every vocabulary term in a body, with the field that holds it (V1.2)."""
    for field in TERM_FIELDS:
        for t in body.get(field) or []:
            if isinstance(t, str):
                yield field, t
    for field in AGENT_ROLE_FIELDS:
        items = body.get(field)
        items = items if isinstance(items, list) else [items] if isinstance(items, dict) else []
        for item in items:
            if isinstance(item, dict):
                for t in item.get("role_classified_as") or []:
                    if isinstance(t, str):
                        yield f"{field} role_classified_as", t


def _key(ref) -> tuple | None:
    """A subject reference as (record_type, local_id), the key a release uses for its records."""
    if isinstance(ref, dict) and isinstance(ref.get("record_type"), str) and isinstance(ref.get("local_id"), str):
        return ref["record_type"], ref["local_id"]
    return None


def accessioned(payloads: list) -> tuple[set, set]:
    """The entities an `accession` decision with outcome `accessioned` names in `about`, with the
    members of any set it names, and the names the given payloads do not hold."""
    by_key = {}
    for p in payloads:
        k = _own_key(p)
        if k is not None:
            by_key[k] = p
    named, missing = set(), set()
    for p in payloads:
        if not isinstance(p, dict) or p.get("record_type") != "PRV_DECISION" or p.get("kind") != "accession":
            continue
        body = p.get("body") if isinstance(p.get("body"), dict) else {}
        if body.get("outcome") != "accessioned":
            continue
        about = p.get("about")
        for a in about if isinstance(about, list) else []:
            k = _key(a.get("ref")) if isinstance(a, dict) else None
            if k is None or k[0] != "PRV_ENTITY":
                continue
            named.add(k)
            target = by_key.get(k)
            if target is None:
                missing.add(k)
            elif target.get("kind") == "set" and isinstance(target.get("body"), dict) \
                    and isinstance(target["body"].get("members"), list):
                for m in target["body"]["members"]:
                    mk = _key(m)
                    if mk is not None and mk[0] == "PRV_ENTITY":
                        named.add(mk)
                        if mk not in by_key:
                            missing.add(mk)
    return named, missing


def check_payload(p, policy: dict, accessioned_keys: set | None = None) -> list[tuple[str, str]]:
    """The findings for one payload under a loaded policy. A sealed or malformed payload gives
    none: its body is not there to read."""
    out: list[tuple[str, str]] = []
    if not isinstance(p, dict) or not isinstance(p.get("body"), dict):
        return out
    body, rt, kind = p["body"], p.get("record_type"), p.get("kind")
    if not isinstance(kind, str):
        kind = None
    raw = body.get("identifiers")
    # Only {scheme, value} pairs of strings count; the schema check reports anything else.
    ids = [i for i in (raw if isinstance(raw, list) else [])
           if isinstance(i, dict) and isinstance(i.get("scheme"), str) and isinstance(i.get("value"), str)]
    # A scheme counts only with a well-formed value: a malformed ULAN ID is no ULAN ID.
    schemes = {i["scheme"] for i in ids if i["scheme"] not in SHAPES or shape_ok(i["scheme"], i["value"])}

    # Shapes: every identifier and authority URI of a recognized scheme.
    for i in ids:
        s, v = i.get("scheme"), i.get("value")
        if s in SHAPES and not shape_ok(s, v):
            out.append(("VOCAB_ID_SHAPE", f"identifier {s} {v!r} is not a {s} ID"))
    for field, uri in list(_refs(body)) + list(_terms(body)):
        for s, host in URI_SCHEMES:
            if host.match(uri) and not shape_ok(s, uri):
                out.append(("VOCAB_ID_SHAPE", f"{field} {uri!r} is not a {s} URI"))

    if rt == "PRV_ENTITY":
        need = policy.get("authority", {}).get(kind)
        if need and not schemes & set(need):
            out.append(("VOCAB_AUTHORITY", f"{kind} has no {' or '.join(need)} identifier"))
        want = policy.get("classification", {}).get(kind)
        if want:
            have = {term_scheme(t) for t in body.get("classified_as") or [] if isinstance(t, str)}
            if not have & set(want):
                out.append(("VOCAB_CLASSIFICATION", f"{kind} has no {' or '.join(want)} term in classified_as"))
        tok = policy.get("token")
        if tok and kind in tok["kinds"] and "caip19" not in schemes:
            out.append(("VOCAB_TOKEN", f"{kind} has no caip19 token identifier"))
        acc = policy.get("accession_number")
        key = _own_key(p)
        if acc is not None and accessioned_keys and key in accessioned_keys:
            numbers = [i["value"] for i in ids if i["scheme"] == "accession_number"]
            if not numbers:
                out.append(("VOCAB_ACCESSION", f"accessioned {kind} has no accession_number identifier"))
            elif "pattern" in acc:
                for n in numbers:
                    if not re.fullmatch(acc["pattern"], n):
                        out.append(("VOCAB_ACCESSION", f"accession number {n!r} does not match the policy's pattern"))

    roles = policy.get("roles")
    if roles:
        for field, role in _agent_roles(body):
            if role not in roles:
                out.append(("VOCAB_ROLE", f"{field} role {role!r} is not in the policy's role list"))
        # A role that also carries terms (V1.2) carries the AAT concept the policy maps it to.
        for field in AGENT_ROLE_FIELDS:
            items = body.get(field)
            items = items if isinstance(items, list) else [items] if isinstance(items, dict) else []
            for item in items:
                if not isinstance(item, dict) or not isinstance(item.get("role_classified_as"), list):
                    continue
                want = aat_id(roles.get(item.get("role")) or "")
                have = {aat_id(t) for t in item["role_classified_as"]}
                if want and want not in have:
                    out.append(("VOCAB_ROLE", f"{field} role {item.get('role')!r} is classified without AAT {want}, "
                                              f"the concept the policy maps it to"))

    lic = policy.get("licence")
    if lic and rt == "PRV_RIGHTS" and kind == "licence":
        licence = body.get("licence")
        uri = licence.get("uri") if isinstance(licence, dict) else None
        if not isinstance(uri, str):
            out.append(("VOCAB_LICENCE", "licence has no uri"))
        elif not any(uri.startswith(prefix) for prefix in lic):
            out.append(("VOCAB_LICENCE", f"licence uri {uri!r} is not under {', '.join(lic)}"))
    return out


def check_payloads(payloads: list, policy: dict) -> tuple[list[list[tuple[str, str]]], set]:
    """Findings for each payload, in order, with the accession check resolved across all of them,
    and the accessioned names the payloads do not hold."""
    named, missing = accessioned(payloads) if policy.get("accession_number") is not None else (set(), set())
    return [check_payload(p, policy, named) for p in payloads], missing


def load_policy_file(path) -> dict:
    with open(path, encoding="utf-8") as fh:
        return load_policy(json.load(fh))
