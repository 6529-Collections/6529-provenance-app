# SPDX-License-Identifier: Apache-2.0
"""The V1.3 signature schemes that can be checked offline with the standard library
(docs/signature-schemes.md): Ed25519 (RFC 8032), Base58 and Base58Check, Bech32 (BIP 173),
RIPEMD-160, the minimal CBOR that a COSE_Sign1 needs (RFC 8949), and did:key Ed25519 keys.

Each `verify_*` function returns (verdict, message). The verdict is True when the signature
verifies, False when it does not or when the record's own fields disagree with each other, and
None when the record uses a form this module does not check, such as a P-256 key. A did:web
signature is checked against the key the record carries in public_key. The message says which."""

from __future__ import annotations

import base64
import hashlib
import re

from . import strictjson
from .crypto import compress_point, recover_point, uncompressed_point

# Ed25519 (RFC 8032, section 5.1) -----------------------------------------------------------------

_EP = 2**255 - 19
_EL = 2**252 + 27742317777372353535851937790883648493
_ED = -121665 * pow(121666, -1, _EP) % _EP
_EI = pow(2, (_EP - 1) // 4, _EP)


def _ed_add(p, q):
    a = (p[1] - p[0]) * (q[1] - q[0]) % _EP
    b = (p[1] + p[0]) * (q[1] + q[0]) % _EP
    c = 2 * p[3] * q[3] * _ED % _EP
    d = 2 * p[2] * q[2] % _EP
    e, f, g, h = b - a, d - c, d + c, b + a
    return e * f % _EP, g * h % _EP, f * g % _EP, e * h % _EP


def _ed_mul(k: int, p):
    q = (0, 1, 1, 0)
    while k:
        if k & 1:
            q = _ed_add(q, p)
        p = _ed_add(p, p)
        k >>= 1
    return q


def _ed_same(p, q) -> bool:
    return (p[0] * q[2] - q[0] * p[2]) % _EP == 0 and (p[1] * q[2] - q[1] * p[2]) % _EP == 0


def _ed_x(y: int, sign: int) -> int | None:
    if y >= _EP:
        return None  # RFC 8032 decoding refuses a y that is not reduced
    x2 = (y * y - 1) * pow(_ED * y * y + 1, -1, _EP) % _EP
    if x2 == 0:
        return None if sign else 0
    x = pow(x2, (_EP + 3) // 8, _EP)
    if (x * x - x2) % _EP:
        x = x * _EI % _EP
    if (x * x - x2) % _EP:
        return None
    return _EP - x if (x & 1) != sign else x


def _ed_point(b: bytes):
    if len(b) != 32:
        return None
    y = int.from_bytes(b, "little")
    sign, y = y >> 255, y & ((1 << 255) - 1)
    x = _ed_x(y, sign)
    return None if x is None else (x, y, 1, x * y % _EP)


_EG = _ed_point((4 * pow(5, -1, _EP) % _EP).to_bytes(32, "little"))


_ED_IDENTITY = (0, 1, 1, 0)


def ed25519_verify(public_key: bytes, message: bytes, signature: bytes) -> bool:
    """Ed25519 verification under the profile's rule (docs/signature-schemes.md, Ed25519):

    1. A and R decode canonically: y below p, and x = 0 only with the sign bit 0.
    2. S is below the group order L.
    3. A is not of small order: eight times it is not the identity. Such a key satisfies the
       cofactored equation for S = 0 and R the identity whatever the message, and no secret key
       stands behind it. R may be of small order.
    4. The cofactored equation [8][S]B = [8]R + [8][k]A of RFC 8032, section 5.1.7, holds, with
       k = SHA-512(R || A || message) mod L.

    On the twelve cases of ed25519-speccheck it accepts cases 2 to 5 and refuses 0, 1 and 6 to 11.
    It differs from ZIP 215, which accepts non-canonical encodings."""
    if len(public_key) != 32 or len(signature) != 64:
        return False
    a, r = _ed_point(public_key), _ed_point(signature[:32])
    s = int.from_bytes(signature[32:], "little")
    if a is None or r is None or s >= _EL or _ed_same(_ed_mul(8, a), _ED_IDENTITY):
        return False
    k = int.from_bytes(hashlib.sha512(signature[:32] + public_key + message).digest(), "little") % _EL
    return _ed_same(_ed_mul(8, _ed_mul(s, _EG)), _ed_mul(8, _ed_add(r, _ed_mul(k, a))))


# Encodings ---------------------------------------------------------------------------------------

B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
_B58_INDEX = {c: i for i, c in enumerate(B58_ALPHABET)}


def b58decode(text: str) -> bytes | None:
    if len(text) > 256:
        return None
    n = 0
    for c in text:
        if c not in _B58_INDEX:
            return None
        n = n * 58 + _B58_INDEX[c]
    body = n.to_bytes((n.bit_length() + 7) // 8, "big") if n else b""
    return b"\x00" * (len(text) - len(text.lstrip("1"))) + body


def b58check_decode(text: str, prefix: bytes) -> bytes | None:
    """The payload of a Base58Check string that starts with the bytes `prefix`, or None."""
    raw = b58decode(text)
    if raw is None or len(raw) < len(prefix) + 4:
        return None
    body, check = raw[:-4], raw[-4:]
    if hashlib.sha256(hashlib.sha256(body).digest()).digest()[:4] != check or not body.startswith(prefix):
        return None
    return body[len(prefix):]


def b64url_decode(text: str) -> bytes | None:
    """The bytes of unpadded Base64url text in its canonical form, or None. Text whose unused last
    bits are not zero is refused (RFC 4648, section 3.5, lets a decoder refuse it): it decodes to
    the same bytes as the canonical text, so one signature value would have several spellings, and
    readers that refuse them and readers that accept them would give two verdicts."""
    if not re.fullmatch(r"[A-Za-z0-9_-]*", text) or len(text) % 4 == 1:
        return None
    try:
        out = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except ValueError:
        return None
    return out if b64url_encode(out) == text else None


def b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


_BECH32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"


def _bech32_polymod(values) -> int:
    gen = (0x3B6A57B2, 0x26508E6D, 0x1EA119FA, 0x3D4233DD, 0x2A1462B3)
    chk = 1
    for v in values:
        top = chk >> 25
        chk = (chk & 0x1FFFFFF) << 5 ^ v
        for i in range(5):
            chk ^= gen[i] if (top >> i) & 1 else 0
    return chk


def segwit_v0_program(address: str, hrp: str) -> bytes | None:
    """The witness program of a version 0 Bech32 address (BIP 173) with this human-readable part,
    or None."""
    if address != address.lower() or not address.startswith(hrp + "1"):
        return None
    data = [_BECH32.find(c) for c in address[len(hrp) + 1:]]
    if len(data) < 7 or -1 in data:
        return None
    if _bech32_polymod([ord(c) >> 5 for c in hrp] + [0] + [ord(c) & 31 for c in hrp] + data) != 1:
        return None
    if data[0] != 0:
        return None
    acc, bits, out = 0, 0, []
    for v in data[1:-6]:
        acc, bits = (acc << 5) | v, bits + 5
        while bits >= 8:
            bits -= 8
            out.append((acc >> bits) & 0xFF)
    if bits >= 5 or (acc & ((1 << bits) - 1)):
        return None
    return bytes(out) if len(out) in (20, 32) else None


# RIPEMD-160, which hashlib offers only where OpenSSL's legacy provider is loaded ---------------

_RL = [*range(16), 7, 4, 13, 1, 10, 6, 15, 3, 12, 0, 9, 5, 2, 14, 11, 8, 3, 10, 14, 4, 9, 15, 8, 1, 2, 7, 0, 6,
       13, 11, 5, 12, 1, 9, 11, 10, 0, 8, 12, 4, 13, 3, 7, 15, 14, 5, 6, 2, 4, 0, 5, 9, 7, 12, 2, 10, 14, 1, 3, 8,
       11, 6, 15, 13]
_RR = [5, 14, 7, 0, 9, 2, 11, 4, 13, 6, 15, 8, 1, 10, 3, 12, 6, 11, 3, 7, 0, 13, 5, 10, 14, 15, 8, 12, 4, 9, 1, 2,
       15, 5, 1, 3, 7, 14, 6, 9, 11, 8, 12, 2, 10, 0, 4, 13, 8, 6, 4, 1, 3, 11, 15, 0, 5, 12, 2, 13, 9, 7, 10, 14,
       12, 15, 10, 4, 1, 5, 8, 7, 6, 2, 13, 14, 0, 3, 9, 11]
_SL = [11, 14, 15, 12, 5, 8, 7, 9, 11, 13, 14, 15, 6, 7, 9, 8, 7, 6, 8, 13, 11, 9, 7, 15, 7, 12, 15, 9, 11, 7, 13,
       12, 11, 13, 6, 7, 14, 9, 13, 15, 14, 8, 13, 6, 5, 12, 7, 5, 11, 12, 14, 15, 14, 15, 9, 8, 9, 14, 5, 6, 8, 6,
       5, 12, 9, 15, 5, 11, 6, 8, 13, 12, 5, 12, 13, 14, 11, 8, 5, 6]
_SR = [8, 9, 9, 11, 13, 15, 15, 5, 7, 7, 8, 11, 14, 14, 12, 6, 9, 13, 15, 7, 12, 8, 9, 11, 7, 7, 12, 7, 6, 15, 13,
       11, 9, 7, 15, 11, 8, 6, 6, 14, 12, 13, 5, 14, 13, 13, 7, 5, 15, 5, 8, 11, 14, 14, 6, 14, 6, 9, 12, 9, 12, 5,
       15, 8, 8, 5, 12, 9, 12, 5, 14, 6, 8, 13, 6, 5, 15, 13, 11, 11]
_KL = (0x00000000, 0x5A827999, 0x6ED9EBA1, 0x8F1BBCDC, 0xA953FD4E)
_KR = (0x50A28BE6, 0x5C4DD124, 0x6D703EF3, 0x7A6D76E9, 0x00000000)
_W = 0xFFFFFFFF


def _rf(j: int, x: int, y: int, z: int) -> int:
    if j < 16:
        return x ^ y ^ z
    if j < 32:
        return (x & y) | (~x & z)
    if j < 48:
        return (x | ~y) ^ z
    if j < 64:
        return (x & z) | (y & ~z)
    return x ^ (y | ~z)


def _rol32(x: int, n: int) -> int:
    return ((x << n) | (x >> (32 - n))) & _W


def ripemd160(data: bytes) -> bytes:
    h = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0]
    msg = data + b"\x80" + b"\x00" * ((55 - len(data)) % 64) + (8 * len(data)).to_bytes(8, "little")
    for off in range(0, len(msg), 64):
        x = [int.from_bytes(msg[off + 4 * i:off + 4 * i + 4], "little") for i in range(16)]
        al, bl, cl, dl, el = h
        ar, br, cr, dr, er = h
        for j in range(80):
            t = _rol32((al + (_rf(j, bl, cl, dl) & _W) + x[_RL[j]] + _KL[j // 16]) & _W, _SL[j]) + el
            al, el, dl, cl, bl = el, dl, _rol32(cl, 10), bl, t & _W
            t = _rol32((ar + (_rf(79 - j, br, cr, dr) & _W) + x[_RR[j]] + _KR[j // 16]) & _W, _SR[j]) + er
            ar, er, dr, cr, br = er, dr, _rol32(cr, 10), br, t & _W
        h = [(h[1] + cl + dr) & _W, (h[2] + dl + er) & _W, (h[3] + el + ar) & _W, (h[4] + al + br) & _W,
             (h[0] + bl + cr) & _W]
    return b"".join(v.to_bytes(4, "little") for v in h)


def hash160(data: bytes) -> bytes:
    return ripemd160(hashlib.sha256(data).digest())


# Minimal CBOR (RFC 8949): definite lengths, the types a COSE_Sign1 uses --------------------------

class CborError(ValueError):
    pass


def cbor_decode(b: bytes):
    """One CBOR data item that fills `b`. Indefinite lengths, floats and nesting deeper than 16
    are refused; a tag is returned as ("tag", number, item). So is an argument written in more
    bytes than it needs, which RFC 8949's preferred serialization (section 4.1) never writes: the
    longer form decodes to the same item, so one COSE value would have several encodings. The order
    of map keys is not checked, since RFC 9052 does not fix it."""
    def item(i: int, depth: int):
        if depth > 16 or i >= len(b):
            raise CborError("truncated or too deeply nested")
        major, info = b[i] >> 5, b[i] & 31
        i += 1
        if info < 24:
            arg = info
        elif info in (24, 25, 26, 27):
            n = 1 << (info - 24)
            if i + n > len(b):
                raise CborError("truncated argument")
            arg, i = int.from_bytes(b[i:i + n], "big"), i + n
            if arg < (24 if n == 1 else 1 << (4 * n)):
                raise CborError(f"an argument of {arg} written in {n + 1} bytes, longer than it needs")
        else:
            raise CborError(f"additional information {info} is not supported")
        if major == 0:
            return arg, i
        if major == 1:
            return -1 - arg, i
        if major in (2, 3):
            if i + arg > len(b):
                raise CborError("truncated string")
            raw = b[i:i + arg]
            if major == 2:
                return raw, i + arg
            try:
                return raw.decode("utf-8"), i + arg
            except UnicodeDecodeError as e:
                raise CborError("a text string that is not UTF-8") from e
        if major == 4:
            if arg > len(b) - i:
                raise CborError("array longer than the input")
            out = []
            for _ in range(arg):
                v, i = item(i, depth + 1)
                out.append(v)
            return out, i
        if major == 5:
            if arg > len(b) - i:
                raise CborError("map longer than the input")
            out = {}
            for _ in range(arg):
                k, i = item(i, depth + 1)
                if isinstance(k, (list, dict, tuple)) or k in out:
                    raise CborError("a map key that is not a unique integer or string")
                out[k], i = item(i, depth + 1)
            return out, i
        if major == 6:
            v, i = item(i, depth + 1)
            return ("tag", arg, v), i
        if info == 20:
            return False, i
        if info == 21:
            return True, i
        if info == 22:
            return None, i
        raise CborError(f"simple value {info} is not supported")

    v, end = item(0, 0)
    if end != len(b):
        raise CborError("bytes after the data item")
    return v


def _cbor_head(major: int, n: int) -> bytes:
    if n < 24:
        return bytes([major << 5 | n])
    for info, size in ((24, 1), (25, 2), (26, 4), (27, 8)):
        if n < 1 << (8 * size):
            return bytes([major << 5 | info]) + n.to_bytes(size, "big")
    raise CborError("length too large")


def cbor_sig_structure(protected: bytes, payload: bytes) -> bytes:
    """The CBOR bytes of ["Signature1", protected, h'', payload], the Sig_structure a COSE_Sign1
    signs (RFC 9052, section 4.4)."""
    context = b"Signature1"
    return (_cbor_head(4, 4) + _cbor_head(3, len(context)) + context + _cbor_head(2, len(protected)) + protected
            + _cbor_head(2, 0) + _cbor_head(2, len(payload)) + payload)


# The statement's bytes and the scheme rules ------------------------------------------------------

def tezos_message(statement_bytes: bytes) -> bytes:
    """The bytes a Tezos wallet signs: a Micheline string, packed (0x05, 0x01, a 4-byte length),
    whose text is "Tezos Signed Message: " and the statement's RFC 8785 serialization with every
    character above U+007E written as a JSON \\u escape, so the text is printable ASCII as
    Michelson requires."""
    out = []
    for ch in statement_bytes.decode("utf-8"):
        c = ord(ch)
        if c <= 0x7E:
            out.append(ch)
        elif c <= 0xFFFF:
            out.append(f"\\u{c:04x}")
        else:
            c -= 0x10000
            out.append(f"\\u{0xD800 + (c >> 10):04x}\\u{0xDC00 + (c & 0x3FF):04x}")
    text = ("Tezos Signed Message: " + "".join(out)).encode("ascii")
    return b"\x05\x01" + len(text).to_bytes(4, "big") + text


# Base58Check prefixes of Tezos keys, signatures and addresses, as the Octez client writes them.
TEZOS = {
    "tz1": {"address": b"\x06\xa1\x9f", "key": ("edpk", b"\x0d\x0f\x25\xd9"), "sig": ("edsig", b"\x09\xf5\xcd\x86\x12")},
    "tz2": {"address": b"\x06\xa1\xa1", "key": ("sppk", b"\x03\xfe\xe2\x56"), "sig": ("spsig1", b"\x0d\x73\x65\x13\x3f")},
    "tz3": {"address": b"\x06\xa1\xa4", "key": ("p2pk", b"\x03\xb2\x8b\x7f"), "sig": ("p2sig", b"\x36\xf0\x2c\x34")},
}


def show_value(v) -> str:
    """A short form of an untrusted header value for a message."""
    text = repr(v)
    return text if len(text) <= 40 else text[:37] + "..."


def verify_tezos(statement_bytes: bytes, signer: str, public_key: str, value: str):
    address = signer.rsplit(":", 1)[1]
    kind = TEZOS.get(address[:3])
    if kind is None:
        return False, f"{address} is not a tz1, tz2 or tz3 address"
    key_name, key_prefix = kind["key"]
    sig_name, sig_prefix = kind["sig"]
    pk = b58check_decode(public_key, key_prefix) if public_key.startswith(key_name) else None
    if pk is None:
        return False, f"public_key is not a {key_name} key, the form a {address[:3]} address takes"
    hashed = b58check_decode(address, kind["address"])
    if hashed != hashlib.blake2b(pk, digest_size=20).digest():
        return False, f"public_key hashes to another address than {address}"
    sig = b58check_decode(value, sig_prefix) if value.startswith(sig_name) else None
    if sig is None or len(sig) != 64:
        return False, f"the value is not a {sig_name} signature"
    if address[:3] != "tz1":
        return None, f"{address[:3]} signatures ({'secp256k1' if address[:3] == 'tz2' else 'P-256'}) are not verified by this checker; the key matches the address"
    digest = hashlib.blake2b(tezos_message(statement_bytes), digest_size=32).digest()
    ok = ed25519_verify(pk, digest, sig)
    return ok, "Ed25519 signature over the BLAKE2b-256 of the packed message" + ("" if ok else " does not verify")


# The signing domain of a Solana off-chain message (Anza, off-chain message signing proposal).
SOLANA_OFFCHAIN_DOMAIN = b"\xffsolana offchain"


def solana_offchain_v1(public_key: bytes, content: bytes) -> bytes:
    """A version 1 Solana off-chain message with one signer: the 16-byte signing domain, version 1,
    a signer count of 1, the signer's 32-byte key and the content, which fills the rest."""
    return SOLANA_OFFCHAIN_DOMAIN + b"\x01\x01" + public_key + content


def verify_solana(statement_bytes: bytes, signer: str, value: str):
    """The statement bytes as they are, which a wallet's signMessage signs, or a version 1
    off-chain message whose one signer is the signer and whose content is the statement bytes. The
    two cannot be the same bytes: the message starts with 0xff, a statement with {."""
    pk, sig = b58decode(signer.rsplit(":", 1)[1]), b58decode(value)
    if pk is None or len(pk) != 32 or sig is None or len(sig) != 64:
        return False, "the address is not a 32-byte key or the value not a 64-byte signature, in Base58"
    if ed25519_verify(pk, statement_bytes, sig):
        return True, "Ed25519 signature over the statement bytes"
    if ed25519_verify(pk, solana_offchain_v1(pk, statement_bytes), sig):
        return True, "Ed25519 signature over a version 1 off-chain message of the statement bytes"
    return False, ("Ed25519 signature over neither the statement bytes nor a version 1 off-chain message of them "
                   "verifies")


# The Bitcoin networks whose addresses the checker reads: P2PKH and P2SH version bytes and the
# Bech32 human-readable part, by CAIP-2 reference (the first 32 hex digits of the genesis hash).
BITCOIN_NETWORKS = {
    "000000000019d6689c085ae165831e93": (0x00, 0x05, "bc"),
    "000000000933ea01ad0ee984209779ba": (0x6F, 0xC4, "tb"),
}


def _compact_size(n: int) -> bytes:
    if n < 0xFD:
        return bytes([n])
    if n <= 0xFFFF:
        return b"\xfd" + n.to_bytes(2, "little")
    if n <= 0xFFFFFFFF:
        return b"\xfe" + n.to_bytes(4, "little")
    return b"\xff" + n.to_bytes(8, "little")


def bip137_digest(message: bytes) -> bytes:
    """Double SHA-256 of the Bitcoin signed-message serialization: the length-prefixed magic
    "Bitcoin Signed Message:\\n", then the length-prefixed message."""
    data = b"\x18Bitcoin Signed Message:\n" + _compact_size(len(message)) + message
    return hashlib.sha256(hashlib.sha256(data).digest()).digest()


def verify_bip137(statement_bytes: bytes, signer: str, value: str):
    _, reference, address = signer.split(":", 2)
    network = BITCOIN_NETWORKS.get(reference)
    if network is None:
        return None, f"bip122:{reference} is not a network this checker reads addresses of"
    try:
        sig = base64.b64decode(value, validate=True)
    except ValueError:
        return False, "the value is not Base64"
    if len(sig) != 65 or not 27 <= sig[0] <= 42:
        return False, "the value is not a 65-byte signature with a header from 27 to 42"
    header = sig[0]
    q = recover_point(bip137_digest(statement_bytes), int.from_bytes(sig[1:33], "big"),
                      int.from_bytes(sig[33:], "big"), (header - 27) & 3)
    if q is None:
        return False, "no public key recovers from the signature"
    p2pkh, p2sh, hrp = network
    if header <= 30:
        want = ("p2pkh", hash160(uncompressed_point(q)))
    elif header <= 34:
        # Electrum, and wallets that write its format, sign for a P2WPKH or P2SH-P2WPKH address with
        # the compressed P2PKH headers. The recovered key is the same, so the signer's own form of
        # its address is built from it, and a signature for another key still fails.
        if address.startswith(hrp + "1"):
            want = ("p2wpkh", hash160(compress_point(q)))
        elif b58check_decode(address, bytes([p2sh])) is not None:
            want = ("p2sh", hash160(b"\x00\x14" + hash160(compress_point(q))))
        else:
            want = ("p2pkh", hash160(compress_point(q)))
    elif header <= 38:
        want = ("p2sh", hash160(b"\x00\x14" + hash160(compress_point(q))))
    else:
        want = ("p2wpkh", hash160(compress_point(q)))
    if want[0] == "p2wpkh":
        got = segwit_v0_program(address, hrp)
    else:
        got = b58check_decode(address, bytes([p2pkh if want[0] == "p2pkh" else p2sh]))
    ok = got == want[1]
    return ok, (f"the key recovered from a header-{header} signature gives the {want[0]} address"
                + ("" if ok else f" of another key than {address}"))


def json_object(raw: bytes | None):
    """The JSON object `raw` holds as strict UTF-8, or None: for a JWS header or WebAuthn client
    data, which RFC 7515 and Web Authentication encode in UTF-8. json.loads alone would also take
    UTF-16 and UTF-32 bytes. A duplicate member name, NaN or Infinity, and nesting deeper than
    Python's parser goes are refused too: with a duplicate name, one reader would keep the first
    value and another the last (docs/signature-schemes.md)."""
    if raw is None:
        return None
    try:
        v = strictjson.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError, RecursionError):
        return None
    return v if isinstance(v, dict) else None


# The algorithms the V1.3 schemes allow (docs/signature-schemes.md), with RFC 9864's fully specified
# Ed25519 (JOSE Ed25519, COSE -19) and ESP256 (COSE -9) beside the identifiers it deprecates. -7
# means ES256 over P-256 here, as WebAuthn uses it. The checker verifies the Ed25519 ones; a
# signature under another allowed algorithm is not checked, unless the signer's key is Ed25519, which
# no other algorithm can verify with. Any other algorithm makes the signature invalid.
JWS_ALGORITHMS = {"EdDSA", "Ed25519", "ES256", "ES256K"}
JWS_ED25519 = {"EdDSA", "Ed25519"}
COSE_ALGORITHMS = {-8: "EdDSA", -19: "Ed25519", -7: "ES256", -9: "ESP256", -47: "ES256K"}
COSE_ED25519 = {-8, -19}


def multibase_ed25519(value: str) -> bytes | None:
    """The Ed25519 public key a multibase base58btc value names, `z` and the Base58 of the
    multicodec prefix 0xed 0x01 and 32 bytes, as a did:key's identifier and a did:web signature's
    public_key write it; or None."""
    if not value.startswith("z"):
        return None
    raw = b58decode(value[1:])
    return raw[2:] if raw is not None and len(raw) == 34 and raw[:2] == b"\xed\x01" else None


def did_key_ed25519(did: str) -> bytes | None:
    """The Ed25519 public key a did:key names (multicodec 0xed, varint 0xed 0x01), or None."""
    return multibase_ed25519(did[len("did:key:"):]) if did.startswith("did:key:z") else None


def did_key(signer: str, key_id: str, public_key: str | None = None):
    """(public key, None) for a signer whose Ed25519 key the record gives, or (None, (verdict,
    message)) to return. A did:key holds its key in the identifier, and key_id is its own
    verification method. A did:web signature carries the key the institution resolved from the DID
    document in public_key, so the verdict does not depend on what the domain serves later."""
    if not key_id.startswith(signer + "#"):
        return None, (False, f"key_id {key_id} is not a key of {signer}")
    if signer.startswith("did:web:"):
        if public_key is None:
            return None, (False, "a did:web signature carries the key the institution resolved, in public_key")
        pk = multibase_ed25519(public_key)
        if pk is None:
            return None, (None, "public_key is not an Ed25519 key; this checker verifies Ed25519 keys only")
        return pk, None
    if not signer.startswith("did:key:"):
        return None, (False, f"{signer} is neither a did:key nor a did:web DID")
    pk = did_key_ed25519(signer)
    if pk is None:
        return None, (None, "the did:key is not an Ed25519 key; this checker verifies Ed25519 keys only")
    if key_id != signer + "#" + signer[len("did:key:"):]:
        return None, (False, f"key_id {key_id} is not the verification method of {signer}")
    return pk, None


def verify_jws(statement_bytes: bytes, signer: str, key_id: str, value: str, public_key: str | None = None):
    pk, stop = did_key(signer, key_id, public_key)
    if stop and stop[0] is False:
        return stop
    head_b64, _, sig_b64 = value.partition("..")
    header, sig = json_object(b64url_decode(head_b64)), b64url_decode(sig_b64)
    if header is None or sig is None:
        return False, "the value is not a JWS with a detached payload and a UTF-8 JSON header, header..signature"
    # RFC 7797 requires crit to list b64 wherever b64 appears, and the scheme defines no critical
    # parameter, so a header with b64, whatever its value, is refused.
    if header.get("kid") != key_id or "b64" in header or "crit" in header:
        return False, "the protected header names another kid than key_id, or has b64 or crit"
    alg = header.get("alg")
    if not isinstance(alg, str) or alg not in JWS_ALGORITHMS:
        return False, f"alg {show_value(alg)} is not one of {sorted(JWS_ALGORITHMS)}"
    if pk is not None and alg not in JWS_ED25519:
        return False, f"alg {alg} cannot verify with the Ed25519 key of {signer}" + (" in public_key" if public_key else "")
    if stop:
        return stop
    if alg not in JWS_ED25519:
        return None, f"alg {alg}: this checker verifies Ed25519 (EdDSA, Ed25519) only"
    ok = ed25519_verify(pk, (head_b64 + "." + b64url_encode(statement_bytes)).encode("ascii"), sig)
    return ok, f"{alg} JWS over the statement bytes" + ("" if ok else " does not verify")


def verify_cose(statement_bytes: bytes, signer: str, key_id: str, value: str, public_key: str | None = None):
    pk, stop = did_key(signer, key_id, public_key)
    if stop and stop[0] is False:
        return stop
    raw = b64url_decode(value)
    try:
        msg = cbor_decode(raw) if raw is not None else None
        if isinstance(msg, tuple) and msg[1] == 18:
            msg = msg[2]
        ok_shape = (isinstance(msg, list) and len(msg) == 4 and isinstance(msg[0], bytes)
                    and isinstance(msg[1], dict) and msg[2] is None and isinstance(msg[3], bytes))
        protected = cbor_decode(msg[0]) if ok_shape and msg[0] else {}
    except CborError:
        ok_shape, protected = False, {}
    if not ok_shape or not isinstance(protected, dict):
        return False, "the value is not a COSE_Sign1 with a detached payload"
    # A COSE header label is an integer or a text string (RFC 9052, section 3). The exact type is
    # tested, since Python's True equals 1 and would otherwise pass as label 1. Maps inside a header
    # value may use other keys.
    bad = [k for k in (*protected, *msg[1]) if type(k) not in (int, str)]
    if bad:
        return False, f"the COSE header label {show_value(bad[0])} is not an integer or a text string"
    both = sorted(set(protected) & set(msg[1]), key=repr)
    if both:
        # RFC 9052, section 3: a label must not appear in both the protected and the unprotected bucket.
        return False, f"the COSE header label {show_value(both[0])} is in both the protected and the unprotected header"
    kid = protected.get(4, msg[1].get(4))
    if kid != key_id.encode("utf-8"):
        return False, "the COSE kid header is not key_id"
    if 2 in protected or 2 in msg[1]:
        return False, "the COSE header marks parameters critical (label 2), which the scheme defines none of"
    alg = protected.get(1)
    if not isinstance(alg, int) or isinstance(alg, bool) or alg not in COSE_ALGORITHMS:
        return False, f"the protected COSE alg {show_value(alg)} is not one of {sorted(COSE_ALGORITHMS)}"
    if pk is not None and alg not in COSE_ED25519:
        return False, (f"COSE alg {alg} ({COSE_ALGORITHMS[alg]}) cannot verify with the Ed25519 key of {signer}"
                       + (" in public_key" if public_key else ""))
    if stop:
        return stop
    if alg not in COSE_ED25519:
        return None, f"COSE alg {alg} ({COSE_ALGORITHMS[alg]}): this checker verifies Ed25519 (-8, -19) only"
    ok = ed25519_verify(pk, cbor_sig_structure(msg[0], statement_bytes), msg[3])
    return ok, f"{COSE_ALGORITHMS[alg]} COSE_Sign1 over the statement bytes" + ("" if ok else " does not verify")


def verify_webauthn(statement_digest: bytes, signer: str, key_id: str, value: str, authenticator_data: str,
                    client_data_json: str, public_key: str | None = None):
    pk, stop = did_key(signer, key_id, public_key)
    if stop and stop[0] is False:
        return stop
    auth, client, sig = b64url_decode(authenticator_data), b64url_decode(client_data_json), b64url_decode(value)
    cd = json_object(client)
    if auth is None or len(auth) < 37 or cd is None or sig is None:
        return False, "authenticator_data, client_data_json or the value is not well-formed"
    if cd.get("type") != "webauthn.get" or cd.get("challenge") != b64url_encode(statement_digest):
        return False, "clientDataJSON is not a webauthn.get whose challenge is the statement digest"
    # Web Authentication level 3, section 7.2: an assertion requested from a frame under another
    # top-level site sets crossOrigin and topOrigin. The origin then does not say whose page asked.
    if cd.get("crossOrigin", False) is not False or "topOrigin" in cd:
        return False, "clientDataJSON comes from a cross-origin frame (crossOrigin or topOrigin)"
    origin = cd.get("origin")
    m = re.fullmatch(r"https://([a-z0-9.-]+)(:[0-9]{1,5})?", origin) if isinstance(origin, str) else None
    if m is None:
        return False, "clientDataJSON's origin is not an https origin"
    host = m.group(1)
    rp_ids = [host] + [host.split(".", i)[-1] for i in range(1, host.count("."))]
    if auth[:32] not in {hashlib.sha256(r.encode()).digest() for r in rp_ids}:
        return False, "the rpIdHash in authenticator_data is not that of the origin's host or a parent domain of it"
    if not auth[32] & 1:
        return False, "authenticator_data does not have the user-present flag"
    if not auth[32] & 4:
        return False, "authenticator_data does not have the user-verified flag"
    if auth[32] & 0x40:
        return False, "authenticator_data sets the attested-credential flag, which an assertion does not"
    if bool(auth[32] & 0x80) != (len(auth) > 37):
        return False, "authenticator_data's extension flag does not match whether extension data follows its 37 bytes"
    if signer.startswith("did:web:") and host != signer[len("did:web:"):].split(":", 1)[0].split("%3", 1)[0].lower():
        return False, f"the origin's host {host} is not the domain of {signer}"
    if stop:
        return stop
    ok = ed25519_verify(pk, auth + hashlib.sha256(client).digest(), sig)
    return ok, "EdDSA WebAuthn assertion over the statement digest" + ("" if ok else " does not verify")
