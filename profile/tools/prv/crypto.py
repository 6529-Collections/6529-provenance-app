# SPDX-License-Identifier: Apache-2.0
"""Keccak-256, SHA-256 helpers, raw CIDv1, and secp256k1 public-key recovery, in the standard
library only. Ethereum's Keccak-256 is the original Keccak padding (0x01), not SHA3-256 (0x06),
so hashlib's sha3_256 cannot stand in for it."""

from __future__ import annotations

import base64
import hashlib
import re

_RC = [
    0x0000000000000001, 0x0000000000008082, 0x800000000000808A, 0x8000000080008000,
    0x000000000000808B, 0x0000000080000001, 0x8000000080008081, 0x8000000000008009,
    0x000000000000008A, 0x0000000000000088, 0x0000000080008009, 0x000000008000000A,
    0x000000008000808B, 0x800000000000008B, 0x8000000000008089, 0x8000000000008003,
    0x8000000000008002, 0x8000000000000080, 0x000000000000800A, 0x800000008000000A,
    0x8000000080008081, 0x8000000000008080, 0x0000000080000001, 0x8000000080008008,
]
_ROT = [
    [0, 36, 3, 41, 18], [1, 44, 10, 45, 2], [62, 6, 43, 15, 61],
    [28, 55, 25, 21, 56], [27, 20, 39, 8, 14],
]
_M = (1 << 64) - 1


def _rol(x: int, n: int) -> int:
    return ((x << n) | (x >> (64 - n))) & _M if n else x


def _f(a: list[list[int]]) -> None:
    for rc in _RC:
        c = [a[x][0] ^ a[x][1] ^ a[x][2] ^ a[x][3] ^ a[x][4] for x in range(5)]
        d = [c[(x - 1) % 5] ^ _rol(c[(x + 1) % 5], 1) for x in range(5)]
        for x in range(5):
            for y in range(5):
                a[x][y] ^= d[x]
        b = [[0] * 5 for _ in range(5)]
        for x in range(5):
            for y in range(5):
                b[y][(2 * x + 3 * y) % 5] = _rol(a[x][y], _ROT[x][y])
        for x in range(5):
            for y in range(5):
                a[x][y] = b[x][y] ^ ((~b[(x + 1) % 5][y]) & b[(x + 2) % 5][y])
        a[0][0] ^= rc


def keccak256(data: bytes) -> bytes:
    rate = 136
    msg = bytearray(data) + b"\x01"
    msg += b"\x00" * ((-len(msg)) % rate)
    msg[-1] |= 0x80
    a = [[0] * 5 for _ in range(5)]
    for off in range(0, len(msg), rate):
        block = msg[off:off + rate]
        for i in range(rate // 8):
            a[i % 5][i // 5] ^= int.from_bytes(block[8 * i:8 * i + 8], "little")
        _f(a)
    out = b"".join(a[i % 5][i // 5].to_bytes(8, "little") for i in range(4))
    return out


def sha256(data: bytes) -> bytes:
    return hashlib.sha256(data).digest()


def hex0x(b: bytes) -> str:
    return "0x" + b.hex()


def raw_cid_bytes(data: bytes) -> bytes:
    """CIDv1, raw codec (0x55), sha2-256 multihash: the form the registry stores for one block."""
    return b"\x01\x55\x12\x20" + sha256(data)


def raw_cid_from_sha256(digest: bytes) -> str:
    """The base32 raw CIDv1 string (`bafkrei...`) of the bytes whose SHA-256 is `digest`."""
    return "b" + base64.b32encode(b"U " + digest).decode().lower().rstrip("=")


def raw_cid_string(data: bytes) -> str:
    """The raw CIDv1 of `data` as a base32 multibase string."""
    return raw_cid_from_sha256(sha256(data))


MIN_CID_BYTES = 34
MAX_CID_BYTES = 64
# The longest CID text the TypeScript package's parseCidV1 reads: 0x and the hex of 64 bytes.
MAX_CID_TEXT = 2 + 2 * MAX_CID_BYTES
_B32 = "abcdefghijklmnopqrstuvwxyz234567"
_B32_TEXT = re.compile(r"b[a-z2-7]+")


def _varint(b: bytes, i: int) -> tuple[int, int]:
    """A multiformats unsigned varint at b[i:], at most 9 bytes and minimally encoded."""
    value = shift = 0
    for j in range(i, min(len(b), i + 9)):
        value += (b[j] & 0x7F) << shift
        if b[j] & 0x80 == 0:
            if b[j] == 0 and j > i:
                raise ValueError("a varint is not minimally encoded")
            return value, j + 1
        shift += 7
    raise ValueError("a varint is truncated")


def cid_text_problem(text) -> str | None:
    """Why `text` is not lowercase base32 text (multibase prefix `b`) of a CIDv1 the registry would
    hold, or None when it is. The text decodes to whole bytes with no bits left over: version 1, a
    codec, and a multihash whose length is its digest's, 32 bytes for SHA-256 and Keccak-256, with
    every varint minimal; 34 to 64 bytes in all. It is the TypeScript package's file index rule:
    the same pattern and then parseCidV1, which vectors/file-index-cid.json checks in both."""
    if not isinstance(text, str) or not _B32_TEXT.fullmatch(text):
        return "not lowercase base32 CIDv1 text"
    if len(text) > MAX_CID_TEXT:
        return f"{len(text)} characters is longer than any CID the registry holds"
    out = bytearray()
    buf = bits = 0
    for ch in text[1:]:
        buf = (buf << 5) | _B32.index(ch)
        bits += 5
        if bits >= 8:
            out.append((buf >> (bits - 8)) & 0xFF)
            bits -= 8
        buf &= (1 << bits) - 1
    if bits >= 5 or buf:
        return "the base32 text does not end on a byte boundary"
    if not out or out[0] != 0x01:
        return "base32 text is a CIDv1, but it does not decode to version 1"
    try:
        _, a = _varint(out, 0)
        _, b = _varint(out, a)
        hash_code, c = _varint(out, b)
        length, d = _varint(out, c)
    except ValueError as e:
        return str(e)
    if d + length != len(out):
        return f"digest length {length} does not match {len(out) - d} bytes"
    if hash_code in (0x12, 0x1B) and length != 32:
        return f"a SHA-256 or Keccak-256 digest is 32 bytes, not {length}"
    if not MIN_CID_BYTES <= len(out) <= MAX_CID_BYTES:
        return f"the CID is {len(out)} bytes; the registry takes {MIN_CID_BYTES} to {MAX_CID_BYTES}"
    return None


def cid_string_to_bytes(cid: str) -> bytes:
    """The bytes of lowercase base32 CIDv1 text (multibase prefix `b`). Text in upper or mixed
    case, or whose unused last bits are not zero, is refused: it decodes to the bytes of another
    spelling, so two texts would name one CID."""
    if not cid.startswith("b"):
        raise ValueError("only base32 CIDv1 strings are supported")
    s = cid[1:]
    if not re.fullmatch(r"[a-z2-7]*", s):
        raise ValueError("base32 CIDv1 text is lowercase a to z and 2 to 7 after its b")
    out = base64.b32decode(s.upper() + "=" * ((-len(s)) % 8))
    if base64.b32encode(out).decode("ascii").rstrip("=").lower() != s:
        raise ValueError("the base32 text has bits left over after its last byte")
    return out


# secp256k1 --------------------------------------------------------------------------------------

_P = 2**256 - 2**32 - 977
_N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141
_G = (0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798,
      0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8)


def _add(p, q):
    if p is None:
        return q
    if q is None:
        return p
    if p[0] == q[0] and (p[1] + q[1]) % _P == 0:
        return None
    if p == q:
        lam = 3 * p[0] * p[0] * pow(2 * p[1], -1, _P) % _P
    else:
        lam = (q[1] - p[1]) * pow(q[0] - p[0], -1, _P) % _P
    x = (lam * lam - p[0] - q[0]) % _P
    return x, (lam * (p[0] - x) - p[1]) % _P


def _mul(k: int, p):
    r = None
    while k:
        if k & 1:
            r = _add(r, p)
        p = _add(p, p)
        k >>= 1
    return r


def recover_point(digest: bytes, r: int, s: int, recid: int) -> tuple[int, int] | None:
    """The secp256k1 public key that made the ECDSA signature (r, s) over the 32-byte `digest`,
    with recovery ID 0 to 3, or None. Any s from 1 to n - 1 is accepted; a caller that needs
    low-s checks it."""
    if recid not in (0, 1, 2, 3) or not (0 < r < _N) or not (0 < s < _N):
        return None
    x = r + _N if recid >= 2 else r
    if x >= _P:
        return None
    y2 = (pow(x, 3, _P) + 7) % _P
    y = pow(y2, (_P + 1) // 4, _P)
    if y * y % _P != y2:
        return None
    if y % 2 != recid % 2:
        y = _P - y
    e = int.from_bytes(digest, "big")
    rinv = pow(r, -1, _N)
    return _add(_mul(s * rinv % _N, (x, y)), _mul((-e * rinv) % _N, _G))


def compress_point(q: tuple[int, int]) -> bytes:
    return bytes([2 + (q[1] & 1)]) + q[0].to_bytes(32, "big")


def uncompressed_point(q: tuple[int, int]) -> bytes:
    return b"\x04" + q[0].to_bytes(32, "big") + q[1].to_bytes(32, "big")


def ecrecover(digest: bytes, sig: bytes) -> str | None:
    """The Ethereum address (lowercase, 0x-prefixed) that signed `digest` with the 65-byte
    signature r || s || v, or None when the signature is malformed or high-s."""
    if len(sig) != 65:
        return None
    r, s, v = int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:64], "big"), sig[64]
    if v >= 27:
        v -= 27
    if v not in (0, 1) or not (0 < r < _N) or not (0 < s <= _N // 2):
        return None
    q = recover_point(digest, r, s, v)
    if q is None:
        return None
    return "0x" + keccak256(uncompressed_point(q)[1:])[-20:].hex()
