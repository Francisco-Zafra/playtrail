//! Parte nativa de Playtrail.
//!
//! - Datos: la biblioteca y las preferencias son archivos JSON en la carpeta de datos de la app
//!   (%APPDATA%\com.playtrail.app). Se escriben de forma atómica y se guarda la versión anterior
//!   como copia de respaldo.
//! - Claves de API: en el Administrador de credenciales de Windows, nunca en archivos.
//! - Peticiones a APIs externas: plugin HTTP (sin CORS), limitado a los dominios de capabilities.

use base64::Engine;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

const KEYRING_SERVICE: &str = "playtrail";
/// Almacenes de datos permitidos (nombre de archivo sin extensión).
const STORES: [&str; 3] = ["library", "settings", "discovery"];
const MAX_READ: u64 = 20 * 1024 * 1024;

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
  let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
  fs::create_dir_all(&dir).map_err(|e| format!("no se pudo crear la carpeta de datos: {e}"))?;
  Ok(dir)
}

fn store_path(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
  if !STORES.contains(&name) {
    return Err(format!("almacén desconocido: {name}"));
  }
  Ok(data_dir(app)?.join(format!("{name}.json")))
}

/// Contenido del almacén, o None si aún no existe.
#[tauri::command]
fn store_load(app: AppHandle, name: String) -> Result<Option<String>, String> {
  let path = store_path(&app, &name)?;
  if !path.exists() {
    return Ok(None);
  }
  fs::read_to_string(&path).map(Some).map_err(|e| format!("no se pudo leer {name}: {e}"))
}

/// Escritura atómica: se escribe en un temporal y se renombra; la versión previa queda en .bak.json.
#[tauri::command]
fn store_save(app: AppHandle, name: String, contents: String) -> Result<(), String> {
  serde_json::from_str::<serde_json::Value>(&contents).map_err(|e| format!("JSON no válido: {e}"))?;
  let path = store_path(&app, &name)?;
  let tmp = path.with_extension("json.tmp");
  let bak = path.with_extension("bak.json");
  fs::write(&tmp, contents.as_bytes()).map_err(|e| format!("no se pudo guardar {name}: {e}"))?;
  if path.exists() {
    let _ = fs::copy(&path, &bak);
  }
  fs::rename(&tmp, &path).map_err(|e| format!("no se pudo guardar {name}: {e}"))
}

/// Copia el almacén a `{name}-{label}.json` en la carpeta de datos antes de un cambio masivo.
/// Devuelve el nombre del archivo, o None si el almacén aún no existe.
#[tauri::command]
fn store_snapshot(app: AppHandle, name: String, label: String) -> Result<Option<String>, String> {
  if label.is_empty() || label.len() > 60 || !label.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
    return Err("etiqueta de copia no válida".into());
  }
  let path = store_path(&app, &name)?;
  if !path.exists() {
    return Ok(None);
  }
  let file = format!("{name}-{label}.json");
  fs::copy(&path, data_dir(&app)?.join(&file)).map_err(|e| format!("no se pudo hacer la copia: {e}"))?;
  Ok(Some(file))
}

#[tauri::command]
fn data_dir_path(app: AppHandle) -> Result<String, String> {
  Ok(data_dir(&app)?.to_string_lossy().into_owned())
}

fn valid_secret_name(name: &str) -> Result<(), String> {
  if !name.is_empty() && name.len() <= 40 && name.chars().all(|c| c.is_ascii_lowercase() || c == '_') {
    Ok(())
  } else {
    Err("nombre de clave no válido".into())
  }
}

#[tauri::command]
fn secret_get(name: String) -> Result<Option<String>, String> {
  valid_secret_name(&name)?;
  let entry = keyring::Entry::new(KEYRING_SERVICE, &name).map_err(|e| e.to_string())?;
  match entry.get_password() {
    Ok(v) => Ok(Some(v)),
    Err(keyring::Error::NoEntry) => Ok(None),
    Err(e) => Err(format!("no se pudo leer la clave: {e}")),
  }
}

#[tauri::command]
fn secret_set(name: String, value: String) -> Result<(), String> {
  valid_secret_name(&name)?;
  let entry = keyring::Entry::new(KEYRING_SERVICE, &name).map_err(|e| e.to_string())?;
  entry.set_password(value.trim()).map_err(|e| format!("no se pudo guardar la clave: {e}"))
}

#[tauri::command]
fn secret_delete(name: String) -> Result<(), String> {
  valid_secret_name(&name)?;
  let entry = keyring::Entry::new(KEYRING_SERVICE, &name).map_err(|e| e.to_string())?;
  match entry.delete_credential() {
    Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
    Err(e) => Err(format!("no se pudo borrar la clave: {e}")),
  }
}

/// Escribe un archivo elegido por el usuario en el diálogo de guardar (copias, PNG del mural).
#[tauri::command]
fn file_write(path: String, base64: String) -> Result<(), String> {
  let bytes = base64::engine::general_purpose::STANDARD.decode(base64).map_err(|e| e.to_string())?;
  fs::write(&path, bytes).map_err(|e| format!("no se pudo escribir el archivo: {e}"))
}

/// Lee un archivo de texto elegido por el usuario en el diálogo de abrir (importar copia).
#[tauri::command]
fn file_read_text(path: String) -> Result<String, String> {
  let meta = fs::metadata(&path).map_err(|e| format!("no se pudo abrir el archivo: {e}"))?;
  if meta.len() > MAX_READ {
    return Err("el archivo es demasiado grande".into());
  }
  fs::read_to_string(&path).map_err(|e| format!("no se pudo leer el archivo: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_http::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_dialog::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      store_load,
      store_save,
      store_snapshot,
      data_dir_path,
      secret_get,
      secret_set,
      secret_delete,
      file_write,
      file_read_text
    ])
    .run(tauri::generate_context!())
    .expect("error al iniciar Playtrail");
}
