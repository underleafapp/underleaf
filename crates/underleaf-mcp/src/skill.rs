//! Installing the bundled `skills/underleaf/SKILL.md` into local agent skill directories.

use std::path::{Path, PathBuf};

/// The bundled Underleaf skill document.
pub const SKILL_MD: &str = include_str!("../../../skills/underleaf/SKILL.md");

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgentTarget {
    OpenCode,
    Claude,
    Codex,
}

impl AgentTarget {
    pub fn name(self) -> &'static str {
        match self {
            AgentTarget::OpenCode => "opencode",
            AgentTarget::Claude => "claude",
            AgentTarget::Codex => "codex",
        }
    }

    fn config_dir(self, home: &Path) -> PathBuf {
        match self {
            AgentTarget::OpenCode => home.join(".config").join("opencode"),
            AgentTarget::Claude => home.join(".claude"),
            AgentTarget::Codex => home.join(".codex"),
        }
    }

    pub fn skill_path(self, home: &Path) -> PathBuf {
        self.config_dir(home).join("skills").join("underleaf").join("SKILL.md")
    }
}

pub const ALL_TARGETS: [AgentTarget; 3] = [AgentTarget::OpenCode, AgentTarget::Claude, AgentTarget::Codex];

/// Resolves `--agent` (`auto`, `all`, `opencode`, `claude`, `codex`) into concrete install targets.
pub fn select_targets(spec: &str, home: &Path) -> Result<Vec<AgentTarget>, String> {
    match spec.trim().to_lowercase().as_str() {
        "" | "auto" => Ok(ALL_TARGETS.into_iter().filter(|t| t.config_dir(home).is_dir()).collect()),
        "all" => Ok(ALL_TARGETS.to_vec()),
        "opencode" => Ok(vec![AgentTarget::OpenCode]),
        "claude" => Ok(vec![AgentTarget::Claude]),
        "codex" => Ok(vec![AgentTarget::Codex]),
        other => Err(format!("Unknown agent \"{other}\". Choose auto, all, opencode, claude, or codex.")),
    }
}

/// Writes `SKILL.md` to each selected target's skill directory and returns the written paths.
pub fn install(spec: &str, home: &Path) -> Result<Vec<(AgentTarget, PathBuf)>, String> {
    let targets = select_targets(spec, home)?;
    let mut written = Vec::new();
    for target in targets {
        let dest = target.skill_path(home);
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("Could not create {}: {e}", parent.display()))?;
        }
        std::fs::write(&dest, SKILL_MD).map_err(|e| format!("Could not write {}: {e}", dest.display()))?;
        written.push((target, dest));
    }
    Ok(written)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auto_installs_only_into_existing_agent_dirs() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".config/opencode")).unwrap();
        let written = install("auto", dir.path()).unwrap();
        assert_eq!(written.len(), 1);
        assert_eq!(written[0].0, AgentTarget::OpenCode);
        assert_eq!(std::fs::read_to_string(&written[0].1).unwrap(), SKILL_MD);
        assert!(!AgentTarget::Claude.skill_path(dir.path()).exists());
    }

    #[test]
    fn all_creates_all_three_skill_files() {
        let dir = tempfile::tempdir().unwrap();
        let written = install("all", dir.path()).unwrap();
        assert_eq!(written.len(), 3);
        for (_, path) in written {
            assert!(path.is_file());
        }
    }
}
