# SPDX-License-Identifier: Apache-2.0
"""The small part of the Solidity ABI the bootstrap needs: calls whose arguments are `string`,
`bytes`, or the static tuple `(uint16,bytes32,bytes32)` (the registry's `HashRef`)."""

from __future__ import annotations

from .crypto import keccak256


def _word(n: int) -> bytes:
    return n.to_bytes(32, "big")


def _dyn(b: bytes) -> bytes:
    return _word(len(b)) + b + b"\x00" * ((-len(b)) % 32)


def encode_call(signature: str, args: list) -> bytes:
    """`args` items: str (string), bytes (bytes), or a 3-tuple (int, bytes32, bytes32) (HashRef)."""
    head, tail = [], b""
    static_words = sum(3 if isinstance(a, tuple) else 1 for a in args)
    offset = 32 * static_words
    for a in args:
        if isinstance(a, tuple):
            alg, digest, canon = a
            # Checked with a raise, not an assert, which python -O removes.
            if not (isinstance(alg, int) and 0 <= alg <= 0xFFFF):
                raise ValueError(f"a HashRef algorithm is a uint16, from 0 to 65535, not {alg!r}")
            if len(digest) != 32 or len(canon) != 32:
                raise ValueError(f"a HashRef digest and canonicalization ID are 32 bytes each, "
                                 f"not {len(digest)} and {len(canon)}")
            head.append(_word(alg) + digest + canon)
        else:
            data = a.encode() if isinstance(a, str) else a
            head.append(_word(offset + len(tail)))
            tail += _dyn(data)
    return keccak256(signature.encode())[:4] + b"".join(head) + tail
