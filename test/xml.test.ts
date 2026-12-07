// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { el, textEl, xmlDocument, type XmlElement } from "../src/xml.js";

describe("the XML writer", () => {
  it("writes names, escaped attribute values and escaped text", () => {
    const doc = xmlDocument(el("lido:a", { "xml:lang": 'e"n' }, el("lido:b", undefined, "<x> & y")));
    expect(doc).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<lido:a xml:lang="e&quot;n">\n  <lido:b>&lt;x&gt; &amp; y</lido:b>\n</lido:a>\n',
    );
  });

  it("refuses element and attribute names that are not XML names", () => {
    for (const name of ["", "a b", "a><script", "1a", "a:b:c", "a/>", "é"])
      expect(() => el(name, undefined)).toThrow(TypeError);
    for (const name of ["a b", 'a="x" onload', "x>", ":a"])
      expect(() => el("lido:a", { [name]: "v" })).toThrow(TypeError);
  });

  it("refuses a child that el did not make, such as an object from a record", () => {
    // An object shaped like an element, as a payload could carry it in a language map.
    const forged = { name: "lido:a><evil/", attrs: [["x", "y"]], children: [] } as unknown as XmlElement;
    expect(() => el("lido:a", undefined, forged)).toThrow(/text or an element el\(\) made/);
    expect(() => el("lido:a", undefined, [forged])).toThrow(TypeError);
    expect(() => xmlDocument(forged)).toThrow(TypeError);
    expect(() => el("lido:a", undefined, 5 as unknown as string)).toThrow(TypeError);
  });

  it("refuses attribute values and text that are not strings or numbers", () => {
    expect(() => el("lido:a", { "lido:type": {} as unknown as string })).toThrow(TypeError);
    expect(() => textEl("lido:a", { toString: () => "x" } as unknown as string)).toThrow(TypeError);
    expect(textEl("lido:a", 5)).toEqual(el("lido:a", undefined, "5"));
  });

  it("escapes a carriage return in text, which a parser would read as a line feed", () => {
    expect(xmlDocument(el("lido:a", undefined, "a\r\nb"))).toContain("<lido:a>a&#13;\nb</lido:a>");
    expect(xmlDocument(el("lido:a", { "lido:t": "a\rb" }))).toContain('lido:t="a&#13;b"');
  });

  it("skips false and null inside a child array, as it does alone", () => {
    const b = el("lido:b", undefined, "x");
    expect(el("lido:a", undefined, [false, b, null, undefined])).toEqual(el("lido:a", undefined, b));
    expect(el("lido:a", undefined, false, null, [b])).toEqual(el("lido:a", undefined, b));
  });

  it("freezes what it makes", () => {
    const e = el("lido:a", { "lido:type": "t" }, "x");
    expect(Object.isFrozen(e) && Object.isFrozen(e.children) && Object.isFrozen(e.attrs)).toBe(true);
  });
});
