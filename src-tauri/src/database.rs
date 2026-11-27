use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashMap, fs, path::Path, time::Duration};

type Result<T> = std::result::Result<T, String>;

fn image(data: &str) -> bool {
    [
        "data:image/png;base64,",
        "data:image/jpeg;base64,",
        "data:image/webp;base64,",
    ]
    .iter()
    .any(|prefix| {
        data.strip_prefix(prefix).is_some_and(|s| {
            !s.is_empty()
                && s.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"+/=".contains(&c))
        })
    })
}
fn validate_record(kind: &str, data: &Value) -> Result<()> {
    let text = |key: &str| data.get(key).is_some_and(Value::is_string);
    let boolean = |key: &str| data.get(key).is_some_and(Value::is_boolean);
    let number = |key: &str, low: f64, high: f64| {
        data.get(key)
            .and_then(Value::as_f64)
            .is_some_and(|n| n.is_finite() && n >= low && n <= high)
    };
    let color = |key: &str| {
        data.get(key).and_then(Value::as_str).is_some_and(|s| {
            s.len() == 7
                && s.starts_with('#')
                && s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        })
    };
    let choice = |key: &str, choices: &[&str]| {
        data.get(key)
            .and_then(Value::as_str)
            .is_some_and(|s| choices.contains(&s))
    };
    let optional_choice =
        |key: &str, choices: &[&str]| data.get(key).is_none() || choice(key, choices);
    let optional_number =
        |key: &str, low: f64, high: f64| data.get(key).is_none() || number(key, low, high);
    let optional_bool = |key: &str| data.get(key).is_none() || boolean(key);
    let finite = |key: &str| number(key, -f64::MAX, f64::MAX);
    let valid = match kind {
        "notebook" => {
            text("title")
                && color("color")
                && text("folder")
                && boolean("favorite")
                && boolean("deleted")
                && finite("updated")
                && data.get("sections").is_none_or(|sections| {
                    sections.as_array().is_some_and(|sections| {
                        let mut ids = std::collections::HashSet::new();
                        sections.iter().all(|section| {
                            section["id"]
                                .as_str()
                                .is_some_and(|id| !id.is_empty() && ids.insert(id))
                                && section["name"].as_str().is_some_and(|name| {
                                    !name.trim().is_empty() && name.encode_utf16().count() <= 80
                                })
                                && section["pageCount"]
                                    .as_u64()
                                    .is_some_and(|count| count <= 9_007_199_254_740_991)
                        })
                    })
                })
        }
        "page" => {
            color("color")
                && boolean("hasObjects")
                && choice(
                    "paper",
                    &[
                        "blank",
                        "ruled",
                        "grid",
                        "dotted",
                        "hexagonal",
                        "cornell-a",
                        "cornell-b",
                        "legal",
                        "engineering",
                        "music",
                        "tablature",
                        "guitar",
                    ],
                )
                && optional_choice("format", &["a4", "a5", "letter", "legal", "square"])
                && optional_bool("landscape")
                && optional_number("density", 1.0, 10.0)
                && optional_number("lineWidth", 1.0, 10.0)
                && (data.get("lineColor").is_none() || color("lineColor"))
                && optional_choice("backgroundFit", &["contain", "cover"])
                && (data.get("backgroundAsset").is_none() || text("backgroundAsset"))
                && data.get("bookmark").is_none_or(|name| {
                    name.as_str()
                        .is_some_and(|s| !s.trim().is_empty() && s.encode_utf16().count() <= 80)
                })
                && data.get("pdfText").is_none_or(|index| {
                    text("backgroundAsset")
                        && index.as_array().is_some_and(|lines| {
                            lines.len() <= 3000
                                && lines.iter().all(|line| {
                                    line.get("text")
                                        .and_then(Value::as_str)
                                        .is_some_and(|s| s.encode_utf16().count() <= 2000)
                                        && line
                                            .get("y")
                                            .and_then(Value::as_f64)
                                            .is_some_and(|y| (0.0..=1.0).contains(&y))
                                })
                        })
                })
        }
        "stroke" => {
            choice(
                "tool",
                &[
                    "pen",
                    "brush",
                    "highlighter",
                    "line",
                    "rectangle",
                    "ellipse",
                    "triangle",
                    "arrow",
                ],
            ) && color("color")
                && number("size", f64::MIN_POSITIVE, 100.0)
                && boolean("pressure")
                && optional_number("opacity", 0.0, 1.0)
                && optional_number("smoothing", 0.0, 1.0)
                && optional_number("streamline", 0.0, 1.0)
                && optional_choice("nib", &["round", "calligraphy"])
                && optional_bool("filled")
                && optional_bool("constantWidth")
                && data
                    .get("points")
                    .and_then(Value::as_array)
                    .is_some_and(|points| {
                        !points.is_empty()
                            && points.iter().all(|p| {
                                p.as_array().is_some_and(|p| {
                                    p.len() == 3
                                        && p.iter().all(|n| n.as_f64().is_some_and(f64::is_finite))
                                })
                            })
                    })
        }
        "text" => {
            text("text")
                && color("color")
                && finite("x")
                && finite("y")
                && number("size", 1.0, 200.0)
                && boolean("handwritten")
        }
        "object" => {
            finite("x")
                && finite("y")
                && number("width", 1.0, 10000.0)
                && number("height", 1.0, 10000.0)
                && match data.get("kind").and_then(Value::as_str) {
                    Some("image") => text("sourceAsset"),
                    Some("sticky") => {
                        text("text") && color("color") && number("fontSize", 1.0, 200.0)
                    }
                    Some("sticker") => {
                        color("color")
                            && choice(
                                "sticker",
                                &[
                                    "star",
                                    "heart",
                                    "check",
                                    "flag",
                                    "lightbulb",
                                    "flower",
                                    "smile",
                                    "bookmark",
                                    "smiley-happy",
                                    "smiley-laughing",
                                    "smiley-winking",
                                    "smiley-surprised",
                                    "smiley-sad",
                                    "smiley-cool",
                                ],
                            )
                    }
                    Some("tape") => color("color") && boolean("revealed"),
                    Some("table") => {
                        color("color")
                            && number("fontSize", 1.0, 200.0)
                            && data
                                .get("cells")
                                .and_then(Value::as_array)
                                .is_some_and(|rows| {
                                    let width =
                                        rows.first().and_then(Value::as_array).map_or(0, Vec::len);
                                    !rows.is_empty()
                                        && rows.len() <= 12
                                        && (1..=8).contains(&width)
                                        && rows.iter().all(|r| {
                                            r.as_array().is_some_and(|r| {
                                                r.len() == width && r.iter().all(Value::is_string)
                                            })
                                        })
                                })
                    }
                    _ => false,
                }
        }
        _ => false,
    };
    if valid {
        Ok(())
    } else {
        Err(format!(
            "Invalid {kind} data. The existing notes have been preserved."
        ))
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Record {
    pub id: String,
    pub kind: String,
    pub parent: Option<String>,
    pub position: f64,
    pub data: String,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Asset {
    pub id: String,
    pub data: String,
}
#[derive(Debug, Serialize)]
pub struct StoredState {
    pub revision: i64,
    pub initialized: bool,
    pub folders: Vec<String>,
    pub records: Vec<Record>,
    pub assets: Vec<Asset>,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeBatch {
    pub id: String,
    pub expected_revision: i64,
    pub puts: Vec<Record>,
    pub deletes: Vec<String>,
    pub assets: Vec<Asset>,
    pub folders: Option<Vec<String>>,
}

pub struct Store {
    connection: Connection,
}
impl Store {
    pub fn open(root: &Path) -> Result<Self> {
        fs::create_dir_all(root).map_err(|e| e.to_string())?;
        let connection =
            Connection::open(root.join("library.sqlite3")).map_err(|e| e.to_string())?;
        connection
            .busy_timeout(Duration::from_secs(5))
            .map_err(|e| e.to_string())?;
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .map_err(|e| e.to_string())?;
        if version > 1 {
            return Err("These notes were saved by a newer version of Notetaker. Update the app to open them.".into());
        }
        connection.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
            CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, data TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS records (
                id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('notebook','page','stroke','text','object')),
                parent TEXT REFERENCES records(id) ON DELETE CASCADE, position REAL NOT NULL,
                data TEXT NOT NULL, asset TEXT REFERENCES assets(id));
            CREATE INDEX IF NOT EXISTS record_parent ON records(parent,kind,position);
            CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, revision INTEGER NOT NULL);
            PRAGMA user_version=1;").map_err(|e| e.to_string())?;
        let mut store = Self { connection };
        if !store.initialized()? && root.join("library.json").exists() {
            let bytes = fs::read(root.join("library.json")).map_err(|e| e.to_string())?;
            let library: Value = serde_json::from_slice(&bytes).map_err(|e| {
                format!("The original JSON library could not be read. It has been preserved: {e}")
            })?;
            let batch = migration_batch(library)?;
            store.apply(batch)?;
        }
        // Previous-session undo data no longer needs unreferenced attachments.
        // Keep them during a session so undo can restore deleted images cheaply.
        store.connection.execute("DELETE FROM assets WHERE id NOT IN (SELECT asset FROM records WHERE asset IS NOT NULL)", []).map_err(|e| e.to_string())?;
        Ok(store)
    }
    fn initialized(&self) -> Result<bool> {
        self.connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM meta WHERE key='initialized')",
                [],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())
    }
    #[cfg(test)]
    fn revision(&self) -> Result<i64> {
        self.connection
            .query_row(
                "SELECT CAST(value AS INTEGER) FROM meta WHERE key='revision'",
                [],
                |r| r.get(0),
            )
            .optional()
            .map(|v| v.unwrap_or(0))
            .map_err(|e| e.to_string())
    }
    pub fn read(&mut self) -> Result<StoredState> {
        // The shared connection lock plus a read transaction gives a coherent
        // snapshot even if a second application instance writes concurrently.
        let tx = self.connection.transaction().map_err(|e| e.to_string())?;
        let revision = tx
            .query_row(
                "SELECT CAST(value AS INTEGER) FROM meta WHERE key='revision'",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .unwrap_or(0);
        let initialized = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM meta WHERE key='initialized')",
                [],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        let folders: String = tx
            .query_row("SELECT value FROM meta WHERE key='folders'", [], |r| {
                r.get(0)
            })
            .optional()
            .map_err(|e| e.to_string())?
            .unwrap_or_else(|| "[]".into());
        let records = {
            let mut query = tx
                .prepare("SELECT id,kind,parent,position,data FROM records ORDER BY position,id")
                .map_err(|e| e.to_string())?;
            let rows = query
                .query_map([], |r| {
                    Ok(Record {
                        id: r.get(0)?,
                        kind: r.get(1)?,
                        parent: r.get(2)?,
                        position: r.get(3)?,
                        data: r.get(4)?,
                    })
                })
                .map_err(|e| e.to_string())?;
            rows.collect::<rusqlite::Result<Vec<_>>>()
                .map_err(|e| e.to_string())?
        };
        let assets = {
            let mut query = tx
                .prepare("SELECT id,data FROM assets")
                .map_err(|e| e.to_string())?;
            let rows = query
                .query_map([], |r| {
                    Ok(Asset {
                        id: r.get(0)?,
                        data: r.get(1)?,
                    })
                })
                .map_err(|e| e.to_string())?;
            rows.collect::<rusqlite::Result<Vec<_>>>()
                .map_err(|e| e.to_string())?
        };
        tx.commit().map_err(|e| e.to_string())?;
        Ok(StoredState {
            revision,
            initialized,
            folders: serde_json::from_str(&folders).map_err(|e| e.to_string())?,
            records,
            assets,
        })
    }
    pub fn apply(&mut self, batch: ChangeBatch) -> Result<i64> {
        if batch.id.is_empty() {
            return Err("Missing save batch ID".into());
        }
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;
        if let Some(revision) = tx
            .query_row(
                "SELECT revision FROM receipts WHERE id=?1",
                [&batch.id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
        {
            return Ok(revision);
        }
        let revision: i64 = tx
            .query_row(
                "SELECT CAST(value AS INTEGER) FROM meta WHERE key='revision'",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .unwrap_or(0);
        if revision != batch.expected_revision {
            return Err("Your library changed in another window. Pending edits are kept here. Export a backup before reloading.".into());
        }
        for asset in batch.assets {
            if asset.id.is_empty() || !image(&asset.data) {
                return Err("Invalid image asset".into());
            }
            tx.execute(
                "INSERT INTO assets(id,data) VALUES(?1,?2) ON CONFLICT(id) DO NOTHING",
                params![asset.id, asset.data],
            )
            .map_err(|e| e.to_string())?;
            let same: bool = tx
                .query_row(
                    "SELECT data=?2 FROM assets WHERE id=?1",
                    params![asset.id, asset.data],
                    |r| r.get(0),
                )
                .map_err(|e| e.to_string())?;
            if !same {
                return Err("An image ID was reused for different content".into());
            }
        }
        for id in batch.deletes {
            tx.execute("DELETE FROM records WHERE id=?1", [id])
                .map_err(|e| e.to_string())?;
        }
        let mut puts = batch.puts;
        puts.sort_by_key(|r| match r.kind.as_str() {
            "notebook" => 0,
            "page" => 1,
            _ => 2,
        });
        for row in puts {
            let data: Value = serde_json::from_str(&row.data).map_err(|e| e.to_string())?;
            validate_record(&row.kind, &data)?;
            if !row.position.is_finite() {
                return Err("Invalid saved order key".into());
            }
            let old_kind: Option<String> = tx
                .query_row("SELECT kind FROM records WHERE id=?1", [&row.id], |r| {
                    r.get(0)
                })
                .optional()
                .map_err(|e| e.to_string())?;
            if old_kind.is_some_and(|kind| kind != row.kind) {
                return Err("A saved ID changed its record type".into());
            }
            if row.id.is_empty() || data.get("id").and_then(Value::as_str) != Some(&row.id) {
                return Err("Invalid saved record ID".into());
            }
            let parent_kind = if let Some(parent) = &row.parent {
                tx.query_row("SELECT kind FROM records WHERE id=?1", [parent], |r| {
                    r.get::<_, String>(0)
                })
                .optional()
                .map_err(|e| e.to_string())?
            } else {
                None
            };
            let valid_parent = match row.kind.as_str() {
                "notebook" => row.parent.is_none(),
                "page" => parent_kind.as_deref() == Some("notebook"),
                "stroke" | "text" | "object" => parent_kind.as_deref() == Some("page"),
                _ => false,
            };
            if !valid_parent {
                return Err("Invalid saved record parent".into());
            }
            let asset = data
                .get("backgroundAsset")
                .or_else(|| data.get("sourceAsset"))
                .and_then(Value::as_str);
            tx.execute("INSERT INTO records(id,kind,parent,position,data,asset) VALUES(?1,?2,?3,?4,?5,?6)
                ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,parent=excluded.parent,position=excluded.position,data=excluded.data,asset=excluded.asset",
                params![row.id,row.kind,row.parent,row.position,row.data,asset]).map_err(|e| e.to_string())?;
        }
        if let Some(folders) = batch.folders {
            tx.execute("INSERT INTO meta(key,value) VALUES('folders',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [serde_json::to_string(&folders).map_err(|e| e.to_string())?]).map_err(|e| e.to_string())?;
        }
        let next = revision + 1;
        tx.execute("INSERT INTO meta(key,value) VALUES('revision',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [next.to_string()]).map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT OR IGNORE INTO meta(key,value) VALUES('initialized','1')",
            [],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO receipts(id,revision) VALUES(?1,?2)",
            params![batch.id, next],
        )
        .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM receipts WHERE revision < ?1", [next - 128])
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(next)
    }
}

fn migration_batch(library: Value) -> Result<ChangeBatch> {
    let folders: Vec<String> = serde_json::from_value(
        library
            .get("folders")
            .cloned()
            .ok_or("Missing library folders")?,
    )
    .map_err(|e| e.to_string())?;
    if library.get("version").and_then(Value::as_u64) != Some(1) {
        return Err(
            "Unsupported JSON library version. The original file has been preserved.".into(),
        );
    }
    let notebooks = library
        .get("notebooks")
        .and_then(Value::as_array)
        .ok_or("Missing library notebooks")?;
    let mut batch = ChangeBatch {
        id: "legacy-json-migration".into(),
        expected_revision: 0,
        puts: vec![],
        deletes: vec![],
        assets: vec![],
        folders: Some(folders),
    };
    let mut assets = HashMap::<String, String>::new();
    fn add(
        batch: &mut ChangeBatch,
        assets: &mut HashMap<String, String>,
        kind: &str,
        parent: Option<&str>,
        position: usize,
        mut value: Value,
    ) -> Result<String> {
        let id = value
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .ok_or("Missing record ID in JSON library")?
            .to_string();
        for (field, reference) in [("background", "backgroundAsset"), ("source", "sourceAsset")] {
            if let Some(image) = value.get(field).and_then(Value::as_str).map(str::to_string) {
                let next_id = format!("legacy-asset-{}", assets.len());
                let asset_id = assets.entry(image.clone()).or_insert_with(|| {
                    batch.assets.push(Asset {
                        id: next_id.clone(),
                        data: image,
                    });
                    next_id
                });
                value.as_object_mut().ok_or("Invalid record")?.remove(field);
                value[reference] = json!(asset_id);
            }
        }
        if batch.puts.iter().any(|r| r.id == id) {
            return Err(
                "Duplicate IDs in JSON library. The original file has been preserved.".into(),
            );
        }
        batch.puts.push(Record {
            id: id.clone(),
            kind: kind.into(),
            parent: parent.map(str::to_string),
            position: position as f64,
            data: serde_json::to_string(&value).map_err(|e| e.to_string())?,
        });
        Ok(id)
    }
    for (ni, notebook) in notebooks.iter().enumerate() {
        let mut metadata = notebook.clone();
        let pages = metadata
            .as_object_mut()
            .and_then(|o| o.remove("pages"))
            .and_then(|v| v.as_array().cloned())
            .filter(|v| !v.is_empty())
            .ok_or("Missing notebook pages")?;
        let notebook_id = add(&mut batch, &mut assets, "notebook", None, ni, metadata)?;
        for (pi, page) in pages.into_iter().enumerate() {
            let mut metadata = page;
            let mut groups = vec![];
            for (field, kind) in [
                ("strokes", "stroke"),
                ("texts", "text"),
                ("objects", "object"),
            ] {
                let list = metadata.as_object_mut().and_then(|o| o.remove(field));
                if field == "objects" {
                    metadata["hasObjects"] = json!(list.is_some());
                }
                let list = match list {
                    Some(Value::Array(items)) => items,
                    None if field == "objects" => vec![],
                    _ => return Err("Invalid page content in JSON library".into()),
                };
                groups.push((kind, list));
            }
            let page_id = add(
                &mut batch,
                &mut assets,
                "page",
                Some(&notebook_id),
                pi,
                metadata,
            )?;
            for (kind, items) in groups {
                for (position, item) in items.into_iter().enumerate() {
                    add(
                        &mut batch,
                        &mut assets,
                        kind,
                        Some(&page_id),
                        position,
                        item,
                    )?;
                }
            }
        }
    }
    Ok(batch)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn root() -> std::path::PathBuf {
        let root = std::env::temp_dir().join(format!(
            "notetaker-sqlite-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&root).unwrap();
        root
    }
    fn library() -> Value {
        json!({"version":1,"folders":["Study"],"notebooks":[{"id":"n","title":"Original","color":"#719c89","folder":"Study","favorite":false,"deleted":false,"updated":1,"pages":[{"id":"p","paper":"blank","color":"#fffefb","strokes":[{"id":"s","tool":"pen","color":"#293444","size":4,"pressure":true,"points":[[1,2,0.5]]}],"texts":[],"objects":[],"background":"data:image/png;base64,AAAA"}]}]})
    }
    fn batch(id: &str, revision: i64) -> ChangeBatch {
        ChangeBatch {
            id: id.into(),
            expected_revision: revision,
            puts: vec![],
            deletes: vec![],
            assets: vec![],
            folders: None,
        }
    }
    #[test]
    fn validates_smileys_as_sticker_objects() {
        let mut object = json!({
            "id": "face", "kind": "sticker", "x": 0, "y": 0,
            "width": 64, "height": 64, "color": "#ffce58"
        });
        for face in [
            "smiley-happy",
            "smiley-laughing",
            "smiley-winking",
            "smiley-surprised",
            "smiley-sad",
            "smiley-cool",
        ] {
            object["sticker"] = json!(face);
            assert!(validate_record("object", &object).is_ok(), "{face}");
        }
        object["sticker"] = json!("unknown");
        assert!(validate_record("object", &object).is_err());
    }
    #[test]
    fn stores_page_bookmark_and_pdf_index_through_library_migration() {
        let root = root();
        let mut source = library();
        let page = &mut source["notebooks"][0]["pages"][0];
        page["bookmark"] = json!("Week 3");
        page["pdfText"] = json!([{"text": "Calibration checkpoint", "y": 0.72}]);
        let mut store = Store::open(&root).unwrap();
        store.apply(migration_batch(source).unwrap()).unwrap();
        let saved = store.read().unwrap();
        let row = saved.records.iter().find(|row| row.kind == "page").unwrap();
        let page: Value = serde_json::from_str(&row.data).unwrap();
        assert_eq!(page["bookmark"], "Week 3");
        assert_eq!(page["pdfText"][0]["y"], 0.72);
        assert_eq!(page["pdfText"][0]["text"], "Calibration checkpoint");
        drop(store);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn stores_optional_sections_in_the_notebook_record() {
        let root = root();
        let mut source = library();
        let sections = json!([
            {"id": "lectures", "name": "Lectures", "pageCount": 1},
            {"id": "practice", "name": "Practice", "pageCount": 0}
        ]);
        source["notebooks"][0]["sections"] = sections.clone();
        let mut store = Store::open(&root).unwrap();
        store.apply(migration_batch(source).unwrap()).unwrap();
        let saved = store.read().unwrap();
        let row = saved.records.iter().find(|r| r.kind == "notebook").unwrap();
        let mut notebook: Value = serde_json::from_str(&row.data).unwrap();
        assert_eq!(notebook["sections"], sections);
        notebook["sections"][1]["id"] = json!("lectures");
        assert!(validate_record("notebook", &notebook).is_err());
        drop(store);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn migrates_once_preserves_original_and_deduplicates_assets() {
        let root = root();
        let bytes = serde_json::to_vec(&library()).unwrap();
        fs::write(root.join("library.json"), &bytes).unwrap();
        {
            let mut store = Store::open(&root).unwrap();
            let state = store.read().unwrap();
            assert_eq!(state.records.len(), 3);
            assert_eq!(state.assets.len(), 1);
            assert_eq!(state.revision, 1);
            assert!(state.initialized);
            let stroke: Value =
                serde_json::from_str(&state.records.iter().find(|r| r.id == "s").unwrap().data)
                    .unwrap();
            assert_eq!(stroke["points"], json!([[1, 2, 0.5]]));
            assert_eq!(fs::read(root.join("library.json")).unwrap(), bytes);
        }
        fs::write(
            root.join("library.json"),
            b"old file no longer controls the database",
        )
        .unwrap();
        {
            let mut store = Store::open(&root).unwrap();
            assert_eq!(store.read().unwrap().records.len(), 3);
        }
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn small_atomic_batches_retry_without_duplicates_and_reject_stale_writers() {
        let root = root();
        let mut store = Store::open(&root).unwrap();
        store.apply(migration_batch(library()).unwrap()).unwrap();
        let mut edit = batch("stroke-2", 1);
        edit.puts.push(Record {
            id: "s2".into(),
            kind: "stroke".into(),
            parent: Some("p".into()),
            position: 1.0,
            data: "{\"id\":\"s2\",\"tool\":\"pen\",\"color\":\"#293444\",\"size\":4,\"pressure\":true,\"points\":[[3,4,0.7]]}".into(),
        });
        assert_eq!(store.apply(edit.clone()).unwrap(), 2);
        assert_eq!(store.apply(edit).unwrap(), 2);
        assert_eq!(store.read().unwrap().records.len(), 4);
        assert!(store.apply(batch("stale", 1)).is_err());
        assert_eq!(store.revision().unwrap(), 2);
        drop(store);
        let mut reopened = Store::open(&root).unwrap();
        assert_eq!(reopened.read().unwrap().records.len(), 4);
        drop(reopened);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn failed_transaction_rolls_back_deletes_assets_and_revision() {
        let root = root();
        let mut store = Store::open(&root).unwrap();
        store.apply(migration_batch(library()).unwrap()).unwrap();
        let mut edit = batch("invalid", 1);
        edit.deletes.push("s".into());
        edit.assets.push(Asset {
            id: "new".into(),
            data: "data:image/png;base64,BBBB".into(),
        });
        edit.puts.push(Record {
            id: "bad".into(),
            kind: "stroke".into(),
            parent: Some("missing".into()),
            position: 0.0,
            data: "{\"id\":\"bad\",\"tool\":\"pen\",\"color\":\"#293444\",\"size\":4,\"pressure\":true,\"points\":[[1,2,0.5]]}".into(),
        });
        assert!(store.apply(edit).is_err());
        let state = store.read().unwrap();
        assert_eq!(state.records.len(), 3);
        assert_eq!(state.assets.len(), 1);
        assert_eq!(state.revision, 1);
        drop(store);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn invalid_migration_preserves_json_and_remains_uninitialized() {
        let root = root();
        let bytes = b"{\"version\":1,\"notebooks\":[{}],\"folders\":[]}";
        fs::write(root.join("library.json"), bytes).unwrap();
        assert!(Store::open(&root).is_err());
        assert_eq!(fs::read(root.join("library.json")).unwrap(), bytes);
        fs::remove_file(root.join("library.json")).unwrap();
        let mut store = Store::open(&root).unwrap();
        assert!(!store.read().unwrap().initialized);
        drop(store);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn deletes_cascade_and_releases_unreferenced_images_on_reopen() {
        let root = root();
        let mut store = Store::open(&root).unwrap();
        store.apply(migration_batch(library()).unwrap()).unwrap();
        let mut edit = batch("delete", 1);
        edit.deletes.push("n".into());
        store.apply(edit).unwrap();
        assert!(store.read().unwrap().records.is_empty());
        drop(store);
        let mut store = Store::open(&root).unwrap();
        assert!(store.read().unwrap().assets.is_empty());
        drop(store);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn malformed_stroke_does_not_commit_or_mark_a_legacy_library_migrated() {
        let root = root();
        let mut library = library();
        library["notebooks"][0]["pages"][0]["strokes"][0]["points"] = json!([[1, 2, null]]);
        let bytes = serde_json::to_vec(&library).unwrap();
        fs::write(root.join("library.json"), &bytes).unwrap();
        assert!(Store::open(&root).is_err());
        assert_eq!(fs::read(root.join("library.json")).unwrap(), bytes);
        let connection = Connection::open(root.join("library.sqlite3")).unwrap();
        let count: i64 = connection
            .query_row("SELECT COUNT(*) FROM records", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);
        let initialized: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM meta WHERE key='initialized'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(initialized, 0);
        drop(connection);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn future_schema_is_preserved_and_rejected() {
        let root = root();
        let connection = Connection::open(root.join("library.sqlite3")).unwrap();
        connection.pragma_update(None, "user_version", 99).unwrap();
        drop(connection);
        assert!(Store::open(&root).is_err());
        let connection = Connection::open(root.join("library.sqlite3")).unwrap();
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, 99);
        drop(connection);
        fs::remove_dir_all(root).unwrap();
    }
}
