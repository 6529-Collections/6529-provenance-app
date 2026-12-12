# 6529 provenance profile

With this profile, a museum, an archive or a collection publishes its curatorial record in shapes
any reader can read, check and reuse, with no platform in between. What the institution holds, what
it says about each work and every change it makes go into its own
[`ProvenanceRegistry`](https://github.com/6529-Collections/6529-provenance) on Ethereum. The
registry holds every version's hash, history and storage locations, with no dependence on the
institution's servers, on 6529's or on any platform's. The content itself stays readable while
someone keeps a copy: pinned on IPFS, stored on Arweave or held anywhere else, since the hash on
the chain checks any copy, wherever it comes from. Any institution can deploy a registry without
asking anyone, and anyone can read it and check its content without permission. Because every
institution uses the same families, a reader who has never seen an institution's records can tell
what each one claims and check it.

The registry stores versions of records by hash and location and controls who can write. It does
not read content. The profile says what a record means. It defines nine record-type families, one
JSON payload core they share, a subject-ID rule, three canonicalizations and a file-index format,
with JSON Schemas, examples and a checker. With it, a reader can:

- tell a description, an event, a decision, a measurement and a third party's signed statement
  apart by record type, from the registry's event log, before fetching any content;
- recompute a version's subject ID and effective time from its payload and compare them with what
  the registry holds ([core.md](docs/core.md));
- see why each version exists: a first statement, an update, a correction, a redaction or a
  migration;
- check a sealed record's full payload against its public stub, when the institution discloses it
  ([gaps.md](docs/gaps.md#sealed-records)).

The record has limits. Only the registry's owner, normally the institution's Safe, and the
publisher keys it authorizes can write to it. The owner can delete a version's CID, Arweave ID and
label; the version's hashes and lineage stay, marked deleted, and the transaction that published it
stays in Ethereum's history. Content on IPFS can be fetched while someone pins it. A copy on Arweave
stays after a deletion. [gaps.md](docs/gaps.md) lists what the profile leaves open.

**Status: draft v1.2, for review.** Nothing here is ratified. The registry itself is not audited.
The 6529 Network Museum's registry runs on Ethereum mainnet, and its test registries on Sepolia
([deployments](https://github.com/6529-Collections/6529-provenance/blob/main/docs/deployments.md#ethereum-mainnet-museum-registry)).

The current schemas are the nine `PRV_*_V1.2`, which add optional Getty AAT and other vocabulary
terms and exact EDTF dates, seasons included ([V1.2](docs/README.md#v12)). The nine `PRV_*_V1.3`
are the next version, which the Museum's `v1.0.0-beta.3` registry registered on 5 December 2026
([`0x7037db0f…c9313`](https://sepolia.etherscan.io/tx/0x7037db0f9e8dea228e2ad095bc74aa0d2536a22c36ea2cf9cd98c5bdccac9313), block 12,277,164). They date decisions and observations
older than 1970, keep dates as their sources wrote them, take signers and tokens on any chain, give
a sale its price, and add moral rights and cultural protocols ([V1.3](docs/README.md#v13)). The
Museum's registry on
Sepolia, `0xD21b24aE64D82685B0752db11Fe6af473999A55C` of contract `v1.0.0-beta.3`, holds the
Museum's catalog under V1.2. The earlier Sepolia Museum
registry `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03`, of contract `v1.0.0-beta.1`, registered the
nine `PRV_*_V1.1` and then the nine `PRV_*_V1.2` ([`0x6ef864f3…d7d2f`](https://sepolia.etherscan.io/tx/0x6ef864f3df70dc22d76b76abc61ff769f482347e61959edbaa16db182ffd7d2f)), with the hashes
and CIDs in [`profile.json`](profile.json). It holds the Museum's catalog as 589 V1.1 records in
release 1, and as version 2 of each, under V1.2, in release 2
([deployments](https://github.com/6529-Collections/6529-provenance/blob/main/docs/deployments.md)).
An earlier Sepolia test registry, the Sepolia Museum profile registry
`0xFF4d580292E85A9532E7653fadFD53F97cdA6B5e`, holds the same catalog under the earlier
`PRV_*_V1.0` schemas. A registration cannot change, so the nine V1.0 schema files stay byte for
byte as that registry registered them, and the checker fails if one changes. The V1.1 and V1.2
files are pinned the same way. V1.1 signs a statement's referent and claim, lets a sealed record publish only
the fields it lists, and bounds integers ([changes](docs/README.md#v11)). The Museum's registry on
Ethereum mainnet, `0x03412407fB9B9c38fFBA1046712a6d8cd9D52707` of contract `v1.0.0`, registered the
nine `PRV_*_V1.3` on 11 December 2026 and holds the Museum's catalog under V1.3
([deployments](https://github.com/6529-Collections/6529-provenance/blob/main/docs/deployments.md#ethereum-mainnet-museum-registry)).

## Families

Each family holds claims with one kind of authority, so a reader filtering the log by record type
knows how far to trust what it finds. `kind` separates the classes inside a family
([why the lines fall here](history/uses-and-generalization.md#42-families)).

| Record type | What a record asserts |
| --- | --- |
| [`PRV_REGISTRY`](docs/families/PRV_REGISTRY.md) | Who runs the registry, its namespace, keys, aliases and successor |
| [`PRV_ENTITY`](docs/families/PRV_ENTITY.md) | What a thing is |
| [`PRV_RELATION`](docs/families/PRV_RELATION.md) | A typed edge with its own evidence or lifecycle |
| [`PRV_EVENT`](docs/families/PRV_EVENT.md) | Something happened, reported with sources |
| [`PRV_DECISION`](docs/families/PRV_DECISION.md) | The institution decided something |
| [`PRV_OBSERVATION`](docs/families/PRV_OBSERVATION.md) | A measurement by a stated method at a stated time |
| [`PRV_RIGHTS`](docs/families/PRV_RIGHTS.md) | A rights position |
| [`PRV_DOCUMENT`](docs/families/PRV_DOCUMENT.md) | An authored text or media publication |
| [`PRV_ATTESTATION`](docs/families/PRV_ATTESTATION.md) | A third party's signed statement, held by the institution |

Your records carry the identifiers and dates your collection system already uses: accession
numbers, CAIP-19 tokens, Getty ULAN and TGN IDs, Wikidata IDs and EDTF dates. The families line up
with [CIDOC CRM and Linked Art](docs/museum-standards.md) kind by kind, and the page says where the
fit is partial.

## What is here

| Path | What it holds |
| --- | --- |
| [`profile.json`](profile.json) | Every literal with its ID, every schema with its document hash and CID, every canonicalization with its spec page's hash and CID. Generated. |
| [`docs/`](docs/README.md) | The specification: the payload core, subject IDs, one page per family, canonicalizations, the file index, attestations, the gaps |
| [`history/`](history) | The proposal v1 was drafted from. Where it and `docs/` differ, `docs/` holds. |
| [`schemas/`](schemas) | JSON Schema 2020-12, one per family and version: V1.3 generated from `schemas/src/`, and V1.0, V1.1 and V1.2 frozen as registered |
| [`examples/valid`](examples/valid), [`examples/invalid`](examples/invalid) | Payloads the checker accepts, and payloads it must reject, each naming the error |
| [`examples/sepolia`](examples/sepolia) | A fixed snapshot of records read on 23 November 2026 from an earlier Sepolia test registry, before profile V1.1, with copies of their content |
| [`vectors/integers.json`](vectors/integers.json) | Number tokens and whether a payload may hold them, shared with the TypeScript package |
| [`vectors/depth.json`](vectors/depth.json) | Payloads at the nesting limit and past it, shared with the TypeScript package |
| [`vectors/file-index-cid.json`](vectors/file-index-cid.json) | The `cid` texts a file index entry can carry and those it cannot, shared with the TypeScript package |
| [`vectors/records.json`](vectors/records.json) | What the checker concludes for every example: subject ID, digests, CID, error codes and the checks it could not run |
| [`vectors/tokens.json`](vectors/tokens.json) | The tokens each example names, and release manifests whose token maps are right or wrong ([token-index.md](docs/token-index.md)) |
| [`vectors/vocabulary.json`](vectors/vocabulary.json) | The forms of Getty, Wikidata and CAIP-19 IDs, and the findings of the optional vocabulary checks on small policies |
| [`vocabularies/`](vocabularies) | Example vocabulary policies for the optional checks ([vocabularies.md](docs/vocabularies.md)) |
| [`context/`](context) | The optional JSON-LD contexts for V1.1 and V1.2 payloads, in three editions that differ in how a set's members expand and in the base of the profile's terms, and for V1.3 payloads ([json-ld.md](docs/json-ld.md)) |
| [`tools/check.py`](tools/check.py) | The conformance checker ([conformance.md](docs/conformance.md)), with the optional vocabulary checks ([vocabularies.md](docs/vocabularies.md)) |
| [`tools/fetch_release.py`](tools/fetch_release.py) | Downloads a release's records by the CIDs its manifest lists, keeping each only if its bytes match, within a time and byte budget, and resumes a stopped run ([vocabularies.md](docs/vocabularies.md#the-museums-catalog)) |
| [`tools/bootstrap.py`](tools/bootstrap.py) | Prints the registration calls as calldata; sends nothing |
| [`tools/build.py`](tools/build.py) | Regenerates `profile.json` and the schemas |

## Run the checks

The tools need Python 3.10 or later and the [`rfc8785`](https://pypi.org/project/rfc8785/)
package, version 0.1.4. [requirements.txt](requirements.txt) pins it with the SHA-256 of each file
PyPI publishes for it. Run the tools from the repository root:

```sh
pip install --require-hashes -r profile/requirements.txt
python profile/tools/check.py
python profile/tools/check.py --evidence-dir path/to/content my-record.json
python profile/tools/bootstrap.py
```

`bootstrap.py` prints all 21 calls a new registry needs: three canonicalizations, nine record types
and nine schemas. On a registry that already holds a literal, the call that registers it again
reverts, and the whole Safe transaction with it (rule REG-3). For such a registry, add
`--skip LITERAL` for each literal it holds ([conformance.md](docs/conformance.md#bootstrap)).

With no files, `check.py` tests this repository. With files, it validates each one as untrusted
input. It reports what it checked locally, what it compared with the envelope and what only the
chain can establish, and exits 1 when a file fails. [conformance.md](docs/conformance.md) lists
what it tests and its error codes. CI runs it on Python 3.10 and 3.12.

Three additions are optional. The vocabulary checks measure records against a policy of Getty,
Wikidata, token and accession-number IDs ([vocabularies.md](docs/vocabularies.md)). The JSON-LD
context reads a payload as linked data ([json-ld.md](docs/json-ld.md)). The Spectrum guide maps
collections-management procedures to the families ([spectrum.md](docs/spectrum.md)).

## License

Apache-2.0, as the registry. See [LICENSE](../LICENSE).
