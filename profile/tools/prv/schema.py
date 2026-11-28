# SPDX-License-Identifier: Apache-2.0
"""A JSON Schema 2020-12 validator for the subset of keywords the profile's schemas use.

A schema that uses any other keyword is refused, so a schema cannot silently mean more than this
checker enforces. `format` is not used; dates are checked by `pattern`."""

from __future__ import annotations

import re

SUPPORTED = {
    "$schema", "$id", "$defs", "$ref", "$comment", "title", "description",
    "type", "const", "enum", "pattern", "minLength", "maxLength", "minimum", "maximum",
    "properties", "required", "additionalProperties", "propertyNames", "minProperties",
    "items", "minItems", "maxItems", "uniqueItems",
    "allOf", "anyOf", "oneOf", "not", "if", "then", "dependentRequired",
}

_TYPES = {
    "object": lambda v: isinstance(v, dict),
    "array": lambda v: isinstance(v, list),
    "string": lambda v: isinstance(v, str),
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "boolean": lambda v: isinstance(v, bool),
    "null": lambda v: v is None,
}


def _ecma_pattern(pattern: str) -> re.Pattern:
    """A JSON Schema pattern as Python reads it with ECMA-262 meaning. In Python, `$` also
    matches before a final newline, so "abc\\n" would pass "^abc$"; ECMA-262 `$` matches only at
    the end of the input. Each `$` outside a character class becomes `\\Z`. Patterns stay
    unanchored unless they anchor themselves, as JSON Schema requires."""
    out, i, in_class = [], 0, False
    while i < len(pattern):
        c = pattern[i]
        if c == "\\":
            out.append(pattern[i:i + 2])
            i += 2
            continue
        if in_class:
            in_class = c != "]"
        elif c == "[":
            in_class = True
        elif c == "$":
            c = r"\Z"
        out.append(c)
        i += 1
    return re.compile("".join(out))


_PATTERNS: dict[str, re.Pattern] = {}


def _matches(pattern: str, s: str) -> bool:
    if pattern not in _PATTERNS:
        _PATTERNS[pattern] = _ecma_pattern(pattern)
    return _PATTERNS[pattern].search(s) is not None


def _json_key(v):
    """A hashable form of a JSON value under JSON Schema equality: booleans are never numbers,
    1 and 1.0 are the same number, and object member order does not count."""
    if isinstance(v, bool) or v is None or isinstance(v, str):
        return (type(v).__name__, v)
    if isinstance(v, (int, float)):
        return ("number", int(v) if isinstance(v, float) and v.is_integer() else v)
    if isinstance(v, list):
        return ("array", tuple(_json_key(x) for x in v))
    if isinstance(v, dict):
        return ("object", tuple(sorted((k, _json_key(x)) for k, x in v.items())))
    raise TypeError(f"not a JSON value: {v!r}")


def json_equal(a, b) -> bool:
    return _json_key(a) == _json_key(b)


# Diagnostics name a place and a value in untrusted input, so both are shortened before they are
# built into a message: a path keeps at most MAX_PATH characters and a member name or a shown value
# at most MAX_SHOWN. Building a child's path then costs a bounded amount whatever the input holds.
MAX_PATH = 240
MAX_SHOWN = 64


def _clip(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    head = limit * 2 // 3
    return f"{text[:head]}…{text[len(text) - (limit - head - 1):]}"


def child_path(path: str, key) -> str:
    """The path of member `key` (a string) or item `key` (an int) of the value at `path`, shortened
    to MAX_PATH characters with the member name shortened to MAX_SHOWN."""
    seg = f"[{key}]" if isinstance(key, int) else f".{_clip(key, MAX_SHOWN)}"
    return _clip(path + seg, MAX_PATH)


def show(v) -> str:
    """A short, bounded rendering of a JSON value for a diagnostic. A long string is cut, an object
    or array is named by its size, and an integer too long to print is named by its bit length."""
    if isinstance(v, str):
        if len(v) <= MAX_SHOWN:
            return repr(v)
        return f"{repr(v[:MAX_SHOWN])}… ({len(v)} characters)"
    if isinstance(v, dict):
        return f"an object of {len(v)} members"
    if isinstance(v, list):
        return f"an array of {len(v)} items"
    if isinstance(v, int) and not isinstance(v, bool) and v.bit_length() > 200:
        return f"an integer of {v.bit_length()} bits"
    return _clip(repr(v), MAX_SHOWN)


class _Enough(Exception):
    """Raised inside a validation once it has collected the errors it was asked for."""


def check_keywords(schema, path="#") -> list[str]:
    """Every keyword the validator would ignore, as a list of paths."""
    bad = []
    if isinstance(schema, dict):
        for k, v in schema.items():
            if k not in SUPPORTED:
                bad.append(f"{path}/{k}")
            if k in ("properties", "$defs"):
                for name, sub in v.items():
                    bad += check_keywords(sub, f"{path}/{k}/{name}")
            elif k in ("items", "additionalProperties", "propertyNames", "not", "if", "then"):
                bad += check_keywords(v, f"{path}/{k}")
            elif k in ("allOf", "anyOf", "oneOf"):
                for i, sub in enumerate(v):
                    bad += check_keywords(sub, f"{path}/{k}/{i}")
    return bad


class Validator:
    """Validates a JSON value against a schema of the SUPPORTED keywords.

    `errors` lists at most `limit` messages and stops collecting there. Where only the verdict
    counts (a branch of anyOf, oneOf, not or if), the validation stops at the first error, so a
    branch costs at most one walk of the value."""

    def __init__(self, root: dict):
        self.root = root

    def _resolve(self, ref: str):
        if not ref.startswith("#/"):
            raise ValueError(f"only local $ref is supported: {ref}")
        node = self.root
        for part in ref[2:].split("/"):
            node = node[part]
        return node

    def errors(self, inst, schema=None, path="$", limit: int | None = None) -> list[str]:
        out: list[str] = []
        try:
            self._errs(inst, self.root if schema is None else schema, path, out, limit)
        except _Enough:
            pass
        return out

    def valid(self, inst, schema=None, path="$") -> bool:
        return not self.errors(inst, schema, path, limit=1)

    def _errs(self, inst, s, path, out: list[str], limit: int | None):
        def add(msg: str):
            out.append(msg)
            if limit is not None and len(out) >= limit:
                raise _Enough

        if s is True:
            return
        if s is False:
            add(f"{path}: not allowed")
            return
        if "$ref" in s:
            self._errs(inst, self._resolve(s["$ref"]), path, out, limit)
        if "type" in s:
            types = s["type"] if isinstance(s["type"], list) else [s["type"]]
            if not any(_TYPES[t](inst) for t in types):
                add(f"{path}: expected {'/'.join(types)}")
                return
        if "const" in s and not json_equal(inst, s["const"]):
            add(f"{path}: must be {s['const']!r}")
        if "enum" in s and not any(json_equal(inst, e) for e in s["enum"]):
            add(f"{path}: {show(inst)} is not one of {s['enum']}")
        if isinstance(inst, str):
            if "pattern" in s and not _matches(s["pattern"], inst):
                add(f"{path}: {show(inst)} does not match {s['pattern']}")
            if len(inst) < s.get("minLength", 0):
                add(f"{path}: shorter than {s['minLength']}")
            if "maxLength" in s and len(inst) > s["maxLength"]:
                add(f"{path}: longer than {s['maxLength']}")
        if _TYPES["number"](inst):
            if "minimum" in s and inst < s["minimum"]:
                add(f"{path}: below {s['minimum']}")
            if "maximum" in s and inst > s["maximum"]:
                add(f"{path}: above {s['maximum']}")
        if isinstance(inst, dict):
            for r in s.get("required", []):
                if r not in inst:
                    add(f"{path}: missing {r}")
            if len(inst) < s.get("minProperties", 0):
                add(f"{path}: fewer than {s['minProperties']} properties")
            props = s.get("properties", {})
            for k, v in inst.items():
                if k in props:
                    self._errs(v, props[k], child_path(path, k), out, limit)
                elif "additionalProperties" in s:
                    self._errs(v, s["additionalProperties"], child_path(path, k), out, limit)
                if "propertyNames" in s:
                    self._errs(k, s["propertyNames"], _clip(f"{path}[{show(k)}]", MAX_PATH), out, limit)
            for k, deps in s.get("dependentRequired", {}).items():
                if k in inst:
                    for d in deps:
                        if d not in inst:
                            add(f"{path}: {k} requires {d}")
        if isinstance(inst, list):
            if len(inst) < s.get("minItems", 0):
                add(f"{path}: fewer than {s['minItems']} items")
            if "maxItems" in s and len(inst) > s["maxItems"]:
                add(f"{path}: more than {s['maxItems']} items")
            if s.get("uniqueItems") and len({_json_key(i) for i in inst}) != len(inst):
                add(f"{path}: items are not unique")
            if "items" in s:
                for i, v in enumerate(inst):
                    self._errs(v, s["items"], child_path(path, i), out, limit)
        for sub in s.get("allOf", []):
            self._errs(inst, sub, path, out, limit)
        if "anyOf" in s and not any(self.valid(inst, sub, path) for sub in s["anyOf"]):
            add(f"{path}: matches none of anyOf")
        if "oneOf" in s:
            n = sum(1 for sub in s["oneOf"] if self.valid(inst, sub, path))
            if n != 1:
                add(f"{path}: matches {n} of oneOf, expected 1")
        if "not" in s and self.valid(inst, s["not"], path):
            add(f"{path}: matches a forbidden form")
        if "if" in s and "then" in s and self.valid(inst, s["if"], path):
            self._errs(inst, s["then"], path, out, limit)
