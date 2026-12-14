//! Runs the person's own Claude, Codex, Antigravity or OpenCode on a document, with their own sign-in, and sets
//! those tools up from the app. Each request is one process: the prompt goes in on stdin and its output
//! stream comes back as editor events.

pub mod acp;
pub mod app_config;
pub mod commands;
pub mod connect;
pub mod events;
pub mod host;
pub mod inline_ai;
pub mod models;
pub mod process;
pub mod setup;

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Agent {
    Claude,
    Codex,
    Antigravity,
    #[serde(rename = "opencode")]
    OpenCode,
}

impl Agent {
    pub const ALL: [Agent; 4] = [Agent::Claude, Agent::Codex, Agent::Antigravity, Agent::OpenCode];

    pub fn id(self) -> &'static str {
        match self {
            Agent::Claude => "claude",
            Agent::Codex => "codex",
            Agent::Antigravity => "antigravity",
            Agent::OpenCode => "opencode",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Agent::Claude => "Claude",
            Agent::Codex => "Codex",
            Agent::Antigravity => "Antigravity",
            Agent::OpenCode => "OpenCode",
        }
    }

    /// The command the agent installs.
    pub fn command(self) -> &'static str {
        match self {
            Agent::Claude => "claude",
            Agent::Codex => "codex",
            Agent::Antigravity => "agy",
            Agent::OpenCode => "opencode",
        }
    }

    /// Whether it runs over the Agent Client Protocol (`<command> acp`) rather than as a one-shot CLI.
    pub fn uses_acp(self) -> bool {
        matches!(self, Agent::Antigravity | Agent::OpenCode)
    }

    pub fn parse(id: &str) -> Option<Agent> {
        Agent::ALL.into_iter().find(|a| a.id() == id)
    }
}
