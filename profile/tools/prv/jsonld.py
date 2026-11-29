# SPDX-License-Identifier: Apache-2.0
"""Structural checks of the profile's JSON-LD context (docs/json-ld.md). Standard library only.

They check what a JSON-LD 1.1 processor would refuse or silently misread in a context: unknown
keywords, a compact IRI whose prefix is not a prefix, a term that shadows a prefix, an unknown
`@type` or `@container`, a field of its version's schemas with no term, and a term whose
container is not the one the profile gives it, such as a set's `members` as an RDF list. They do
not run JSON-LD expansion; a processor does that."""

from __future__ import annotations

import re

KEYWORDS = {"@base", "@container", "@context", "@direction", "@graph", "@id", "@import", "@included",
            "@index", "@json", "@language", "@list", "@nest", "@none", "@prefix", "@propagate",
            "@protected", "@reverse", "@set", "@type", "@value", "@version", "@vocab"}
TERM_KEYS = {"@id", "@type", "@container", "@context", "@language", "@reverse", "@protected", "@prefix",
             "@nest", "@index", "@direction"}
TYPE_KEYWORDS = {"@id", "@vocab", "@json", "@none"}
CONTAINERS = {"@list", "@set", "@language", "@index", "@id", "@type", "@graph"}
ABSOLUTE = re.compile(r"[a-zA-Z][a-zA-Z0-9+.-]*:[^\s]*")
GEN_DELIM = (":", "/", "?", "#", "[", "]", "@")


def _prefixes(ctx: dict, outer: dict) -> dict:
    """Terms that can act as a prefix: a simple definition holding an absolute IRI that ends in a
    gen-delim character (JSON-LD 1.1, Create Term Definition)."""
    out = dict(outer)
    for k, v in ctx.items():
        if k.startswith("@"):
            continue
        if isinstance(v, str) and not v.startswith("@") and ABSOLUTE.fullmatch(v) and v.endswith(GEN_DELIM) \
                and "/" in v.split(":", 1)[1]:
            out[k] = v
        elif k in out:
            del out[k]  # redefined as something that is not a prefix: it shadows the outer one
    return out


def _iri_problem(value: str, prefixes: dict, where: str) -> str | None:
    if value.startswith("@"):
        return None if value in KEYWORDS else f"{where}: {value!r} is not a JSON-LD keyword"
    if ":" not in value:
        return f"{where}: {value!r} is neither an IRI nor a compact IRI"
    prefix, suffix = value.split(":", 1)
    if suffix.startswith("//"):
        return None if ABSOLUTE.fullmatch(value) else f"{where}: {value!r} is not an absolute IRI"
    if prefix in prefixes:
        return None
    return f"{where}: {value!r} uses prefix {prefix!r}, which this context does not define as a prefix"


def context_problems(doc, fields: set | None = None) -> list[str]:
    """What is wrong with a context document `{"@context": {...}}`; empty when nothing is. Every
    field in `fields` needs a term at the top of the context, even one a scoped context redefines,
    so a field name means something wherever it appears."""
    if not isinstance(doc, dict) or set(doc) != {"@context"} or not isinstance(doc["@context"], dict):
        return ['the document is {"@context": {...}} and nothing else']
    ctx = doc["@context"]
    out = []
    if ctx.get("@version") != 1.1:
        out.append('"@version" is 1.1, which @json and scoped contexts need')
    vocab = ctx.get("@vocab")
    if vocab is not None and not (isinstance(vocab, str) and ABSOLUTE.fullmatch(vocab)):
        out.append('"@vocab" is an absolute IRI')
    out += _body_problems(ctx, {}, "@context", top=True)
    if fields is not None:
        missing = sorted(f for f in fields if f not in ctx)
        if missing:
            out.append(f"schema fields with no term: {missing}")
    return out


def _body_problems(ctx: dict, outer_prefixes: dict, where: str, top: bool = False) -> list[str]:
    out = []
    prefixes = _prefixes(ctx, outer_prefixes)
    for k, v in ctx.items():
        at = f"{where}.{k}"
        if k.startswith("@"):
            if k not in (("@version", "@vocab") if top else ()):
                out.append(f"{at}: keyword {k!r} is not used here")
            continue
        if isinstance(v, str):
            if k in prefixes:
                continue
            p = _iri_problem(v, prefixes, at)
            if p:
                out.append(p)
            continue
        if not isinstance(v, dict):
            out.append(f"{at}: a term is a string or an object")
            continue
        unknown = set(v) - TERM_KEYS
        if unknown:
            out.append(f"{at}: unknown keys {sorted(unknown)}")
        if "@id" in v:
            p = _iri_problem(v["@id"], prefixes, f"{at}.@id") if isinstance(v["@id"], str) else f"{at}.@id: a string"
            if p:
                out.append(p)
        t = v.get("@type")
        if t is not None and not (isinstance(t, str) and (t in TYPE_KEYWORDS or not _iri_problem(t, prefixes, at))):
            out.append(f"{at}.@type: {t!r} is not @id, @vocab, @json, @none or an IRI")
        c = v.get("@container")
        cs = c if isinstance(c, list) else [c] if c is not None else []
        if any(x not in CONTAINERS for x in cs):
            out.append(f"{at}.@container: {c!r} is not a JSON-LD container")
        if "@context" in v:
            sub = v["@context"]
            if not isinstance(sub, dict):
                out.append(f"{at}.@context: an object")
            else:
                out += _body_problems(sub, prefixes, f"{at}.@context")
    return out


def container_problems(doc, expect: dict) -> list[str]:
    """Each term in `expect` is defined at the top of the context with the container it maps to.
    With `@set` each array item gets its own triple; with `@list` the array becomes one RDF list,
    so the property's one triple points to the list's head."""
    ctx = doc.get("@context") if isinstance(doc, dict) else None
    if not isinstance(ctx, dict):
        return ['the document is {"@context": {...}}']
    out = []
    for term, want in expect.items():
        d = ctx.get(term)
        got = d.get("@container") if isinstance(d, dict) else None
        if got != want:
            out.append(f"{term}: container {got!r}, expected {want!r}")
    return out
