//! The anonymous-analytics choice (`telemetry/settings.ts`): on by default, off with the Settings switch,
//! `UNDERLEAF_TELEMETRY=0` or `DO_NOT_TRACK=1`. Events carry a random install id and the version; never
//! document content, file names or paths.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Settings {
    version: u32,
    enabled: bool,
    install_id: String,
    #[serde(default)]
    notice_shown: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub enabled: bool,
    /// True when `DO_NOT_TRACK`, `UNDERLEAF_TELEMETRY` or `CI` decided it.
    pub locked: bool,
    pub install_id: String,
}

/// Settings directory shared between the desktop app and the CLI: `UNDERLEAF_CONFIG_DIR`, else `~/.config/underleaf`.
pub fn config_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("UNDERLEAF_CONFIG_DIR") {
        if !dir.is_empty() {
            return dir.into();
        }
    }
    dirs::home_dir().unwrap_or_else(std::env::temp_dir).join(".config").join("underleaf")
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

fn read(directory: &Path) -> Option<Settings> {
    serde_json::from_slice(&std::fs::read(file(directory)).ok()?).ok()
}

fn write(directory: &Path, settings: &Settings) -> std::io::Result<()> {
    std::fs::create_dir_all(directory)?;
    std::fs::write(file(directory), format!("{}\n", serde_json::to_string_pretty(settings).unwrap_or_default()))
}

/// The current choice; creates the settings file (with a new install id) on first use.
pub fn status(directory: &Path, env: &dyn Fn(&str) -> Option<String>) -> Status {
    let found = read(directory);
    let first_run = found.as_ref().is_none_or(|s| !s.notice_shown);
    let mut settings = found.unwrap_or_else(|| Settings { version: 1, enabled: true, install_id: uuid::Uuid::new_v4().to_string(), notice_shown: false });
    if first_run {
        settings.notice_shown = true;
        let _ = write(directory, &settings);
    }
    let decided = from_environment(env);
    Status { enabled: decided.unwrap_or(settings.enabled), locked: decided.is_some(), install_id: settings.install_id }
}

pub fn set_enabled(directory: &Path, enabled: bool, env: &dyn Fn(&str) -> Option<String>) -> std::io::Result<Status> {
    let install_id = read(directory).map(|s| s.install_id).unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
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
