# Notice: Linked Art test fixtures

`museum/` holds 29 records of the 6529 Network Museum's catalog, byte for byte as release 1 of the
Sepolia registry `0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03` published them. `museum/index.json`
gives each record's subject ID, version, CID, publisher, block time and digest, read from the
registry at block 12,232,876. The test hashes each file and compares it with its digest, so the
files are never edited, reformatted or renamed here.

The records restate the Museum's catalog at commit `92966f2836ebf2af06edfe0fe2cff25041307c92` of
[6529-Collections/6529networkmuseum](https://github.com/6529-Collections/6529networkmuseum). They keep
the rights the Museum gives them. The Museum's
[RIGHTS.md at that commit](https://github.com/6529-Collections/6529networkmuseum/blob/92966f2836ebf2af06edfe0fe2cff25041307c92/RIGHTS.md)
states them: Museum-authored writing, data, schemas, scripts and tests are dedicated to the public
domain under CC0 1.0, unless a file or record states other terms. Artworks, token media, artist
texts, quoted material and other third-party evidence keep their own licenses and copyright, and a
copy here grants no right beyond those. The Apache License 2.0 of this repository does not apply to
these copies.

`expected.json` is the export of those records with the test's options. It is generated: run
`WRITE_LINKED_ART=1 pnpm vitest run test/linkedArt.test.ts` after a change to the mapping, and review
the diff.
