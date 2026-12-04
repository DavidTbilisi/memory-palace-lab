import { describe, expect, it } from "vitest";
import { parseCardImport, parseCsvNodeImport, parseMarkdownNodeImport } from "./nodeImport";

describe("parseMarkdownNodeImport", () => {
  it("parses list lines that start with dash or star", () => {
    const result = parseMarkdownNodeImport("- First\n* Second\nNot a bullet");
    expect(result.error).toBeNull();
    expect(result.rows).toEqual([
      { title: "First", content: "" },
      { title: "Second", content: "" },
    ]);
  });
});

describe("parseCsvNodeImport", () => {
  it("parses title and content columns", () => {
    const csv = "title,content\nHippocampus,Memory formation\nATP,Energy currency";
    const result = parseCsvNodeImport(csv);
    expect(result.error).toBeNull();
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual({ title: "Hippocampus", content: "Memory formation" });
  });

  it("supports quoted commas and escaped quotes", () => {
    const csv = 'title,content\n"Alpha, beta","Uses ""quoted"" values"';
    const result = parseCsvNodeImport(csv);
    expect(result.error).toBeNull();
    expect(result.rows[0]).toEqual({ title: "Alpha, beta", content: 'Uses "quoted" values' });
  });

  it("returns an error when required headers are missing", () => {
    const result = parseCsvNodeImport("name,notes\nA,B");
    expect(result.error).toMatch(/title and content/i);
    expect(result.rows).toHaveLength(0);
  });
});

describe("parseCardImport", () => {
  const cards = (input: string) => parseCardImport(input).rows.map((row) => [row.cue, row.title, row.content]);

  it("reads one card a line: cue, answer, note", () => {
    expect(cards("front;back\nCapital of Georgia; Tbilisi\nCapital of France; Paris; On the Seine\nJust an answer")).toEqual([
      ["Capital of Georgia", "Tbilisi", ""],
      ["Capital of France", "Paris", "<p>On the Seine</p>"],
      ["", "Just an answer", ""],
    ]);
  });

  it("separates by the mark on more lines, so a stray semicolon does not split a comma list", () => {
    expect(cards("a,first\nb,one; two\nc,third")[1]).toEqual(["b", "one; two", ""]);
    expect(cards("a;first, second\nb;third, fourth")[0]).toEqual(["a", "first, second", ""]);
  });

  it("reads Anki's plain-text export without its tags", () => {
    expect(cards("#separator:tab\n#html:true\n#tags column:3\nCapital of France\tParis\tgeo europe\n")).toEqual([
      ["Capital of France", "Paris", ""],
    ]);
  });

  it("leaves out the id, note type and deck columns when Anki exports them", () => {
    const text =
      "#separator:tab\n#html:true\n#guid column:1\n#notetype column:2\n#deck column:3\n#tags column:6\nAb3$x\tBasic\tGeo\tCapital of France\tParis\tgeo\n";
    expect(cards(text)).toEqual([["Capital of France", "Paris", ""]]);
  });

  it("turns Anki's HTML into text, with the first line as the answer and the rest as its note", () => {
    expect(cards("two<br>lines\t<b>A</b> &amp; B<div>more &lt;x&gt;</div>[sound:a.mp3]")).toEqual([
      ["two lines", "A & B", "<p>more &lt;x&gt;</p>"],
    ]);
    expect(cards("is a < b?\tb > a")).toEqual([["is a < b?", "b > a", ""]]);
  });

  it("reads quoted fields, and a quote inside a plain one", () => {
    expect(cards('"say ""hi"""\t"one\ttwo"\n5" pipe\tfits\nnext\tcard')).toEqual([
      ['say "hi"', "one\ttwo", ""],
      ['5" pipe', "fits", ""],
      ["next", "card", ""],
    ]);
  });

  it("takes a cloze note as its sentence, with the other fields as its note", () => {
    const anki = parseCardImport("#separator:tab\n#html:true\n{{c1::Tbilisi}} is the<br>capital of {{c2::Georgia}}\tOn the Kura\n");
    expect(anki.rows).toEqual([{ cue: "", title: "{{c1::Tbilisi}} is the capital of {{c2::Georgia}}", content: "<p>On the Kura</p>" }]);
    // Pasted on its own, with a comma and an angle bracket in it.
    expect(parseCardImport("If {{c1::a < b}}, then b > a").rows).toEqual([{ cue: "", title: "If {{c1::a < b}}, then b > a", content: "" }]);
  });

  it("counts the cards it cannot take because their answer has no text", () => {
    expect(parseCardImport('Q1\t<img src="x.png">\nQ2\tAnswer')).toMatchObject({ skipped: 1, error: null });
    expect(parseCardImport('Q1\t<img src="x.png">')).toMatchObject({ rows: [], skipped: 1 });
    expect(parseCardImport('Q1\t<img src="x.png">').error).toMatch(/no cards/i);
  });
});
