//! Setting an agent up from the app: installing its command-line tool with the vendor's own installer,
//! and signing in through the tool's own browser flow (`agent-host/agent-setup.ts`). Underleaf never
//! sees a credential; it only starts the vendor's commands and relays what they print.

use std::path::PathBuf;
use std::sync::LazyLock;

use regex::Regex;

use crate::Agent;

/// A command line: the program and its arguments.
pub type CommandLine = Vec<String>;

fn line(parts: &[&str]) -> CommandLine {
    parts.iter().map(|s| s.to_string()).collect()
}

/// Folders the vendors' installers put commands in, which a desktop app's PATH often lacks.
pub fn unix_extra_folders(home: Option<&str>) -> Vec<PathBuf> {
    let mut folders: Vec<PathBuf> = home.map(|h| [".local/bin", ".claude/local", ".npm-global/bin", ".bun/bin", ".cargo/bin", ".opencode/bin"].iter().map(|f| PathBuf::from(h).join(f)).collect()).unwrap_or_default();
    folders.push("/opt/homebrew/bin".into());
    folders.push("/usr/local/bin".into());
    folders
}

/// Where the vendors' installers put commands on Windows: Antigravity in `%LOCALAPPDATA%\agy\bin`, Claude in
/// `~\.local\bin`, npm's global commands (Codex, OpenCode) in `%APPDATA%\npm`.
pub fn windows_extra_folders(var: impl Fn(&str) -> Option<String>) -> Vec<PathBuf> {
    let mut folders = Vec::new();
    if let Some(local) = var("LOCALAPPDATA") {
        folders.push(PathBuf::from(&local).join("agy").join("bin"));
        folders.push(PathBuf::from(local).join("Programs").join("agy").join("bin"));
    }
    if let Some(roaming) = var("APPDATA") {
        folders.push(PathBuf::from(roaming).join("npm"));
    }
    if let Some(home) = var("USERPROFILE") {
        for f in [".local/bin", ".claude/local", ".opencode/bin", ".bun/bin"] {
            folders.push(PathBuf::from(&home).join(f));
        }
    }
    folders
}

fn shell(windows: bool, script: &str) -> CommandLine {
    if windows { line(&["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script]) } else { line(&["bash", "-c", script]) }
}

/// Codex's standalone build for this computer into `~/.local/bin`, where Underleaf looks for agents.
const CODEX_RELEASE_UNIX: &str = r#"set -e
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) target=aarch64-apple-darwin ;;
  Darwin-x86_64) target=x86_64-apple-darwin ;;
  Linux-x86_64) target=x86_64-unknown-linux-musl ;;
  Linux-aarch64|Linux-arm64) target=aarch64-unknown-linux-musl ;;
  *) echo "OpenAI has no Codex build for this computer."; exit 1 ;;
esac
echo "Downloading Codex from https://github.com/openai/codex/releases"
folder="$(mktemp -d)"
curl -fsSL "https://github.com/openai/codex/releases/latest/download/codex-$target.tar.gz" | tar -xz -C "$folder"
mkdir -p "$HOME/.local/bin"
mv "$folder/codex-$target" "$HOME/.local/bin/codex"
chmod +x "$HOME/.local/bin/codex"
rm -rf "$folder"
"$HOME/.local/bin/codex" --version"#;

const CODEX_RELEASE_WINDOWS: &str = r#"$ErrorActionPreference = 'Stop'
$target = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'aarch64-pc-windows-msvc' } else { 'x86_64-pc-windows-msvc' }
Write-Output 'Downloading Codex from https://github.com/openai/codex/releases'
$folder = Join-Path $env:TEMP ('codex-' + [guid]::NewGuid())
New-Item -ItemType Directory -Force -Path $folder | Out-Null
Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/openai/codex/releases/latest/download/codex-$target.exe.zip" -OutFile (Join-Path $folder 'codex.zip')
Expand-Archive -Force -Path (Join-Path $folder 'codex.zip') -DestinationPath $folder
$bin = Join-Path $env:USERPROFILE '.local\bin'
New-Item -ItemType Directory -Force -Path $bin | Out-Null
Move-Item -Force -Path (Join-Path $folder "codex-$target.exe") -Destination (Join-Path $bin 'codex.exe')
Remove-Item -Recurse -Force $folder
& (Join-Path $bin 'codex.exe') --version"#;

/// The ways to install an agent, tried in order until one works. `find` says where a helper (npm,
/// Homebrew) is. Empty when there is no way on this computer.
pub fn install_commands(agent: Agent, windows: bool, home: Option<&str>, find: &dyn Fn(&str) -> Option<String>) -> Vec<CommandLine> {
    match agent {
        Agent::Claude => vec![shell(windows, if windows { "irm https://claude.ai/install.ps1 | iex" } else { "curl -fsSL https://claude.ai/install.sh | bash" })],
        // The vendor's two documented addresses; the first that answers wins.
        Agent::Antigravity if windows => vec![shell(true, "irm https://antigravity.google/install.ps1 | iex"), shell(true, "irm https://antigravity.google/cli/install.ps1 | iex")],
        Agent::Antigravity => vec![shell(false, "curl -fsSL https://antigravity.google/cli/install.sh | bash"), shell(false, "curl -fsSL https://antigravity.google/install.sh | bash")],
        // The documented script first, then the npm package `opencode-ai`.
        Agent::OpenCode => {
            let mut commands = Vec::new();
            if windows {
                if find("npm").is_some() {
                    commands.push(line(&["cmd.exe", "/d", "/c", "npm", "install", "-g", "opencode-ai"]));
                }
            } else {
                commands.push(shell(false, "curl -fsSL https://opencode.ai/v2/install | bash"));
                commands.push(shell(false, "curl -fsSL https://opencode.ai/install | bash"));
                if let Some(npm) = find("npm") {
                    let mut command = vec![npm, "install".to_string(), "-g".to_string()];
                    if let Some(home) = home {
                        command.push("--prefix".into());
                        command.push(PathBuf::from(home).join(".local").to_string_lossy().into_owned());
                    }
                    command.push("opencode-ai".into());
                    commands.push(command);
                }
            }
            commands
        }
        Agent::Codex => {
            let mut commands = Vec::new();
            if let Some(npm) = find("npm") {
                if windows {
                    commands.push(line(&["cmd.exe", "/d", "/c", "npm", "install", "-g", "@openai/codex"]));
                } else {
                    // Into the person's own folder, so no administrator password is needed.
                    let mut command = vec![npm, "install".to_string(), "-g".to_string()];
                    if let Some(home) = home {
                        command.push("--prefix".into());
                        command.push(PathBuf::from(home).join(".local").to_string_lossy().into_owned());
                    }
                    command.push("@openai/codex".into());
                    commands.push(command);
                }
            }
            if !windows {
                if let Some(brew) = find("brew") {
                    commands.push(vec![brew, "install".into(), "codex".into()]);
                }
            }
            // A new computer often has neither npm nor Homebrew: OpenAI's own build from its GitHub releases.
            commands.push(shell(windows, if windows { CODEX_RELEASE_WINDOWS } else { CODEX_RELEASE_UNIX }));
            commands
        }
    }
}

/// The command that opens the agent's own sign-in (it opens the browser itself).
pub fn login_command(agent: Agent, executable: &str) -> CommandLine {
    match agent {
        Agent::Claude => line(&[executable, "auth", "login"]),
        Agent::Codex => line(&[executable, "login"]),
        Agent::Antigravity => line(&[executable, "acp", "--login"]),
        Agent::OpenCode => line(&[executable, "auth", "login"]),
    }
}

static URL_PATTERN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"https://[^\s"'<>)\]]+"#).unwrap());

/// The `https://` addresses in a line of installer or sign-in output, trailing punctuation removed.
pub fn links_in(text: &str) -> Vec<String> {
    URL_PATTERN.find_iter(text).map(|m| m.as_str().trim_end_matches(['.', ',', ';', ':']).to_string()).collect()
}

#[cfg(test)]
mod windows_folder_tests {
    use super::*;

    #[test]
    fn windows_folders_cover_the_installers() {
        let var = |name: &str| match name {
            "LOCALAPPDATA" => Some("C:/Users/a/AppData/Local".to_string()),
            "APPDATA" => Some("C:/Users/a/AppData/Roaming".to_string()),
            "USERPROFILE" => Some("C:/Users/a".to_string()),
            _ => None,
        };
        let folders = windows_extra_folders(var);
        assert!(folders.contains(&PathBuf::from("C:/Users/a/AppData/Local/agy/bin")));
        assert!(folders.contains(&PathBuf::from("C:/Users/a/AppData/Roaming/npm")));
        assert!(folders.contains(&PathBuf::from("C:/Users/a/.local/bin")));
    }
}
