//! Writes palaces out as an Anki deck (`.apkg`) that Anki can import, with their schedules.
//!
//! What the notes and cards hold is decided in `src/domain/services/ankiExport.ts`; here they are
//! written into an empty collection Anki itself made (`assets/anki-template.anki2`), which brings
//! its Basic, Basic (and reversed card) and Cloze note types, and zipped with their media.

use base64::Engine;
use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::fs;
use std::io::{Cursor, Write};
use std::path::Path;
use tauri::ipc::Response;

const TEMPLATE: &[u8] = include_bytes!("../assets/anki-template.anki2");

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnkiExportDto {
    /// Seconds; a review card's `due` counts days from here.
    pub created_at: i64,
    pub notes: Vec<AnkiExportNoteDto>,
    pub media: Vec<AnkiMediaDto>,
}

#[derive(Debug, Deserialize)]
pub struct AnkiExportNoteDto {
    /// "basic", "reversed" or "cloze".
    pub kind: String,
    /// Deck name, nested with "::".
    pub deck: String,
    pub fields: Vec<String>,
    pub cards: Vec<AnkiExportCardDto>,
}

/// A card's columns, named and valued as Anki has them.
#[derive(Debug, Deserialize)]
pub struct AnkiExportCardDto {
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
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnkiMediaDto {
    /// The file name the notes use.
    pub name: String,
    pub data_url: String,
}

#[tauri::command(async)]
pub fn anki_write(deck: AnkiExportDto) -> Result<Response, String> {
    write_deck(&deck).map(Response::new)
}

fn write_deck(deck: &AnkiExportDto) -> Result<Vec<u8>, String> {
    // SQLite writes files, not bytes: fill a copy of the template in a folder of its own.
    let dir = std::env::temp_dir().join(format!("mpl-anki-out-{}", uuid::Uuid::new_v4()));
    let path = dir.join("collection.anki2");
    let collection = fs::create_dir(&dir)
        .and_then(|()| fs::write(&path, TEMPLATE))
        .map_err(|e| e.to_string())
        .and_then(|()| fill_collection(&path, deck).map_err(|e| e.to_string()))
        .and_then(|()| fs::read(&path).map_err(|e| e.to_string()));
    let _ = fs::remove_dir_all(&dir);
    let collection = collection.map_err(|e| format!("The deck could not be written: {e}"))?;
    package(&collection, &deck.media).map_err(|e| format!("The deck could not be packed: {e}"))
}

fn fill_collection(path: &Path, deck: &AnkiExportDto) -> rusqlite::Result<()> {
    let mut db = Connection::open(path)?;
    let (models, decks): (String, String) = db.query_row("SELECT models, decks FROM col", [], |row| Ok((row.get(0)?, row.get(1)?)))?;
    let json_error = |e: serde_json::Error| rusqlite::Error::ToSqlConversionFailure(Box::new(e));
    let models: Map<String, Value> = serde_json::from_str(&models).map_err(json_error)?;
    let mut decks: Map<String, Value> = serde_json::from_str(&decks).map_err(json_error)?;
    let model_id = |name: &str| {
        models
            .iter()
            .find(|(_, model)| model["name"] == name)
            .and_then(|(id, _)| id.parse::<i64>().ok())
            .ok_or_else(|| rusqlite::Error::InvalidParameterName(format!("note type {name}")))
    };
    let mids = [("basic", model_id("Basic")?), ("reversed", model_id("Basic (and reversed card)")?), ("cloze", model_id("Cloze")?)];
    let prototype = decks.get("1").cloned().unwrap_or_default();

    let now_ms = chrono::Utc::now().timestamp_millis();
    let mut next_id = now_ms;
    let mut id = || {
        next_id += 1;
        next_id
    };
    // Each deck, and every deck above it, once; Anki wants a deck's parents to exist.
    let mut deck_ids: BTreeMap<String, i64> = BTreeMap::new();
    for note in &deck.notes {
        let parts: Vec<&str> = note.deck.split("::").collect();
        for depth in 1..=parts.len() {
            let name = parts[..depth].join("::");
            if deck_ids.contains_key(&name) {
                continue;
            }
            let deck_id = id();
            let mut entry = prototype.clone();
            entry["id"] = deck_id.into();
            entry["name"] = name.clone().into();
            entry["mod"] = (now_ms / 1000).into();
            entry["usn"] = (-1).into();
            decks.insert(deck_id.to_string(), entry);
            deck_ids.insert(name, deck_id);
        }
    }

    let tx = db.transaction()?;
    tx.execute(
        "UPDATE col SET crt = ?1, mod = ?2, decks = ?3",
        params![deck.created_at, now_ms, Value::Object(decks).to_string()],
    )?;
    for note in &deck.notes {
        let mid = mids.iter().find(|(kind, _)| *kind == note.kind).map(|(_, mid)| *mid).unwrap_or(mids[0].1);
        let note_id = id();
        let first = strip_html(note.fields.first().map(String::as_str).unwrap_or(""));
        tx.execute(
            "INSERT INTO notes (id, guid, mid, mod, usn, tags, flds, sfld, csum, flags, data)
             VALUES (?1, ?2, ?3, ?4, -1, '', ?5, ?6, ?7, 0, '')",
            params![note_id, uuid::Uuid::new_v4().simple().to_string(), mid, now_ms / 1000, note.fields.join("\x1f"), first, checksum(&first)],
        )?;
        for card in &note.cards {
            tx.execute(
                "INSERT INTO cards (id, nid, did, ord, mod, usn, type, queue, due, ivl, factor, reps, lapses, left, odue, odid, flags, data)
                 VALUES (?1, ?2, ?3, ?4, ?5, -1, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0, 0, 0, 0, ?13)",
                params![
                    id(),
                    note_id,
                    deck_ids[&note.deck],
                    card.ord,
                    now_ms / 1000,
                    card.kind,
                    card.queue,
                    card.due,
                    card.ivl,
                    card.factor,
                    card.reps,
                    card.lapses,
                    card.data
                ],
            )?;
        }
    }
    tx.commit()
}

/// Anki's note checksum: the first 8 hex digits of the SHA-1 of the first field, without markup.
fn checksum(text: &str) -> i64 {
    let digest = sha1_smol::Sha1::from(text).digest().bytes();
    i64::from(u32::from_be_bytes([digest[0], digest[1], digest[2], digest[3]]))
}

/// The text of a field without its tags, as Anki sorts and checks it.
fn strip_html(html: &str) -> String {
    let mut text = String::with_capacity(html.len());
    let mut in_tag = false;
    for ch in html.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => text.push(ch),
            _ => {}
        }
    }
    text.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&amp;", "&").trim().to_owned()
}

/// The collection, the `media` map Anki reads (`{"0": "name.png"}`), and each file under its number.
fn package(collection: &[u8], media: &[AnkiMediaDto]) -> zip::result::ZipResult<Vec<u8>> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    zip.start_file("collection.anki2", options)?;
    zip.write_all(collection)?;
    let mut names = Map::new();
    let mut index = 0;
    for file in media {
        let Some(bytes) = file
            .data_url
            .split_once(";base64,")
            .and_then(|(_, data)| base64::engine::general_purpose::STANDARD.decode(data).ok())
        else {
            continue;
        };
        zip.start_file(index.to_string(), options)?;
        zip.write_all(&bytes)?;
        names.insert(index.to_string(), file.name.clone().into());
        index += 1;
    }
    zip.start_file("media", options)?;
    zip.write_all(Value::Object(names).to_string().as_bytes())?;
    Ok(zip.finish()?.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anki::read_deck;

    fn card(ord: i64, kind: i64, due: i64, ivl: i64) -> AnkiExportCardDto {
        AnkiExportCardDto { ord, kind, queue: kind, due, ivl, factor: if kind == 2 { 2300 } else { 0 }, reps: if kind == 2 { 7 } else { 0 }, lapses: 0, data: String::new() }
    }

    #[test]
    fn writes_a_deck_the_reader_reads_back_with_schedules_and_media() {
        let png = "data:image/png;base64,iVBORw0KGgo=";
        let deck = AnkiExportDto {
            created_at: 1_796_428_800,
            notes: vec![
                AnkiExportNoteDto {
                    kind: "reversed".into(),
                    deck: "World::Capitals".into(),
                    fields: vec!["Capital of <b>Georgia</b>".into(), r#"Tbilisi<br><img src="flag-0.png">"#.into()],
                    cards: vec![card(0, 2, 12, 30), card(1, 0, 1, 0)],
                },
                AnkiExportNoteDto {
                    kind: "cloze".into(),
                    deck: "World".into(),
                    fields: vec!["{{c1::Yerevan}} is in {{c2::Armenia}}".into(), String::new()],
                    cards: vec![card(0, 0, 2, 0), card(1, 2, 3, 5)],
                },
            ],
            media: vec![AnkiMediaDto { name: "flag-0.png".into(), data_url: png.into() }],
        };
        let back = read_deck(&write_deck(&deck).unwrap()).unwrap();
        assert_eq!(back.created_at, 1_796_428_800);
        assert_eq!(back.notes[0].fields, ["Capital of <b>Georgia</b>", r#"Tbilisi<br><img src="flag-0.png">"#]);
        let schedule: Vec<_> = back.notes[0].cards.iter().map(|card| (card.ord, card.kind, card.due, card.ivl, card.factor, card.reps)).collect();
        assert_eq!(schedule, [(0, 2, 12, 30, 2300, 7), (1, 0, 1, 0, 0, 0)]);
        assert_eq!(back.notes[1].cards[1].ivl, 5);
        assert_eq!(back.media["flag-0.png"], png);
    }

    #[test]
    fn makes_every_deck_above_a_deck_and_checksums_like_anki() {
        let deck = AnkiExportDto {
            created_at: 0,
            notes: vec![AnkiExportNoteDto { kind: "basic".into(), deck: "A::B::C".into(), fields: vec!["q".into(), "a".into()], cards: vec![card(0, 0, 1, 0)] }],
            media: vec![],
        };
        let bytes = write_deck(&deck).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(&bytes[..])).unwrap();
        let mut collection = Vec::new();
        std::io::Read::read_to_end(&mut zip.by_name("collection.anki2").unwrap(), &mut collection).unwrap();
        let dir = std::env::temp_dir().join(format!("mpl-anki-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("c.anki2"), collection).unwrap();
        let db = Connection::open(dir.join("c.anki2")).unwrap();
        let decks: String = db.query_row("SELECT decks FROM col", [], |row| row.get(0)).unwrap();
        let mut names: Vec<String> = serde_json::from_str::<Map<String, Value>>(&decks).unwrap().values().map(|d| d["name"].as_str().unwrap().to_owned()).collect();
        names.sort();
        assert_eq!(names, ["A", "A::B", "A::B::C", "Default"]);
        // sha1("q") = 22ea1c649c82946aa6e479e1ffd321e4a318b1b0
        let csum: i64 = db.query_row("SELECT csum FROM notes", [], |row| row.get(0)).unwrap();
        assert_eq!(csum, 0x22ea1c64);
        drop(db);
        let _ = fs::remove_dir_all(&dir);
    }
}
