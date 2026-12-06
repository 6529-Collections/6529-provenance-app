# SPDX-License-Identifier: Apache-2.0
"""The JSON parser the profile tools read untrusted JSON with: record files, and the JWS headers
and WebAuthn client data a signature carries."""

from __future__ import annotations

import json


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


def loads(text: str):
    """Parse JSON, refusing duplicate member names (I-JSON, RFC 7493) and NaN or Infinity. An
    integer token stays a Python int of any size, and a token with a fraction or an exponent
    becomes a float, so the number rule can see what the document wrote."""
    return json.loads(text, object_pairs_hook=_no_duplicates, parse_constant=_no_constant)
