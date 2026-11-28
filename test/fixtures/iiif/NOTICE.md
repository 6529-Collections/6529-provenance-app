# Notice: IIIF test fixtures

`payloads/` holds byte-for-byte copies of twelve profile V1.1 records of the 6529 Network Museum
catalog, as published in release 1 of the Sepolia registry
`0x10e1c00D13c9281d9aed0c8581C41fEA95C2bc03`. `records.json` gives each record's subject ID,
version and CID, and the tests check that each copy still hashes to its CID. The records were
built from the Museum repository,
[6529-Collections/6529networkmuseum](https://github.com/6529-Collections/6529networkmuseum), at
commit `92966f2836ebf2af06edfe0fe2cff25041307c92`. The copies are never edited, reformatted or
renamed here.

The copies keep the rights the Museum gives them. The Museum's
[RIGHTS.md at that commit](https://github.com/6529-Collections/6529networkmuseum/blob/92966f2836ebf2af06edfe0fe2cff25041307c92/RIGHTS.md)
states them: Museum-authored writing, data, schemas, scripts and tests are dedicated to the public
domain under CC0 1.0, unless a file or record states other terms. Artworks, token media, artist
texts, quoted material and other third-party evidence keep their own licenses and copyright, and a
copy here grants no right beyond those. The Apache License 2.0 of this repository does not apply to
these copies.

The images the records name are not copied. The tests use only their pixel sizes and, in
`test/iiif.test.ts`, the first bytes of two image headers.

`expected.json` is the output of `buildIiif` over these records. Rewrite it with
`WRITE_IIIF_GOLDEN=1 pnpm vitest run test/iiif.test.ts` and review the diff.
