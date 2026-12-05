//! Auto update. The release is `underleaf@<version>` on npm (what the install
//! scripts and `underleaf update` read); the app for each platform is a GitHub
//! release asset of the same tag, checked against the release's SHA256SUMS.
//! An update first runs the installed CLI's own `underleaf update` (the
//! engine), then downloads the app beside the installed one and swaps it in:
//! at once on macOS and Linux (a running app can be renamed), on quit on
//! Windows (a helper waits for the app to exit). Downloads made here carry no
//! quarantine flag, so macOS opens the ad-hoc signed app without a warning.

use std::cmp::Ordering;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;

use sha2::{Digest, Sha256};

use crate::documents::http;
use crate::engine::EngineLocation;

fn registry() -> String {
    std::env::var("UNDERLEAF_NPM_REGISTRY").unwrap_or_else(|_| "https://registry.npmjs.org".into()).trim_end_matches('/').into()
}
fn releases() -> String {
    std::env::var("UNDERLEAF_RELEASES_URL")
        .unwrap_or_else(|_| "https://github.com/underleafapp/underleaf/releases/download".into())
        .trim_end_matches('/')
        .into()
}

pub const FIRST_CHECK: std::time::Duration = std::time::Duration::from_secs(30);
pub const CHECK_EVERY: std::time::Duration = std::time::Duration::from_secs(6 * 60 * 60);

/// Node-style platform and arch names, as the release assets use them.
pub fn desktop_asset() -> String {
    let platform = match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        other => other,
    };
    let arch = match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        other => other,
    };
    format!("underleaf-desktop-{platform}-{arch}.{}", if cfg!(windows) { "zip" } else { "tar.gz" })
}

/// Semver order, with a pre-release before its release (1.2.0-beta.1 < 1.2.0).
pub fn compare_versions(a: &str, b: &str) -> Ordering {
    fn parse(v: &str) -> (Vec<u64>, Option<&str>) {
        let (core, pre) = match v.split_once('-') {
            Some((c, p)) => (c, Some(p)),
            None => (v, None),
        };
        (core.split('.').map(|p| p.parse().unwrap_or(0)).collect(), pre)
    }
    let (l, lp) = parse(a);
    let (r, rp) = parse(b);
    for i in 0..3 {
        match l.get(i).unwrap_or(&0).cmp(r.get(i).unwrap_or(&0)) {
            Ordering::Equal => {}
            other => return other,
        }
    }
    match (lp, rp) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(x), Some(y)) => compare_pre(x, y),
    }
}

/// Dot-separated pre-release parts, numbers compared as numbers.
fn compare_pre(a: &str, b: &str) -> Ordering {
    for (x, y) in a.split('.').zip(b.split('.')) {
        let o = match (x.parse::<u64>(), y.parse::<u64>()) {
            (Ok(m), Ok(n)) => m.cmp(&n),
            _ => x.cmp(y),
        };
        if o != Ordering::Equal {
            return o;
        }
    }
    a.split('.').count().cmp(&b.split('.').count())
}

/// The folder that is the installed app: Underleaf.app on macOS, the app folder elsewhere.
fn install_root() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    if cfg!(target_os = "macos") { exe.ancestors().nth(3).map(Path::to_path_buf) } else { exe.parent().map(Path::to_path_buf) }
}

fn staging_folder(root: &Path) -> PathBuf {
    root.with_file_name(".underleaf-update")
}
fn previous_folder(root: &Path) -> PathBuf {
    root.with_file_name(format!(".{}.old", root.file_name().unwrap_or_default().to_string_lossy()))
}

pub enum UpdateResult {
    Current(String),
    Ready(String),
    Unavailable(String),
}

#[derive(Default)]
pub struct Updater {
    /// The version that is installed and waits for a restart, and on Windows the staged folder.
    pub ready: Option<(String, Option<PathBuf>)>,
}

pub fn unavailable_reason() -> Option<String> {
    if tauri::is_dev() {
        return Some("Updates are only for the installed app.".into());
    }
    if std::env::var("UNDERLEAF_NO_AUTO_UPDATE").as_deref() == Ok("1") {
        return Some("Updates are turned off (UNDERLEAF_NO_AUTO_UPDATE).".into());
    }
    let root = install_root()?;
    if cfg!(target_os = "macos") && root.extension().is_none_or(|e| e != "app") {
        return Some("This copy of Underleaf is not an app bundle.".into());
    }
    let parent = root.parent()?;
    let probe = parent.join(format!(".underleaf-write-test-{}", std::process::id()));
    match std::fs::write(&probe, b"") {
        Ok(()) => {
            let _ = std::fs::remove_file(probe);
            None
        }
        Err(_) => Some(format!("Underleaf cannot write to {}; reinstall it with the install script to get updates.", parent.display())),
    }
}

/// Clears what an earlier update left behind.
pub fn clean_up() {
    if unavailable_reason().is_some() {
        return;
    }
    if let Some(root) = install_root() {
        let _ = std::fs::remove_dir_all(previous_folder(&root));
        let _ = std::fs::remove_dir_all(staging_folder(&root));
    }
}

impl Updater {
    pub fn check(&mut self, current: &str, engine: Option<&EngineLocation>, path: Option<&str>) -> Result<UpdateResult, String> {
        if let Some(reason) = unavailable_reason() {
            return Ok(UpdateResult::Unavailable(reason));
        }
        let latest = latest_version()?;
        if self.ready.as_ref().is_some_and(|(v, _)| *v == latest) {
            return Ok(UpdateResult::Ready(latest));
        }
        if compare_versions(&latest, current) != Ordering::Greater {
            return Ok(UpdateResult::Current(current.into()));
        }
        update_engine(engine, path);
        let staged = stage_app(&latest)?;
        self.ready = Some((latest.clone(), staged));
        Ok(UpdateResult::Ready(latest))
    }

    /// On Windows the staged app replaces the installed one once this app has exited.
    pub fn apply_on_quit(&mut self, relaunch: bool) {
        let Some((_, Some(staged))) = self.ready.take() else { return };
        if !cfg!(windows) || !staged.exists() {
            return;
        }
        let (Some(root), Ok(exe)) = (install_root(), std::env::current_exe()) else { return };
        let quote = |p: &Path| format!("'{}'", p.display().to_string().replace('\'', "''"));
        let script = std::env::temp_dir().join(format!("underleaf-update-{}.ps1", std::process::id()));
        let mut lines = vec![
            "$ErrorActionPreference = 'Stop'".to_string(),
            format!("Wait-Process -Id {} -ErrorAction SilentlyContinue", std::process::id()),
            format!("$root = {}; $old = {}; $new = {}", quote(&root), quote(&previous_folder(&root)), quote(&staged)),
            "if (Test-Path $old) { Remove-Item $old -Recurse -Force }".into(),
            // Helper processes can hold files for a moment after the app exits.
            "for ($try = 0; $try -lt 40; $try++) { try { Move-Item $root $old; break } catch { Start-Sleep -Milliseconds 250 } }".into(),
            "if (Test-Path $root) { exit 1 }".into(),
            "try { Move-Item $new $root } catch { Move-Item $old $root; exit 1 }".into(),
            "Remove-Item $old -Recurse -Force -ErrorAction SilentlyContinue".into(),
            format!("Remove-Item {} -Recurse -Force -ErrorAction SilentlyContinue", quote(&staging_folder(&root))),
        ];
        if relaunch {
            let name = exe.file_name().unwrap_or_default().to_string_lossy().replace('\'', "''");
            lines.push(format!("Start-Process (Join-Path $root '{name}')"));
        }
        lines.push(format!("Remove-Item {} -Force -ErrorAction SilentlyContinue", quote(&script)));
        if std::fs::write(&script, lines.join("\r\n")).is_err() {
            return;
        }
        let mut command = Command::new("powershell.exe");
        command.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File"]).arg(&script);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000 | 0x0000_0008); // CREATE_NO_WINDOW | DETACHED_PROCESS
        }
        let _ = command.spawn();
    }
}

fn latest_version() -> Result<String, String> {
    let mut response = http()
        .get(format!("{}/underleaf/latest", registry()))
        .header("Accept", "application/json")
        .call()
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("The registry answered {}.", response.status()));
    }
    let body: serde_json::Value = response.body_mut().read_json().map_err(|e| e.to_string())?;
    let version = body.get("version").and_then(|v| v.as_str()).unwrap_or_default();
    let valid = {
        let (core, pre) = version.split_once('-').unwrap_or((version, ""));
        let parts: Vec<&str> = core.split('.').collect();
        parts.len() == 3
            && parts.iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
            && pre.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
    };
    if valid { Ok(version.to_string()) } else { Err("The registry gave no version.".into()) }
}

/// The engine updates itself (Bun, `underleaf update`), the same way it was installed.
fn update_engine(engine: Option<&EngineLocation>, path: Option<&str>) {
    let Some(location) = engine.filter(|l| !l.bundled) else { return };
    let mut command = Command::new(&location.file);
    command.args(["update", "--json"]);
    if let Some(path) = path {
        command.env("PATH", path);
    }
    if let Err(e) = command.output() {
        eprintln!("underleaf update failed: {e}");
    }
}

/// Downloads, verifies and unpacks the app for this platform; on macOS and
/// Linux also swaps it in. Returns the staged folder on Windows.
fn stage_app(version: &str) -> Result<Option<PathBuf>, String> {
    let root = install_root().ok_or("Could not find the installed app.")?;
    let staging = staging_folder(&root);
    let asset = desktop_asset();
    let _ = std::fs::remove_dir_all(&staging);
    std::fs::create_dir_all(&staging).map_err(|e| e.to_string())?;
    let result = (|| -> Result<Option<PathBuf>, String> {
        let base = format!("{}/cli-v{version}", releases());
        let mut sums = http().get(format!("{base}/SHA256SUMS")).call().map_err(|e| e.to_string())?;
        if !sums.status().is_success() {
            return Err(format!("No checksums for {version} ({}).", sums.status()));
        }
        let sums = sums.body_mut().read_to_string().map_err(|e| e.to_string())?;
        let expected = sums
            .lines()
            .filter_map(|l| {
                let mut it = l.split_whitespace();
                Some((it.next()?, it.next()?))
            })
            .find(|(_, name)| *name == asset || name.strip_prefix('*') == Some(&asset))
            .map(|(sum, _)| sum.to_ascii_lowercase())
            .ok_or_else(|| format!("The {version} release has no {asset}."))?;

        let archive = staging.join(&asset);
        let mut response = http().get(format!("{base}/{asset}")).call().map_err(|e| e.to_string())?;
        if !response.status().is_success() {
            return Err(format!("Could not download {asset} ({}).", response.status()));
        }
        let mut reader = response.body_mut().with_config().limit(1 << 30).reader();
        let mut file = std::fs::File::create(&archive).map_err(|e| e.to_string())?;
        let mut hash = Sha256::new();
        let mut buf = vec![0u8; 1 << 16];
        loop {
            let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            hash.update(&buf[..n]);
            std::io::Write::write_all(&mut file, &buf[..n]).map_err(|e| e.to_string())?;
        }
        drop(file);
        let digest: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if digest != expected {
            return Err(format!("{asset} does not match its checksum."));
        }

        // bsdtar (macOS, Windows 10+) and GNU tar both unpack these; on Windows use
        // the system's own bsdtar, which reads .zip (a GNU tar from Git can come first on PATH).
        let tar = if cfg!(windows) {
            PathBuf::from(std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into())).join("System32").join("tar.exe")
        } else {
            PathBuf::from("tar")
        };
        let status = Command::new(tar)
            .arg(if cfg!(windows) { "-xf" } else { "-xzf" })
            .arg(&archive)
            .arg("-C")
            .arg(&staging)
            .status()
            .map_err(|e| e.to_string())?;
        if !status.success() {
            return Err(format!("Could not unpack {asset}."));
        }
        let _ = std::fs::remove_file(&archive);
        let unpacked = staging.join(root.file_name().unwrap_or_default());
        let exe_name = std::env::current_exe().ok().and_then(|e| e.file_name().map(|n| n.to_owned())).unwrap_or_default();
        let binary = if cfg!(target_os = "macos") { unpacked.join("Contents").join("MacOS").join(&exe_name) } else { unpacked.join(&exe_name) };
        if !binary.exists() {
            return Err(format!("{asset} does not hold {}.", binary.strip_prefix(&staging).unwrap_or(&binary).display()));
        }
        if cfg!(windows) {
            return Ok(Some(unpacked));
        }
        let previous = previous_folder(&root);
        let _ = std::fs::remove_dir_all(&previous);
        std::fs::rename(&root, &previous).map_err(|e| e.to_string())?;
        if let Err(e) = std::fs::rename(&unpacked, &root) {
            let _ = std::fs::rename(&previous, &root);
            return Err(e.to_string());
        }
        let _ = std::fs::remove_dir_all(&staging);
        Ok(None)
    })();
    if result.is_err() {
        let _ = std::fs::remove_dir_all(&staging);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orders_versions() {
        assert_eq!(compare_versions("1.2.0", "1.10.0"), Ordering::Less);
        assert_eq!(compare_versions("1.2.0-beta.1", "1.2.0"), Ordering::Less);
        assert_eq!(compare_versions("1.2.0-beta.10", "1.2.0-beta.9"), Ordering::Greater);
        assert_eq!(compare_versions("2.0.0", "2.0.0"), Ordering::Equal);
    }
}
