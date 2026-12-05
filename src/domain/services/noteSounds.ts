/** Sounds are kept inside the note, as pasted pictures are, so they sync, export and delete with it. */

// shortcut: every sound is saved with its palace on each save, keep them as files if palaces get slow from many.
export const MAX_SOUND_BYTES = 1024 * 1024;

/** The note with a sound added at its end, from the `data:` URL of an audio file. */
export function withSound(noteHtml: string, dataUrl: string): string {
  return `${noteHtml}<p><audio controls src="${dataUrl}"></audio></p>`;
}

/** The note with every sound taken out, and the paragraphs that held only a sound. */
export function withoutSounds(noteHtml: string): string {
  return noteHtml.replace(/<p>\s*<audio\b[^>]*>.*?<\/audio>\s*<\/p>|<audio\b[^>]*>.*?<\/audio>/gis, "");
}

/** The sounds in a note. Only ones kept inside it: a note never makes a review fetch something. */
export function noteSounds(noteHtml: string | undefined): string[] {
  return [...(noteHtml ?? "").matchAll(/<audio\b[^>]*?\ssrc="(data:audio\/[^"]+)"/gi)].map((match) => match[1]!);
}
