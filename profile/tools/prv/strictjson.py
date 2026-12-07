# SPDX-License-Identifier: Apache-2.0
"""The JSON parser the profile tools read untrusted JSON with: record files, and the JWS headers
and WebAuthn client data a signature carries."""

from __future__ import annotations

import json
import math
import re

# A surrogate code point left in a decoded str is a lone one: the decoder joins an escaped pair
# into one code point. UTF-8 cannot encode it, and I-JSON (RFC 7493, section 2.1) forbids it.
_SURROGATE = re.compile("[\ud800-\udfff]")


def _no_duplicates(pairs):
    out, dup = {}, set()
    for k, v in pairs:  # one pass, so a hostile object with many repeated names costs linear time
        if k in out:
            dup.add(k)
        out[k] = v
    if dup:
        raise ValueError(f"duplicate member names: {sorted(dup)}")
    return out


def _no_constant(name):
    raise ValueError(f"{name} is not JSON")


def _finite(token: str) -> float:
    value = float(token)
    if math.isinf(value):  # such as 1e400, which a 64-bit float cannot hold
        raise ValueError(f"the number {token[:40]} is out of the range of a 64-bit float")
    return value


def _lone_surrogate(value) -> bool:
    stack = [value]
    while stack:  # a loop, so deep nesting costs no recursion
        v = stack.pop()
        if isinstance(v, str):
            if _SURROGATE.search(v):
                return True
        elif isinstance(v, dict):
            stack.extend(v)
            stack.extend(v.values())
        elif isinstance(v, list):
            stack.extend(v)
    return False


def loads(text: str):
    """Parse JSON, refusing what I-JSON (RFC 7493) refuses: duplicate member names, NaN or
    Infinity, a number too large for a 64-bit float, such as 1e400, and a lone surrogate in a
    string or a member name. An integer token stays a Python int of any size, and a token with a
    fraction or an exponent becomes a float, so the number rule can see what the document wrote."""
    value = json.loads(text, object_pairs_hook=_no_duplicates, parse_constant=_no_constant, parse_float=_finite)
    if _lone_surrogate(value):
        raise ValueError("a string or a member name holds a lone surrogate, which UTF-8 cannot encode")
    return value
