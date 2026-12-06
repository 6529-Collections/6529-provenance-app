// SPDX-License-Identifier: Apache-2.0
// The profile versions and schema literals the package knows, against profile/profile.json.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as core from "../src/index.js";
import {
  EXPORT_PROFILES,
  PROFILE_RECORD_TYPES,
  PROFILE_VERSIONS,
  isProfileV13,
  profileSchemaId,
  profileSchemaLiteral,
} from "../src/profileVersions.js";
import { profileTokens } from "../src/tokenIndex.js";
import { entityTokens } from "../src/tokenKeys.js";

const profile = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "profile", "profile.json"), "utf8"),
) as {
  nextProfile: string;
  recordTypes: { literal: string; id: string }[];
  schemas: { literal: string; id: string; recordType: string; profile: string }[];
};

describe("profile versions", () => {
  it("are the versions and record types profile.json lists", () => {
    expect(Object.keys(PROFILE_VERSIONS).sort()).toEqual(
      [...new Set(profile.schemas.map((s) => s.profile))].sort(),
    );
    expect([...PROFILE_RECORD_TYPES].sort()).toEqual(profile.recordTypes.map((r) => r.literal).sort());
    expect(Object.keys(PROFILE_VERSIONS)).toContain(profile.nextProfile);
  });

  it("name each schema profile.json lists, with its ID", () => {
    for (const s of profile.schemas) {
      expect(profileSchemaLiteral(s.profile, s.recordType), s.literal).toBe(s.literal);
      expect(profileSchemaId(s.literal), s.literal).toBe(s.id);
    }
    expect(profileSchemaLiteral("PRV_PROFILE_V2.0", "PRV_EVENT")).toBeUndefined();
    expect(profileSchemaLiteral("PRV_PROFILE_V1.3", "PRV_OTHER")).toBeUndefined();
    expect(profileSchemaLiteral("constructor", "PRV_EVENT")).toBeUndefined();
  });

  it("are exported from the main entry point, with the versions the exports map", () => {
    expect(core.PROFILE_VERSIONS).toBe(PROFILE_VERSIONS);
    expect(core.profileSchemaLiteral).toBe(profileSchemaLiteral);
    expect(EXPORT_PROFILES).toEqual(["PRV_PROFILE_V1.1", "PRV_PROFILE_V1.2", "PRV_PROFILE_V1.3"]);
  });

  // The exports join records by the keys the token index gives, so the two give one answer to which
  // token an identifier names, in every profile version.
  const entity = (profileLiteral: string, identifiers: object[]) => ({
    profile: profileLiteral,
    record_type: "PRV_ENTITY",
    subject: { ns: "example.org", record_type: "PRV_ENTITY", local_id: "EX-1" },
    body: { identifiers },
  });
  const ERC = "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/1";

  it("read a Counterparty asset as a token in every profile version, as the token index does", () => {
    const ids = [
      { scheme: "counterparty", value: "RAREPEPE" },
      { scheme: "caip19", value: ERC },
      { scheme: "caip10", value: "eip155:1:0x00" },
    ];
    for (const version of ["PRV_PROFILE_V1.2", "PRV_PROFILE_V1.3"]) {
      expect(entityTokens(entity(version, ids)), version).toEqual(["counterparty:RAREPEPE", ERC]);
      expect([...entityTokens(entity(version, ids))].sort(), version).toEqual(
        profileTokens(entity(version, ids)),
      );
    }
    expect(isProfileV13(entity("PRV_PROFILE_V1.3", ids))).toBe(true);
    expect(entityTokens(null)).toEqual([]);
  });

  it("key an ERC address written in mixed case as the token index does, in lower case", () => {
    const mixed = "eip155:1/erc721:0xA7d8d9ef8D8Ce8992Df33D8b8CF4Aebabd5bD270/1";
    const v12 = entity("PRV_PROFILE_V1.2", [{ scheme: "caip19", value: mixed }]);
    expect(entityTokens(v12)).toEqual([ERC]);
    expect(entityTokens(v12)).toEqual(profileTokens(v12));
  });

  it("name no token for a caip19 value the token index reads as none", () => {
    for (const value of [
      "counterparty:RAREPEPE",
      "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270",
      "eip155:1/ERC721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/1",
      "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/01",
    ]) {
      const v12 = entity("PRV_PROFILE_V1.2", [{ scheme: "caip19", value }]);
      expect(entityTokens(v12), value).toEqual([]);
      expect(profileTokens(v12), value).toEqual([]);
    }
    // A Counterparty name outside the protocol's grammar names no asset.
    expect(entityTokens(entity("PRV_PROFILE_V1.2", [{ scheme: "counterparty", value: "rarepepe" }]))).toEqual(
      [],
    );
  });
});
