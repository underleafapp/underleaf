use serde::Serialize;
use similar::{ChangeTag, TextDiff};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DiffTextToken {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InlineTextDiff {
    pub old_text: String,
    pub new_text: String,
    pub tokens: Vec<DiffTextToken>,
}

fn tokenize_text(text: &str) -> Vec<&str> {
    let mut tokens = Vec::new();
    let mut chars = text.char_indices().peekable();
    while let Some((start, ch)) = chars.next() {
        let is_ws = ch.is_whitespace();
        let mut end = start + ch.len_utf8();
        while let Some(&(idx, next_ch)) = chars.peek() {
            if next_ch.is_whitespace() != is_ws {
                break;
            }
            end = idx + next_ch.len_utf8();
            chars.next();
        }
        tokens.push(&text[start..end]);
    }
    tokens
}

fn push_merged(tokens: &mut Vec<DiffTextToken>, kind: &'static str, text: &str) {
    if text.is_empty() {
        return;
    }
    if let Some(last) = tokens.last_mut() {
        if last.kind == kind {
            last.text.push_str(text);
            return;
        }
    }
    tokens.push(DiffTextToken { kind, text: text.to_string() });
}

/// Computes a deterministic word-level inline diff retaining exact whitespace slices.
pub fn diff_inline_text(old_text: &str, new_text: &str) -> InlineTextDiff {
    if old_text == new_text {
        let tokens = if old_text.is_empty() {
            vec![]
        } else {
            vec![DiffTextToken { kind: "equal", text: old_text.to_string() }]
        };
        return InlineTextDiff {
            old_text: old_text.to_string(),
            new_text: new_text.to_string(),
            tokens,
        };
    }

    let old_tokens = tokenize_text(old_text);
    let new_tokens = tokenize_text(new_text);
    let diff = TextDiff::from_slices(&old_tokens, &new_tokens);
    let mut tokens = Vec::new();
    for change in diff.iter_all_changes() {
        let kind = match change.tag() {
            ChangeTag::Equal => "equal",
            ChangeTag::Insert => "added",
            ChangeTag::Delete => "removed",
        };
        push_merged(&mut tokens, kind, change.value());
    }
    InlineTextDiff {
        old_text: old_text.to_string(),
        new_text: new_text.to_string(),
        tokens,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn word_diff_preserves_whitespace_tokens() {
        let d = diff_inline_text("hello world", "hello brave world");
        assert_eq!(
            d.tokens,
            vec![
                DiffTextToken { kind: "equal", text: "hello ".into() },
                DiffTextToken { kind: "added", text: "brave ".into() },
                DiffTextToken { kind: "equal", text: "world".into() },
            ]
        );
    }
}
