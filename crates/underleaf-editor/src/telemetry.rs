//! The anonymous-analytics choice (`telemetry/settings.ts`): on by default, off with the Settings switch,
//! `UNDERLEAF_TELEMETRY=0` or `DO_NOT_TRACK=1`. Events carry a random install id and the version; never
//! document content, file names or paths.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    version: u32,
    enabled: bool,
    install_id: String,
    #[serde(default)]
    notice_shown: bool,
}

/// What is on disk: nothing yet, settings this version reads, or a file it can't trust to say "on".
enum Found {
    Missing,
    Read(Settings),
    /// Damaged, empty, or written by a newer version in a shape this one doesn't know: analytics stay off,
    /// and the file is left as it is.
    Unreadable,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Status {
    pub enabled: bool,
    /// True when `DO_NOT_TRACK`, `UNDERLEAF_TELEMETRY` or `CI` decided it.
    pub locked: bool,
    pub install_id: String,
}

fn file(directory: &Path) -> PathBuf {
    directory.join("telemetry.json")
}

fn flag(value: Option<String>) -> Option<bool> {
    let value = value?;
    if value.is_empty() {
        return None;
    }
    Some(!matches!(value.trim().to_ascii_lowercase().as_str(), "0" | "false" | "no" | "off"))
}

fn from_environment(env: &dyn Fn(&str) -> Option<String>) -> Option<bool> {
    if flag(env("DO_NOT_TRACK")) == Some(true) {
        return Some(false);
    }
    if let Some(own) = flag(env("UNDERLEAF_TELEMETRY")) {
        return Some(own);
    }
    if flag(env("CI")) == Some(true) {
        return Some(false);
    }
    None
}

fn read(directory: &Path) -> Found {
    let path = file(directory);
    if std::fs::symlink_metadata(&path).is_err() {
        return Found::Missing;
    }
    let Ok(bytes) = std::fs::read(&path) else { return Found::Unreadable };
    let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes) else { return Found::Unreadable };
    // Fields a newer version adds are ignored; what this one needs must be there and of the right kind.
    match (value.get("enabled").and_then(|v| v.as_bool()), value.get("installId").and_then(|v| v.as_str())) {
        (Some(enabled), Some(id)) if !id.trim().is_empty() => Found::Read(Settings {
            version: value.get("version").and_then(|v| v.as_u64()).unwrap_or(1) as u32,
            enabled,
            install_id: id.to_string(),
            notice_shown: value.get("noticeShown").and_then(|v| v.as_bool()).unwrap_or(false),
        }),
        _ => Found::Unreadable,
    }
}

/// Written whole through a temporary file, so a crash mid-write never leaves half a file.
fn write(directory: &Path, settings: &Settings) -> std::io::Result<()> {
    std::fs::create_dir_all(directory)?;
    let target = file(directory);
    let temporary = directory.join(format!(".telemetry.{}.tmp", std::process::id()));
    std::fs::write(&temporary, format!("{}\n", serde_json::to_string_pretty(settings).unwrap_or_default()))?;
    std::fs::rename(&temporary, &target).inspect_err(|_| {
        let _ = std::fs::remove_file(&temporary);
    })
}

/// The current choice; creates the settings file (with a new install id) on first use. Analytics are on only
/// when a readable file says so, or on a first run whose choice could be saved: a damaged or newer file, or a
/// folder that can't be written, means off.
pub fn status(directory: &Path, env: &dyn Fn(&str) -> Option<String>) -> Status {
    let decided = from_environment(env);
    let settings = match read(directory) {
        Found::Read(mut settings) => {
            if !settings.notice_shown {
                settings.notice_shown = true;
                let _ = write(directory, &settings);
            }
            settings
        }
        Found::Missing => {
            let fresh = Settings { version: 1, enabled: true, install_id: uuid::Uuid::new_v4().to_string(), notice_shown: true };
            match write(directory, &fresh) {
                Ok(()) => fresh,
                Err(_) => Settings { enabled: false, ..fresh },
            }
        }
        Found::Unreadable => Settings { version: 1, enabled: false, install_id: uuid::Uuid::new_v4().to_string(), notice_shown: true },
    };
    Status { enabled: decided.unwrap_or(settings.enabled), locked: decided.is_some(), install_id: settings.install_id }
}

pub fn set_enabled(directory: &Path, enabled: bool, env: &dyn Fn(&str) -> Option<String>) -> std::io::Result<Status> {
    let install_id = match read(directory) {
        Found::Read(settings) => settings.install_id,
        _ => uuid::Uuid::new_v4().to_string(),
    };
    write(directory, &Settings { version: 1, enabled, install_id, notice_shown: true })?;
    Ok(status(directory, env))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn none(_: &str) -> Option<String> {
        None
    }

    #[test]
    fn on_by_default_with_a_stable_install_id() {
        let dir = tempfile::tempdir().unwrap();
        let first = status(dir.path(), &none);
        assert!(first.enabled && !first.locked);
        assert_eq!(status(dir.path(), &none).install_id, first.install_id);
    }

    #[test]
    fn a_damaged_or_newer_file_never_turns_analytics_back_on() {
        let dir = tempfile::tempdir().unwrap();
        set_enabled(dir.path(), false, &none).unwrap();
        let mut off: serde_json::Value = serde_json::from_slice(&std::fs::read(file(dir.path())).unwrap()).unwrap();
        off["newField"] = 1.into();
        std::fs::write(file(dir.path()), off.to_string()).unwrap();
        assert!(!status(dir.path(), &none).enabled, "an extra field");
        for damaged in ["", "{", "null", "{\"enabled\":\"yes\"}"] {
            std::fs::write(file(dir.path()), damaged).unwrap();
            assert!(!status(dir.path(), &none).enabled, "{damaged:?}");
            assert_eq!(std::fs::read_to_string(file(dir.path())).unwrap(), damaged, "the file is left alone");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_that_cant_be_written_means_off() {
        let dir = tempfile::tempdir().unwrap();
        let locked = dir.path().join("locked");
        std::fs::create_dir(&locked).unwrap();
        std::fs::set_permissions(&locked, std::os::unix::fs::PermissionsExt::from_mode(0o500)).unwrap();
        if std::fs::write(locked.join("probe"), "x").is_ok() {
            return; // running as root
        }
        assert!(!status(&locked, &none).enabled);
    }

    #[test]
    fn the_choice_is_kept_and_the_environment_wins() {
        let dir = tempfile::tempdir().unwrap();
        let id = status(dir.path(), &none).install_id;
        let off = set_enabled(dir.path(), false, &none).unwrap();
        assert!(!off.enabled && !off.locked && off.install_id == id);
        let forced = status(dir.path(), &|k| (k == "UNDERLEAF_TELEMETRY").then(|| "1".to_string()));
        assert!(forced.enabled && forced.locked);
        let tracked = set_enabled(dir.path(), true, &|k| (k == "DO_NOT_TRACK").then(|| "1".to_string())).unwrap();
        assert!(!tracked.enabled && tracked.locked);
    }
}
