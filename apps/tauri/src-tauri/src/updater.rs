//! Auto update. The release is the latest GitHub release `v<version>`; the app for
//! each platform is one of its assets, checked against the release's SHA256SUMS.
//! An update downloads the app beside the installed one and swaps it in:
//! at once on macOS and Linux (a running app can be renamed), on quit on
//! Windows (a helper waits for the app to exit). Downloads made here carry no
//! quarantine flag, so macOS opens the ad-hoc signed app without a warning.

use std::cmp::Ordering;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;

use sha2::{Digest, Sha256};

use crate::documents::http;

fn latest_release_api() -> String {
    std::env::var("UNDERLEAF_LATEST_RELEASE_URL").unwrap_or_else(|_| "https://api.github.com/repos/underleafapp/underleaf/releases/latest".into())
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
    pub fn check(&mut self, current: &str) -> Result<UpdateResult, String> {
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

/// The app is some 80 MB: a time limit on the whole request (as `documents::http` has) fails every
/// update on a slow connection. Only connecting and the first answer are held to a short one.
fn downloads() -> ureq::Agent {
    use std::time::Duration;
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_connect(Some(Duration::from_secs(30)))
        .timeout_recv_response(Some(Duration::from_secs(60)))
        .timeout_recv_body(Some(Duration::from_secs(30 * 60)))
        .build()
        .into()
}

/// GitHub's API answers 60 requests an hour from one network address, which a shared one uses up.
/// The release page redirects to the newest tag with no such limit.
fn latest_version() -> Result<String, String> {
    latest_from_api().or_else(|error| {
        if std::env::var_os("UNDERLEAF_LATEST_RELEASE_URL").is_some() {
            return Err(error);
        }
        latest_from_redirect().ok_or(error)
    })
}

fn latest_from_redirect() -> Option<String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(0)
        .max_redirects_will_error(false)
        .timeout_global(Some(std::time::Duration::from_secs(60)))
        .build()
        .into();
    let response = agent.get("https://github.com/underleafapp/underleaf/releases/latest").header("User-Agent", "underleaf-updater").call().ok()?;
    let location = response.headers().get("location")?.to_str().ok()?;
    version_of(location.rsplit_once("/tag/")?.1)
}

/// A release tag (`v1.2.3`, `v1.2.3-beta.1`) as its version.
fn version_of(tag: &str) -> Option<String> {
    let version = tag.strip_prefix('v').unwrap_or(tag);
    let (core, pre) = version.split_once('-').unwrap_or((version, ""));
    let parts: Vec<&str> = core.split('.').collect();
    let valid = parts.len() == 3
        && parts.iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
        && pre.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
    valid.then(|| version.to_string())
}

fn latest_from_api() -> Result<String, String> {
    let mut response = http()
        .get(latest_release_api())
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", "underleaf-updater")
        .call()
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub answered {}.", response.status()));
    }
    let body: serde_json::Value = response.body_mut().read_json().map_err(|e| e.to_string())?;
    let tag = body.get("tag_name").and_then(|v| v.as_str()).unwrap_or_default();
    version_of(tag).ok_or_else(|| "The latest release has no version.".into())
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
        let base = format!("{}/v{version}", releases());
        let mut sums = downloads().get(format!("{base}/SHA256SUMS")).call().map_err(|e| e.to_string())?;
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
        let mut response = downloads().get(format!("{base}/{asset}")).call().map_err(|e| e.to_string())?;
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
    fn reads_the_version_from_a_release_tag() {
        assert_eq!(version_of("v0.4.10").as_deref(), Some("0.4.10"));
        assert_eq!(version_of("v1.0.0-beta.1").as_deref(), Some("1.0.0-beta.1"));
        assert_eq!(version_of("nightly"), None);
    }

    #[test]
    fn orders_versions() {
        assert_eq!(compare_versions("1.2.0", "1.10.0"), Ordering::Less);
        assert_eq!(compare_versions("1.2.0-beta.1", "1.2.0"), Ordering::Less);
        assert_eq!(compare_versions("1.2.0-beta.10", "1.2.0-beta.9"), Ordering::Greater);
        assert_eq!(compare_versions("2.0.0", "2.0.0"), Ordering::Equal);
    }
}
