// SPDX-License-Identifier: Apache-2.0
// Checks IIIF, Linked Art, LIDO and PREMIS output against the official schemas, each file pinned by
// its address and SHA-256.
//
//   node scripts/standards-schemas.mjs --iiif DIR --linked-art DIR --lido PATH --premis PATH
//
// checks every .json file under each JSON folder and every .xml file at each XML path, a file or a
// folder, and prints the counts; it exits 1 when any file fails. test/standards-schemas.test.ts runs
// the same checks on the exporters' golden files.
//
// - IIIF: the Presentation 3 schema of the consortium's presentation validator.
// - Linked Art: the class schemas of linked-art/json-validator, chosen by each document's `type`,
//   and JSON-LD expansion with the official context in safe mode, which fails on any term the
//   context does not define.
// - LIDO: the LIDO 1.1 XML Schema from lido-schema.org, with the files it imports: the W3C schemas
//   of the XML namespace and XLink, and GML 3.1.1 with its SMIL 2.0 schemas from schemas.opengis.net.
// - PREMIS: the PREMIS 3.0 XML Schema from the Library of Congress, which imports nothing.
//
// The XML Schemas are checked with xmllint-wasm, libxml2's xmllint compiled to WebAssembly, a dev
// dependency. It reads files from memory only, so every schemaLocation is pointed at a pinned file
// before it runs and the validator never reaches the network.
//
// Every file is fetched once from its publisher, the JSON schemas and the context from GitHub at the
// pinned commits, checked against its SHA-256 and kept in node_modules/.cache/standards-schemas. Each
// load checks the hash again. When the LIDO schema's publisher does not answer, the same bytes are
// fetched from a copy at a pinned commit on GitHub, and the same SHA-256 decides. None is copied
// into this repository; the IIIF validator's repository states no licence.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, URL } from "node:url";
import Ajv from "ajv";
import jsonld from "jsonld";
import xmllint from "xmllint-wasm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(ROOT, "node_modules", ".cache", "standards-schemas");

const IIIF_VALIDATOR =
  "https://raw.githubusercontent.com/IIIF/presentation-validator/749b0dafdc3769f59a957f8746f1012fd9df5b93";
const LINKED_ART_VALIDATOR =
  "https://raw.githubusercontent.com/linked-art/json-validator/43277cc20e088de0611868bb34ea2cf4d279016e";
const LINKED_ART_SITE =
  "https://raw.githubusercontent.com/linked-art/linked.art/7650a86504e77b2f49b119956786676c6b84071c";
// The XML Schemas name these files with http:// addresses; the same bytes are fetched over https.
const GML = "https://schemas.opengis.net/gml/3.1.1";
const gml = (path, sha256) => ({ url: `${GML}/${path}`, sha256 });

/** Every pinned file: where it comes from and the SHA-256 of its bytes. */
export const PINNED = {
  iiif: {
    url: `${IIIF_VALIDATOR}/schema/iiif_3_0.json`,
    sha256: "ed66d2deb7a451725325a9725651a943a03bc6749b09d3b2ded75e046d6b0226",
  },
  "linked-art/core": {
    url: `${LINKED_ART_VALIDATOR}/schema/core.json`,
    sha256: "063e876ce2d57ac3c8b6cc3fc90b4edcd037eb50a8e14a2a15fe329566e31ab6",
  },
  "linked-art/concept": {
    url: `${LINKED_ART_VALIDATOR}/schema/concept.json`,
    sha256: "e8770577a35dd0f3f108e0df3a5e68234c2e0113d4946e7b5957027a883b7329",
  },
  "linked-art/digital": {
    url: `${LINKED_ART_VALIDATOR}/schema/digital.json`,
    sha256: "dc5ae51f8c92e3fa697968e26acdbe065202fbcf4d0e5f529916def2df9e67ef",
  },
  "linked-art/event": {
    url: `${LINKED_ART_VALIDATOR}/schema/event.json`,
    sha256: "8e465e91c276e507587622d5cbc470aad1ddcec0b630578f123c62b0f37effcf",
  },
  "linked-art/group": {
    url: `${LINKED_ART_VALIDATOR}/schema/group.json`,
    sha256: "87ebd65c0c6f8d10bbd3b2cc9d028a17dc2e022dda97004fb6fba62e27dcffdc",
  },
  "linked-art/image": {
    url: `${LINKED_ART_VALIDATOR}/schema/image.json`,
    sha256: "0b777196ed77a35af99ca5b58338a6b00015f1a3f9717dccff53a2aec053616a",
  },
  "linked-art/object": {
    url: `${LINKED_ART_VALIDATOR}/schema/object.json`,
    sha256: "b2de09e39ff0201bcbbb2bf8616996feafd32645c577d5d04621bd294675affb",
  },
  "linked-art/person": {
    url: `${LINKED_ART_VALIDATOR}/schema/person.json`,
    sha256: "6a23a254e355dbc57aa3ec114b6b38f6dd07f99d33e22d177c3bfd76df9710ee",
  },
  "linked-art/place": {
    url: `${LINKED_ART_VALIDATOR}/schema/place.json`,
    sha256: "2a8916bff823db5194f1d15f7fa2f094daaaa00f24649e410d1ebada7a13ccb2",
  },
  "linked-art/provenance": {
    url: `${LINKED_ART_VALIDATOR}/schema/provenance.json`,
    sha256: "07f5209a8a893e06f13d128220ec13665f2451596b6e9692f330ee584843b48f",
  },
  "linked-art/set": {
    url: `${LINKED_ART_VALIDATOR}/schema/set.json`,
    sha256: "ceb14602d75e34379cc830660fa7fcc5382ba8a5d7e15044da7421d909681138",
  },
  "linked-art/text": {
    url: `${LINKED_ART_VALIDATOR}/schema/text.json`,
    sha256: "3c471adeb4b06b98b39219cbcf8a7709c5ea2681494fd5daf411caf2041a8f79",
  },
  "linked-art/abstract": {
    url: `${LINKED_ART_VALIDATOR}/schema/abstract.json`,
    sha256: "3c0bcc501f56ccc5b4623cd410207c7f79de76134757c562d151dc0e7858be5a",
  },
  "linked-art/context": {
    url: `${LINKED_ART_SITE}/docs/ns/v1/linked-art.json`,
    sha256: "3017421203aba8ea73f159aced1285e35b37cee49b5648cf19b01f237025f165",
  },
  lido: {
    url: "https://lido-schema.org/schema/v1.1/lido-v1.1.xsd",
    sha256: "dfa51da6d50dc18d0dd4454a238808bf3051b92547b14eafdd4a2fa855750db6",
    // The same bytes in this organization's backend repository, at a fixed commit, for when
    // lido-schema.org does not answer.
    mirror:
      "https://raw.githubusercontent.com/6529-Collections/6529seize-backend/eb35f0ee3caac5498cbcf72f923b7ab5783aea38/src/artwork-documentation/museum/export/schemas/lido-v1.1.xsd",
  },
  premis: {
    url: "https://www.loc.gov/standards/premis/v3/premis-v3-0.xsd",
    sha256: "03b8a77a20b32b882ad799e12262671d07ad18210c60233f4e613a1289491cba",
  },
  // The XML namespace's schema at two addresses: LIDO imports the 2001/03 one, and XLink and SMIL
  // the current one. The validator reads the first import of a namespace and skips the other.
  "w3c/xml-2001-03": {
    url: "https://www.w3.org/2001/03/xml.xsd",
    sha256: "0ed94db44402526e7a683424d0bd4b65e5bc50e65d9b9a762b11b30bae06d0c8",
  },
  "w3c/xml": {
    url: "https://www.w3.org/2001/xml.xsd",
    sha256: "61960fb3131e38022caad5360e2f33a3382578ab3c80cd58bd74320ede61b20c",
  },
  "w3c/xlink": {
    url: "https://www.w3.org/1999/xlink.xsd",
    sha256: "c3dbbaa28b884377ecd4a6c49d1f12566d8227cb0dce8ced10c0f66f8fa266e3",
  },
  // GML 3.1.1, every file gml.xsd includes or imports.
  "gml/base/basicTypes.xsd": gml(
    "base/basicTypes.xsd",
    "1ad3ab76ce16b5d272d3b2adad25144eef5c340dcf4709f360ecbc092dc9111e",
  ),
  "gml/base/coordinateOperations.xsd": gml(
    "base/coordinateOperations.xsd",
    "31e238a7625bb6f08d3b7f2d8cadd3817e0ccb269279ce0d4134d5848ad824b3",
  ),
  "gml/base/coordinateReferenceSystems.xsd": gml(
    "base/coordinateReferenceSystems.xsd",
    "5d194502380d66f6750c481f68ffbabefb4a8790dbebb4e3047135a871b29f83",
  ),
  "gml/base/coordinateSystems.xsd": gml(
    "base/coordinateSystems.xsd",
    "ba5d4d351d1ecc275abaa88bc3f4e263526e869056ec8d11b6b4cfa6cf1eb5fd",
  ),
  "gml/base/coverage.xsd": gml(
    "base/coverage.xsd",
    "68f46c8de0c0ccd9ccd02b0f490117edc2ca8d57c0609796173f2f4c658dabb3",
  ),
  "gml/base/dataQuality.xsd": gml(
    "base/dataQuality.xsd",
    "5e0398809ebf1885b04f413df12569a7eddc7773975db1ad3e57329b844a8151",
  ),
  "gml/base/datums.xsd": gml(
    "base/datums.xsd",
    "68b341e83a6b7132e1ee63f8fcffadc5125a2bdbdda2e7d1a5611d8162ae4649",
  ),
  "gml/base/defaultStyle.xsd": gml(
    "base/defaultStyle.xsd",
    "365b26485e119440901a25dd46886de12cfd2b0f27d8b465f1c506afa275d5a3",
  ),
  "gml/base/dictionary.xsd": gml(
    "base/dictionary.xsd",
    "0c031a4cf085a1e495a85762172a13c5221c25af23007b3328f95ecc63601b79",
  ),
  "gml/base/direction.xsd": gml(
    "base/direction.xsd",
    "6dcede87a2fec8d9daa1fcd605a5596481c528147990ca0856c33e60bee066f7",
  ),
  "gml/base/dynamicFeature.xsd": gml(
    "base/dynamicFeature.xsd",
    "a17d6b052cb75ed6b342f9d7526b642daf31b715e588bc3b72cb0068a18b6afe",
  ),
  "gml/base/feature.xsd": gml(
    "base/feature.xsd",
    "36dd578e74bfc913e7b8f78e1003a98bbabaadb693ea7d577dcb7ae8b5d86806",
  ),
  "gml/base/geometryAggregates.xsd": gml(
    "base/geometryAggregates.xsd",
    "b438f20abb5697b87d68979c44021117a859bbb8f0bdf44488c68bfc8145ca2b",
  ),
  "gml/base/geometryBasic0d1d.xsd": gml(
    "base/geometryBasic0d1d.xsd",
    "addfe8997866b9b19e06dcab4c36ec99a23cc352c9d66ca0c0dbac9b245d8421",
  ),
  "gml/base/geometryBasic2d.xsd": gml(
    "base/geometryBasic2d.xsd",
    "f70d60629adf0e6cb17a735c0aa1367d4073458822c4a89e1034cfffebd050a9",
  ),
  "gml/base/geometryComplexes.xsd": gml(
    "base/geometryComplexes.xsd",
    "2ce094104fa5bde175fe1246e2c2612ae16862bd730b16896e04146954f7cb3d",
  ),
  "gml/base/geometryPrimitives.xsd": gml(
    "base/geometryPrimitives.xsd",
    "298d359d83610e0c0efd4ae14bdd3d38ab6167e08b065bfb72e66a209cac70fe",
  ),
  "gml/base/gml.xsd": gml("base/gml.xsd", "b7fcaf63660b8f9505c383edaf7ed4aa25d0750129eeb3819e1654dd996ff755"),
  "gml/base/gmlBase.xsd": gml(
    "base/gmlBase.xsd",
    "5853e7faf42272adeb8dea0c7739243fc5221228dd4ac2f16ea4eaf30ac67709",
  ),
  "gml/base/grids.xsd": gml(
    "base/grids.xsd",
    "184a953eb4ee6bfe17c62e2a407446af602782d167916f1b7b2c0529f22114cd",
  ),
  "gml/base/measures.xsd": gml(
    "base/measures.xsd",
    "c53bf83033bf989baa6ca50d956a46f90b23862ae2463879b9051d779ecdfaec",
  ),
  "gml/base/observation.xsd": gml(
    "base/observation.xsd",
    "000a77173d4979e2cad9d696d173abad2d30c807e197f2cf05c45dc9e294187d",
  ),
  "gml/base/referenceSystems.xsd": gml(
    "base/referenceSystems.xsd",
    "d07424782a210b1719e3131a104a1f95dbd84ee789a9e8fed4f7d2a6c11c2b57",
  ),
  "gml/base/temporal.xsd": gml(
    "base/temporal.xsd",
    "208f43442ebcf91666885396d2cac5dc06cb8da880a30bf26902d56fe2acbfe3",
  ),
  "gml/base/temporalReferenceSystems.xsd": gml(
    "base/temporalReferenceSystems.xsd",
    "a849439f6cf97b6f1ddc5ec6d0eace9d96d234cd6003277eab6787855b330e6e",
  ),
  "gml/base/temporalTopology.xsd": gml(
    "base/temporalTopology.xsd",
    "c507feed9f9393e616c887189a6ad4dfb227e0cb51d9410a2f80dce395266925",
  ),
  "gml/base/topology.xsd": gml(
    "base/topology.xsd",
    "08cbe50aa848765dfecda183106a91cc533e9615f46e0feebcc9d6d03d9ab23e",
  ),
  "gml/base/units.xsd": gml(
    "base/units.xsd",
    "d7044a7aac4f4ed239dc5d6075cb9d8ce3cbf821472fb9bc3ac0007037052055",
  ),
  "gml/base/valueObjects.xsd": gml(
    "base/valueObjects.xsd",
    "3e2eb6a488ec4ed70089b9ec8edc0d830305dd5efc8c754b6dec57566332679d",
  ),
  "gml/smil/smil20-language.xsd": gml(
    "smil/smil20-language.xsd",
    "71a6af850b0701b34c594ba749ed42ce621cf669b3cb0ec339ce9dd254314787",
  ),
  "gml/smil/smil20.xsd": gml(
    "smil/smil20.xsd",
    "3e5224ef365247c202680e64d8e7bba4882697bc38442bbb883a8dd12cb86315",
  ),
};

export const LINKED_ART_CONTEXT_URL = "https://linked.art/ns/v1/linked-art.json";

/** The Getty AAT concept for a provenance activity, which selects the provenance schema. */
const PROVENANCE_ACTIVITY = "http://vocab.getty.edu/aat/300055863";

/** The class schema for each top-level Linked Art type. An Activity is a provenance activity or an event. */
const CLASS_SCHEMA = {
  HumanMadeObject: "object",
  VisualItem: "image",
  LinguisticObject: "text",
  DigitalObject: "digital",
  Person: "person",
  Group: "group",
  Set: "set",
  PropositionalObject: "abstract",
  Place: "place",
  Type: "concept",
  Activity: "event",
  Event: "event",
  Period: "event",
};

const sha256Hex = (b) => createHash("sha256").update(b).digest("hex");
const messageOf = (e) => (e instanceof Error ? e.message : String(e));

// Fetches a URL, trying three times: a publisher's server can refuse a burst of requests, such as
// the first run of the test files in parallel workers. Each try ends after `tryTimeoutMs`, so a
// server that accepts the connection and then stalls fails in time for the mirror. Three tries and
// their waits take at most 48 seconds; with a healthy mirror, a stalled publisher brings the golden
// LIDO test to about 51 of its 60 seconds.
async function fetchWithRetries(url, fetch, retryDelayMs, tryTimeoutMs) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: globalThis.AbortSignal.timeout(tryTimeoutMs) });
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      if (attempt === 3) throw e;
      await sleep(retryDelayMs * attempt);
    }
  }
}

/**
 * A pinned file's bytes from its publisher. When the publisher fails, by a network error, an HTTP
 * error or a try that takes longer than `tryTimeoutMs`, and the pin names a `mirror`, the bytes come
 * from the mirror instead, and `warn` is told. The bytes must have the pinned SHA-256 either way;
 * any others throw. Wrong bytes from the publisher throw without trying the mirror.
 */
export async function fetchPinnedBytes(
  pin,
  { fetch = globalThis.fetch, retryDelayMs = 1000, tryTimeoutMs = 15_000, warn = console.warn } = {},
) {
  let bytes;
  let from = pin.url;
  let publisherError;
  try {
    bytes = await fetchWithRetries(pin.url, fetch, retryDelayMs, tryTimeoutMs);
  } catch (e) {
    if (!pin.mirror) throw e;
    publisherError = e;
    from = pin.mirror;
    try {
      bytes = await fetchWithRetries(pin.mirror, fetch, retryDelayMs, tryTimeoutMs);
    } catch (fromMirror) {
      const both = `${pin.url} failed (${messageOf(e)}), and so did its mirror (${messageOf(fromMirror)})`;
      throw new Error(both, { cause: fromMirror });
    }
  }
  const sha = sha256Hex(bytes);
  if (sha !== pin.sha256) throw new Error(`${from}: SHA-256 ${sha}, pinned ${pin.sha256}`);
  if (publisherError)
    warn(
      `${pin.url} failed (${messageOf(publisherError)}); its pinned bytes came from the mirror ${pin.mirror}`,
    );
  return bytes;
}

// Reads a pinned file's bytes from the cache, or fetches them, and checks their SHA-256 either way.
// Test files run in parallel workers, so a cached copy is written to a temporary name and renamed
// into place, and a copy that fails its hash, such as one another worker is still writing, is
// fetched again.
async function pinnedBytes(name) {
  const pin = PINNED[name];
  const file = join(CACHE, `${pin.sha256}${extname(new URL(pin.url).pathname)}`);
  let bytes = await readFile(file).catch(() => undefined);
  if (bytes === undefined || sha256Hex(bytes) !== pin.sha256) {
    bytes = await fetchPinnedBytes(pin);
    await mkdir(CACHE, { recursive: true });
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(tmp, bytes);
    // Another worker may have put the same bytes there first; either copy is the pinned one.
    await rename(tmp, file).catch(() => rm(tmp, { force: true }));
  }
  return bytes;
}

async function pinned(name) {
  return JSON.parse(new TextDecoder().decode(await pinnedBytes(name)));
}

// An import, include, redefine or override and its schemaLocation, in any namespace prefix. The
// pinned files hold no such element inside a comment.
const SCHEMA_LOCATION =
  /(<(?:[\w.-]+:)?(?:import|include|redefine|override)\b[^>]*?\bschemaLocation\s*=\s*)(["'])([^"']*)\2/g;

/** The path of a pinned file in xmllint's in-memory file system: its host and path. */
const memoryPath = (name) => {
  const u = new URL(PINNED[name].url);
  return `${u.host}${u.pathname}`;
};

const XSD_PINS = new Map(
  Object.keys(PINNED)
    .filter((n) => PINNED[n].url.endsWith(".xsd"))
    .map((n) => [PINNED[n].url, n]),
);
const xmlSchemaFiles = new Map();

/**
 * One pinned XML Schema, read once, with each schemaLocation replaced by the absolute in-memory
 * path of the pinned file it names, and the names of those files. A location is resolved against
 * the file's own address, and an http:// address names the same file as its https:// form. A
 * location that names no pinned file throws, so the validator never looks for a file it was not
 * given.
 */
function loadXmlSchemaFile(name) {
  if (!xmlSchemaFiles.has(name))
    xmlSchemaFiles.set(
      name,
      (async () => {
        const text = new TextDecoder().decode(await pinnedBytes(name));
        const imports = [];
        const contents = text.replace(SCHEMA_LOCATION, (_match, head, quote, location) => {
          const target = new URL(location, PINNED[name].url).href.replace(/^http:/, "https:");
          const pin = XSD_PINS.get(target);
          if (pin === undefined)
            throw new Error(`${PINNED[name].url} names ${location}, which is not pinned`);
          imports.push(pin);
          return `${head}${quote}/${memoryPath(pin)}${quote}`;
        });
        return { fileName: memoryPath(name), contents, imports };
      })(),
    );
  return xmlSchemaFiles.get(name);
}

/**
 * Problems with an XML document against a pinned XML Schema and the files it imports, as
 * "line N: message"; empty when the document is valid. A document that is not well-formed XML
 * reports the parser's error. Only the schema and the files it imports, directly or through
 * another, are loaded: PREMIS, which imports nothing, never waits on LIDO's GML.
 */
async function checkXml(schema, xml) {
  const needed = [schema];
  const files = new Map();
  // Each round loads the files the previous round's files import and no earlier round loaded.
  for (let frontier = [schema]; frontier.length > 0;) {
    const loaded = await Promise.all(frontier.map(loadXmlSchemaFile));
    const next = [];
    loaded.forEach((file, k) => {
      files.set(frontier[k], file);
      for (const dep of file.imports)
        if (!needed.includes(dep)) {
          needed.push(dep);
          next.push(dep);
        }
    });
    frontier = next;
  }
  const [main, ...rest] = needed.map((name) => {
    const { fileName, contents } = files.get(name);
    return { fileName, contents };
  });
  const result = await xmllint.validateXML({
    xml: [{ fileName: "document.xml", contents: xml }],
    schema: [main],
    preload: rest,
    // 1 GiB at most, for a whole release's PREMIS document; memory grows only as needed.
    maxMemoryPages: xmllint.memoryPages.GiB,
  });
  if (result.valid) return [];
  // Schema warnings, such as the second import of the XML namespace, name a schema file.
  const problems = result.errors
    .filter((e) => e.loc?.fileName === "document.xml" && Number.isInteger(e.loc.lineNumber))
    .map((e) => `line ${e.loc.lineNumber}: ${e.message}`);
  return problems.length ? problems : [result.rawOutput.trim() || "the document does not validate"];
}

// The two formats the schemas use.
const URI = /^[A-Za-z][A-Za-z0-9+.-]*:(?:[A-Za-z0-9\-._~!$&'()*+,;=:@/?#[\]]|%[0-9A-Fa-f]{2})*$/;
const DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|[+-](\d{2}):(\d{2}))$/;
const formats = {
  // RFC 3986: a scheme, its characters only, and a percent sign only before two hex digits.
  uri: (value) => URI.test(value),
  // RFC 3339: a real calendar day, hours to 23, minutes to 59, seconds to 60 (a leap second), and
  // a zone offset within a day.
  "date-time": (value) => {
    const m = DATE_TIME.exec(value);
    if (!m) return false;
    const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const zone = m[7] === undefined || (Number(m[7]) <= 23 && Number(m[8]) <= 59);
    return (
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= days &&
      hour <= 23 &&
      minute <= 59 &&
      second <= 60 &&
      zone
    );
  },
};

/**
 * Loads the pinned schemas and returns the three checks. Each returns a list of problems, empty
 * when the input passes.
 */
export async function loadStandardsChecks() {
  const iiifSchema = await pinned("iiif");
  const iiifAjv = new Ajv({ allErrors: true, strict: false, formats });
  const iiif = iiifAjv.compile(iiifSchema);

  // The Linked Art schemas declare draft 2020-12 but use draft-07's array form of `items` once, in
  // core.json's ContextStringOrArray. linked-art/json-validator's own runner, schema-test.py, checks
  // them with Draft7Validator, so they are read as draft-07 here too.
  const draft07 = (schema) => {
    const { $schema: _declared, ...rest } = schema;
    return rest;
  };
  const core = draft07(await pinned("linked-art/core"));
  // provenance.json refers to core.json#/$defs/LegalRight, which core.json at this commit does not
  // define. A lazy validator fails only on a document that reaches it; ajv resolves every reference
  // when it compiles, so the definition is added as `false`: any value there fails, as it would there.
  core.$defs = { LegalRight: false, ...core.$defs };
  const laAjv = new Ajv({ allErrors: true, strict: false, formats });
  laAjv.addSchema(core);
  const classes = {};
  for (const name of new Set(Object.values(CLASS_SCHEMA).concat(["provenance"]))) {
    const schema = draft07(await pinned(`linked-art/${name}`));
    // abstract.json repeats text.json's $id at this commit; it gets its own so both can load.
    if (name === "abstract") schema.$id = "https://linked.art/api/1.0/schema/abstract.json";
    laAjv.addSchema(schema);
    classes[name] = laAjv.getSchema(schema.$id);
  }
  const context = await pinned("linked-art/context");

  const report = (validate) =>
    (validate.errors ?? []).map(
      (e) => `${e.instancePath || "/"} ${e.message}${e.params ? ` ${JSON.stringify(e.params)}` : ""}`,
    );

  return {
    /** A IIIF Presentation 3 Manifest or Collection against the validator's schema. */
    checkIiif(resource) {
      return iiif(resource) ? [] : report(iiif);
    },
    /** The class schema this document is checked against, or undefined for a type with none. */
    linkedArtSchemaFor(doc) {
      const type = doc?.type;
      if (typeof type !== "string" || !Object.hasOwn(CLASS_SCHEMA, type)) return undefined;
      // A malformed `classified_as` selects the event schema, which then reports it.
      if (type === "Activity" && Array.isArray(doc.classified_as))
        if (doc.classified_as.some((t) => t?.id === PROVENANCE_ACTIVITY)) return "provenance";
      return CLASS_SCHEMA[type];
    },
    /** A Linked Art document against the class schema for its `type`. */
    checkLinkedArt(doc) {
      const name = this.linkedArtSchemaFor(doc);
      if (!name) return [`no Linked Art class schema for type ${JSON.stringify(doc?.type)}`];
      const validate = classes[name];
      return validate(doc) ? [] : report(validate).map((p) => `${name}.json: ${p}`);
    },
    /**
     * Expands a Linked Art document with the official context, offline. Safe mode fails on a term
     * the context does not define, so nothing is dropped silently.
     */
    async expandLinkedArt(doc) {
      const documentLoader = async (url) => {
        if (url !== LINKED_ART_CONTEXT_URL) throw new Error(`no remote context: ${url}`);
        return { contextUrl: null, documentUrl: url, document: context };
      };
      try {
        const expanded = await jsonld.expand(doc, { documentLoader, safe: true });
        return expanded.length === 1 ? [] : [`expansion gave ${expanded.length} top-level nodes`];
      } catch (e) {
        const details = e?.details?.event?.message ?? e?.details?.message ?? "";
        return [`JSON-LD expansion: ${e.message}${details ? `: ${details}` : ""}`];
      }
    },
    /** A LIDO document against the LIDO 1.1 XML Schema and the schemas it imports. */
    checkLido(xml) {
      return checkXml("lido", xml);
    },
    /** A PREMIS document against the PREMIS 3.0 XML Schema. */
    checkPremis(xml) {
      return checkXml("premis", xml);
    },
  };
}

async function filesWith(dir, extension) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && entry.name.endsWith(extension))
      out.push(join(entry.parentPath ?? entry.path, entry.name));
  }
  return out.sort();
}

const jsonFiles = (dir) => filesWith(dir, ".json");

/** The .xml files at a path: the file itself, or every .xml file under a folder. */
async function xmlFiles(path) {
  return (await stat(path)).isDirectory() ? filesWith(path, ".xml") : [path];
}

async function main(argv) {
  const at = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const iiifDir = at("--iiif");
  const laDir = at("--linked-art");
  const xmlChecks = [
    { path: at("--lido"), name: "LIDO 1.1", check: "checkLido" },
    { path: at("--premis"), name: "PREMIS 3.0", check: "checkPremis" },
  ].filter((x) => x.path);
  if (!iiifDir && !laDir && !xmlChecks.length) {
    console.error(
      "usage: node scripts/standards-schemas.mjs [--iiif DIR] [--linked-art DIR] [--lido PATH] [--premis PATH]",
    );
    process.exitCode = 2;
    return;
  }
  const checks = await loadStandardsChecks();
  let failed = 0;
  for (const { path, name, check } of xmlChecks) {
    let passed = 0;
    let seen = 0;
    for (const file of await xmlFiles(path)) {
      seen++;
      const problems = await checks[check](await readFile(file, "utf8"));
      if (problems.length) {
        failed++;
        console.log(`FAIL ${relative(process.cwd(), file)}`);
        for (const p of problems.slice(0, 5)) console.log(`  ${p}`);
      } else passed++;
    }
    console.log(`${name} XML Schema: ${passed} of ${seen} documents pass`);
  }
  if (iiifDir) {
    let passed = 0;
    let seen = 0;
    for (const file of await jsonFiles(iiifDir)) {
      const resource = JSON.parse(await readFile(file, "utf8"));
      if (resource?.type !== "Manifest" && resource?.type !== "Collection") continue;
      seen++;
      const problems = checks.checkIiif(resource);
      if (problems.length) {
        failed++;
        console.log(`FAIL ${relative(process.cwd(), file)}`);
        for (const p of problems.slice(0, 5)) console.log(`  ${p}`);
      } else passed++;
    }
    console.log(`IIIF Presentation 3 schema: ${passed} of ${seen} resources pass`);
  }
  if (laDir) {
    let schemaPassed = 0;
    let expandPassed = 0;
    let seen = 0;
    const byClass = new Map();
    for (const file of await jsonFiles(laDir)) {
      const doc = JSON.parse(await readFile(file, "utf8"));
      // A Linked Art document has a context or a Linked Art class as its type; anything else in the
      // folder, such as report.json, is not one. A class document without its context is checked,
      // and the schema reports the missing context.
      const isClass = typeof doc?.type === "string" && Object.hasOwn(CLASS_SCHEMA, doc.type);
      if (doc?.["@context"] === undefined && !isClass) continue;
      seen++;
      const schema = checks.linkedArtSchemaFor(doc) ?? "none";
      const counts = byClass.get(schema) ?? { seen: 0, passed: 0 };
      counts.seen++;
      const problems = checks.checkLinkedArt(doc);
      const expansion = await checks.expandLinkedArt(doc);
      if (!problems.length) {
        schemaPassed++;
        counts.passed++;
      }
      if (!expansion.length) expandPassed++;
      byClass.set(schema, counts);
      if (problems.length || expansion.length) {
        failed++;
        console.log(`FAIL ${relative(process.cwd(), file)}`);
        for (const p of problems.concat(expansion).slice(0, 5)) console.log(`  ${p}`);
      }
    }
    const classes = [...byClass].sort().map(([k, v]) => `${k}.json ${v.passed}/${v.seen}`);
    console.log(
      `Linked Art class schemas: ${schemaPassed} of ${seen} documents pass (${classes.join(", ")})`,
    );
    console.log(`Linked Art JSON-LD expansion: ${expandPassed} of ${seen} documents expand`);
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main(process.argv.slice(2));
