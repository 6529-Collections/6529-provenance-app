# SPDX-License-Identifier: Apache-2.0
"""Builds the profile's generated files from their sources:

- schemas/PRV_*_V1.1.schema.json, the current draft, from schemas/src/core.json and
  schemas/src/families.json;
- profile.json, every literal with its ID, every schema with its document hash and CID, and every
  canonicalization with the hash and CID of its spec page.

The nine schemas/PRV_*_V1.0.schema.json files are frozen, not generated: the earlier Sepolia
Museum profile registry registered each by its hash, and a registration cannot change (rule REG-3). Their
bytes must keep the hashes in REGISTERED_V1_0; `tools/check.py` fails if one changes. A change to a
schema gets a new literal instead.

Run it after changing a source. `tools/check.py` fails when a generated file is out of date.
Standard library and rfc8785 only."""

from __future__ import annotations

import copy
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import rfc8785  # noqa: E402

from prv.crypto import hex0x, keccak256, raw_cid_bytes, raw_cid_string, sha256  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
PROFILE = "PRV_PROFILE_V1.1"
PREVIOUS_PROFILE = "PRV_PROFILE_V1.0"
CURRENT = "1.1"
# The Keccak-256 of each V1.0 schema document's RFC 8785 bytes, as the Sepolia Museum profile
# registry (eip155:11155111:0xff4d580292e85a9532e7653fadfd53f97cda6b5e) registered it.
REGISTERED_V1_0 = {
    "PRV_REGISTRY_V1.0": "0x5bda3734ddc1cdabc2e03a0add24a290c00059142432d7036ee75f953c2a3f14",
    "PRV_ENTITY_V1.0": "0xce945f39c09304b7a4cba45f9d406b7f4acb06352b0ce26ddc8ea820ec504169",
    "PRV_RELATION_V1.0": "0x6183b9fb89295d339edb6bf7addf923f40e4d4a9d49819f585a5e739c35e19ae",
    "PRV_EVENT_V1.0": "0x74f459bc361664bf0e047c7dd6ff51333e3a38ac8986ffb27fa7ef448d15f912",
    "PRV_DECISION_V1.0": "0xa6407e75a6cd1fa44131d0a39effc4d31beb54adc9b1dc0208382446631d7695",
    "PRV_OBSERVATION_V1.0": "0x0c549d863251d84ebd89d1deb36928159f9693c62d40802f7e99250d7bd08938",
    "PRV_RIGHTS_V1.0": "0x186221658e1cdc3262e1cb1da005a7dfcdadf07aaf9564bfd1ddd67d02149bf5",
    "PRV_DOCUMENT_V1.0": "0xff5ad4a4b0a6a9c3d165f18760b57eb6ebc34bcd2f2529238388737dd91037c3",
    "PRV_ATTESTATION_V1.0": "0xd32058c0c6b4c058afd426e3be3d1f989c890cb13134ca656c6e183c4d9fc038",
}
# The SHA-256 of each frozen file's exact bytes. The registered hash above covers a document's
# RFC 8785 form, so it does not change when only whitespace or member order in the file changes;
# this one does, so the files a reader downloads from this repository stay the ones reviewed.
FROZEN_V1_0_FILES = {
    "PRV_ATTESTATION_V1.0": "0x1b46f3f8d0013292f8c81650d34c2c9ffb03db29366e588ffe79ca33846d520f",
    "PRV_DECISION_V1.0": "0x6ab9267a93dc6c6f765a5da67edd49640053d6c52d48108e14c1d485591c4c82",
    "PRV_DOCUMENT_V1.0": "0x0c4e4fc66d1254d1cb49a56c431fc518f6e83905d04f58cf2a12fd464572c2de",
    "PRV_ENTITY_V1.0": "0x9d9389fe8c057de7b4ff975a27467d4546d280d916cd3caea0816654182fbde3",
    "PRV_EVENT_V1.0": "0x4f21b6f85e9085384384f9e7b8f69f7dc87573ea28154b585676397e3de1e355",
    "PRV_OBSERVATION_V1.0": "0xca444966237307180cdb82827ce1b9cf08ce218175f9a26eabbdee1836ca1932",
    "PRV_REGISTRY_V1.0": "0x0c64f9105bb2ad6289613356186713d9303ce8027a6e1e635817bfb89d66e740",
    "PRV_RELATION_V1.0": "0xa2fba9422126afd10eb1eb13984deb54b7bf88cb7012d16caf80ce02701b6a80",
    "PRV_RIGHTS_V1.0": "0xf3b80b6dc1394917c6b1a6d4a2b0abf5186849df0f81c1ddb2c09c02d1c1b39c",
}
CANONICALIZATIONS = {
    "RFC8785_JCS": "docs/canonicalization/RFC8785_JCS.md",
    "RAW_BYTES_LF": "docs/canonicalization/RAW_BYTES_LF.md",
    "RAW_BYTES": "docs/canonicalization/RAW_BYTES.md",
}


def schema_literal(family: str, version: str = CURRENT) -> str:
    return f"{family}_V{version}"


def build_schemas() -> dict[str, dict]:
    core = json.loads((ROOT / "schemas/src/core.json").read_text(encoding="utf-8"))
    families = json.loads((ROOT / "schemas/src/families.json").read_text(encoding="utf-8"))
    out = {}
    for family, f in families.items():
        lit = schema_literal(family)
        props = {"profile": core["properties"]["profile"], "record_type": {"const": family},
                 "kind": {"enum": f["kinds"]}}
        props.update({k: v for k, v in core["properties"].items() if k != "profile"})
        props["body"] = {"$ref": "#/$defs/body"}
        defs = copy.deepcopy(core["$defs"])
        defs["body"] = f["body"]
        out[lit] = {
            "$schema": "https://json-schema.org/draft/2020-12/schema",
            "$id": f"urn:6529-provenance-profile:schema:{lit}",
            "title": lit,
            "description": f["description"] + " Draft of the 6529 provenance profile v1.1; not a ratified standard.",
            "type": "object",
            "properties": props,
            "required": core["required"],
            "additionalProperties": False,
            "allOf": core["allOf"] + f["rules"],
            "$defs": defs,
        }
    return out


def schema_bytes(doc: dict) -> bytes:
    return rfc8785.dumps(doc)


def lf_bytes(path: pathlib.Path) -> bytes:
    b = path.read_bytes()
    if b"\r" in b:
        raise SystemExit(f"{path}: carriage return in a RAW_BYTES_LF document")
    return b


def frozen_schemas() -> dict[str, dict]:
    """The V1.0 schema documents, read from their frozen files."""
    out = {}
    for lit in REGISTERED_V1_0:
        out[lit] = json.loads((ROOT / f"schemas/{lit}.schema.json").read_text(encoding="utf-8"))
    return out


def build_profile(schemas: dict[str, dict]) -> dict:
    families = json.loads((ROOT / "schemas/src/families.json").read_text(encoding="utf-8"))
    jcs_id = keccak256(b"RFC8785_JCS")
    canons = []
    for lit, page in CANONICALIZATIONS.items():
        b = lf_bytes(ROOT / page)
        canons.append({
            "literal": lit, "id": hex0x(keccak256(lit.encode())), "spec": page,
            "specSha256": hex0x(sha256(b)), "specCid": raw_cid_string(b), "specCidHex": hex0x(raw_cid_bytes(b)),
        })
    record_types = [{"literal": f, "id": hex0x(keccak256(f.encode())), "kinds": families[f]["kinds"]} for f in families]
    schema_rows = []
    for lit, doc in list(frozen_schemas().items()) + list(schemas.items()):
        b = schema_bytes(doc)
        frozen = lit in REGISTERED_V1_0
        schema_rows.append({
            "literal": lit, "id": hex0x(keccak256(lit.encode())), "recordType": doc["properties"]["record_type"]["const"],
            "profile": PREVIOUS_PROFILE if frozen else PROFILE,
            "status": "frozen: registered on the Sepolia Museum profile registry" if frozen else "current draft",
            "file": f"schemas/{lit}.schema.json",
            "documentHash": {"algorithm": 1, "digest": hex0x(keccak256(b)), "canonicalization": "RFC8785_JCS",
                             "canonicalizationId": hex0x(jcs_id)},
            "documentCid": raw_cid_string(b), "documentCidHex": hex0x(raw_cid_bytes(b)), "documentBytes": len(b),
        })
    return {
        "profile": PROFILE,
        "previousProfile": PREVIOUS_PROFILE,
        "status": "draft for review; registry not audited; Sepolia test deployments only",
        "ids": "Every literal's ID is keccak256 of its ASCII bytes, as the registry computes it (rule REG-2).",
        "schemaDocuments": "A schema document's hash is keccak256 of its RFC 8785 bytes (algorithm 1, RFC8785_JCS). "
                           "Its CID is the raw CIDv1 of the same bytes.",
        "specPages": "A canonicalization's spec page is hashed as RAW_BYTES_LF; specCid is the raw CIDv1 of its bytes.",
        "subjectDerivation": {
            "v1": 'keccak256(utf8(ns + ".subject." + lower(record_type) + ".v1:" + local_id))',
            "constraints": "ns has no label 'subject' after its first; record_type matches ^[A-Z][A-Z0-9_]*$; "
                           "lower() maps ASCII A-Z to a-z; local_id is printable ASCII without spaces. "
                           "Under these a preimage splits one way only.",
        },
        "fileIndex": {"kind": "6529-provenance file index v1", "spec": "docs/file-index.md"},
        "canonicalizations": canons,
        "recordTypes": record_types,
        "schemas": schema_rows,
    }


def dump(obj) -> str:
    return json.dumps(obj, indent=2, ensure_ascii=False) + "\n"


def generated() -> dict[str, str]:
    """Every generated file's path and expected text."""
    schemas = build_schemas()
    files = {f"schemas/{lit}.schema.json": dump(doc) for lit, doc in schemas.items()}
    files["profile.json"] = dump(build_profile(schemas))
    return files


def main() -> int:
    for rel, text in generated().items():
        (ROOT / rel).write_text(text, encoding="utf-8", newline="\n")
        print(f"wrote {rel}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
