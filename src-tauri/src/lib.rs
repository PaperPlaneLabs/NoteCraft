use serde_json::Value;
use std::{
    fs,
    io::Write,
    path::Path,
    sync::{Arc, Mutex},
};
use tauri::{Manager, State};

#[derive(Default)]
struct LibraryLock(Arc<Mutex<()>>);

#[cfg(target_os = "android")]
struct AndroidExport(tauri::plugin::PluginHandle<tauri::Wry>);

#[tauri::command]
async fn share_export(
    app: tauri::AppHandle,
    bytes: Vec<u8>,
    filename: String,
    mime: String,
) -> Result<(), String> {
    if bytes.len() > 100 * 1024 * 1024 {
        return Err("This export is larger than 100 MB".into());
    }
    if filename.is_empty() || filename.contains(['/', '\\']) || filename == "." || filename == ".."
    {
        return Err("Invalid export filename".into());
    }
    #[cfg(target_os = "android")]
    {
        let root = app
            .path()
            .app_cache_dir()
            .map_err(|e| e.to_string())?
            .join("notetaker-exports");
        let handle = app.state::<AndroidExport>().0.clone();
        tauri::async_runtime::spawn_blocking(move || {
            fs::create_dir_all(&root).map_err(|e| e.to_string())?;
            let path = root.join(filename);
            fs::write(&path, bytes).map_err(|e| e.to_string())?;
            handle
                .run_mobile_plugin::<Value>(
                    "shareFile",
                    serde_json::json!({ "path": path, "mime": mime }),
                )
                .map(|_| ())
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, bytes, mime);
        Err("The share sheet is available on Android. Use the desktop save dialog instead.".into())
    }
}

fn persist(root: &Path, library: &Value) -> Result<(), String> {
    if library.get("version").and_then(Value::as_u64) != Some(1)
        || !library.get("notebooks").is_some_and(Value::is_array)
    {
        return Err("Invalid notebook library".into());
    }
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let path = root.join("library.json");
    let temp = root.join("library.pending.json");
    let bytes = serde_json::to_vec(library).map_err(|e| e.to_string())?;
    let mut file = fs::File::create(&temp).map_err(|e| e.to_string())?;
    file.write_all(&bytes).map_err(|e| e.to_string())?;
    file.sync_all().map_err(|e| e.to_string())?;
    drop(file);
    if path.exists() {
        fs::copy(&path, root.join("library.backup.json")).map_err(|e| e.to_string())?;
    }
    fs::rename(&temp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_library(
    app: tauri::AppHandle,
    state: State<'_, LibraryLock>,
) -> Result<Option<Value>, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let lock = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.lock().map_err(|e| e.to_string())?;
        let path = root.join("library.json");
        if !path.exists() {
            return Ok(None);
        }
        let bytes = fs::read(path).map_err(|e| e.to_string())?;
        serde_json::from_slice(&bytes).map(Some).map_err(|e| {
            format!("The saved library could not be read. Its files have been preserved: {e}")
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_library(
    app: tauri::AppHandle,
    library: Value,
    state: State<'_, LibraryLock>,
) -> Result<(), String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let lock = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.lock().map_err(|e| e.to_string())?;
        persist(&root, &library)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(LibraryLock::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("tablet-export")
                .setup(|app, api| {
                    #[cfg(target_os = "android")]
                    app.manage(AndroidExport(
                        api.register_android_plugin("app.notetaker.tablet", "ExportPlugin")?,
                    ));
                    #[cfg(not(target_os = "android"))]
                    let _ = (app, api);
                    Ok(())
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            load_library,
            save_library,
            share_export
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn saves_atomically_and_retains_the_previous_library() {
        let root = std::env::temp_dir().join(format!(
            "notetaker-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let first = serde_json::json!({"version": 1, "notebooks": [], "folders": []});
        let next = serde_json::json!({"version": 1, "notebooks": [], "folders": ["University"]});
        persist(&root, &first).unwrap();
        persist(&root, &next).unwrap();
        assert_eq!(
            serde_json::from_slice::<Value>(&fs::read(root.join("library.json")).unwrap()).unwrap(),
            next
        );
        assert_eq!(
            serde_json::from_slice::<Value>(&fs::read(root.join("library.backup.json")).unwrap())
                .unwrap(),
            first
        );
        assert!(!root.join("library.pending.json").exists());
        assert!(persist(&root, &serde_json::json!({"version": 99})).is_err());
        assert_eq!(
            serde_json::from_slice::<Value>(&fs::read(root.join("library.json")).unwrap()).unwrap(),
            next
        );
        fs::remove_dir_all(root).unwrap();
    }
}
