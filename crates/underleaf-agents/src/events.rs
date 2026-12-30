//! What a run reports to the editor: one JSON line per event, ending with exactly one `done`.

use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum AgentEvent {
    /// The conversation id to send back as `resume` for a follow-up.
    Session { id: String },
    Text {
        text: String,
        /// Continues the preceding text block instead of starting a new message.
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        append: bool,
    },
    /// A tool call started: `name` is the tool (e.g. `underleaf_apply`), `action` its action when it has one.
    Tool {
        id: String,
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        action: Option<String>,
    },
    ToolResult {
        id: String,
        ok: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
    Done {
        ok: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        cancelled: Option<bool>,
    },
}

impl AgentEvent {
    pub fn done_ok() -> AgentEvent {
        AgentEvent::Done { ok: true, error: None, cancelled: None }
    }

    pub fn failed(error: impl Into<String>) -> AgentEvent {
        AgentEvent::Done { ok: false, error: Some(error.into()), cancelled: None }
    }

    pub fn cancelled() -> AgentEvent {
        AgentEvent::Done { ok: false, error: None, cancelled: Some(true) }
    }
}

/// One line of a setup run: what the installer or sign-in printed, a page to open, and the end.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum SetupEvent {
    Log { text: String },
    Link { url: String },
    Done {
        ok: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
}
