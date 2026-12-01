import { describe, expect, it } from "vitest";
import { lookupText } from "../src/lang.js";

describe("lookupText", () => {
  const map = { en: "English", pt: "Português", "zh-Hant": "繁體中文" };

  it("falls back from a regional tag to its language, as RFC 4647 lookup does", () => {
    expect(lookupText(map, "pt-BR")).toBe("Português");
    expect(lookupText(map, "zh-Hant-TW")).toBe("繁體中文");
    expect(lookupText(map, "pt-BR-x-private")).toBe("Português");
  });

  it("matches tags without regard to case", () => {
    expect(lookupText(map, "PT")).toBe("Português");
    expect(lookupText({ "pt-br": "Brasil" }, "pt-BR")).toBe("Brasil");
  });

  it("prefers the exact tag to its prefix", () => {
    expect(lookupText({ pt: "Portugal", "pt-BR": "Brasil" }, "pt-BR")).toBe("Brasil");
  });

  it("falls back to the first tag in alphabetical order, whatever the map's order", () => {
    expect(lookupText({ pt: "Português", en: "English" }, "ja")).toBe("English");
    expect(lookupText({ en: "English", pt: "Português" }, "ja")).toBe("English");
  });

  it("treats an empty string or a non-map as missing", () => {
    expect(lookupText({ pt: "", en: "English" }, "pt")).toBe("English");
    expect(lookupText({}, "en")).toBeUndefined();
    expect(lookupText(null, "en")).toBeUndefined();
    expect(lookupText(["en"], "en")).toBeUndefined();
  });
});
