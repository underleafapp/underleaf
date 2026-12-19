//! The live highlight for one served document, kept only in the MCP process.

use std::collections::HashMap;

use serde_json::{Value, json};
use uuid::Uuid;

pub(crate) struct OpenDocument {
    pub(crate) session_id: String,
    /// A clear sent on pagehide can arrive before an earlier highlight from the same page.
    sequences: HashMap<Uuid, u64>,
    pub context: Option<(Uuid, u64, std::time::Instant, Value)>,
    selection: Option<(Uuid, Value)>,
}

impl OpenDocument {
    pub(crate) fn new() -> Self {
        Self { session_id: Uuid::new_v4().to_string(), sequences: HashMap::new(), selection: None, context: None }
    }

    pub fn update_context(&mut self, args: &Value) -> Result<(), String> {
        if args["sessionId"].as_str() != Some(&self.session_id) { return Err("Editor session ended.".into()); }
        let page = args["pageId"].as_str().and_then(|id| Uuid::parse_str(id).ok()).ok_or("Missing page.")?;
        let seq = args["sequence"].as_u64().ok_or("Missing sequence.")?;
        if self.context.as_ref().is_some_and(|(owner, last, _, _)| *owner == page && seq <= *last) { return Ok(()); }
        let context = &args["context"];
        if context.is_null() {
            if self.context.as_ref().is_some_and(|(owner, ..)| *owner == page) { self.context = None; }
            return Ok(());
        }
        let mut clean = json!({});
        for key in ["visibleBlocks","recentUserChanges"] {
            let ids = context[key].as_array().filter(|a| a.len() <= 50 && a.iter().all(|v| v.as_str().is_some_and(|s| s.len() <= 512))).ok_or("Invalid block IDs.")?;
            clean[key] = json!(ids);
        }
        self.context = Some((page, seq, std::time::Instant::now(), clean));
        Ok(())
    }

    pub(crate) fn update_selection(&mut self, args: &Value) -> Result<(), String> {
        if args["sessionId"].as_str() != Some(self.session_id.as_str()) {
            return Err("This editor session has ended. Reopen the document to share a selection.".into());
        }
        let page = args["pageId"].as_str().and_then(|id| Uuid::parse_str(id).ok()).ok_or("Missing editor page ID.")?;
        let sequence = args["sequence"].as_u64().filter(|n| *n > 0).ok_or("Missing selection sequence.")?;
        let selection = args.get("selection").ok_or("Missing selection.")?;
        let selection = if selection.is_null() { None } else { Some(read_selection(selection)?) };
        let last = self.sequences.entry(page).or_default();
        if sequence > *last {
            *last = sequence;
            if let Some(selection) = selection {
                self.selection = Some((page, selection));
            } else if self.selection.as_ref().is_some_and(|(owner, _)| *owner == page) {
                self.selection = None;
            }
        }
        Ok(())
    }

    pub(crate) fn selection(&self) -> Option<&Value> {
        self.selection.as_ref().map(|(_, selection)| selection)
    }
}

fn read_selection(value: &Value) -> Result<Value, String> {
    let text = value["text"].as_str().filter(|text| text.encode_utf16().count() <= 8_000).ok_or("Selection text must be at most 8,000 characters.")?;
    let ids = value["blockIds"].as_array().filter(|ids| ids.len() <= 50 && ids.iter().all(|id| {
        id.as_str().is_some_and(|id| !id.is_empty() && id.encode_utf16().count() <= 128)
    })).ok_or("Selection block IDs must be a list of at most 50 IDs.")?;
    let truncated = value["truncated"].as_bool().ok_or("Missing selection truncation flag.")?;
    if text.trim().is_empty() && ids.is_empty() {
        return Err("A selection needs text or a block ID.".into());
    }
    Ok(json!({ "text": text, "blockIds": ids, "truncated": truncated }))
}
