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
  entityTokens,
  isProfileV13,
  profileSchemaId,
  profileSchemaLiteral,
} from "../src/profileVersions.js";

const profile = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "profile", "profile.json"), "utf8"),
) as {
  proposedProfile: string;
  recordTypes: { literal: string; id: string }[];
  schemas: { literal: string; id: string; recordType: string; profile: string }[];
};

describe("profile versions", () => {
  it("are the versions and record types profile.json lists", () => {
    expect(Object.keys(PROFILE_VERSIONS).sort()).toEqual(
      [...new Set(profile.schemas.map((s) => s.profile))].sort(),
    );
    expect([...PROFILE_RECORD_TYPES].sort()).toEqual(profile.recordTypes.map((r) => r.literal).sort());
    expect(Object.keys(PROFILE_VERSIONS)).toContain(profile.proposedProfile);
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

  it("read a Counterparty asset as a token under V1.3 only", () => {
    const entity = (profileLiteral: string) => ({
      profile: profileLiteral,
      body: {
        identifiers: [
          { scheme: "counterparty", value: "RAREPEPE" },
          { scheme: "caip19", value: "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/1" },
          { scheme: "caip10", value: "eip155:1:0x00" },
        ],
      },
    });
    expect(isProfileV13(entity("PRV_PROFILE_V1.3"))).toBe(true);
    expect(entityTokens(entity("PRV_PROFILE_V1.3"))).toEqual([
      "counterparty:RAREPEPE",
      "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/1",
    ]);
    expect(entityTokens(entity("PRV_PROFILE_V1.2"))).toEqual([
      "eip155:1/erc721:0xa7d8d9ef8d8ce8992df33d8b8cf4aebabd5bd270/1",
    ]);
    expect(entityTokens(null)).toEqual([]);
  });
});
