//! Updates from GitHub releases, through the same updater as the Tauri app
//! (`underleaf-updater`): the latest release's app for this platform, checked
//! against SHA256SUMS, swapped in beside this one. Only a release build (one
//! built with `UNDERLEAF_VERSION`, as release.yml does) updates itself, so a
//! CI test build never replaces itself with the shipped app.

use std::sync::Mutex;

use underleaf_updater::{UpdateResult, Updater};

/// The version this app was released as, if it was.
pub fn version() -> Option<&'static str> {
    option_env!("UNDERLEAF_VERSION").filter(|v| !v.is_empty())
}

static UPDATER: Mutex<Option<Updater>> = Mutex::new(None);
static READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// An update is installed and waits for the app to restart.
pub fn ready() -> bool {
    READY.load(std::sync::atomic::Ordering::Relaxed)
}

/// Whether this copy can update itself at all.
pub fn enabled() -> bool {
    underleaf_updater::set_development(version().is_none() || cfg!(debug_assertions));
    if underleaf_updater::unavailable_reason().is_some() {
        return false;
    }
    underleaf_updater::clean_up();
    true
}

/// Checks once (blocking); the new version when one is installed and waits for a restart.
pub fn check() -> Option<String> {
    let current = version()?;
    let mut updater = UPDATER.lock().ok()?;
    let updater = updater.get_or_insert_with(Updater::default);
    match updater.check(current) {
        Ok(UpdateResult::Ready(version)) => {
            READY.store(true, std::sync::atomic::Ordering::Relaxed);
            Some(version)
        }
        Ok(_) => None,
        Err(e) => {
            log::warn!("update check failed: {e}");
            None
        }
    }
}

/// On Windows the staged update replaces this app once it exits (macOS and Linux swapped it in already).
pub fn apply_on_quit() {
    if let Ok(mut updater) = UPDATER.lock()
        && let Some(updater) = updater.as_mut()
    {
        updater.apply_on_quit(false);
    }
}

/// Relaunches into the installed update (on Windows the swap happens once this app exits).
pub fn restart() {
    if let Ok(mut updater) = UPDATER.lock()
        && let Some(updater) = updater.as_mut()
    {
        updater.apply_on_quit(true);
    }
    if !cfg!(windows)
        && let Ok(exe) = std::env::current_exe()
    {
        let _ = std::process::Command::new(exe).spawn();
    }
    std::process::exit(0);
}
