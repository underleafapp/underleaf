//! The onboarding tour (`src/features/onboarding/quests.ts`): a short run of quests the person does
//! in the real editor. A quest is done when a snapshot of the editor differs from the one taken when it
//! began, so nothing the document already held counts. Pure; the coach takes snapshots as it draws.

use serde_json::Value;

/// What the tour can see of the editor at one moment.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Snapshot {
    /// Characters of text across the document.
    pub text: usize,
    /// Characters of bold text (a word bolded beside bold text merges into it, so runs would miss it).
    pub bold: usize,
    pub headings: usize,
    pub code: usize,
    /// The publishing settings, serialized, to notice a new look.
    pub publishing: String,
    pub agent_tab: bool,
    pub palette_open: bool,
    /// PDF exports started since the window opened.
    pub exports: usize,
}

pub struct Quest {
    pub id: &'static str,
    pub title: &'static str,
    pub prompt: &'static str,
    /// A more literal nudge, shown after "Show me".
    pub hint: &'static str,
    pub cheer: &'static str,
    pub done: fn(&Snapshot, &Snapshot) -> bool,
}

pub const QUESTS: &[Quest] = &[
    Quest {
        id: "write",
        title: "Write your first line",
        prompt: "Click anywhere on the page and type a sentence. Anything goes: a fact, a wish, what you had for lunch.",
        hint: "Click into the white page and type at least a dozen characters.",
        cheer: "Look at you, a writer. The page is yours now.",
        done: |now, start| now.text >= start.text + 12,
    },
    Quest {
        id: "bold",
        title: "Make a word shout",
        prompt: "Select a word you just wrote and make it bold.",
        hint: "Double-click a word to select it, then press ⌘B (Ctrl+B on Windows and Linux).",
        cheer: "Bold. Exactly as loud as it should be.",
        done: |now, start| now.bold > start.bold,
    },
    Quest {
        id: "heading",
        title: "Grow the outline",
        prompt: "Add a heading. Insert, at the bottom of the page, has every block: tables, charts, diagrams, code.",
        hint: "Press Insert in the bar at the bottom, then pick Heading 1 under Basic blocks.",
        cheer: "A heading! Your outline just grew a branch.",
        done: |now, start| now.headings > start.headings,
    },
    Quest {
        id: "code",
        title: "Drop in some code",
        prompt: "Add a code block, then write a line or two. Any language, highlighted in the PDF.",
        hint: "Press Insert at the bottom, pick Code under Basic blocks, then type something like print(\"hello\").",
        cheer: "Beautiful syntax. Your future self thanks you.",
        done: |now, start| now.code > start.code,
    },
    Quest {
        id: "style",
        title: "Try on a new look",
        prompt: "Open the side panel, go to Document, and change something: the typeface, the accent color or the headings.",
        hint: "Press Sidebar at the top right, pick the Document tab, then change the Typeface or pick a color.",
        cheer: "Stunning. The whole document changed outfits at once.",
        done: |now, start| now.publishing != start.publishing,
    },
    Quest {
        id: "agent",
        title: "Meet your writing buddy",
        prompt: "Open the Agent tab in the side panel. Claude or Codex on your computer can draft, fix and restyle this document with you.",
        hint: "Press Sidebar at the top right, then pick the Agent tab. No need to send anything.",
        cheer: "Say hi anytime. It reads and edits this very file.",
        done: |now, _| now.agent_tab,
    },
    Quest {
        id: "palette",
        title: "Find anything, fast",
        prompt: "Open the command palette. Every action lives in there, so you never have to hunt for a button.",
        hint: "Press ⌘⇧P (Ctrl+Shift+P on Windows and Linux).",
        cheer: "Now you know the secret door.",
        done: |now, _| now.palette_open,
    },
    Quest {
        id: "export",
        title: "Make it real",
        prompt: "Export your document as a PDF, ready to print or send.",
        hint: "Press Export PDF… at the top.",
        cheer: "That's a real, printable PDF. You did that.",
        done: |now, start| now.exports > start.exports,
    },
];

/// The first quest not yet finished, or none when the tour is over.
pub fn current(finished: &[String]) -> Option<(usize, &'static Quest)> {
    QUESTS.iter().enumerate().find(|(_, q)| !finished.iter().any(|f| f == q.id))
}

/// The document's counts for a snapshot.
pub fn measure(document: &Value) -> Snapshot {
    fn walk(node: &Value, s: &mut Snapshot) {
        if let Some(text) = node.get("text").and_then(Value::as_str) {
            let n = text.chars().count();
            s.text += n;
            if node.get("bold").and_then(Value::as_bool) == Some(true) {
                s.bold += n;
            }
            return;
        }
        match node.get("type").and_then(Value::as_str) {
            Some("h1" | "h2" | "h3" | "h4" | "h5" | "h6") => s.headings += 1,
            Some("code_block") => s.code += 1,
            _ => {}
        }
        for child in node.get("children").and_then(Value::as_array).into_iter().flatten() {
            walk(child, s);
        }
    }
    let mut s = Snapshot { publishing: document.get("publishing").map(Value::to_string).unwrap_or_default(), ..Default::default() };
    for block in document.get("content").and_then(Value::as_array).into_iter().flatten() {
        walk(block, &mut s);
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn quests_finish_on_change_only() {
        let doc = json!({ "publishing": { "theme": "classic" }, "content": [
            { "type": "h1", "children": [{ "text": "Hi" }] },
            { "type": "p", "children": [{ "text": "plain " }, { "text": "loud", "bold": true }] },
            { "type": "code_block", "children": [{ "type": "code_line", "children": [{ "text": "x" }] }] },
        ] });
        let start = measure(&doc);
        assert_eq!((start.text, start.bold, start.headings, start.code), (13, 4, 1, 1));
        let by_id = |id: &str| QUESTS.iter().find(|q| q.id == id).unwrap();
        assert!(!(by_id("heading").done)(&start, &start));
        let mut now = start.clone();
        now.text += 12;
        assert!((by_id("write").done)(&now, &start));
        now.publishing = "{}".into();
        assert!((by_id("style").done)(&now, &start));
        assert_eq!(current(&["write".into()]).unwrap().1.id, "bold");
        assert!(current(&QUESTS.iter().map(|q| q.id.to_string()).collect::<Vec<_>>()).is_none());
        // No shouting in the interface.
        for q in QUESTS {
            for text in [q.title, q.prompt, q.hint, q.cheer] {
                assert!(!text.split_whitespace().any(|w| w.len() > 3 && w.chars().all(|c| c.is_ascii_uppercase())), "{text}");
            }
        }
    }
}
