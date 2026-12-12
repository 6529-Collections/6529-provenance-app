# SPDX-License-Identifier: Apache-2.0
"""Builds the profile's generated files from their sources:

- schemas/PRV_*_V1.3.schema.json, the V1.3 schemas, from schemas/src/core.json and
  schemas/src/families.json;
- profile.json, every literal with its ID, every schema with its document hash and CID, and every
  canonicalization with the hash algorithm its spec page names and the hash and CID of the page.

The V1.0, V1.1 and V1.2 schema files are frozen, not generated. The earlier Sepolia Museum profile
registry registered each V1.0 schema by its hash, and the beta.1 Sepolia registry registered each
V1.1 and V1.2 schema, the V1.2 ones in transaction
0x6ef864f3df70dc22d76b76abc61ff769f482347e61959edbaa16db182ffd7d2f; a registration cannot change
(rule REG-3). Every registered file must keep the hashes in REGISTERED; `tools/check.py` fails if
one changes. A change to a schema gets a new literal instead.

The sources build the V1.3 schemas, which the beta.3 Sepolia registry registered in transaction
0x7037db0f9e8dea228e2ad095bc74aa0d2536a22c36ea2cf9cd98c5bdccac9313. Their hashes and bytes are in
REGISTERED and FROZEN_FILES as well, so a source change that alters one fails `tools/check.py`; a
change to V1.3 gets the literal `_V1.4`.

The canonicalization pages are frozen as well. A registry registers a literal with the raw CIDv1
of its page as the spec CID, and the literal with that CID is what the canonicalization means; an
edit would give the page another CID, and every registration of the old one would name a page this
repository no longer has. FROZEN_CANONICALIZATION_PAGES pins the SHA-256 of each page's bytes, and
`tools/check.py` fails if one changes. A correction goes on docs/canonicalization-errata.md.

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
PROFILE = "PRV_PROFILE_V1.2"
PREVIOUS_PROFILE = "PRV_PROFILE_V1.1"
CURRENT = "1.2"
# The next version, built from schemas/src/. CURRENT stays the version the profile's pages call
# current, V1.2, which the Museum's catalog follows.
NEXT_PROFILE = "PRV_PROFILE_V1.3"
NEXT = "1.3"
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
# The Keccak-256 of each V1.1 schema document's RFC 8785 bytes, as the beta.1 Sepolia registry
# (eip155:11155111:0x10e1c00d13c9281d9aed0c8581c41fea95c2bc03) registered it.
REGISTERED_V1_1 = {
    "PRV_REGISTRY_V1.1": "0xbd67b27657a718697ed2af32dde64dbba0fc0fc3857bc2642387e8fd16253364",
    "PRV_ENTITY_V1.1": "0xa80b3350e115ebf0d1823d6b85640431b2106a3538148933388b33f8d2c13c5d",
    "PRV_RELATION_V1.1": "0x4cebaff29542227998dbe529ba2a95cdd7b58a2cda33ba2207aa087030db4c1e",
    "PRV_EVENT_V1.1": "0x1b0b6e3b3889d9706eea7c089754c2f0b26411a829d15a28dd3d3e5d07c89dfd",
    "PRV_DECISION_V1.1": "0xed603d5fbe1942efba7ae708e56f77dce79fe6460ddd0f1306dc4865cdb5d0cc",
    "PRV_OBSERVATION_V1.1": "0xc88febeb259f4d96ec5bc2bd436aa6dd85bd0b8aa331da83927fbdf6a909e9c8",
    "PRV_RIGHTS_V1.1": "0x1941f9f1c87c6041c73b08ce9e095fe4c404a2ce9b7eb6a826242429b2fbcbff",
    "PRV_DOCUMENT_V1.1": "0x6fef432e16d9a01c3f0b3602c11ab158f8d5c7d8cff8a4067bd8a19faff7cdec",
    "PRV_ATTESTATION_V1.1": "0xc432e55af536351acffb5a27151ab2f55486370c4e710e80d0c28340c7f49564",
}
FROZEN_V1_1_FILES = {
    "PRV_REGISTRY_V1.1": "0x9cd9f26d206abf2ea70f5344320067a79279f899cace3e1e96ff3c202c1dce65",
    "PRV_ENTITY_V1.1": "0xb2a5ada82c072799df2b035e60ef5df54be949c5617e5881a26caaab91e5a6d2",
    "PRV_RELATION_V1.1": "0xb2790252d994a2bf08fd5ecfdaa87dbaab90caa828b72ea506bb201e868ba56a",
    "PRV_EVENT_V1.1": "0xe6972ef9fc706d4b753582880ce356f311c455e7143bfd49a261f0ca206b6d93",
    "PRV_DECISION_V1.1": "0xf1865934b83b8d2017532591ed0fb0af7a330d5b1b8c862a554a7be947dc4d0d",
    "PRV_OBSERVATION_V1.1": "0x60d5a213e3f0f815fbac2ffa3f49212c16215bce5630a4bca19fa54364cbc422",
    "PRV_RIGHTS_V1.1": "0x6e9d0238c2d9c55c1bedfa02051484cb2358aaafb1a24336417c14b07c600ee0",
    "PRV_DOCUMENT_V1.1": "0x873b6d4c5939d4c2e7a87f43e4212a97c060caa6f4a897769b282a6b14f65759",
    "PRV_ATTESTATION_V1.1": "0xef722bf4d417448ae07423387629509e35ff52328f309e9a922125df62096b5e",
}
# The Keccak-256 of each V1.2 schema document's RFC 8785 bytes, as the beta.1 Sepolia registry
# registered it in transaction 0x6ef864f3df70dc22d76b76abc61ff769f482347e61959edbaa16db182ffd7d2f
# (block 12,233,078). The files are read as frozen, as the V1.0 and V1.1 ones are.
REGISTERED_V1_2 = {
    "PRV_REGISTRY_V1.2": "0x4341d46fc7469cb47251e1f2fb489c7d300e94cb4979e175c0bf0c0c88c42530",
    "PRV_ENTITY_V1.2": "0xa3d3f28888769091609f21c01b83905c3c661e82fd5e4758bf4a89b912bfbc32",
    "PRV_RELATION_V1.2": "0xd64136d81eadbf3d7483ba72c6fc906fb4e40933452ecc0a83c11dc3031b86f9",
    "PRV_EVENT_V1.2": "0x3dc5f1d3afbde7c2b2955b9a1f6a36e574223aec1578fbd16d4d1dccabf463be",
    "PRV_DECISION_V1.2": "0x7d5f37738462ea273b44557594fe557741e89e13b5ba80eafa973a5ab6eae272",
    "PRV_OBSERVATION_V1.2": "0x5424f6766250311c5cf8e8765ca958788522fccdc3db005e2f1389cb6b554e27",
    "PRV_RIGHTS_V1.2": "0x6796fba18ac09175aaf69d74356c1d680ad5183952e2dbe751404a06299270f5",
    "PRV_DOCUMENT_V1.2": "0x45a259df8380cca64f00a7f304f23bf6ffa288ada8f4b3121e0c5d0d3b7634fd",
    "PRV_ATTESTATION_V1.2": "0x02810d6ed473358ab187e1a2ca32516217ac1c55b306e061a3779846bf8320ab",
}
FROZEN_V1_2_FILES = {
    "PRV_REGISTRY_V1.2": "0x182bb20350eb3c0db5c683f74db0623bb29ac08739f01dc40414a56999ae49a7",
    "PRV_ENTITY_V1.2": "0xd7f9e50910f0b0595d473ace9bee3754f95ce34b517fa25f317b79459ed1c3f1",
    "PRV_RELATION_V1.2": "0x32773348ad1cf066a9be6e2e628a0d61a95496d98d7da22d44a0139cca52b0f1",
    "PRV_EVENT_V1.2": "0xa8cd408a45e47783efc43aecb594916eb31f98950979297a1357ef6f4cbb483c",
    "PRV_DECISION_V1.2": "0x4216819d3f09d097609dd89366bf2f5565292669483c1bcab5869e9a3e5233ab",
    "PRV_OBSERVATION_V1.2": "0x7830abc0c129755847cb35229cb8a1b7f628dc15cfd5bad2e7de93734d82bd87",
    "PRV_RIGHTS_V1.2": "0x2f90d5dd2669d28fc00659701ba82b2ce5d46f3fc0fb0fb447f8a9b04d61e7ce",
    "PRV_DOCUMENT_V1.2": "0xef8f754a1aa92730c0f71423089114f65bb8ca254ef25be9f8258b9c02fdfa0b",
    "PRV_ATTESTATION_V1.2": "0xee2a471ededdc0a29389a3aad790d47ec40fc93f251d0ae2167ed1403504c3ea",
}
# The Keccak-256 of each V1.3 schema document's RFC 8785 bytes, as the beta.3 Sepolia registry
# (eip155:11155111:0xd21b24ae64d82685b0752db11fe6af473999a55c) registered it in transaction
# 0x7037db0f9e8dea228e2ad095bc74aa0d2536a22c36ea2cf9cd98c5bdccac9313 (block 12,277,164). The sources
# still build these files, and must build them byte for byte.
REGISTERED_V1_3 = {
    "PRV_REGISTRY_V1.3": "0x22417a9a880f0969c95a34644d05f44bd96bbab00d65a61a089a4718aa048e9e",
    "PRV_ENTITY_V1.3": "0xd1762ef0a81850ab449f7291aee9f71e132de50cc5a5083facb8ae695694b3c1",
    "PRV_RELATION_V1.3": "0x2649bd61b37f6d6f1550bd76b809d16f87e96ed314a5587b0be67977059c5caa",
    "PRV_EVENT_V1.3": "0xbddbe19134347de3eedf2d3a1524dca149fd6b1fb70fcf3f096de94ce18787b6",
    "PRV_DECISION_V1.3": "0x97f4e5113cf1c355f9c3c463fc445d021e035fe5e32eed4942a9c205d9219e90",
    "PRV_OBSERVATION_V1.3": "0xee608f900aa879d1b82cad34f9b7dbc6622141e88f69ff61451729ec6a4b0571",
    "PRV_RIGHTS_V1.3": "0xeef806c9e376a0bb3d4bec75e47528b0a36adb87e0d6ec17c65498f1d5cdf905",
    "PRV_DOCUMENT_V1.3": "0xf918587981195ca9f87c28d4419513d4e154c8a97252c3cf68833073a13c113e",
    "PRV_ATTESTATION_V1.3": "0xa167f33a8d4dc6393bfe068f3d092a51d1246bc7ac792db682f05e041a93d974",
}
FROZEN_V1_3_FILES = {
    "PRV_REGISTRY_V1.3": "0x00a0683947198ee2208a9fb33b60052f8800d6c97927505625674acb3ef4cd02",
    "PRV_ENTITY_V1.3": "0xf474c09976b7d90fa90438b2c519e3d07514abdcf53bc38073843a7b04a06dd6",
    "PRV_RELATION_V1.3": "0x3759dc1ce3042edef3ff76db2feb8b03aac43068965ad28126894e438dbff8e1",
    "PRV_EVENT_V1.3": "0x1346c6db0a5a01f1a41209388bffc16e3b95dbbcb96bb9abbb3d75cdfabfcacd",
    "PRV_DECISION_V1.3": "0x0be848798099c90ac94d3d8bafbf9d08822f3a6409499cd6e53dadf08bb8fd80",
    "PRV_OBSERVATION_V1.3": "0x02eb002eb471fc842df85eeaeb8a25bcbe6987a085ea357bb39d7d5f0251242c",
    "PRV_RIGHTS_V1.3": "0x8a3c2ed20c92310f2d81c46569f8b4ff612f687c2e6bfed90660006577206491",
    "PRV_DOCUMENT_V1.3": "0x63f90685ac667ac9cd66a2301b45db2b9b35592d814897e2f3ffb4e3c38f74c7",
    "PRV_ATTESTATION_V1.3": "0x088435e23329ed1809a829b985d6a361dae73db2e80e181944ff1f13ffa4ed3d",
}
# The schemas read from their frozen files; the V1.3 ones are built from schemas/src/.
READ_FROZEN = {**REGISTERED_V1_0, **REGISTERED_V1_1, **REGISTERED_V1_2}
# Every registered schema: its registered document hash, its file's SHA-256, the profile it belongs
# to and where it was registered.
REGISTERED = {**READ_FROZEN, **REGISTERED_V1_3}
FROZEN_FILES = {**FROZEN_V1_0_FILES, **FROZEN_V1_1_FILES, **FROZEN_V1_2_FILES, **FROZEN_V1_3_FILES}
FROZEN_PROFILE = {**{lit: "PRV_PROFILE_V1.0" for lit in REGISTERED_V1_0},
                  **{lit: "PRV_PROFILE_V1.1" for lit in REGISTERED_V1_1},
                  **{lit: "PRV_PROFILE_V1.2" for lit in REGISTERED_V1_2},
                  **{lit: "PRV_PROFILE_V1.3" for lit in REGISTERED_V1_3}}
FROZEN_STATUS = {**{lit: "frozen: registered on the Sepolia Museum profile registry" for lit in REGISTERED_V1_0},
                 **{lit: "frozen: registered on the beta.1 Sepolia registry" for lit in REGISTERED_V1_1},
                 **{lit: "current draft; frozen: registered on the beta.1 Sepolia registry" for lit in REGISTERED_V1_2},
                 **{lit: "next draft; frozen: registered on the beta.3 Sepolia registry and the Ethereum mainnet "
                          "Museum registry" for lit in REGISTERED_V1_3}}
CANONICALIZATIONS = {
    "RFC8785_JCS": "docs/canonicalization/RFC8785_JCS.md",
    "RAW_BYTES_LF": "docs/canonicalization/RAW_BYTES_LF.md",
    "RAW_BYTES": "docs/canonicalization/RAW_BYTES.md",
}
# The SHA-256 of each canonicalization page's exact bytes: the digest inside its spec CID, which the
# beta.1 Sepolia registry and the earlier Sepolia Museum profile registry registered.
FROZEN_CANONICALIZATION_PAGES = {
    "RFC8785_JCS": "0x49ff684091e74d19f3bd8093b6fef4839c3d95ae4bd15da40b9eb9eea4fb73aa",
    "RAW_BYTES_LF": "0x3fd7e61961456b7ad13f3098e0e4de376b0b9da0a2f0ecc23407ebbfeadee367",
    "RAW_BYTES": "0xd2e12d61413892064c68f708156fb55f3ac99c1012f0d4d0ee79dd082d33dba6",
}
# The registry's hash algorithms (rule PUB-2): 1 is Keccak-256, 2 is SHA-256.
HASH_ALGORITHMS = {1: "keccak256", 2: "sha256"}


def schema_literal(family: str, version: str = NEXT) -> str:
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
            # A registered schema keeps these bytes, so its description does not say whether a registry holds it.
            "description": f["description"] + f" Draft of the 6529 provenance profile v{NEXT}; not a ratified standard.",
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


def page_algorithm(page: str, b: bytes) -> int:
    """The hash algorithm a canonicalization page names in its table's `Hash algorithm` row, such as
    `| Hash algorithm | 1, Keccak-256 |`."""
    for line in b.decode("utf-8").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) == 2 and cells[0] == "Hash algorithm":
            number = cells[1].split(",")[0].strip()
            if number.isdigit() and int(number) in HASH_ALGORITHMS:
                return int(number)
    raise SystemExit(f"{page}: no Hash algorithm row naming algorithm 1 or 2")


def frozen_schemas() -> dict[str, dict]:
    """The registered schema documents read from their frozen files: every version before V1.3."""
    out = {}
    for lit in READ_FROZEN:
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
            "hashAlgorithm": page_algorithm(page, b),
            "specSha256": hex0x(sha256(b)), "specCid": raw_cid_string(b), "specCidHex": hex0x(raw_cid_bytes(b)),
        })
    record_types = [{"literal": f, "id": hex0x(keccak256(f.encode())), "kinds": families[f]["kinds"]} for f in families]
    schema_rows = []
    for lit, doc in list(frozen_schemas().items()) + list(schemas.items()):
        b = schema_bytes(doc)
        frozen = lit in REGISTERED
        schema_rows.append({
            "literal": lit, "id": hex0x(keccak256(lit.encode())), "recordType": doc["properties"]["record_type"]["const"],
            "profile": FROZEN_PROFILE[lit] if frozen else NEXT_PROFILE,
            "status": FROZEN_STATUS[lit] if frozen else "draft: not registered on any registry",
            "file": f"schemas/{lit}.schema.json",
            "documentHash": {"algorithm": 1, "digest": hex0x(keccak256(b)), "canonicalization": "RFC8785_JCS",
                             "canonicalizationId": hex0x(jcs_id)},
            "documentCid": raw_cid_string(b), "documentCidHex": hex0x(raw_cid_bytes(b)), "documentBytes": len(b),
        })
    return {
        "profile": PROFILE,
        "previousProfile": PREVIOUS_PROFILE,
        "nextProfile": NEXT_PROFILE,
        "status": "draft for review; registry not audited; the Museum's Ethereum mainnet registry holds its "
                  "catalog under V1.3, and its test registries are on Sepolia",
        "ids": "Every literal's ID is keccak256 of its ASCII bytes, as the registry computes it (rule REG-2).",
        "schemaDocuments": "A schema document's hash is keccak256 of its RFC 8785 bytes (algorithm 1, RFC8785_JCS). "
                           "Its CID is the raw CIDv1 of the same bytes.",
        "specPages": "A canonicalization's spec page is hashed as RAW_BYTES_LF; specCid is the raw CIDv1 of its bytes. "
                     "hashAlgorithm is the registry hash algorithm the page names for content under the literal: "
                     "1 Keccak-256, 2 SHA-256. The pages are frozen; corrections are in docs/canonicalization-errata.md.",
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


# Lookahead and lookbehind. JSON Schema's regular-expression subset lists lookahead, but validators
# built on RE2, Go's among them, compile neither, and such a reader could not load the schema.
LOOKAROUND = ("(?=", "(?!", "(?<=", "(?<!")


def lookaround_patterns(doc) -> list[str]:
    """Each pattern in a schema document that uses lookahead or lookbehind."""
    out: list[str] = []

    def walk(o):
        if isinstance(o, dict):
            p = o.get("pattern")
            if isinstance(p, str) and any(x in p for x in LOOKAROUND):
                out.append(p)
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(doc)
    return out


def generated() -> dict[str, str]:
    """Every generated file's path and expected text."""
    schemas = build_schemas()
    files = {f"schemas/{lit}.schema.json": dump(doc) for lit, doc in schemas.items()}
    files["profile.json"] = dump(build_profile(schemas))
    return files


def main() -> int:
    for lit, doc in build_schemas().items():
        bad = lookaround_patterns(doc)
        if bad:
            raise SystemExit(f"{lit}: a pattern uses lookahead or lookbehind, which RE2-based validators cannot "
                             f"compile: {bad[0]}")
    for rel, text in generated().items():
        (ROOT / rel).write_text(text, encoding="utf-8", newline="\n")
        print(f"wrote {rel}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
