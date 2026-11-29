# SPDX-License-Identifier: Apache-2.0
"""Download the record payloads of one release, so the profile's checks can run on them offline.

    python tools/fetch_release.py MANIFEST_CID OUT_DIR [--gateway URL] [--allow-origin ORIGIN]...
                                  [--max-seconds N] [--max-bytes N]

It fetches the release manifest by its CID (docs/release-manifest.md in the repository root),
keeps it only if its bytes hash to that CID, then fetches each row's record by the row's CID and
keeps it only if its bytes hash to that CID and their Keccak-256 equals the row's digest. Each kept
record is written to OUT_DIR as INDEX-NAME.json: INDEX is the row's position in the manifest,
counting from 0, and NAME the row's local_id, or its subject_id when it has none. The names follow
the manifest's order, so a different manifest gives different names. A row without a raw CID
(`bafkrei...`), or whose bytes do not match, is reported and skipped.

The gateway is untrusted. The tool follows a redirect only to an approved origin: the gateway's
own, and each --allow-origin. The run as a whole has a time budget (--max-seconds) and a byte
budget (--max-bytes), counted over every response it reads, the manifest's included; one record
may be at most 16 MiB and the manifest 64 MiB.

Each record is written to a temporary file and renamed into place, so a .json file in OUT_DIR is
always a whole record that matched its row. OUT_DIR/.fetch-release-state names the manifest the
folder belongs to and whether the run completed. Running the same command again after a stop
resumes: it checks each record already written against its row's CID and digest, keeps the ones
that match, and fetches the rest. A folder with .json files and no state of this manifest is
refused, so the records of two releases never mix.

The manifest CID comes from the release header on chain; for the Sepolia Museum registry it is in
the contract repository's docs/deployments.md. This tool reads no chain state: that the manifest
is the release's is what the package's reconcileRelease checks. Standard library only."""

from __future__ import annotations

import argparse
import http.client
import json
import os
import pathlib
import re
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

from prv.crypto import hex0x, keccak256, raw_cid_string  # noqa: E402

DEFAULT_GATEWAY = "https://media.6529.io/ipfs/"
MAX_MANIFEST_BYTES = 64 << 20
MAX_RECORD_BYTES = 16 << 20
# The whole run's budgets, unless the command line gives others. Release 2 of the Sepolia Museum
# registry, 589 records, is about 2.4 MB.
DEFAULT_MAX_SECONDS = 3600
DEFAULT_MAX_BYTES = 1 << 30
# The longest one socket operation may wait, within the time budget.
SOCKET_TIMEOUT = 60
MAX_REDIRECTS = 5
CHUNK = 1 << 16
RAW_CID = re.compile(r"bafkrei[a-z2-7]{52}")
SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]")
STATE = ".fetch-release-state"
STATE_TOOL = "6529-provenance fetch_release"
TEMP_PREFIX = ".fetch-release-"
TEMP_SUFFIX = ".tmp"


class Refused(RuntimeError):
    """A response the tool will not use, and that a retry would not change."""


class OutOfBudget(RuntimeError):
    """The run's time or byte budget ran out; the run stops, and the same command resumes it."""


def origin(url: str) -> tuple[str, str, int] | None:
    """An http or https URL's origin, (scheme, host, port), each in its normal form; None for any
    other URL or one without a host."""
    try:
        u = urllib.parse.urlsplit(url)
        port = u.port
    except ValueError:
        return None
    scheme = u.scheme.lower()
    if scheme not in ("http", "https") or not u.hostname:
        return None
    return scheme, u.hostname.lower(), port or (443 if scheme == "https" else 80)


def show_origin(o: tuple[str, str, int]) -> str:
    return f"{o[0]}://{o[1]}:{o[2]}"


class Budget:
    """What the run may still spend: seconds until its deadline, and bytes. Every byte read from a
    response counts, a failed attempt's included."""

    def __init__(self, seconds: float, max_bytes: int, sleep=time.sleep, clock=time.monotonic):
        self.clock, self.sleep_fn = clock, sleep
        self.deadline = clock() + seconds
        self.seconds, self.max_bytes, self.used = seconds, max_bytes, 0

    def remaining(self) -> float:
        left = self.deadline - self.clock()
        if left <= 0:
            raise OutOfBudget(f"the time budget of {self.seconds:g} seconds ran out")
        return left

    def spend(self, n: int) -> None:
        self.used += n
        if self.used > self.max_bytes:
            raise OutOfBudget(f"the byte budget of {self.max_bytes} bytes ran out")

    def sleep(self, seconds: float) -> None:
        self.sleep_fn(min(seconds, self.remaining()))


class _Redirects(urllib.request.HTTPRedirectHandler):
    """Follows a redirect only to an approved origin, and at most MAX_REDIRECTS times."""

    max_redirections = MAX_REDIRECTS

    def __init__(self, allowed: set):
        super().__init__()
        self.allowed = allowed

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        o = origin(urllib.parse.urljoin(req.full_url, newurl))
        if o is None or o not in self.allowed:
            fp.close()
            raise Refused(f"the gateway redirected to {newurl[:200]!r}, which is not an approved origin")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _set_timeout(r, seconds: float) -> None:
    """Shorten the socket timeout of an open response to the time the run has left. The socket is
    a private attribute of http.client, so a response without it keeps the timeout it opened with,
    at most SOCKET_TIMEOUT."""
    sock = getattr(getattr(getattr(r, "fp", None), "raw", None), "_sock", None)
    if sock is not None:
        sock.settimeout(seconds)


def _read(opener, url: str, limit: int, budget: Budget) -> bytes:
    timeout = min(SOCKET_TIMEOUT, budget.remaining())
    req = urllib.request.Request(url, headers={"User-Agent": "prv-fetch-release"})
    with opener.open(req, timeout=timeout) as r:
        declared = r.headers.get("Content-Length")
        if declared is not None and re.fullmatch(r"[0-9]{1,20}", declared) and int(declared) > limit:
            raise Refused(f"the gateway announces {declared} bytes, more than {limit}")
        out = bytearray()
        while True:
            _set_timeout(r, min(SOCKET_TIMEOUT, budget.remaining()))
            chunk = r.read1(CHUNK)
            if not chunk:
                return bytes(out)
            budget.spend(len(chunk))
            out += chunk
            if len(out) > limit:
                raise Refused(f"more than {limit} bytes")


def fetch(opener, gateway: str, cid: str, limit: int, budget: Budget, tries: int = 3) -> bytes:
    """The bytes a gateway returns for a CID. A network error or a server error is retried; a
    client error such as 404, a refused redirect and an oversized response are not, since a retry
    gives the same. A spent budget stops the run."""
    last = None
    for attempt in range(tries):
        try:
            return _read(opener, gateway + cid, limit, budget)
        except Refused as e:
            raise Refused(f"{cid}: {e}") from None
        except urllib.error.HTTPError as e:
            e.close()
            if 400 <= e.code < 500:
                raise Refused(f"{cid}: {e}") from None
            last = e
        except (OSError, http.client.HTTPException) as e:
            # A connection that drops mid-response raises IncompleteRead, an HTTPException; a read
            # past its socket timeout raises TimeoutError, an OSError.
            last = e
        if attempt + 1 < tries:
            budget.sleep(2 * (attempt + 1))
    raise RuntimeError(f"{cid}: {last}")


def write_atomic(path: pathlib.Path, data: bytes) -> None:
    """Write data to path through a temporary file in the same folder and a rename, so path holds
    either nothing or all of data."""
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=TEMP_PREFIX, suffix=TEMP_SUFFIX)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def matches(b: bytes, cid: str, digest: str) -> bool:
    return raw_cid_string(b) == cid and hex0x(keccak256(b)) == digest.lower()


def read_state(out: pathlib.Path) -> dict | None:
    p = out / STATE
    if not p.is_file():
        return None
    try:
        with p.open("rb") as fh:
            s = json.loads(fh.read(1 << 16).decode("utf-8"))
    except (OSError, ValueError):
        return {}
    return s if isinstance(s, dict) else {}


def write_state(out: pathlib.Path, manifest_cid: str, rows: int, complete: bool, kept: int, skipped: int) -> None:
    write_atomic(out / STATE, (json.dumps({
        "tool": STATE_TOOL, "manifest": manifest_cid, "rows": rows, "complete": complete,
        "kept": kept, "skipped": skipped,
    }, indent=2) + "\n").encode("utf-8"))


def row_names(rows: list) -> list[str | None]:
    """Each row's file name, or None for a row with no raw CID and digest."""
    width = max(4, len(str(len(rows))))
    names: list[str | None] = []
    for i, row in enumerate(rows):
        cid = row.get("cid") if isinstance(row, dict) else None
        digest = row.get("digest") if isinstance(row, dict) else None
        if not (isinstance(cid, str) and RAW_CID.fullmatch(cid)) or not isinstance(digest, str):
            names.append(None)
            continue
        name = row.get("local_id") if isinstance(row.get("local_id"), str) else row.get("subject_id", "record")
        names.append(f"{i:0{width}d}-{SAFE_NAME.sub('_', str(name))[:120]}.json")
    return names


def read_existing(path: pathlib.Path) -> bytes | None:
    try:
        with path.open("rb") as fh:
            b = fh.read(MAX_RECORD_BYTES + 1)
    except OSError:
        return None
    return b if len(b) <= MAX_RECORD_BYTES else None


def parse_origins(values: list[str], gateway: str) -> set | str:
    allowed = {origin(gateway)}
    for v in values:
        o = origin(v)
        if o is None:
            return f"--allow-origin {v!r} is not an http or https URL with a host"
        allowed.add(o)
    return allowed


def main(argv: list[str], budget: Budget | None = None) -> int:
    ap = argparse.ArgumentParser(description="Download and check the record payloads of one release.")
    ap.add_argument("manifest_cid", metavar="MANIFEST_CID", help="the release manifest's raw CID (bafkrei...)")
    ap.add_argument("out", metavar="OUT_DIR", type=pathlib.Path, help="the folder to write the records to")
    ap.add_argument("--gateway", default=DEFAULT_GATEWAY, help=f"an IPFS gateway path prefix (default {DEFAULT_GATEWAY})")
    ap.add_argument("--allow-origin", action="append", default=[], metavar="ORIGIN",
                    help="an origin, such as https://ipfs.io, the gateway may redirect to; the gateway's own is always allowed")
    ap.add_argument("--max-seconds", type=float, default=DEFAULT_MAX_SECONDS,
                    help=f"the time budget of the whole run (default {DEFAULT_MAX_SECONDS})")
    ap.add_argument("--max-bytes", type=int, default=DEFAULT_MAX_BYTES,
                    help=f"the bytes the whole run may read (default {DEFAULT_MAX_BYTES})")
    a = ap.parse_args(argv)
    if not RAW_CID.fullmatch(a.manifest_cid):
        ap.error("MANIFEST_CID is a raw CIDv1 in base32 (bafkrei...)")
    gateway = a.gateway if a.gateway.endswith("/") else a.gateway + "/"
    if origin(gateway) is None:
        ap.error("--gateway is an http or https URL with a host")
    allowed = parse_origins(a.allow_origin, gateway)
    if isinstance(allowed, str):
        ap.error(allowed)
    if not a.max_seconds > 0 or a.max_bytes <= 0:
        ap.error("--max-seconds and --max-bytes are positive")
    budget = budget or Budget(a.max_seconds, a.max_bytes)
    opener = urllib.request.build_opener(_Redirects(allowed))

    # The folder: new, empty of .json files, or one this tool started for the same manifest.
    state = read_state(a.out) if a.out.is_dir() else None
    if state is not None and (state.get("tool") != STATE_TOOL or state.get("manifest") != a.manifest_cid):
        print(f"{a.out} holds a {STATE} for another manifest, or one this tool cannot read; give an empty or new folder")
        return 1
    if state is None and a.out.exists() and any(a.out.glob("*.json")):
        print(f"{a.out} already holds .json files; give an empty or new folder, so no other release's"
              " records are checked with this one")
        return 1

    try:
        manifest_bytes = fetch(opener, gateway, a.manifest_cid, MAX_MANIFEST_BYTES, budget)
    except OutOfBudget as e:
        print(f"{e} while fetching the manifest; nothing written")
        return 1
    except RuntimeError as e:
        print(f"the manifest: {e}; nothing written")
        return 1
    if raw_cid_string(manifest_bytes) != a.manifest_cid:
        print(f"the bytes the gateway returned for {a.manifest_cid} do not hash to it; nothing written")
        return 1
    try:
        manifest = json.loads(manifest_bytes)
    except ValueError:
        manifest = None
    rows = manifest.get("records") if isinstance(manifest, dict) else None
    if not isinstance(rows, list):
        print("the manifest has no records array; nothing written")
        return 1
    names = row_names(rows)

    a.out.mkdir(parents=True, exist_ok=True)
    for t in a.out.glob(f"{TEMP_PREFIX}*{TEMP_SUFFIX}"):
        t.unlink()  # a stopped run's partial write; never a record
    expected = {n for n in names if n is not None}
    foreign = [p.name for p in a.out.glob("*.json") if p.name not in expected]
    if foreign:
        print(f"{a.out} holds {len(foreign)} .json files that are not rows of this manifest, such as "
              f"{foreign[0][:120]!r}; remove them or give a new folder")
        return 1
    resumed = state is not None
    write_state(a.out, a.manifest_cid, len(rows), False, 0, 0)

    kept = skipped = verified = 0
    try:
        for i, (row, name) in enumerate(zip(rows, names)):
            if name is None:
                print(f"row {i}: no raw CID and digest; skipped")
                skipped += 1
                continue
            cid, digest = row["cid"], row["digest"]
            path = a.out / name
            if path.exists():
                old = read_existing(path)
                if old is not None and matches(old, cid, digest):
                    kept += 1
                    verified += 1
                    continue
                path.unlink()  # not this row's bytes: never left where a checker would read it
            try:
                b = fetch(opener, gateway, cid, MAX_RECORD_BYTES, budget)
            except OutOfBudget:
                raise
            except RuntimeError as e:
                print(f"row {i}: {e}; skipped")
                skipped += 1
                continue
            if not matches(b, cid, digest):
                print(f"row {i}: the bytes for {cid} do not match the row's CID and digest; skipped")
                skipped += 1
                continue
            write_atomic(path, b)
            kept += 1
    except OutOfBudget as e:
        write_state(a.out, a.manifest_cid, len(rows), False, kept, skipped)
        print(f"{e} after {kept + skipped} of {len(rows)} rows; {kept} records are in {a.out}. "
              "Run the same command again to resume.")
        return 1
    complete = kept == len(rows)
    write_state(a.out, a.manifest_cid, len(rows), complete, kept, skipped)
    again = f", {verified} of them already there and checked again" if resumed else ""
    print(f"{kept} of {len(rows)} records written to {a.out}{again}, {skipped} skipped")
    return 0 if complete else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
