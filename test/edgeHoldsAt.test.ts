import { describe, expect, it } from "vitest";
import { edgeHoldsAt } from "../src/recordCatalog.js";

// LIDO, Linked Art and IIIF all decide with this one function whether a held_by or member_of is
// current, so the exports agree on every record.
describe("edgeHoldsAt", () => {
  const december = new Date("2026-12-01T00:00:00Z");
  const june = new Date("2026-06-15T12:00:00Z");

  it.each([
    [undefined, true],
    ["2021", true],
    ["2020/..", true],
    ["2020/", true],
    ["2005/2020", false],
    ["../2020", false],
    ["2020/2026", true],
    ["2026-06/2026-08", false],
    ["2026-06/2026-12", true],
    ["2026-11-30/2026-11-30", false],
    ["2026-12-01/2026-12-01", true],
    ["2026-12-02/2027", false],
    ["2026-12-01/2027", true],
    ["2005?/2020~", false],
    ["2020-21/2026-24", true],
    ["19XX/20XX", true],
    ["-0500/0300", false],
    ["-0500/-0400", false],
    // A qualifier is dropped and the end still counts.
    ["2005/2020?", false],
    ["2005/2020~", false],
    ["2005/2020%", false],
    ["2027?/..", false],
    // An end that is not a year, month or day is ignored and bounds nothing on its side.
    ["2005/2020-W05", true],
    ["2005/Y20200", true],
    ["2005/[2019,2020]", true],
    ["2005/garbage", true],
    ["garbage/2020", false],
  ])("%s holds on 1 December 2026: %s", (when, holds) => {
    expect(edgeHoldsAt(when, december)).toBe(holds);
  });

  it("orders years before year 0 by their value", () => {
    const bce = new Date(Date.UTC(-450, 5, 15)); // 15 June 451 BCE, astronomical year -450
    expect(edgeHoldsAt("-0500/-0400", bce)).toBe(true);
    expect(edgeHoldsAt("-0500/-0460", bce)).toBe(false);
    expect(edgeHoldsAt("-0440/-0400", bce)).toBe(false);
  });

  it("judges a month interval by the month the date falls in", () => {
    expect(edgeHoldsAt("2026-06/2026-08", june)).toBe(true);
    expect(edgeHoldsAt("2026-07/2026-08", june)).toBe(false);
    expect(edgeHoldsAt("2026-05/2026-05", june)).toBe(false);
  });
});
