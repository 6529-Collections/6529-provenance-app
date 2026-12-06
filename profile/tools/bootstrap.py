# SPDX-License-Identifier: Apache-2.0
"""Prints the registry calls that register the profile on a registry: 3 canonicalizations, 9
record types and 9 schemas, as calldata for the registry's owner to send, normally inside one Safe
MultiSend. It sends nothing, reads no chain and holds no key.

    python tools/bootstrap.py                 # schema documents by hash and CID only
    python tools/bootstrap.py --documents     # also store each schema document on-chain
    python tools/bootstrap.py --skip RFC8785_JCS
    python tools/bootstrap.py --schema-version 1.1   # the frozen V1.1 schemas instead of V1.2
    python tools/bootstrap.py --schema-version 1.3   # the V1.3 schemas, which the beta.3 registry holds

By default it registers the current draft's schemas, PRV_*_V1.2, which the beta.1 Sepolia
registry has registered. The frozen V1.0 and V1.1 schemas are the ones earlier registrations used:
V1.0 the earlier Sepolia Museum profile registry, V1.1 the beta.1 Sepolia registry. A registry needs
them only to hold records of those versions. The beta.3 Sepolia registry registered the V1.3
schemas at block 12,277,164; their calls register them on another registry.

A literal already registered on the target registry makes its call revert, and the whole Safe
transaction with it (rule REG-3), so pass `--skip` for each literal the registry holds. Read the
registry's lists with `canonicalizationAt`, `recordTypeAt` and `schemaAt` first. Every schema
document and canonicalization spec must be retrievable at its CID before the calls are signed;
this script does not pin anything. Standard library and rfc8785 only.

The hashes and CIDs come from profile.json, and each is recomputed from the file's bytes first: a
schema document's Keccak-256 and raw CID from its RFC 8785 bytes, and a spec page's CID from its
bytes. A registered schema's hash must also be the one tools/build.py pins in REGISTERED. Any
difference stops the script before it prints a call, since a registration cannot change (REG-3)."""

from __future__ import annotations

import argparse
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import rfc8785  # noqa: E402

import build  # noqa: E402
from prv.abi import encode_call  # noqa: E402
from prv.crypto import hex0x, keccak256, raw_cid_bytes  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
SIG_CANON = "registerCanonicalization(string,bytes)"
SIG_TYPE = "registerRecordType(string)"
SIG_SCHEMA = "registerSchema(string,(uint16,bytes32,bytes32),bytes,bytes)"


def mismatch(what: str, field: str, recorded: str, computed: str) -> None:
    if recorded != computed:
        raise SystemExit(f"{what}: profile.json gives {field} {recorded}, but the file gives {computed}; "
                         f"run tools/build.py and tools/check.py before registering anything")


def calls(documents: bool, skip: set[str], schema_version: str = "1.2") -> list[dict]:
    profile = json.loads((ROOT / "profile.json").read_text(encoding="utf-8"))
    out = []
    for c in profile["canonicalizations"]:
        mismatch(c["literal"], "specCidHex", c["specCidHex"], hex0x(raw_cid_bytes(build.lf_bytes(ROOT / c["spec"]))))
        if c["literal"] not in skip:
            out.append({"call": SIG_CANON, "literal": c["literal"], "id": c["id"],
                        "data": hex0x(encode_call(SIG_CANON, [c["literal"], bytes.fromhex(c["specCidHex"][2:])]))})
    for t in profile["recordTypes"]:
        if t["literal"] not in skip:
            out.append({"call": SIG_TYPE, "literal": t["literal"], "id": t["id"],
                        "data": hex0x(encode_call(SIG_TYPE, [t["literal"]]))})
    for s in profile["schemas"]:
        if s["literal"] in skip or not s["literal"].endswith(f"_V{schema_version}"):
            continue
        doc = rfc8785.dumps(json.loads((ROOT / s["file"]).read_text(encoding="utf-8")))
        h = s["documentHash"]
        mismatch(s["literal"], "documentHash", h["digest"], hex0x(keccak256(doc)))
        mismatch(s["literal"], "documentCidHex", s["documentCidHex"], hex0x(raw_cid_bytes(doc)))
        if s["literal"] in build.REGISTERED:
            mismatch(s["literal"], "the registered hash", build.REGISTERED[s["literal"]], h["digest"])
        args = [s["literal"], (h["algorithm"], bytes.fromhex(h["digest"][2:]), bytes.fromhex(h["canonicalizationId"][2:])),
                bytes.fromhex(s["documentCidHex"][2:]), doc if documents else b""]
        out.append({"call": SIG_SCHEMA, "literal": s["literal"], "id": s["id"], "documentBytesOnChain": len(doc) if documents else 0,
                    "data": hex0x(encode_call(SIG_SCHEMA, args))})
    return out


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--documents", action="store_true", help="store each schema document's bytes on-chain")
    ap.add_argument("--skip", action="append", default=[], metavar="LITERAL", help="leave out a literal already registered")
    ap.add_argument("--schema-version", choices=["1.0", "1.1", "1.2", "1.3"], default="1.2",
                    help="which schemas to register: the current draft (1.2, the default), a frozen 1.0 or 1.1, "
                         "or 1.3, which the beta.3 Sepolia registry holds")
    a = ap.parse_args(argv)
    print(json.dumps(calls(a.documents, set(a.skip), a.schema_version), indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
