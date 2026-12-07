//! The template marketplace: a catalog the website serves at `/templates/catalog.json`
//! (`scripts/build-template-catalog.ts`). The Open screen asks for it when it shows Templates; the app
//! downloads it at most every few hours, keeps the last good copy beside the library, and falls back to
//! that copy, then to the catalog this build bundles, so templates work offline.
//! `UNDERLEAF_TEMPLATE_CATALOG` points at another catalog URL (a preview deploy); `UNDERLEAF_NO_MARKETPLACE=1`
//! keeps the app from asking the website at all.

use std::path::PathBuf;
use std::time::{Duration, SystemTime};

use serde_json::Value;
use underleaf_editor::library::{marketplace_templates, MARKETPLACE_SEED};

use crate::locations::user_data_dir;

const CATALOG_URL: &str = "https://underleaf.dev/templates/catalog.json";
const REFRESH_AFTER: Duration = Duration::from_secs(6 * 60 * 60);
const MAX_CATALOG_BYTES: u64 = 32 * 1024 * 1024;

fn cache_file() -> PathBuf {
    user_data_dir().join("template-catalog.json")
}

fn read_cache() -> Option<(Value, SystemTime)> {
    let file = cache_file();
    let modified = std::fs::metadata(&file).and_then(|m| m.modified()).ok()?;
    let catalog: Value = serde_json::from_slice(&std::fs::read(&file).ok()?).ok()?;
    Some((catalog, modified))
}

fn download() -> Result<Value, String> {
    let url = std::env::var("UNDERLEAF_TEMPLATE_CATALOG").unwrap_or_else(|_| CATALOG_URL.into());
    let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).timeout_global(Some(Duration::from_secs(8))).build().into();
    let mut response = agent.get(&url).header("User-Agent", "underleaf-app").call().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("The template catalog answered {}.", response.status()));
    }
    let catalog: Value = response.body_mut().with_config().limit(MAX_CATALOG_BYTES).read_json().map_err(|e| e.to_string())?;
    if catalog.get("version").and_then(Value::as_u64) != Some(1) || marketplace_templates(&catalog).is_empty() {
        return Err("The template catalog is not one this version reads.".into());
    }
    Ok(catalog)
}

/// The newest catalog the app can get without making the person wait long.
pub fn catalog() -> Value {
    let cached = read_cache();
    let fresh = cached.as_ref().is_some_and(|(_, at)| at.elapsed().is_ok_and(|age| age < REFRESH_AFTER));
    if fresh || std::env::var("UNDERLEAF_NO_MARKETPLACE").as_deref() == Ok("1") {
        return cached.map(|(c, _)| c).unwrap_or_else(|| MARKETPLACE_SEED.clone());
    }
    match download() {
        Ok(catalog) => {
            if let Ok(bytes) = serde_json::to_vec(&catalog) {
                let _ = std::fs::create_dir_all(user_data_dir());
                let _ = std::fs::write(cache_file(), bytes);
            }
            catalog
        }
        Err(_) => cached.map(|(c, _)| c).unwrap_or_else(|| MARKETPLACE_SEED.clone()),
    }
}

/// The last catalog the app has, without going to the network: what `catalog` showed the person.
pub fn known_catalog() -> Value {
    read_cache().map(|(c, _)| c).unwrap_or_else(|| MARKETPLACE_SEED.clone())
}
