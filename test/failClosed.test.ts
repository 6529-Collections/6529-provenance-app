// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { buildIiif } from "../src/iiif.js";
import { exportLinkedArt } from "../src/linkedArt/index.js";
import { toPremis } from "../src/premis.js";
import { profileSubjectId } from "../src/subjectId.js";
import { cases, type CorpusApi, type Outcome } from "./failClosedCorpus.js";

// Each fail-closed rule must stay at least as closed as it was in origin/main at d282cf9 (toolkit
// 0.7.2 and two documentation commits): where that build set no `rights`, linked no token or
// account, or listed a restriction, this one must too. These outcomes were measured by compiling
// that commit's `src` with tsc and running `failClosedCorpus.ts` against it. Run against the
// branch's own earlier commits, the corpus found the holes they opened: 6 cases at ee7526c, the
// `documents` relation by subject ID at 122a260, and two subjects sharing a NUL-joined key at
// dd6994c. 0.7.2 already let some subjects that hold NUL share a key; the JSON key closes those
// too.
const ORIGIN_MAIN: Readonly<Record<string, Outcome>> = {
  "iiif: the licence alone": "open",
  "iiif: a takedown": "closed",
  "iiif: a takedown whose local ID has a space": "closed",
  "iiif: a takedown whose namespace has a capital": "closed",
  "iiif: a takedown typed PRV_Rights": "open",
  "iiif: a takedown typed prv_rights": "open",
  "iiif: a takedown whose local ID has a space and that gives no status": "open",
  "iiif: a takedown typed PRV_Rights that gives no status": "open",
  "iiif: a takedown without the profile's types": "closed",
  "iiif: a takedown without the profile's types whose local ID has a space": "closed",
  "iiif: a takedown whose reference writes PRV_Entity": "open",
  "iiif: a second licence whose local ID has a space": "open",
  "iiif: a licence alone whose local ID has a space": "open",
  "iiif: a takedown whose local ID starts with NUL, beside a record typed prv_rights and NUL": "closed",
  "iiif-documents: one work alone": "open",
  "iiif-documents: a second work by local ID": "closed",
  "iiif-documents: a second work whose local ID has a space, by subject ID": "closed",
  "iiif-documents: a second work whose local ID has a space, by local ID": "closed",
  "iiif-documents: a target typed PRV_ENTITY and NUL": "closed",
  "iiif-documents: a relation typed PRV_Relation to a second work": "open",
  "iiif-documents: a relation whose local ID has a space, to a second work": "closed",
  "iiif-documents: a relation without the profile's types, to a second work": "closed",
  "linked-art: the work alone": "open",
  "linked-art: an unread work that names the token": "closed",
  "linked-art: an unread work whose namespace has a capital that names the token": "closed",
  "linked-art: a readable work whose namespace has a capital that names the token": "closed",
  "linked-art: a readable work typed PRV_Entity that names the token": "open",
  "linked-art: an unread work typed PRV_Entity that names the token": "open",
  "linked-art: a readable work whose local ID has a space that names the token": "closed",
  "linked-art: the group alone": "open",
  "linked-art: an unread group that lists the account": "closed",
  "linked-art: a readable group whose namespace has a capital that lists the account": "closed",
  "linked-art: an unread group typed PRV_Entity that lists the account": "open",
  "premis: a restriction": "closed",
  "premis: a restriction whose local ID has a space": "closed",
  "premis: a restriction typed PRV_Rights": "open",
};

// The four changes in 0.7.3 that loosen something on purpose. The last two are export rules, and
// their cases are the corpus cases allowed to open where origin/main was closed. The first two have
// their own tests.
const INTENDED_LOOSENINGS = {
  "a chainChanged event that names the plan's own chain no longer cancels a send":
    "test/publish.test.ts: goes on when the wallet's chainChanged names the plan's chain",
  "withRetry retries a timeout":
    "test/safeGas.test.ts: retries an endpoint that is busy, lagging, slow or unreachable",
  "PREMIS and LIDO list a restriction whose subject breaks the profile's rules in omitted":
    "premis: a restriction whose local ID has a space",
  "IIIF reads a documents target's record type as written, so one that holds NUL is no PRV_ENTITY":
    "iiif-documents: a target typed PRV_ENTITY and NUL",
} as const;
const LOOSENED_CASES = new Set<string>([
  INTENDED_LOOSENINGS[
    "PREMIS and LIDO list a restriction whose subject breaks the profile's rules in omitted"
  ],
  INTENDED_LOOSENINGS[
    "IIIF reads a documents target's record type as written, so one that holds NUL is no PRV_ENTITY"
  ],
]);

// The cases whose record alone lets the rule act, so they show that each probe can see it open.
const CONTROLS = [
  "iiif: the licence alone",
  "iiif-documents: one work alone",
  "linked-art: the work alone",
  "linked-art: the group alone",
];

const api: CorpusApi = {
  buildIiif: buildIiif as unknown as CorpusApi["buildIiif"],
  exportLinkedArt: exportLinkedArt as unknown as CorpusApi["exportLinkedArt"],
  toPremis: toPremis as unknown as CorpusApi["toPremis"],
  profileSubjectId,
};

describe("the fail-closed rules beside malformed and edge records", () => {
  it("has an origin/main outcome for every case, and a case for every outcome", () => {
    expect(cases.map((c) => c.name).sort()).toEqual(Object.keys(ORIGIN_MAIN).sort());
    for (const name of LOOSENED_CASES) expect(ORIGIN_MAIN[name], name).toBe("closed");
  });

  it("sees each rule act when nothing stops it", () => {
    for (const name of CONTROLS) expect(cases.find((c) => c.name === name)!.run(api), name).toBe("open");
  });

  it.each(cases.map((c) => [c.name, c] as const))(
    "stays at least as closed as origin/main: %s",
    (name, c) => {
      const outcome = c.run(api);
      if (ORIGIN_MAIN[name] === "closed" && !LOOSENED_CASES.has(name)) expect(outcome).toBe("closed");
    },
  );
});
