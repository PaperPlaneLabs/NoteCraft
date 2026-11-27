#[cfg(target_os = "android")]
use serde_json::Value;
#[cfg(target_os = "android")]
use std::fs;
use std::sync::{Arc, Mutex};
use tauri::{Manager, State};
mod database;

#[derive(Default)]
struct LibraryStore(Arc<Mutex<Option<database::Store>>>);

#[cfg(target_os = "android")]
struct AndroidExport(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
#[tauri::command]
async fn set_keep_screen_on(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    let handle = app.state::<AndroidExport>().0.clone();
    handle
        .run_mobile_plugin_async::<Value>(
            "setKeepScreenOn",
            serde_json::json!({ "enabled": enabled }),
        )
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn take_android_pdf(app: tauri::AppHandle) -> Result<tauri::ipc::Response, String> {
    #[cfg(target_os = "android")]
    {
        let directory = app
            .path()
            .app_cache_dir()
            .map_err(|e| e.to_string())?
            .join("notetaker-pdf-imports");
        let handle = app.state::<AndroidExport>().0.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let info: Value = handle
                .run_mobile_plugin("takePdf", ())
                .map_err(|e| e.to_string())?;
            let Some(file) = info["file"].as_str() else {
                return Ok(tauri::ipc::Response::new(Vec::<u8>::new()));
            };
            if !file.starts_with("incoming-")
                || file.contains(['/', '\\'])
                || !file.ends_with(".pdf")
            {
                return Err("Invalid staged PDF filename".into());
            }
            let path = directory.join(file);
            let result = fs::read(&path);
            let _ = fs::remove_file(&path);
            let mut bytes = result.map_err(|e| e.to_string())?;
            let name = info["name"].as_str().unwrap_or("Document.pdf").as_bytes();
            let mut response = Vec::with_capacity(4 + name.len() + bytes.len());
            response.extend_from_slice(&(name.len() as u32).to_le_bytes());
            response.extend_from_slice(name);
            response.append(&mut bytes);
            Ok(tauri::ipc::Response::new(response))
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(tauri::ipc::Response::new(Vec::<u8>::new()))
    }
}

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

#[tauri::command]
async fn load_library(
    app: tauri::AppHandle,
    state: State<'_, LibraryStore>,
) -> Result<database::StoredState, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let store = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = store.lock().map_err(|e| e.to_string())?;
        if guard.is_none() {
            *guard = Some(database::Store::open(&root)?);
        }
        guard.as_mut().unwrap().read()
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn apply_library_changes(
    app: tauri::AppHandle,
    batch: database::ChangeBatch,
    state: State<'_, LibraryStore>,
) -> Result<i64, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let store = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = store.lock().map_err(|e| e.to_string())?;
        if guard.is_none() {
            *guard = Some(database::Store::open(&root)?);
        }
        guard.as_mut().unwrap().apply(batch)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(LibraryStore::default())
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
            apply_library_changes,
            share_export,
            take_android_pdf,
            #[cfg(target_os = "android")]
            set_keep_screen_on
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
