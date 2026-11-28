# Notice: LIDO and PREMIS test fixtures

`records/` holds byte-for-byte copies of 15 record payloads that release 1 of the Sepolia Museum
registry `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03` publishes. They are profile V1.1 records of
the 6529 Network Museum's catalog, built from the Museum repository,
[6529-Collections/6529networkmuseum](https://github.com/6529-Collections/6529networkmuseum), at
commit `92966f2836ebf2af06edfe0fe2cff25041307c92`. The tests hash each file and compare it with the
registry's digest, which `chain.json` records with the other chain facts, so the files are never
edited, reformatted or renamed here.

The copies keep the rights the Museum gives them. The Museum's
[RIGHTS.md at that commit](https://github.com/6529-Collections/6529networkmuseum/blob/92966f2836ebf2af06edfe0fe2cff25041307c92/RIGHTS.md)
states them: Museum-authored writing, data, schemas, scripts and tests are dedicated to the public
domain under CC0 1.0, unless a file or record states other terms. Artworks, token media, artist
texts, quoted material and other third-party evidence keep their own licenses and copyright, and a
copy here grants no right beyond those. The Apache License 2.0 of this repository does not apply to
these copies.

`lido.xml` and `premis.xml` are the exports the tests expect from these records.
