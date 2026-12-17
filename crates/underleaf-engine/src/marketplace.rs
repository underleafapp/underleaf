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

const CATALOG_URL: &str = "https://underleaf.xyz/templates/catalog.json";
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

static REFRESHING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn refresh() -> Result<Value, String> {
    let catalog = download()?;
    if let Ok(bytes) = serde_json::to_vec(&catalog) {
        let _ = std::fs::create_dir_all(user_data_dir());
        let temporary = cache_file().with_extension("json.tmp");
        if std::fs::write(&temporary, bytes).is_ok() {
            let _ = std::fs::rename(&temporary, cache_file());
        }
    }
    Ok(catalog)
}

/// The catalog to show now, never waiting on the network once there is one to show: the last good copy (or the
/// bundled one) at once, with a new copy fetched behind it when it is old. Only a first visit with nothing
/// downloaded yet waits, up to the download's time limit. `UNDERLEAF_NO_MARKETPLACE=1` shows only the bundled one.
pub fn catalog() -> Value {
    if std::env::var("UNDERLEAF_NO_MARKETPLACE").as_deref() == Ok("1") {
        return MARKETPLACE_SEED.clone();
    }
    let cached = read_cache().filter(|(c, _)| !marketplace_templates(c).is_empty());
    let fresh = cached.as_ref().is_some_and(|(_, at)| at.elapsed().is_ok_and(|age| age < REFRESH_AFTER));
    match cached {
        Some((catalog, _)) => {
            if !fresh && !REFRESHING.swap(true, std::sync::atomic::Ordering::SeqCst) {
                std::thread::spawn(|| {
                    let _ = refresh();
                    REFRESHING.store(false, std::sync::atomic::Ordering::SeqCst);
                });
            }
            catalog
        }
        None => {
            // Nothing kept yet: the bundled catalog now, and the website's for the next visit.
            if !REFRESHING.swap(true, std::sync::atomic::Ordering::SeqCst) {
                std::thread::spawn(|| {
                    let _ = refresh();
                    REFRESHING.store(false, std::sync::atomic::Ordering::SeqCst);
                });
            }
            MARKETPLACE_SEED.clone()
        }
    }
}

/// The last catalog the app has, without going to the network: what `catalog` showed the person.
pub fn known_catalog() -> Value {
    if std::env::var("UNDERLEAF_NO_MARKETPLACE").as_deref() == Ok("1") {
        return MARKETPLACE_SEED.clone();
    }
    read_cache().map(|(c, _)| c).filter(|c| !marketplace_templates(c).is_empty()).unwrap_or_else(|| MARKETPLACE_SEED.clone())
}
