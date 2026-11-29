// SPDX-License-Identifier: Apache-2.0
// Checks IIIF and Linked Art output against the official schemas, pinned by commit and SHA-256.
//
//   node scripts/standards-schemas.mjs --iiif DIR --linked-art DIR
//
// checks every .json file under each folder and prints the counts; it exits 1 when any file fails.
// test/standards-schemas.test.ts runs the same checks on the exporters' golden files.
//
// - IIIF: the Presentation 3 schema of the consortium's presentation validator.
// - Linked Art: the class schemas of linked-art/json-validator, chosen by each document's `type`,
//   and JSON-LD expansion with the official context in safe mode, which fails on any term the
//   context does not define.
//
// The schemas and the context are fetched once from GitHub at the pinned commits, checked against
// their SHA-256 and kept in node_modules/.cache/standards-schemas. They are not copied into this
// repository: the IIIF validator's repository states no licence.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv";
import jsonld from "jsonld";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(ROOT, "node_modules", ".cache", "standards-schemas");

const IIIF_VALIDATOR =
  "https://raw.githubusercontent.com/IIIF/presentation-validator/749b0dafdc3769f59a957f8746f1012fd9df5b93";
const LINKED_ART_VALIDATOR =
  "https://raw.githubusercontent.com/linked-art/json-validator/43277cc20e088de0611868bb34ea2cf4d279016e";
const LINKED_ART_SITE =
  "https://raw.githubusercontent.com/linked-art/linked.art/7650a86504e77b2f49b119956786676c6b84071c";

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

// Reads a pinned file from the cache, or fetches it, and checks its SHA-256 either way. Test files
// run in parallel workers, so a cached copy is written to a temporary name and renamed into place,
// and a copy that fails its hash, such as one another worker is still writing, is fetched again.
async function pinned(name) {
  const pin = PINNED[name];
  const file = join(CACHE, `${pin.sha256}.json`);
  const hash = (b) => createHash("sha256").update(b).digest("hex");
  let bytes = await readFile(file).catch(() => undefined);
  if (bytes === undefined || hash(bytes) !== pin.sha256) {
    const res = await globalThis.fetch(pin.url);
    if (!res.ok) throw new Error(`${pin.url}: HTTP ${res.status}`);
    bytes = new Uint8Array(await res.arrayBuffer());
    const sha = hash(bytes);
    if (sha !== pin.sha256) throw new Error(`${pin.url}: SHA-256 ${sha}, pinned ${pin.sha256}`);
    await mkdir(CACHE, { recursive: true });
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(tmp, bytes);
    // Another worker may have put the same bytes there first; either copy is the pinned one.
    await rename(tmp, file).catch(() => rm(tmp, { force: true }));
  }
  return JSON.parse(new TextDecoder().decode(bytes));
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
  };
}

async function jsonFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && entry.name.endsWith(".json"))
      out.push(join(entry.parentPath ?? entry.path, entry.name));
  }
  return out.sort();
}

async function main(argv) {
  const at = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const iiifDir = at("--iiif");
  const laDir = at("--linked-art");
  if (!iiifDir && !laDir) {
    console.error("usage: node scripts/standards-schemas.mjs [--iiif DIR] [--linked-art DIR]");
    process.exitCode = 2;
    return;
  }
  const checks = await loadStandardsChecks();
  let failed = 0;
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
