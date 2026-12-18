//! Reads the notes and cards out of an Anki deck (`.apkg`) or whole collection (`.colpkg`).
//!
//! Both are a zip holding a SQLite file and the deck's pictures and sounds. What the cards become
//! is decided in `src/domain/services/ankiImport.ts`; here they are only read. The file comes from
//! anywhere, so every size is capped, and nothing but the SQLite file is written to disk.

use base64::Engine;
use rusqlite::Connection;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::{Cursor, Read};
use std::path::Path;
use tauri::ipc::{InvokeBody, Request};

/// Notes alone are a few megabytes; this is for a deck of a hundred thousand.
const MAX_COLLECTION_BYTES: u64 = 512 * 1024 * 1024;
/// As for a sound added in the app: each is saved inside its note, with the palace.
const MAX_MEDIA_BYTES: u64 = 1024 * 1024;

type Zip<'a> = zip::ZipArchive<Cursor<&'a [u8]>>;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnkiDeckDto {
    /// When the collection was made, in seconds: a known card's `due` counts days from here.
    pub created_at: i64,
    pub notes: Vec<AnkiNoteDto>,
    /// Pictures and sounds by the file name the notes use, as `data:` URLs. One over 1 MB, or of a
    /// kind a page cannot show or play, is left out.
    pub media: HashMap<String, String>,
}

#[derive(Debug, Serialize)]
pub struct AnkiNoteDto {
    pub fields: Vec<String>,
    pub cards: Vec<AnkiCardDto>,
}

/// A card's columns, named and valued as Anki has them.
#[derive(Debug, Serialize, PartialEq)]
pub struct AnkiCardDto {
    pub ord: i64,
    #[serde(rename = "type")]
    pub kind: i64,
    pub queue: i64,
    pub due: i64,
    pub ivl: i64,
    pub factor: i64,
    pub reps: i64,
    pub lapses: i64,
    pub data: String,
    /// The card's reviews, oldest first, as `[time in ms, ease 1–4]`. Rescheduling by hand is not one.
    pub reviews: Vec<(i64, i64)>,
}

#[tauri::command(async)]
pub fn anki_read(request: Request<'_>) -> Result<AnkiDeckDto, String> {
    match request.body() {
        InvokeBody::Raw(bytes) => read_deck(bytes),
        InvokeBody::Json(_) => Err("The deck did not arrive as a file.".into()),
    }
}

pub(crate) fn read_deck(package: &[u8]) -> Result<AnkiDeckDto, String> {
    let not_anki = |_| "This is not an Anki deck (.apkg or .colpkg).".to_string();
    let mut zip = zip::ZipArchive::new(Cursor::new(package)).map_err(not_anki)?;
    let (collection, newest) = read_collection(&mut zip)?;
    // SQLite opens files, not bytes: unpack to a folder of its own, which takes any journal with it.
    let dir = std::env::temp_dir().join(format!("mpl-anki-{}", uuid::Uuid::new_v4()));
    let path = dir.join("collection.sqlite");
    let written = fs::create_dir(&dir).and_then(|()| fs::write(&path, collection));
    let deck = written
        .map_err(|e| format!("Could not unpack the deck: {e}"))
        .and_then(|()| read_notes(&path).map_err(|e| format!("This deck could not be read: {e}")));
    let _ = fs::remove_dir_all(&dir);
    let media = read_media(&mut zip, newest);
    deck.map(|deck| AnkiDeckDto { media, ..deck })
}

/// The SQLite file inside a package. A new deck also carries a `collection.anki2` that only says
/// "please update Anki", so the newest format is looked for first.
/// Also says whether it is the newest format, whose files are zstd-compressed one by one.
fn read_collection(zip: &mut Zip) -> Result<(Vec<u8>, bool), String> {
    let not_anki = |_| "This is not an Anki deck (.apkg or .colpkg).".to_string();
    let name = ["collection.anki21b", "collection.anki21", "collection.anki2"]
        .into_iter()
        .find(|name| zip.index_for_name(name).is_some())
        .ok_or_else(|| "This is not an Anki deck (.apkg or .colpkg).".to_string())?;
    let file = zip.by_name(name).map_err(not_anki)?;
    if name.ends_with('b') {
        let file = ruzstd::decoding::StreamingDecoder::new(file)
            .map_err(|e| format!("This deck is damaged: {e}"))?;
        read_capped(file, MAX_COLLECTION_BYTES).map(|bytes| (bytes, true))
    } else {
        read_capped(file, MAX_COLLECTION_BYTES).map(|bytes| (bytes, false))
    }
}

fn read_capped(reader: impl Read, max: u64) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    reader
        .take(max + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("This deck is damaged: {e}"))?;
    if bytes.len() as u64 > max {
        return Err("This deck is too large to read.".into());
    }
    Ok(bytes)
}

/// A file inside the package, unpacked; None when it is missing, damaged or over `max`.
fn read_entry(zip: &mut Zip, name: &str, zstd: bool, max: u64) -> Option<Vec<u8>> {
    let file = zip.by_name(name).ok()?;
    if zstd {
        read_capped(ruzstd::decoding::StreamingDecoder::new(file).ok()?, max).ok()
    } else {
        read_capped(file, max).ok()
    }
}

fn mime_type(name: &str) -> Option<&'static str> {
    let extension = name.rsplit_once('.')?.1.to_ascii_lowercase();
    Some(match extension.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "mp3" => "audio/mpeg",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        "flac" => "audio/flac",
        _ => return None,
    })
}

/// The deck's pictures and sounds. A damaged list loses them all, not the cards.
fn read_media(zip: &mut Zip, newest: bool) -> HashMap<String, String> {
    let names = read_entry(zip, "media", newest, MAX_COLLECTION_BYTES).and_then(|list| media_names(&list, newest));
    let mut media = HashMap::new();
    for (entry, name) in names.unwrap_or_default() {
        let Some(mime) = mime_type(&name) else { continue };
        if let Some(bytes) = read_entry(zip, &entry, newest, MAX_MEDIA_BYTES) {
            let data = base64::engine::general_purpose::STANDARD.encode(bytes);
            media.insert(name, format!("data:{mime};base64,{data}"));
        }
    }
    media
}

/// (file in the zip, name the notes use). The older format lists them as JSON; the newest as a
/// protobuf `MediaEntries`, where an entry is stored under its position unless it names its file.
fn media_names(list: &[u8], newest: bool) -> Option<Vec<(String, String)>> {
    if !newest {
        let names: HashMap<String, String> = serde_json::from_slice(list).ok()?;
        return Some(names.into_iter().collect());
    }
    let entries = proto_fields(list)?.into_iter().filter_map(|(field, value)| match (field, value) {
        (1, Proto::Bytes(entry)) => Some(entry),
        _ => None,
    });
    let mut names = Vec::new();
    for (index, entry) in entries.enumerate() {
        let mut name = None;
        let mut file = index.to_string();
        for (field, value) in proto_fields(entry)? {
            match (field, value) {
                (1, Proto::Bytes(bytes)) => name = Some(String::from_utf8(bytes.to_vec()).ok()?),
                (255, Proto::Int(number)) => file = number.to_string(),
                _ => {}
            }
        }
        names.push((file, name?));
    }
    Some(names)
}

enum Proto<'a> {
    Int(u64),
    Bytes(&'a [u8]),
}

/// The fields of one protobuf message, as far as this reader needs them; None if it is damaged.
fn proto_fields(bytes: &[u8]) -> Option<Vec<(u64, Proto<'_>)>> {
    fn varint(bytes: &[u8], at: &mut usize) -> Option<u64> {
        let mut value = 0;
        for shift in (0..64).step_by(7) {
            let byte = *bytes.get(*at)?;
            *at += 1;
            value |= u64::from(byte & 0x7f) << shift;
            if byte & 0x80 == 0 {
                return Some(value);
            }
        }
        None
    }
    let mut at = 0;
    let mut fields = Vec::new();
    while at < bytes.len() {
        let key = varint(bytes, &mut at)?;
        let value = match key & 7 {
            0 => Proto::Int(varint(bytes, &mut at)?),
            2 => {
                let len = usize::try_from(varint(bytes, &mut at)?).ok()?;
                let value = bytes.get(at..at.checked_add(len)?)?;
                at += len;
                Proto::Bytes(value)
            }
            1 | 5 => {
                at += if key & 7 == 1 { 8 } else { 4 };
                continue;
            }
            _ => return None,
        };
        fields.push((key >> 3, value));
    }
    Some(fields)
}

fn read_notes(path: &Path) -> rusqlite::Result<AnkiDeckDto> {
    let db = Connection::open(path)?;
    // Types 0–3 are reviews (learning, review, relearning, in a filtered deck); later ones are
    // reschedules, with an ease of 0.
    let mut reviews: HashMap<i64, Vec<(i64, i64)>> = HashMap::new();
    let mut query = db.prepare("SELECT cid, id, ease FROM revlog WHERE type BETWEEN 0 AND 3 AND ease BETWEEN 1 AND 4 ORDER BY id")?;
    let mut rows = query.query([])?;
    while let Some(row) = rows.next()? {
        reviews.entry(row.get(0)?).or_default().push((row.get(1)?, row.get(2)?));
    }

    let mut cards: HashMap<i64, Vec<AnkiCardDto>> = HashMap::new();
    // A card lent to a filtered deck keeps its real due date in odue.
    let mut query = db.prepare(
        "SELECT nid, ord, type, queue, CASE WHEN odid <> 0 THEN odue ELSE due END, ivl, factor, reps, lapses, data, id
         FROM cards ORDER BY nid, ord",
    )?;
    let mut rows = query.query([])?;
    while let Some(row) = rows.next()? {
        cards.entry(row.get(0)?).or_default().push(AnkiCardDto {
            ord: row.get(1)?,
            kind: row.get(2)?,
            queue: row.get(3)?,
            due: row.get(4)?,
            ivl: row.get(5)?,
            factor: row.get(6)?,
            reps: row.get(7)?,
            lapses: row.get(8)?,
            data: row.get(9)?,
            reviews: reviews.remove(&row.get::<_, i64>(10)?).unwrap_or_default(),
        });
    }

    // A note's fields are one column, split by the "unit separator" character.
    let notes = db
        .prepare("SELECT id, flds FROM notes ORDER BY id")?
        .query_map([], |row| {
            let fields: String = row.get(1)?;
            Ok(AnkiNoteDto {
                fields: fields.split('\x1f').map(str::to_owned).collect(),
                cards: cards.remove(&row.get(0)?).unwrap_or_default(),
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let created_at = db.query_row("SELECT crt FROM col", [], |row| row.get(0))?;
    Ok(AnkiDeckDto { created_at, notes, media: HashMap::new() })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Both were exported by Anki 26.09.5 from one collection, the second "for older versions".
    const DECKS: [&[u8]; 2] = [
        include_bytes!("../fixtures/anki-deck.apkg"),
        include_bytes!("../fixtures/anki-deck-legacy.apkg"),
    ];

    #[test]
    fn reads_notes_and_schedules_from_both_formats() {
        for package in DECKS {
            let deck = read_deck(package).unwrap();
            assert_eq!(deck.created_at, 1_796_428_800);
            let fields: Vec<_> = deck.notes.iter().map(|note| note.fields[0].as_str()).collect();
            assert_eq!(
                fields,
                [
                    "Capital of <b>Georgia</b>",
                    "Capital of France",
                    "{{c1::Yerevan}} is the capital of {{c2::Armenia}}",
                    "Capital of Peru",
                    "Capital of Japan",
                ]
            );
            assert_eq!(deck.notes[0].fields[1], "Tbilisi<br>On the Kura");
            assert_eq!(
                deck.notes[0].cards,
                [AnkiCardDto {
                    ord: 0,
                    kind: 2,
                    queue: 2,
                    due: 12,
                    ivl: 30,
                    factor: 2300,
                    reps: 7,
                    lapses: 1,
                    data: r#"{"s":33.5,"d":6.25}"#.into(),
                    reviews: vec![],
                }]
            );
            assert_eq!(deck.notes[1].cards.len(), 2);
            assert_eq!(deck.notes[3].cards[0].queue, -1);
        }
    }

    /// The legacy deck above with reviews added to its `revlog`, as Anki keeps them.
    #[test]
    fn reads_each_cards_reviews_without_manual_reschedules() {
        let deck = read_deck(include_bytes!("../fixtures/anki-revlog-legacy.apkg")).unwrap();
        assert_eq!(
            deck.notes[0].cards[0].reviews,
            [(1_796_500_000_000, 3), (1_796_600_000_000, 1), (1_796_600_600_000, 3), (1_796_700_000_000, 4)]
        );
        assert_eq!(deck.notes[1].cards[0].reviews, [(1_796_500_000_001, 2)]);
        assert!(deck.notes[1].cards[1].reviews.is_empty());
        assert_eq!(deck.notes[2].cards[1].reviews, [(1_796_550_000_000, 3)]);
    }

    #[test]
    fn reads_pictures_and_sounds_from_both_formats() {
        let mp3 = include_bytes!("../fixtures/anki-media.apkg");
        let legacy = include_bytes!("../fixtures/anki-media-legacy.apkg");
        for package in [&mp3[..], &legacy[..]] {
            let deck = read_deck(package).unwrap();
            assert_eq!(deck.notes[0].fields, [r#"Flag <img src="red dot.png">"#, "Georgia [sound:sakartvelo.mp3]"]);
            let mut names: Vec<_> = deck.media.keys().collect();
            names.sort();
            assert_eq!(names, ["red dot.png", "sakartvelo.mp3"]);
            assert!(deck.media["red dot.png"].starts_with("data:image/png;base64,iVBORw0KGgo"));
            // Anki's MP3 starts with an ID3 tag.
            assert!(deck.media["sakartvelo.mp3"].starts_with("data:audio/mpeg;base64,SUQz"));
        }
        // A deck exported without its media still imports.
        assert!(read_deck(DECKS[0]).unwrap().media.is_empty());
    }

    #[test]
    fn refuses_what_is_not_a_deck() {
        assert!(read_deck(b"front;back").unwrap_err().contains("not an Anki deck"));
        assert!(read_deck(&DECKS[0][..20_000]).is_err());
    }
}
