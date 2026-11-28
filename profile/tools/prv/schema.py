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
    def __init__(self, root: dict):
        self.root = root

    def _resolve(self, ref: str):
        if not ref.startswith("#/"):
            raise ValueError(f"only local $ref is supported: {ref}")
        node = self.root
        for part in ref[2:].split("/"):
            node = node[part]
        return node

    def errors(self, inst, schema=None, path="$") -> list[str]:
        s = self.root if schema is None else schema
        if s is True:
            return []
        if s is False:
            return [f"{path}: not allowed"]
        out: list[str] = []
        if "$ref" in s:
            out += self.errors(inst, self._resolve(s["$ref"]), path)
        if "type" in s:
            types = s["type"] if isinstance(s["type"], list) else [s["type"]]
            if not any(_TYPES[t](inst) for t in types):
                return out + [f"{path}: expected {'/'.join(types)}"]
        if "const" in s and not json_equal(inst, s["const"]):
            out.append(f"{path}: must be {s['const']!r}")
        if "enum" in s and not any(json_equal(inst, e) for e in s["enum"]):
            out.append(f"{path}: {inst!r} is not one of {s['enum']}")
        if isinstance(inst, str):
            if "pattern" in s and not _matches(s["pattern"], inst):
                out.append(f"{path}: {inst!r} does not match {s['pattern']}")
            if len(inst) < s.get("minLength", 0):
                out.append(f"{path}: shorter than {s['minLength']}")
            if "maxLength" in s and len(inst) > s["maxLength"]:
                out.append(f"{path}: longer than {s['maxLength']}")
        if _TYPES["number"](inst):
            if "minimum" in s and inst < s["minimum"]:
                out.append(f"{path}: below {s['minimum']}")
            if "maximum" in s and inst > s["maximum"]:
                out.append(f"{path}: above {s['maximum']}")
        if isinstance(inst, dict):
            for r in s.get("required", []):
                if r not in inst:
                    out.append(f"{path}: missing {r}")
            if len(inst) < s.get("minProperties", 0):
                out.append(f"{path}: fewer than {s['minProperties']} properties")
            props = s.get("properties", {})
            for k, v in inst.items():
                if k in props:
                    out += self.errors(v, props[k], f"{path}.{k}")
                elif "additionalProperties" in s:
                    out += self.errors(v, s["additionalProperties"], f"{path}.{k}")
                if "propertyNames" in s:
                    out += self.errors(k, s["propertyNames"], f"{path}[{k!r}]")
            for k, deps in s.get("dependentRequired", {}).items():
                if k in inst:
                    for d in deps:
                        if d not in inst:
                            out.append(f"{path}: {k} requires {d}")
        if isinstance(inst, list):
            if len(inst) < s.get("minItems", 0):
                out.append(f"{path}: fewer than {s['minItems']} items")
            if "maxItems" in s and len(inst) > s["maxItems"]:
                out.append(f"{path}: more than {s['maxItems']} items")
            if s.get("uniqueItems") and len({_json_key(i) for i in inst}) != len(inst):
                out.append(f"{path}: items are not unique")
            if "items" in s:
                for i, v in enumerate(inst):
                    out += self.errors(v, s["items"], f"{path}[{i}]")
        for sub in s.get("allOf", []):
            out += self.errors(inst, sub, path)
        if "anyOf" in s and not any(not self.errors(inst, sub, path) for sub in s["anyOf"]):
            out.append(f"{path}: matches none of anyOf")
        if "oneOf" in s:
            n = sum(1 for sub in s["oneOf"] if not self.errors(inst, sub, path))
            if n != 1:
                out.append(f"{path}: matches {n} of oneOf, expected 1")
        if "not" in s and not self.errors(inst, s["not"], path):
            out.append(f"{path}: matches a forbidden form")
        if "if" in s and not self.errors(inst, s["if"], path) and "then" in s:
            out += self.errors(inst, s["then"], path)
        return out
