# SPDX-License-Identifier: Apache-2.0
"""Download the record payloads of one release, so the profile's checks can run on them offline.

    python tools/fetch_release.py MANIFEST_CID OUT_DIR [--gateway URL]

It fetches the release manifest by its CID (docs/release-manifest.md in the repository root),
keeps it only if its bytes hash to that CID, then fetches each row's record by the row's CID and
keeps it only if its bytes hash to that CID and their Keccak-256 equals the row's digest. Each kept
record is written to OUT_DIR as INDEX-NAME.json: INDEX is the row's position in the manifest,
counting from 0, and NAME the row's local_id, or its subject_id when it has none. The names follow
the manifest's order, so a different manifest gives different names. A row without a raw CID
(`bafkrei...`), or whose bytes do not match, is reported and skipped.

The manifest CID comes from the release header on chain; for the Sepolia Museum registry it is in
the contract repository's docs/deployments.md. This tool reads no chain state: that the manifest
is the release's is what the package's reconcileRelease checks. OUT_DIR must hold no .json file
yet, so the records of two releases never mix. Standard library only."""

from __future__ import annotations

import argparse
import http.client
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

from prv.crypto import hex0x, keccak256, raw_cid_string  # noqa: E402

DEFAULT_GATEWAY = "https://media.6529.io/ipfs/"
MAX_MANIFEST_BYTES = 64 << 20
MAX_RECORD_BYTES = 16 << 20
RAW_CID = re.compile(r"bafkrei[a-z2-7]{52}")
SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]")


def fetch(gateway: str, cid: str, limit: int, tries: int = 3) -> bytes:
    """The bytes a gateway returns for a CID. A network error or a server error is retried; a
    client error such as 404 and an oversized response are not, since a retry gives the same."""
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(gateway + cid, headers={"User-Agent": "prv-fetch-release"})
            with urllib.request.urlopen(req, timeout=60) as r:
                b = r.read(limit + 1)
        except urllib.error.HTTPError as e:
            if 400 <= e.code < 500:
                raise RuntimeError(f"{cid}: {e}") from None
            last = e
        except (OSError, http.client.HTTPException) as e:
            # A connection that drops mid-response raises IncompleteRead, an HTTPException.
            last = e
        else:
            if len(b) > limit:
                raise RuntimeError(f"{cid}: more than {limit} bytes")
            return b
        time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"{cid}: {last}")


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Download and check the record payloads of one release.")
    ap.add_argument("manifest_cid", metavar="MANIFEST_CID", help="the release manifest's raw CID (bafkrei...)")
    ap.add_argument("out", metavar="OUT_DIR", type=pathlib.Path, help="the folder to write the records to")
    ap.add_argument("--gateway", default=DEFAULT_GATEWAY, help=f"an IPFS gateway path prefix (default {DEFAULT_GATEWAY})")
    a = ap.parse_args(argv)
    if not RAW_CID.fullmatch(a.manifest_cid):
        ap.error("MANIFEST_CID is a raw CIDv1 in base32 (bafkrei...)")
    gateway = a.gateway if a.gateway.endswith("/") else a.gateway + "/"

    manifest_bytes = fetch(gateway, a.manifest_cid, MAX_MANIFEST_BYTES)
    if raw_cid_string(manifest_bytes) != a.manifest_cid:
        print(f"the bytes the gateway returned for {a.manifest_cid} do not hash to it; nothing written")
        return 1
    manifest = json.loads(manifest_bytes)
    rows = manifest.get("records") if isinstance(manifest, dict) else None
    if not isinstance(rows, list):
        print("the manifest has no records array; nothing written")
        return 1

    if a.out.exists() and any(a.out.glob("*.json")):
        print(f"{a.out} already holds .json files; give an empty or new folder, so no other release's"
              " records are checked with this one")
        return 1
    a.out.mkdir(parents=True, exist_ok=True)
    kept = skipped = 0
    width = max(4, len(str(len(rows))))
    for i, row in enumerate(rows):
        cid = row.get("cid") if isinstance(row, dict) else None
        digest = row.get("digest") if isinstance(row, dict) else None
        if not (isinstance(cid, str) and RAW_CID.fullmatch(cid)) or not isinstance(digest, str):
            print(f"row {i}: no raw CID and digest; skipped")
            skipped += 1
            continue
        try:
            b = fetch(gateway, cid, MAX_RECORD_BYTES)
        except RuntimeError as e:
            print(f"row {i}: {e}; skipped")
            skipped += 1
            continue
        if raw_cid_string(b) != cid or hex0x(keccak256(b)) != digest.lower():
            print(f"row {i}: the bytes for {cid} do not match the row's CID and digest; skipped")
            skipped += 1
            continue
        name = row.get("local_id") if isinstance(row.get("local_id"), str) else row.get("subject_id", "record")
        (a.out / f"{i:0{width}d}-{SAFE_NAME.sub('_', str(name))[:120]}.json").write_bytes(b)
        kept += 1
    print(f"{kept} of {len(rows)} records written to {a.out}, {skipped} skipped")
    return 1 if skipped else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
