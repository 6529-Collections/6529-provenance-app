// SPDX-License-Identifier: Apache-2.0
// Tables the package looks names up in, given names a payload or a node chose: only the table's own
// entries count, never a property every object inherits.
import { describe, expect, it } from "vitest";
import { language } from "../src/linkedArt/vocab.js";

describe("lookups by a name from outside", () => {
  it("gives a language tag an object inherits no Getty language", () => {
    for (const tag of ["constructor", "__proto__", "toString"]) {
      const l = language(tag);
      expect(l.id).not.toContain("vocab.getty.edu");
      expect(l.id).not.toContain("undefined");
    }
    expect(language("en").id).toBe("http://vocab.getty.edu/aat/300388277");
  });
});
