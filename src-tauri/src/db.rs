use chrono::{Duration, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PalaceDto {
    pub id: String,
    pub name: String,
    pub created_at: String,
    #[serde(default)]
    pub alias: Option<String>,
    #[serde(default)]
    pub atlas_path: Option<String>,
    #[serde(default)]
    pub editor_snapshot: Option<String>,
    #[serde(default)]
    pub deleted_at: Option<String>,
    #[serde(default)]
    pub purge_at: Option<String>,
    /// Bumped by every `save_snapshot`, in this app and in mcp-server. Sync compares it
    /// against the revision a device last pulled to tell "moved ahead" from "unchanged".
    #[serde(default)]
    pub rev: i64,
    /// When `rev` last changed. Display only — sync decisions never trust a peer's clock.
    #[serde(default)]
    pub updated_at: Option<String>,
    /// Set on a generated loci store: its kind and the parameters it was generated from, as JSON.
    #[serde(default)]
    pub store_json: Option<String>,
    /// One symbol to spot the palace by.
    #[serde(default)]
    pub emoji: Option<String>,
}

/// What this device last agreed on with the vault, per palace. Absent means "never synced",
/// which is why a missing row makes a divergence a conflict rather than a silent overwrite.
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SyncStateDto {
    pub palace_id: String,
    pub base_rev: i64,
    pub base_hash: String,
    pub remote_rev: i64,
    pub remote_hash: String,
    pub synced_at: String,
}

/// A hard-purged palace, remembered so a pull cannot resurrect it.
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SyncTombstoneDto {
    pub palace_id: String,
    pub deleted_at: String,
    pub rev: i64,
}

/// Everything the sync engine needs about this device's prior agreements, in one round trip.
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SyncStateBundleDto {
    pub states: Vec<SyncStateDto>,
    pub tombstones: Vec<SyncTombstoneDto>,
    /// Palaces whose tombstone is withdrawn, because a delete-versus-edit conflict was
    /// resolved in the vault's favour. Defaulted so a bundle written by an older build,
    /// or a `load` result fed back in, still deserializes.
    #[serde(default)]
    pub cleared_tombstones: Vec<String>,
    pub foreign_analytics_ids: Vec<String>,
    pub foreign_aar_ids: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CanvasObjectDto {
    pub id: String,
    pub palace_id: String,
    #[serde(rename = "type")]
    pub object_type: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub z_index: i64,
    pub payload_json: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct NodeDto {
    pub id: String,
    pub object_id: String,
    pub title: String,
    #[serde(default)]
    pub alias: String,
    pub content: String,
    #[serde(default = "default_node_kind")]
    pub node_kind: String,
    #[serde(default = "default_node_meta_json")]
    pub node_meta_json: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct EdgeDto {
    pub id: String,
    pub object_id: String,
    pub source_node_id: String,
    pub target_node_id: String,
    #[serde(default)]
    pub alias: String,
    pub cast_ab: String,
    pub cast_cd: String,
    pub cast_ef: String,
    pub cast_gh: String,
    /// "" for an ordinary CAST edge, "confusion" for a confusion link between two look-alike nodes.
    #[serde(default)]
    pub kind: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RouteDto {
    pub id: String,
    pub palace_id: String,
    pub name: String,
    /// Route color, visibility, and later display settings; decoded on the TypeScript side.
    #[serde(default = "default_settings_json")]
    pub settings_json: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LocusDto {
    pub id: String,
    pub route_id: String,
    pub node_id: String,
    pub order_index: i64,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub interval: Option<i64>,
    #[serde(default)]
    pub ease_factor: Option<f64>,
    #[serde(default)]
    pub next_review_at: Option<String>,
    #[serde(default)]
    pub repetitions: Option<i64>,
    #[serde(default)]
    pub last_reviewed_at: Option<String>,
    /// The stop's saved view and later per-stop settings; decoded on the TypeScript side.
    #[serde(default = "default_settings_json")]
    pub settings_json: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsEventDto {
    pub id: String,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub palace_id: Option<String>,
    #[serde(default)]
    pub route_id: Option<String>,
    #[serde(default)]
    pub node_id: Option<String>,
    pub event_type: String,
    pub event_group: String,
    pub created_at: String,
    #[serde(default = "default_payload_json")]
    pub payload_json: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PalaceSnapshot {
    pub palace: PalaceDto,
    pub canvas_objects: Vec<CanvasObjectDto>,
    pub nodes: Vec<NodeDto>,
    pub edges: Vec<EdgeDto>,
    pub routes: Vec<RouteDto>,
    pub loci: Vec<LocusDto>,
}

fn default_node_kind() -> String {
    "memory".to_string()
}

fn default_node_meta_json() -> String {
    "{}".to_string()
}

fn default_settings_json() -> String {
    "{}".to_string()
}

fn default_payload_json() -> String {
    "{}".to_string()
}

pub fn init_db(path: &Path) -> rusqlite::Result<()> {
    let conn = Connection::open(path)?;
    conn.execute_batch(
        r#"
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS palaces (
            id TEXT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            created_at TEXT NOT NULL,
            alias TEXT,
            atlas_path TEXT,
            editor_snapshot TEXT,
            deleted_at TEXT,
            purge_at TEXT,
            rev INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT,
            store_json TEXT,
            emoji TEXT
        );

        -- What this device last agreed on with the vault, per palace. `base_hash` is the
        -- common ancestor: local content differs from it => this side changed. Comparing
        -- hashes rather than revs is what stops the app's frequent no-op checkpoint saves
        -- (which still bump rev) from being reported as conflicts.
        CREATE TABLE IF NOT EXISTS sync_state (
            palace_id TEXT PRIMARY KEY NOT NULL,
            base_rev INTEGER NOT NULL DEFAULT 0,
            base_hash TEXT NOT NULL DEFAULT '',
            remote_rev INTEGER NOT NULL DEFAULT 0,
            remote_hash TEXT NOT NULL DEFAULT '',
            synced_at TEXT NOT NULL DEFAULT ''
        );

        -- Hard-purged palaces. Without these a pull cheerfully resurrects whatever the
        -- purge removed. Never auto-collected: a device that was offline longer than any
        -- GC window would come back and re-push the palace.
        CREATE TABLE IF NOT EXISTS sync_tombstones (
            palace_id TEXT PRIMARY KEY NOT NULL,
            deleted_at TEXT NOT NULL,
            rev INTEGER NOT NULL DEFAULT 0
        );

        -- Append-only rows that arrived from another device's shard. Excluded when we write
        -- our own shard, so pulling a peer's events never makes us re-publish them and the
        -- streams converge instead of growing on every round.
        CREATE TABLE IF NOT EXISTS sync_foreign_ids (
            kind TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            PRIMARY KEY (kind, entity_id)
        );

        CREATE TABLE IF NOT EXISTS canvas_objects (
            id TEXT PRIMARY KEY NOT NULL,
            palace_id TEXT NOT NULL REFERENCES palaces(id) ON DELETE CASCADE,
            object_type TEXT NOT NULL,
            x REAL NOT NULL,
            y REAL NOT NULL,
            width REAL NOT NULL,
            height REAL NOT NULL,
            z_index INTEGER NOT NULL DEFAULT 0,
            payload_json TEXT NOT NULL DEFAULT '{}'
        );

        CREATE TABLE IF NOT EXISTS nodes (
            id TEXT PRIMARY KEY NOT NULL,
            object_id TEXT NOT NULL REFERENCES canvas_objects(id) ON DELETE CASCADE,
            title TEXT NOT NULL DEFAULT '',
            alias TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL DEFAULT '',
            node_kind TEXT NOT NULL DEFAULT 'memory',
            node_meta_json TEXT NOT NULL DEFAULT '{}'
        );

        CREATE TABLE IF NOT EXISTS edges (
            id TEXT PRIMARY KEY NOT NULL,
            object_id TEXT NOT NULL REFERENCES canvas_objects(id) ON DELETE CASCADE,
            source_node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
            target_node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
            alias TEXT NOT NULL DEFAULT '',
            cast_ab TEXT NOT NULL DEFAULT '',
            cast_cd TEXT NOT NULL DEFAULT '',
            cast_ef TEXT NOT NULL DEFAULT '',
            cast_gh TEXT NOT NULL DEFAULT '',
            kind TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS routes (
            id TEXT PRIMARY KEY NOT NULL,
            palace_id TEXT NOT NULL REFERENCES palaces(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            sort_index INTEGER NOT NULL DEFAULT 0,
            settings_json TEXT NOT NULL DEFAULT '{}'
        );

        CREATE TABLE IF NOT EXISTS loci (
            id TEXT PRIMARY KEY NOT NULL,
            route_id TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
            node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
            order_index INTEGER NOT NULL,
            label TEXT NOT NULL DEFAULT '',
            interval INTEGER NOT NULL DEFAULT 1,
            ease_factor REAL NOT NULL DEFAULT 2.5,
            next_review_at TEXT,
            repetitions INTEGER NOT NULL DEFAULT 0,
            last_reviewed_at TEXT,
            settings_json TEXT NOT NULL DEFAULT '{}'
        );

        CREATE TABLE IF NOT EXISTS analytics_events (
            id TEXT PRIMARY KEY NOT NULL,
            session_id TEXT,
            palace_id TEXT REFERENCES palaces(id) ON DELETE SET NULL,
            route_id TEXT REFERENCES routes(id) ON DELETE SET NULL,
            node_id TEXT REFERENCES nodes(id) ON DELETE SET NULL,
            event_type TEXT NOT NULL,
            event_group TEXT NOT NULL,
            created_at TEXT NOT NULL,
            payload_json TEXT NOT NULL DEFAULT '{}'
        );

        CREATE INDEX IF NOT EXISTS idx_canvas_palace ON canvas_objects(palace_id);
        CREATE INDEX IF NOT EXISTS idx_nodes_object ON nodes(object_id);
        CREATE INDEX IF NOT EXISTS idx_routes_palace ON routes(palace_id);
        CREATE INDEX IF NOT EXISTS idx_loci_route ON loci(route_id);
        "#,
    )?;
    // Lightweight migration for existing DBs created before locus labels.
    if let Err(err) = conn.execute("ALTER TABLE loci ADD COLUMN label TEXT NOT NULL DEFAULT ''", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE loci ADD COLUMN interval INTEGER NOT NULL DEFAULT 1", [])
    {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE loci ADD COLUMN ease_factor REAL NOT NULL DEFAULT 2.5", [])
    {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE loci ADD COLUMN next_review_at TEXT", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE loci ADD COLUMN repetitions INTEGER NOT NULL DEFAULT 0", [])
    {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE loci ADD COLUMN last_reviewed_at TEXT", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE palaces ADD COLUMN atlas_path TEXT", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE palaces ADD COLUMN alias TEXT", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE palaces ADD COLUMN deleted_at TEXT", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    // Revision tracking for the sync vault. mcp-server/src/palaceDb.ts adds the same two
    // columns, so every writer of this database bumps the revision.
    if let Err(err) = conn.execute("ALTER TABLE palaces ADD COLUMN rev INTEGER NOT NULL DEFAULT 0", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE palaces ADD COLUMN updated_at TEXT", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE palaces ADD COLUMN purge_at TEXT", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    // Generated loci stores; mcp-server/src/palaceDb.ts adds the same column.
    if let Err(err) = conn.execute("ALTER TABLE palaces ADD COLUMN store_json TEXT", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    // A palace's emoji; mcp-server/src/palaceDb.ts adds the same column.
    if let Err(err) = conn.execute("ALTER TABLE palaces ADD COLUMN emoji TEXT", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) =
        conn.execute("ALTER TABLE nodes ADD COLUMN node_kind TEXT NOT NULL DEFAULT 'memory'", [])
    {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute(
        "ALTER TABLE nodes ADD COLUMN node_meta_json TEXT NOT NULL DEFAULT '{}'",
        [],
    ) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE nodes ADD COLUMN alias TEXT NOT NULL DEFAULT ''", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE edges ADD COLUMN alias TEXT NOT NULL DEFAULT ''", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    // Confusion links; mcp-server/src/palaceDb.ts adds the same column.
    if let Err(err) = conn.execute("ALTER TABLE edges ADD COLUMN kind TEXT NOT NULL DEFAULT ''", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    // Route list order (routes used to load alphabetically), route display settings, and stop
    // settings. mcp-server/src/palaceDb.ts applies the same columns when it opens the database.
    if let Err(err) = conn.execute("ALTER TABLE routes ADD COLUMN sort_index INTEGER NOT NULL DEFAULT 0", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE routes ADD COLUMN settings_json TEXT NOT NULL DEFAULT '{}'", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE loci ADD COLUMN settings_json TEXT NOT NULL DEFAULT '{}'", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            _ => return Err(err),
        }
    }
    if let Err(err) = conn.execute("ALTER TABLE analytics_events ADD COLUMN session_id TEXT", []) {
        match err {
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("duplicate column name") => {}
            rusqlite::Error::SqliteFailure(_, Some(msg)) if msg.contains("no such table") => {}
            _ => return Err(err),
        }
    }
    conn.execute(
        "CREATE TABLE IF NOT EXISTS analytics_events (
            id TEXT PRIMARY KEY NOT NULL,
            session_id TEXT,
            palace_id TEXT REFERENCES palaces(id) ON DELETE SET NULL,
            route_id TEXT REFERENCES routes(id) ON DELETE SET NULL,
            node_id TEXT REFERENCES nodes(id) ON DELETE SET NULL,
            event_type TEXT NOT NULL,
            event_group TEXT NOT NULL,
            created_at TEXT NOT NULL,
            payload_json TEXT NOT NULL DEFAULT '{}'
        )",
        [],
    )?;
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_analytics_created_at ON analytics_events(created_at DESC)",
        [],
    )?;
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_analytics_session ON analytics_events(session_id)",
        [],
    )?;
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_analytics_palace ON analytics_events(palace_id)",
        [],
    )?;
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_analytics_event_type ON analytics_events(event_type)",
        [],
    )?;
    Ok(())
}

pub fn list_palaces(conn: &Connection) -> rusqlite::Result<Vec<PalaceDto>> {
    purge_expired_palaces(conn)?;
    let mut stmt = conn.prepare(
        "SELECT id, name, created_at, alias, atlas_path, deleted_at, purge_at, rev, updated_at, store_json, emoji
         FROM palaces
         WHERE deleted_at IS NULL
         ORDER BY COALESCE(atlas_path, ''), created_at DESC",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(PalaceDto {
                id: r.get(0)?,
                name: r.get(1)?,
                created_at: r.get(2)?,
                alias: r.get(3)?,
                atlas_path: r.get(4)?,
                editor_snapshot: None,
                deleted_at: r.get(5)?,
                purge_at: r.get(6)?,
                rev: r.get(7)?,
                updated_at: r.get(8)?,
                store_json: r.get(9)?,
                emoji: r.get(10)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn list_trashed_palaces(conn: &Connection) -> rusqlite::Result<Vec<PalaceDto>> {
    purge_expired_palaces(conn)?;
    let mut stmt = conn.prepare(
        "SELECT id, name, created_at, alias, atlas_path, deleted_at, purge_at, rev, updated_at, store_json, emoji
         FROM palaces
         WHERE deleted_at IS NOT NULL
         ORDER BY purge_at ASC, created_at DESC",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(PalaceDto {
                id: r.get(0)?,
                name: r.get(1)?,
                created_at: r.get(2)?,
                alias: r.get(3)?,
                atlas_path: r.get(4)?,
                editor_snapshot: None,
                deleted_at: r.get(5)?,
                purge_at: r.get(6)?,
                rev: r.get(7)?,
                updated_at: r.get(8)?,
                store_json: r.get(9)?,
                emoji: r.get(10)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn create_palace(
    conn: &Connection,
    name: &str,
    atlas_path: Option<&str>,
    id: &str,
    created_at: &str,
) -> rusqlite::Result<PalaceDto> {
    conn.execute(
        "INSERT INTO palaces (id, name, created_at, alias, atlas_path, deleted_at, purge_at, rev, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?3)",
        params![id, name, created_at, Option::<&str>::None, atlas_path, Option::<&str>::None, Option::<&str>::None],
    )?;
    Ok(PalaceDto {
        id: id.to_string(),
        name: name.to_string(),
        created_at: created_at.to_string(),
        alias: None,
        atlas_path: atlas_path.map(|value| value.to_string()),
        editor_snapshot: None,
        deleted_at: None,
        purge_at: None,
        rev: 1,
        updated_at: Some(created_at.to_string()),
        store_json: None,
        emoji: None,
    })
}

pub fn load_palace(conn: &Connection, palace_id: &str) -> rusqlite::Result<Option<PalaceSnapshot>> {
    purge_expired_palaces(conn)?;
    let palace: Option<PalaceDto> = conn
        .query_row(
            "SELECT id, name, created_at, alias, atlas_path, editor_snapshot, deleted_at, purge_at, rev, updated_at, store_json, emoji
             FROM palaces
             WHERE id = ?1 AND deleted_at IS NULL",
            params![palace_id],
            |r| {
                Ok(PalaceDto {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    created_at: r.get(2)?,
                    alias: r.get(3)?,
                    atlas_path: r.get(4)?,
                    editor_snapshot: r.get(5)?,
                    deleted_at: r.get(6)?,
                    purge_at: r.get(7)?,
                    rev: r.get(8)?,
                    updated_at: r.get(9)?,
                    store_json: r.get(10)?,
                    emoji: r.get(11)?,
                })
            },
        )
        .optional()?;

    let Some(palace) = palace else {
        return Ok(None);
    };

    let canvas_objects = load_canvas_objects(conn, palace_id)?;
    let nodes = load_nodes(conn, palace_id)?;
    let edges = load_edges(conn, palace_id)?;
    let routes = load_routes(conn, palace_id)?;
    let loci = load_loci(conn, palace_id)?;

    Ok(Some(PalaceSnapshot {
        palace,
        canvas_objects,
        nodes,
        edges,
        routes,
        loci,
    }))
}

fn load_canvas_objects(conn: &Connection, palace_id: &str) -> rusqlite::Result<Vec<CanvasObjectDto>> {
    let mut stmt = conn.prepare(
        "SELECT id, palace_id, object_type, x, y, width, height, z_index, payload_json
         FROM canvas_objects WHERE palace_id = ?1",
    )?;
    let rows = stmt
        .query_map(params![palace_id], |r| {
            Ok(CanvasObjectDto {
                id: r.get(0)?,
                palace_id: r.get(1)?,
                object_type: r.get(2)?,
                x: r.get(3)?,
                y: r.get(4)?,
                width: r.get(5)?,
                height: r.get(6)?,
                z_index: r.get(7)?,
                payload_json: r.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn load_nodes(conn: &Connection, palace_id: &str) -> rusqlite::Result<Vec<NodeDto>> {
    let mut stmt = conn.prepare(
        "SELECT n.id, n.object_id, n.title, n.alias, n.content, n.node_kind, n.node_meta_json
         FROM nodes n
         INNER JOIN canvas_objects c ON c.id = n.object_id
         WHERE c.palace_id = ?1",
    )?;
    let rows = stmt
        .query_map(params![palace_id], |r| {
            Ok(NodeDto {
                id: r.get(0)?,
                object_id: r.get(1)?,
                title: r.get(2)?,
                alias: r.get(3)?,
                content: r.get(4)?,
                node_kind: r.get(5)?,
                node_meta_json: r.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn load_edges(conn: &Connection, palace_id: &str) -> rusqlite::Result<Vec<EdgeDto>> {
    let mut stmt = conn.prepare(
        "SELECT e.id, e.object_id, e.source_node_id, e.target_node_id, e.alias,
                e.cast_ab, e.cast_cd, e.cast_ef, e.cast_gh, e.kind
         FROM edges e
         INNER JOIN canvas_objects c ON c.id = e.object_id
         WHERE c.palace_id = ?1",
    )?;
    let rows = stmt
        .query_map(params![palace_id], |r| {
            Ok(EdgeDto {
                id: r.get(0)?,
                object_id: r.get(1)?,
                source_node_id: r.get(2)?,
                target_node_id: r.get(3)?,
                alias: r.get(4)?,
                cast_ab: r.get(5)?,
                cast_cd: r.get(6)?,
                cast_ef: r.get(7)?,
                cast_gh: r.get(8)?,
                kind: r.get(9)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn load_routes(conn: &Connection, palace_id: &str) -> rusqlite::Result<Vec<RouteDto>> {
    // Rows saved before sort_index existed all hold 0, so they keep their old alphabetical order.
    let mut stmt = conn.prepare(
        "SELECT id, palace_id, name, settings_json FROM routes WHERE palace_id = ?1 ORDER BY sort_index, name",
    )?;
    let rows = stmt
        .query_map(params![palace_id], |r| {
            Ok(RouteDto {
                id: r.get(0)?,
                palace_id: r.get(1)?,
                name: r.get(2)?,
                settings_json: r.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn load_loci(conn: &Connection, palace_id: &str) -> rusqlite::Result<Vec<LocusDto>> {
    let mut stmt = conn.prepare(
        "SELECT l.id, l.route_id, l.node_id, l.order_index, l.label, l.interval, l.ease_factor, l.next_review_at, l.repetitions, l.last_reviewed_at, l.settings_json
         FROM loci l
         INNER JOIN routes r ON r.id = l.route_id
         WHERE r.palace_id = ?1
         ORDER BY l.route_id, l.order_index",
    )?;
    let rows = stmt
        .query_map(params![palace_id], |r| {
            Ok(LocusDto {
                id: r.get(0)?,
                route_id: r.get(1)?,
                node_id: r.get(2)?,
                order_index: r.get(3)?,
                label: r.get(4)?,
                interval: r.get(5)?,
                ease_factor: r.get(6)?,
                next_review_at: r.get(7)?,
                repetitions: r.get(8)?,
                last_reviewed_at: r.get(9)?,
                settings_json: r.get(10)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Remember a hard delete before the row goes, so a later pull cannot bring it back. The
/// recorded `rev` is what lets the sync engine tell "this palace was deleted" from "this
/// palace was edited elsewhere after the delete" — the latter is a conflict, not a purge.
fn record_tombstones(conn: &Connection, where_clause: &str, args: &[&dyn rusqlite::ToSql]) -> rusqlite::Result<()> {
    let now = Utc::now().to_rfc3339();
    // The *remote* revision this device last agreed on, not the local one. `palaces.rev` is
    // each device's own counter — B pulling a palace A pushed at rev 3 stores it at rev 1 —
    // so recording the local rev made `remote.rev > tombstone.rev` compare two unrelated
    // sequences, and purging anything pulled from another device raised a conflict claiming
    // it had been "edited elsewhere" when nothing had touched it. Falls back to the local
    // rev for a palace that was never synced, which has no remote revision to speak of.
    let mut stmt = conn.prepare(&format!(
        "SELECT p.id,
                COALESCE((SELECT s.remote_rev FROM sync_state s WHERE s.palace_id = p.id), p.rev)
         FROM palaces p WHERE {where_clause}"
    ))?;
    let doomed = stmt
        .query_map(args, |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    for (id, rev) in &doomed {
        conn.execute(
            "INSERT INTO sync_tombstones (palace_id, deleted_at, rev) VALUES (?1, ?2, ?3)
             ON CONFLICT(palace_id) DO UPDATE SET deleted_at = ?2, rev = MAX(sync_tombstones.rev, ?3)",
            params![id, now, rev],
        )?;
        conn.execute("DELETE FROM sync_state WHERE palace_id = ?1", params![id])?;
    }
    Ok(())
}

pub fn purge_expired_palaces(conn: &Connection) -> rusqlite::Result<()> {
    let now = Utc::now().to_rfc3339();
    let expired = "deleted_at IS NOT NULL AND purge_at IS NOT NULL AND purge_at <= ?1";
    record_tombstones(conn, expired, &[&now])?;
    conn.execute(&format!("DELETE FROM palaces WHERE {expired}"), params![now])?;
    Ok(())
}

pub fn soft_delete_palace(conn: &Connection, palace_id: &str) -> rusqlite::Result<()> {
    purge_expired_palaces(conn)?;
    let deleted_at = Utc::now().to_rfc3339();
    let purge_at = (Utc::now() + Duration::days(30)).to_rfc3339();
    // A delete is a change that has to reach the other devices, so it bumps `rev` like any
    // edit. The palace then syncs normally and lands in the other devices' Trash.
    conn.execute(
        "UPDATE palaces SET deleted_at = ?2, purge_at = ?3, rev = rev + 1, updated_at = ?2 WHERE id = ?1",
        params![palace_id, deleted_at, purge_at],
    )?;
    Ok(())
}

pub fn restore_palace(conn: &Connection, palace_id: &str) -> rusqlite::Result<()> {
    purge_expired_palaces(conn)?;
    conn.execute(
        "UPDATE palaces SET deleted_at = NULL, purge_at = NULL, rev = rev + 1, updated_at = ?2 WHERE id = ?1",
        params![palace_id, Utc::now().to_rfc3339()],
    )?;
    Ok(())
}

pub fn purge_palace(conn: &Connection, palace_id: &str) -> rusqlite::Result<()> {
    record_tombstones(conn, "id = ?1", &[&palace_id])?;
    conn.execute("DELETE FROM palaces WHERE id = ?1", params![palace_id])?;
    Ok(())
}

pub fn save_snapshot(conn: &mut Connection, snap: &PalaceSnapshot) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let palace_id = &snap.palace.id;

    // Upsert, not UPDATE. A plain UPDATE silently affects zero rows when the palace is not
    // here yet, and because foreign keys are off on these per-command connections the child
    // INSERTs below still succeed — writing canvas/node/edge rows that belong to no palace.
    // That is what made restoring a backup onto a fresh machine produce an empty library,
    // and it is also the path a sync pull takes for a palace this device has never seen.
    //
    // `rev` is always computed from the stored row, never taken from the caller, so a
    // snapshot from another device cannot forge a revision. Every writer of this database
    // bumps it here; mcp-server/src/palaceDb.ts does the same in its saveSnapshot.
    let now = Utc::now().to_rfc3339();
    tx.execute(
        "INSERT INTO palaces (id, name, created_at, alias, atlas_path, editor_snapshot, deleted_at, purge_at, rev, updated_at, store_json, emoji)
         VALUES (?1, ?2, ?6, ?3, ?4, ?5, NULL, NULL, 1, ?7, ?8, ?9)
         ON CONFLICT(id) DO UPDATE SET
             name = ?2,
             alias = ?3,
             atlas_path = ?4,
             editor_snapshot = ?5,
             rev = palaces.rev + 1,
             updated_at = ?7,
             store_json = ?8,
             emoji = ?9",
        params![
            palace_id,
            snap.palace.name,
            snap.palace.alias.as_deref(),
            snap.palace.atlas_path.as_deref(),
            snap.palace.editor_snapshot.as_deref(),
            snap.palace.created_at,
            now,
            snap.palace.store_json.as_deref(),
            snap.palace.emoji.as_deref()
        ],
    )?;

    tx.execute(
        "DELETE FROM loci WHERE route_id IN (SELECT id FROM routes WHERE palace_id = ?1)",
        params![palace_id],
    )?;
    tx.execute("DELETE FROM routes WHERE palace_id = ?1", params![palace_id])?;
    tx.execute(
        "DELETE FROM edges WHERE object_id IN (SELECT id FROM canvas_objects WHERE palace_id = ?1)",
        params![palace_id],
    )?;
    tx.execute(
        "DELETE FROM nodes WHERE object_id IN (SELECT id FROM canvas_objects WHERE palace_id = ?1)",
        params![palace_id],
    )?;
    tx.execute(
        "DELETE FROM canvas_objects WHERE palace_id = ?1",
        params![palace_id],
    )?;

    for c in &snap.canvas_objects {
        tx.execute(
            "INSERT INTO canvas_objects (id, palace_id, object_type, x, y, width, height, z_index, payload_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                c.id,
                c.palace_id,
                c.object_type,
                c.x,
                c.y,
                c.width,
                c.height,
                c.z_index,
                c.payload_json
            ],
        )?;
    }

    for n in &snap.nodes {
        tx.execute(
            "INSERT INTO nodes (id, object_id, title, alias, content, node_kind, node_meta_json) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                n.id,
                n.object_id,
                n.title,
                n.alias,
                n.content,
                n.node_kind,
                n.node_meta_json
            ],
        )?;
    }

    for e in &snap.edges {
        tx.execute(
            "INSERT INTO edges (id, object_id, source_node_id, target_node_id, alias, cast_ab, cast_cd, cast_ef, cast_gh, kind)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                e.id,
                e.object_id,
                e.source_node_id,
                e.target_node_id,
                e.alias,
                e.cast_ab,
                e.cast_cd,
                e.cast_ef,
                e.cast_gh,
                e.kind
            ],
        )?;
    }

    for (sort_index, r) in snap.routes.iter().enumerate() {
        tx.execute(
            "INSERT INTO routes (id, palace_id, name, sort_index, settings_json) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![r.id, r.palace_id, r.name, sort_index as i64, r.settings_json],
        )?;
    }

    for l in &snap.loci {
        tx.execute(
            "INSERT INTO loci (id, route_id, node_id, order_index, label, interval, ease_factor, next_review_at, repetitions, last_reviewed_at, settings_json) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                l.id,
                l.route_id,
                l.node_id,
                l.order_index,
                l.label,
                l.interval.unwrap_or(1),
                l.ease_factor.unwrap_or(2.5),
                l.next_review_at.as_deref(),
                l.repetitions.unwrap_or(0),
                l.last_reviewed_at.as_deref(),
                l.settings_json
            ],
        )?;
    }

    tx.commit()?;
    Ok(())
}

pub fn list_analytics_events(
    conn: &Connection,
    limit: Option<usize>,
) -> rusqlite::Result<Vec<AnalyticsEventDto>> {
    let sql = if limit.unwrap_or(0) > 0 {
        "SELECT id, session_id, palace_id, route_id, node_id, event_type, event_group, created_at, payload_json
         FROM analytics_events
         ORDER BY created_at DESC
         LIMIT ?1"
    } else {
        "SELECT id, session_id, palace_id, route_id, node_id, event_type, event_group, created_at, payload_json
         FROM analytics_events
         ORDER BY created_at DESC"
    };

    let mut stmt = conn.prepare(sql)?;
    let rows = if let Some(limit) = limit {
        if limit > 0 {
            stmt.query_map(params![limit as i64], |r| {
                Ok(AnalyticsEventDto {
                    id: r.get(0)?,
                    session_id: r.get(1)?,
                    palace_id: r.get(2)?,
                    route_id: r.get(3)?,
                    node_id: r.get(4)?,
                    event_type: r.get(5)?,
                    event_group: r.get(6)?,
                    created_at: r.get(7)?,
                    payload_json: r.get(8)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?
        } else {
            stmt.query_map([], |r| {
                Ok(AnalyticsEventDto {
                    id: r.get(0)?,
                    session_id: r.get(1)?,
                    palace_id: r.get(2)?,
                    route_id: r.get(3)?,
                    node_id: r.get(4)?,
                    event_type: r.get(5)?,
                    event_group: r.get(6)?,
                    created_at: r.get(7)?,
                    payload_json: r.get(8)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?
        }
    } else {
        stmt.query_map([], |r| {
            Ok(AnalyticsEventDto {
                id: r.get(0)?,
                session_id: r.get(1)?,
                palace_id: r.get(2)?,
                route_id: r.get(3)?,
                node_id: r.get(4)?,
                event_type: r.get(5)?,
                event_group: r.get(6)?,
                created_at: r.get(7)?,
                payload_json: r.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?
    };

    Ok(rows)
}

pub fn append_analytics_events(
    conn: &mut Connection,
    events: &[AnalyticsEventDto],
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for event in events {
        tx.execute(
            "INSERT OR REPLACE INTO analytics_events
             (id, session_id, palace_id, route_id, node_id, event_type, event_group, created_at, payload_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                event.id,
                event.session_id,
                event.palace_id,
                event.route_id,
                event.node_id,
                event.event_type,
                event.event_group,
                event.created_at,
                event.payload_json
            ],
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// Everything the sync engine needs about prior agreements, in one round trip. Kept out of
/// `PalaceSnapshot` on purpose, so it never leaks into a backup file or a DSL export.
pub fn load_sync_state(conn: &Connection) -> rusqlite::Result<SyncStateBundleDto> {
    let mut states_stmt = conn.prepare(
        "SELECT palace_id, base_rev, base_hash, remote_rev, remote_hash, synced_at FROM sync_state",
    )?;
    let states = states_stmt
        .query_map([], |r| {
            Ok(SyncStateDto {
                palace_id: r.get(0)?,
                base_rev: r.get(1)?,
                base_hash: r.get(2)?,
                remote_rev: r.get(3)?,
                remote_hash: r.get(4)?,
                synced_at: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut tombstones_stmt =
        conn.prepare("SELECT palace_id, deleted_at, rev FROM sync_tombstones")?;
    let tombstones = tombstones_stmt
        .query_map([], |r| {
            Ok(SyncTombstoneDto {
                palace_id: r.get(0)?,
                deleted_at: r.get(1)?,
                rev: r.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let collect_foreign = |kind: &str| -> rusqlite::Result<Vec<String>> {
        conn.prepare("SELECT entity_id FROM sync_foreign_ids WHERE kind = ?1")?
            .query_map(params![kind], |r| r.get(0))?
            .collect()
    };

    Ok(SyncStateBundleDto {
        states,
        tombstones,
        cleared_tombstones: Vec::new(),
        foreign_analytics_ids: collect_foreign("analytics")?,
        foreign_aar_ids: collect_foreign("aar")?,
    })
}

/// Merge of what a sync run agreed on. Additive except for `cleared_tombstones`, which is the
/// one way a tombstone is ever withdrawn: the user answered a delete-versus-edit conflict in
/// the vault's favour, so this device is no longer claiming the palace was deleted. Nothing
/// else removes one — a device offline longer than any expiry window would otherwise come
/// back and re-push a palace everybody else had purged.
pub fn apply_sync_state(conn: &mut Connection, patch: &SyncStateBundleDto) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for state in &patch.states {
        tx.execute(
            "INSERT INTO sync_state (palace_id, base_rev, base_hash, remote_rev, remote_hash, synced_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(palace_id) DO UPDATE SET
                 base_rev = ?2, base_hash = ?3, remote_rev = ?4, remote_hash = ?5, synced_at = ?6",
            params![
                state.palace_id,
                state.base_rev,
                state.base_hash,
                state.remote_rev,
                state.remote_hash,
                state.synced_at
            ],
        )?;
    }
    for tombstone in &patch.tombstones {
        tx.execute(
            "INSERT INTO sync_tombstones (palace_id, deleted_at, rev) VALUES (?1, ?2, ?3)
             ON CONFLICT(palace_id) DO UPDATE SET
                 deleted_at = ?2, rev = MAX(sync_tombstones.rev, ?3)",
            params![tombstone.palace_id, tombstone.deleted_at, tombstone.rev],
        )?;
    }
    for palace_id in &patch.cleared_tombstones {
        tx.execute(
            "DELETE FROM sync_tombstones WHERE palace_id = ?1",
            params![palace_id],
        )?;
    }
    for (kind, ids) in [
        ("analytics", &patch.foreign_analytics_ids),
        ("aar", &patch.foreign_aar_ids),
    ] {
        for id in ids.iter() {
            tx.execute(
                "INSERT OR IGNORE INTO sync_foreign_ids (kind, entity_id) VALUES (?1, ?2)",
                params![kind, id],
            )?;
        }
    }
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db() -> std::path::PathBuf {
        std::env::temp_dir().join(format!("mpl-db-test-{}.sqlite", uuid::Uuid::new_v4()))
    }

    fn snapshot(store_json: Option<&str>) -> PalaceSnapshot {
        serde_json::from_value(serde_json::json!({
            "palace": { "id": "p1", "name": "Block", "createdAt": "2026-09-28T10:00:00Z", "storeJson": store_json },
            "canvasObjects": [], "nodes": [], "edges": [], "routes": [], "loci": []
        }))
        .unwrap()
    }

    #[test]
    fn store_json_survives_save_and_load_and_shows_in_the_list() {
        let path = temp_db();
        init_db(&path).unwrap();
        let mut conn = Connection::open(&path).unwrap();
        let store = r#"{"kind":"four-level-block","theme":"Chemistry"}"#;
        save_snapshot(&mut conn, &snapshot(Some(store))).unwrap();
        let loaded = load_palace(&conn, "p1").unwrap().unwrap();
        assert_eq!(loaded.palace.store_json.as_deref(), Some(store));
        assert_eq!(list_palaces(&conn).unwrap()[0].store_json.as_deref(), Some(store));

        // A palace saved without one is an ordinary palace again.
        save_snapshot(&mut conn, &snapshot(None)).unwrap();
        assert_eq!(load_palace(&conn, "p1").unwrap().unwrap().palace.store_json, None);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_palace_emoji_survives_save_and_load_and_shows_in_the_list() {
        let path = temp_db();
        init_db(&path).unwrap();
        let mut conn = Connection::open(&path).unwrap();
        // A database from before emojis gains the column.
        conn.execute("ALTER TABLE palaces DROP COLUMN emoji", []).unwrap();
        init_db(&path).unwrap();
        let mut snap = snapshot(None);
        snap.palace.emoji = Some("🧬".into());
        save_snapshot(&mut conn, &snap).unwrap();
        assert_eq!(load_palace(&conn, "p1").unwrap().unwrap().palace.emoji.as_deref(), Some("🧬"));
        assert_eq!(list_palaces(&conn).unwrap()[0].emoji.as_deref(), Some("🧬"));

        snap.palace.emoji = None;
        save_snapshot(&mut conn, &snap).unwrap();
        assert_eq!(load_palace(&conn, "p1").unwrap().unwrap().palace.emoji, None);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_database_from_before_stores_gains_the_column() {
        let path = temp_db();
        Connection::open(&path)
            .unwrap()
            .execute_batch("CREATE TABLE palaces (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL);")
            .unwrap();
        init_db(&path).unwrap();
        let conn = Connection::open(&path).unwrap();
        let has_column: bool = conn
            .prepare("SELECT 1 FROM pragma_table_info('palaces') WHERE name = 'store_json'")
            .unwrap()
            .exists([])
            .unwrap();
        assert!(has_column);
        let _ = std::fs::remove_file(&path);
    }

    fn snapshot_with_edges(kinds: &[&str]) -> PalaceSnapshot {
        let object = |id: &str, kind: &str| {
            serde_json::json!({ "id": id, "palaceId": "p1", "type": kind, "x": 0.0, "y": 0.0,
                "width": 10.0, "height": 10.0, "zIndex": 0, "payloadJson": "{}" })
        };
        let mut objects = vec![object("oa", "node"), object("ob", "node")];
        let mut edges = vec![];
        for (i, kind) in kinds.iter().enumerate() {
            let oid = format!("oe{i}");
            objects.push(object(&oid, "edge"));
            edges.push(serde_json::json!({ "id": format!("e{i}"), "objectId": oid, "sourceNodeId": "a",
                "targetNodeId": "b", "castAb": "", "castCd": "", "castEf": "", "castGh": "", "kind": kind }));
        }
        serde_json::from_value(serde_json::json!({
            "palace": { "id": "p1", "name": "Pairs", "createdAt": "2026-09-28T10:00:00Z" },
            "canvasObjects": objects,
            "nodes": [
                { "id": "a", "objectId": "oa", "title": "Affect", "content": "" },
                { "id": "b", "objectId": "ob", "title": "Effect", "content": "" }
            ],
            "edges": edges, "routes": [], "loci": []
        }))
        .unwrap()
    }

    #[test]
    fn an_edge_kind_survives_save_and_load() {
        let path = temp_db();
        init_db(&path).unwrap();
        let mut conn = Connection::open(&path).unwrap();
        save_snapshot(&mut conn, &snapshot_with_edges(&["", "confusion"])).unwrap();
        let mut edges = load_palace(&conn, "p1").unwrap().unwrap().edges;
        edges.sort_by(|a, b| a.id.cmp(&b.id));
        let kinds: Vec<&str> = edges.iter().map(|e| e.kind.as_str()).collect();
        assert_eq!(kinds, vec!["", "confusion"]);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn an_edge_saved_without_a_kind_is_an_ordinary_edge() {
        let json = serde_json::json!({ "id": "e", "objectId": "o", "sourceNodeId": "a", "targetNodeId": "b",
            "castAb": "", "castCd": "", "castEf": "", "castGh": "" });
        let edge: EdgeDto = serde_json::from_value(json).unwrap();
        assert_eq!(edge.kind, "");
    }

    #[test]
    fn a_database_from_before_confusion_links_gains_the_edge_kind_column() {
        let path = temp_db();
        Connection::open(&path)
            .unwrap()
            .execute_batch(
                "CREATE TABLE edges (id TEXT PRIMARY KEY NOT NULL, object_id TEXT NOT NULL,
                 source_node_id TEXT NOT NULL, target_node_id TEXT NOT NULL);
                 INSERT INTO edges VALUES ('e', 'o', 'a', 'b');",
            )
            .unwrap();
        init_db(&path).unwrap();
        let conn = Connection::open(&path).unwrap();
        let kind: String = conn.query_row("SELECT kind FROM edges WHERE id = 'e'", [], |r| r.get(0)).unwrap();
        assert_eq!(kind, "");
        let _ = std::fs::remove_file(&path);
    }
}
