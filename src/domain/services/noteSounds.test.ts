import { describe, expect, it } from "vitest";
import { sanitizeContentHtml } from "../../components/sanitizeContentHtml";
import { noteSounds, withoutSounds, withSound } from "./noteSounds";

const MP3 = "data:audio/mpeg;base64,AAAA";
const OGG = "data:audio/ogg;base64,BBBB";

describe("noteSounds", () => {
  it("finds the sounds added to a note, in order, after the note is cleaned", () => {
    const note = sanitizeContentHtml(withSound(withSound("<p>გამარჯობა</p>", MP3), OGG));
    expect(note).toContain("<p>გამარჯობა</p>");
    expect(noteSounds(note)).toEqual([MP3, OGG]);
    expect(withoutSounds(note)).toBe("<p>გამარჯობა</p>");
    expect(withoutSounds(`<p>a <audio src="${MP3}"></audio>b</p>`)).toBe("<p>a b</p>");
  });

  it("plays nothing from elsewhere", () => {
    expect(noteSounds('<audio src="https://example.com/a.mp3"></audio><img src="data:image/png;base64,AA">')).toEqual([]);
    expect(noteSounds(undefined)).toEqual([]);
  });
});
