//! A document has two titles, its name and the printed front-matter title; a
//! change to one carries to the other (`title-sync.ts`).

use serde_json::Value;

use crate::state::DocumentState;

/// "Untitled", "Untitled 3", "Untitled document".
pub fn is_placeholder_title(title: &str) -> bool {
    let t = title.trim().to_lowercase();
    let Some(rest) = t.strip_prefix("untitled") else { return false };
    let rest = rest.strip_prefix(" document").unwrap_or(rest);
    match rest.strip_prefix(' ') {
        None => rest.is_empty(),
        Some(digits) => !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit()),
    }
}

fn printed_title(state: &DocumentState) -> Option<String> {
    let title = state.publishing.get("frontMatter")?.get("title")?.as_str()?.trim();
    (!title.is_empty()).then(|| title.to_string())
}

#[derive(Clone, Copy, PartialEq)]
pub enum Changed {
    Title,
    FrontMatter,
}

pub fn with_synced_title(mut next: DocumentState, changed: Changed, previous: Option<&DocumentState>) -> DocumentState {
    match changed {
        Changed::Title => {
            if printed_title(&next).is_none() || next.title.trim().is_empty() {
                return next;
            }
            let title = next.title.clone();
            if let Some(Value::Object(front)) = next.publishing.get_mut("frontMatter") {
                front.insert("title".into(), Value::String(title));
            }
            next
        }
        Changed::FrontMatter => {
            let Some(printed) = printed_title(&next) else { return next };
            let before = previous.and_then(printed_title);
            if before.as_deref() == Some(printed.as_str()) {
                return next;
            }
            let name = next.title.trim();
            if name.is_empty() || is_placeholder_title(name) || before.as_deref() == Some(name) {
                next.title = printed;
            }
            next
        }
    }
}

#[cfg(test)]
mod tests {
    use super::is_placeholder_title;

    #[test]
    fn placeholders() {
        for t in ["Untitled", "untitled 3", "Untitled document", " Untitled document 12 "] {
            assert!(is_placeholder_title(t), "{t}");
        }
        for t in ["Untitled draft", "My doc", "Untitled3"] {
            assert!(!is_placeholder_title(t), "{t}");
        }
    }
}
