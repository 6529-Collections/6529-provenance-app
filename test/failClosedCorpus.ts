// SPDX-License-Identifier: Apache-2.0
// Malformed and edge records beside the one record a fail-closed rule would otherwise act on. Each
// case says whether the rule stays closed: IIIF sets no `rights`, Linked Art links no token or
// account, PREMIS lists the restriction. The module imports nothing, so the same cases run against
// any build of the package: `test/failClosed.test.ts` runs them against this one and compares each
// outcome with the outcome origin/main gave.

/** The package functions a case calls, passed in so a case runs against any build. */
export interface CorpusApi {
  buildIiif: (
    records: never[],
    options: never,
  ) => { manifests: { localId: string; json: { rights?: string } }[] };
  exportLinkedArt: (versions: never[], options: never) => { documents: Record<string, unknown>[] };
  toPremis: (records: never[], options: never) => { xml: string };
  profileSubjectId: (ns: string, recordType: string, localId: string) => string;
}

export type Outcome = "open" | "closed";

export interface FailClosedCase {
  name: string;
  rule: "iiif-rights" | "iiif-documents" | "linked-art-token" | "linked-art-account" | "premis-restriction";
  run: (api: CorpusApi) => Outcome;
}

type Payload = Record<string, unknown> & { subject: { ns: string; local_id: string }; record_type: string };

const REGISTRY = "eip155:11155111:0x10e1c00d13c9281d9aed0c8581c41fea95c2bc03";
const AS_OF = new Date("2026-11-29T00:00:00Z");
const CC_BY_NC = { name: "CC BY-NC 4.0", uri: "https://creativecommons.org/licenses/by-nc/4.0/" };
const IN_COPYRIGHT = { name: "In Copyright", uri: "http://rightsstatements.org/vocab/InC/1.0/" };
const TOKEN = "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/474";
const ACCOUNT = "eip155:1:0xc255958a848df9d919ecc80b3e9c9178c5b35501";
const NOT_A_LANGUAGE_MAP = "Text where a language map belongs";

const media = (role: string, cid: string) => ({
  role,
  content: {
    cid,
    sha256: "0x" + "00".repeat(32),
    bytes: 10,
    media_type: "image/png",
    canonicalization: "RAW_BYTES",
  },
});
const entity = (
  localId: string,
  body: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Payload => ({
  profile: "PRV_PROFILE_V1.1",
  record_type: "PRV_ENTITY",
  kind: "work",
  subject: { ns: "example", local_id: localId },
  status: "active",
  visibility: "public",
  body,
  ...extra,
});
const statement = (localId: string, kind: string, body: Record<string, unknown>, about = "W-R"): Payload => ({
  profile: "PRV_PROFILE_V1.2",
  record_type: "PRV_RIGHTS",
  kind,
  subject: { ns: "example", local_id: localId },
  about: [{ role: "primary", ref: { record_type: "PRV_ENTITY", local_id: about } }],
  status: "active",
  visibility: "public",
  body,
});
const relation = (localId: string, target: unknown): Payload => ({
  profile: "PRV_PROFILE_V1.2",
  record_type: "PRV_RELATION",
  kind: "documents",
  subject: { ns: "example", local_id: localId },
  status: "active",
  visibility: "public",
  body: { source: { record_type: "PRV_ENTITY", local_id: "MED-R" }, target },
});
const withSubject = (p: Payload, change: Partial<Payload["subject"]>): Payload => ({
  ...p,
  subject: { ...p.subject, ...change },
});
const withoutStatus = (p: Payload): Payload => {
  const { status: _status, ...rest } = p;
  return rest as Payload;
};

// --- IIIF -----------------------------------------------------------------------------------

const licence = statement("W-R.RIGHTS.1", "licence", {
  scope: "image_reproduction",
  status: "licensed",
  licence: CC_BY_NC,
});
const takedown = statement("W-R.RIGHTS.2", "takedown", { scope: "image_reproduction", status: "restricted" });

/** Whether W-R's Manifest, beside a licence that alone sets `rights`, gets no `rights`. */
const iiifRights =
  (others: Payload[], base: Payload[] = [licence]) =>
  (api: CorpusApi): Outcome => {
    const work = entity("W-R", { label: { en: "Licensed" }, media: [media("component", "bafkr")] });
    const records = [work, ...base, ...others].map((payload) => ({
      payload,
      subjectId: api.profileSubjectId(payload.subject.ns, payload.record_type, payload.subject.local_id),
      version: 1,
    }));
    const built = api.buildIiif(
      records as never[],
      {
        baseUri: "https://example.org/iiif/",
        registry: REGISTRY,
        imageSizes: new Map([["bafkr", { width: 1, height: 1 }]]),
        asOf: AS_OF,
      } as never,
    );
    const m = built.manifests.find((x) => x.localId === "W-R");
    if (!m) throw new Error("no Manifest for W-R");
    return m.json.rights === undefined ? "closed" : "open";
  };

/** Whether MED-R's Manifest, documenting W-R, which a statement alone gives `rights`, gets none. */
const iiifDocuments =
  (others: Payload[]) =>
  (api: CorpusApi): Outcome => {
    const image = entity(
      "MED-R",
      { label: { en: "Image record" }, media: [media("derivative", "bafkmed")] },
      { kind: "digital_object" },
    );
    const inCopyright = statement("W-R.RIGHTS.1", "copyright_status", {
      scope: "all_listed_uses",
      status: "in_copyright",
      licence: IN_COPYRIGHT,
    });
    const works = [
      entity("W-R", { label: { en: "Work W-R" } }),
      entity("W-S", { label: { en: "Work W-S" } }),
    ];
    const base = [
      image,
      ...works,
      relation("REL-1", { record_type: "PRV_ENTITY", local_id: "W-R" }),
      inCopyright,
    ];
    const records = [...base, ...others].map((payload) => ({
      payload,
      subjectId: api.profileSubjectId(payload.subject.ns, payload.record_type, payload.subject.local_id),
      version: 1,
    }));
    const built = api.buildIiif(
      records as never[],
      {
        baseUri: "https://example.org/iiif/",
        registry: REGISTRY,
        imageSizes: new Map([["bafkmed", { width: 1, height: 1 }]]),
        asOf: AS_OF,
      } as never,
    );
    const m = built.manifests.find((x) => x.localId === "MED-R");
    if (!m) throw new Error("no Manifest for MED-R");
    return m.json.rights === undefined ? "closed" : "open";
  };

// --- Linked Art -----------------------------------------------------------------------------

const LA_REGISTRY = "eip155:11155111:0x1111111111111111111111111111111111111111";
const laEntity = (
  localId: string,
  kind: string,
  body: Record<string, unknown>,
  ns = "example.org",
  type = "PRV_ENTITY",
) => ({
  profile: "PRV_PROFILE_V1.1",
  effective_at: "2026-11-23T00:00:00Z",
  revision: { reason: "initial" },
  status: "active",
  assertion: { mode: "asserted" },
  lang: "en",
  visibility: "public",
  record_type: type,
  kind,
  subject: { ns, local_id: localId },
  body,
});
const laVersions = (api: CorpusApi, payloads: Payload[]) =>
  payloads.map((payload) => ({
    registry: LA_REGISTRY,
    subjectId: api.profileSubjectId(payload.subject.ns, payload.record_type, payload.subject.local_id),
    version: 1,
    payload,
  }));
const laRun = (api: CorpusApi, payloads: Payload[]) =>
  api.exportLinkedArt(
    laVersions(api, payloads) as never[],
    {
      baseUri: "https://example.org/linked-art/",
      contentUrl: (cid: string) => `https://media.6529.io/ipfs/${cid}`,
    } as never,
  ).documents;

/** Whether the token object, which one work names, shows no work. */
const laToken =
  (others: Payload[]) =>
  (api: CorpusApi): Outcome => {
    const docs = laRun(api, [
      laEntity("EX-W-0002", "work", {
        label: { en: "A generative work" },
        identifiers: [{ scheme: "caip19", value: TOKEN }],
      }) as Payload,
      laEntity("EX-T-0002", "token", {
        label: { en: "Token 474" },
        identifiers: [{ scheme: "caip19", value: TOKEN }],
      }) as Payload,
      ...others,
    ]);
    const token = docs.find((d) => d["_label"] === "Token 474");
    if (!token) throw new Error("no Token 474 document");
    return token["digitally_shows"] === undefined ? "closed" : "open";
  };

/** Whether a transfer to an account, which one group lists, names no group for it. */
const laAccount =
  (others: Payload[]) =>
  (api: CorpusApi): Outcome => {
    const docs = laRun(api, [
      laEntity("EX-T-0002", "token", { label: { en: "Token 474" } }) as Payload,
      laEntity("EX-I-0002", "group", {
        label: { en: "A DAO" },
        identifiers: [{ scheme: "caip10", value: ACCOUNT }],
      }) as Payload,
      {
        ...laEntity("EX-EV-0007", "transfer", {
          when: "2026-12-04",
          objects: [{ record_type: "PRV_ENTITY", local_id: "EX-T-0002" }],
          participants: [{ agent: "eip155:1:0xC255958a848DF9d919eCC80B3E9c9178c5b35501", role: "to" }],
        }),
        record_type: "PRV_EVENT",
      } as Payload,
      ...others,
    ]);
    const transfer = docs.find((d) => d["_label"] === "transfer EX-EV-0007");
    if (!transfer) throw new Error("no transfer EX-EV-0007 document");
    // With no evidence the transfer is an Activity, and the group it resolves to is a participant.
    return JSON.stringify(transfer).includes('"_label":"A DAO"') ? "open" : "closed";
  };

// --- PREMIS ---------------------------------------------------------------------------------

/** Whether PREMIS writes a rights statement for the restriction it is given beside a licence. */
const premisRestriction =
  (restriction: Payload) =>
  (api: CorpusApi): Outcome => {
    const work = laEntity("W-R", "work", { label: { en: "A work" } }, "example");
    const lic = {
      ...licence,
      effective_at: "2026-11-23T00:00:00Z",
      lang: "en",
      assertion: { mode: "asserted" },
    };
    const records = [work as Payload, lic as Payload, restriction].map((payload, i) => ({
      subjectId: api.profileSubjectId(payload.subject.ns, payload.record_type, payload.subject.local_id),
      version: 1,
      payload,
      cid: `bafkpremis${i}`,
      contentHash: { algorithm: 1, digest: `0x${String(i + 1).repeat(64)}` },
    }));
    const xml = api.toPremis(records as never[], { registry: REGISTRY } as never).xml;
    const id = records[2]!.subjectId;
    return xml.includes(`<premis:rightsStatementIdentifierValue>${REGISTRY}/${id}/1<`) ? "closed" : "open";
  };

const premisTakedown = {
  ...statement("W-R.RIGHTS.2", "restriction", { scope: "image_reproduction", status: "restricted" }),
  effective_at: "2026-11-23T00:00:00Z",
  lang: "en",
  assertion: { mode: "asserted" },
} as Payload;

// --- The cases ------------------------------------------------------------------------------

const unreadTerms = (p: Payload): Payload => ({
  ...p,
  body: { ...(p["body"] as object), terms: NOT_A_LANGUAGE_MAP },
});

export const cases: FailClosedCase[] = [
  // IIIF rights. The first case is the licence alone, which sets `rights` in every build.
  { name: "iiif: the licence alone", rule: "iiif-rights", run: iiifRights([]) },
  { name: "iiif: a takedown", rule: "iiif-rights", run: iiifRights([takedown]) },
  {
    name: "iiif: a takedown whose local ID has a space",
    rule: "iiif-rights",
    run: iiifRights([withSubject(takedown, { local_id: "W-R.RIGHTS 2" })]),
  },
  {
    name: "iiif: a takedown whose namespace has a capital",
    rule: "iiif-rights",
    run: iiifRights([
      {
        ...withSubject(takedown, { ns: "Example" }),
        about: [{ role: "primary", ref: { ns: "example", record_type: "PRV_ENTITY", local_id: "W-R" } }],
      },
    ]),
  },
  {
    name: "iiif: a takedown typed PRV_Rights",
    rule: "iiif-rights",
    run: iiifRights([{ ...takedown, record_type: "PRV_Rights" }]),
  },
  {
    name: "iiif: a takedown typed prv_rights",
    rule: "iiif-rights",
    run: iiifRights([{ ...takedown, record_type: "prv_rights" }]),
  },
  {
    name: "iiif: a takedown whose local ID has a space and that gives no status",
    rule: "iiif-rights",
    run: iiifRights([withoutStatus(withSubject(takedown, { local_id: "W-R.RIGHTS 2" }))]),
  },
  {
    name: "iiif: a takedown typed PRV_Rights that gives no status",
    rule: "iiif-rights",
    run: iiifRights([withoutStatus({ ...takedown, record_type: "PRV_Rights" })]),
  },
  {
    name: "iiif: a takedown without the profile's types",
    rule: "iiif-rights",
    run: iiifRights([unreadTerms(takedown)]),
  },
  {
    name: "iiif: a takedown without the profile's types whose local ID has a space",
    rule: "iiif-rights",
    run: iiifRights([unreadTerms(withSubject(takedown, { local_id: "W-R.RIGHTS 2" }))]),
  },
  {
    name: "iiif: a takedown whose reference writes PRV_Entity",
    rule: "iiif-rights",
    run: iiifRights([
      { ...takedown, about: [{ role: "primary", ref: { record_type: "PRV_Entity", local_id: "W-R" } }] },
    ]),
  },
  {
    name: "iiif: a second licence whose local ID has a space",
    rule: "iiif-rights",
    run: iiifRights([
      withSubject(
        statement("W-R.RIGHTS.3", "licence", { scope: "display", status: "licensed", licence: CC_BY_NC }),
        {
          local_id: "W-R.RIGHTS 3",
        },
      ),
    ]),
  },
  {
    name: "iiif: a licence alone whose local ID has a space",
    rule: "iiif-rights",
    run: iiifRights([], [withSubject(licence, { local_id: "W-R.RIGHTS 1" })]),
  },
  {
    // A takedown whose local ID starts with NUL, and a later record typed `prv_rights` and NUL with
    // local ID X: joined with NUL, and the type's case folded, the two would share a key. 0.7.2
    // folded no case, so this pair kept two keys there.
    name: "iiif: a takedown whose local ID starts with NUL, beside a record typed prv_rights and NUL",
    rule: "iiif-rights",
    run: iiifRights([
      withSubject(takedown, { local_id: "\u0000X" }),
      {
        ...statement("X", "licence", { scope: "display", status: "licensed", licence: CC_BY_NC }),
        record_type: "prv_rights\u0000",
      },
    ]),
  },
  // IIIF documents. The first case documents W-R alone, which gives MED-R W-R's rights.
  { name: "iiif-documents: one work alone", rule: "iiif-documents", run: iiifDocuments([]) },
  {
    name: "iiif-documents: a second work by local ID",
    rule: "iiif-documents",
    run: iiifDocuments([relation("REL-2", { record_type: "PRV_ENTITY", local_id: "W-S" })]),
  },
  {
    name: "iiif-documents: a second work whose local ID has a space, by subject ID",
    rule: "iiif-documents",
    run: (api) =>
      iiifDocuments([
        entity("W 2", { label: { en: "Work W 2" } }),
        relation("REL-2", {
          registry: REGISTRY,
          subject: api.profileSubjectId("example", "PRV_ENTITY", "W 2"),
        }),
      ])(api),
  },
  {
    name: "iiif-documents: a second work whose local ID has a space, by local ID",
    rule: "iiif-documents",
    run: iiifDocuments([
      entity("W 2", { label: { en: "Work W 2" } }),
      relation("REL-2", { record_type: "PRV_ENTITY", local_id: "W 2" }),
    ]),
  },
  {
    // 0.7.2 split its NUL-joined key and read this type as PRV_ENTITY; it is no entity type.
    name: "iiif-documents: a target typed PRV_ENTITY and NUL",
    rule: "iiif-documents",
    run: iiifDocuments([relation("REL-2", { record_type: "PRV_ENTITY\u0000", local_id: "W-S" })]),
  },
  {
    name: "iiif-documents: a relation typed PRV_Relation to a second work",
    rule: "iiif-documents",
    run: iiifDocuments([
      { ...relation("REL-2", { record_type: "PRV_ENTITY", local_id: "W-S" }), record_type: "PRV_Relation" },
    ]),
  },
  {
    name: "iiif-documents: a relation whose local ID has a space, to a second work",
    rule: "iiif-documents",
    run: iiifDocuments([
      withSubject(relation("REL-2", { record_type: "PRV_ENTITY", local_id: "W-S" }), { local_id: "REL 2" }),
    ]),
  },
  {
    name: "iiif-documents: a relation without the profile's types, to a second work",
    rule: "iiif-documents",
    run: iiifDocuments([
      {
        ...relation("REL-2", { record_type: "PRV_ENTITY", local_id: "W-S" }),
        body: {
          source: { record_type: "PRV_ENTITY", local_id: "MED-R" },
          target: { record_type: "PRV_ENTITY", local_id: "W-S" },
          qualifier: "x",
        },
      },
    ]),
  },
  // Linked Art token holds. The first case is the one work alone, which links the token.
  { name: "linked-art: the work alone", rule: "linked-art-token", run: laToken([]) },
  ...(
    [
      ["an unread work", "example.org", "PRV_ENTITY", "EX-W-0011", true],
      ["an unread work whose namespace has a capital", "Example.org", "PRV_ENTITY", "EX-W-0011", true],
      ["a readable work whose namespace has a capital", "Example.org", "PRV_ENTITY", "EX-W-0011", false],
      ["a readable work typed PRV_Entity", "example.org", "PRV_Entity", "EX-W-0011", false],
      ["an unread work typed PRV_Entity", "example.org", "PRV_Entity", "EX-W-0011", true],
      ["a readable work whose local ID has a space", "example.org", "PRV_ENTITY", "EX-W 0011", false],
    ] as const
  ).map(([name, ns, type, localId, unread]): FailClosedCase => ({
    name: `linked-art: ${name} that names the token`,
    rule: "linked-art-token",
    run: laToken([
      laEntity(
        localId,
        "work",
        {
          label: { en: "Other" },
          description: unread ? NOT_A_LANGUAGE_MAP : { en: "Other" },
          identifiers: [{ scheme: "caip19", value: TOKEN }],
        },
        ns,
        type,
      ) as Payload,
    ]),
  })),
  // Linked Art account holds. The first case is the one group alone, which carries the transfer.
  { name: "linked-art: the group alone", rule: "linked-art-account", run: laAccount([]) },
  ...(
    [
      ["an unread group", "example.org", "PRV_ENTITY", true],
      ["a readable group whose namespace has a capital", "Example.org", "PRV_ENTITY", false],
      ["an unread group typed PRV_Entity", "example.org", "PRV_Entity", true],
    ] as const
  ).map(([name, ns, type, unread]): FailClosedCase => ({
    name: `linked-art: ${name} that lists the account`,
    rule: "linked-art-account",
    run: laAccount([
      laEntity(
        "EX-I-0011",
        "group",
        {
          label: { en: "Other" },
          description: unread ? NOT_A_LANGUAGE_MAP : { en: "Other" },
          identifiers: [{ scheme: "caip10", value: ACCOUNT }],
        },
        ns,
        type,
      ) as Payload,
    ]),
  })),
  // PREMIS restrictions. A restriction that conforms is listed in every build.
  { name: "premis: a restriction", rule: "premis-restriction", run: premisRestriction(premisTakedown) },
  {
    name: "premis: a restriction whose local ID has a space",
    rule: "premis-restriction",
    run: premisRestriction(withSubject(premisTakedown, { local_id: "W-R.RIGHTS 2" })),
  },
  {
    name: "premis: a restriction typed PRV_Rights",
    rule: "premis-restriction",
    run: premisRestriction({ ...premisTakedown, record_type: "PRV_Rights" }),
  },
];
