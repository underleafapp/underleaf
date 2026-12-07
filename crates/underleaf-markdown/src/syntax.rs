//! Where code and math sit in a Markdown source (`markdown-syntax.ts`), so repairs
//! leave them alone.

use comrak::nodes::NodeValue;
use comrak::{Arena, parse_document};

use crate::mdast::options;

fn line_starts(source: &str) -> Vec<usize> {
    let mut starts = vec![0];
    for (i, b) in source.bytes().enumerate() {
        if b == b'\n' {
            starts.push(i + 1);
        }
    }
    starts
}

/// Byte ranges of code spans, code blocks and math.
pub fn opaque_ranges(source: &str) -> Vec<(usize, usize)> {
    let arena = Arena::new();
    let root = parse_document(&arena, source, &options());
    let starts = line_starts(source);
    let mut ranges = vec![];
    for node in root.descendants() {
        let data = node.data.borrow();
        let opaque = matches!(data.value, NodeValue::Code(_) | NodeValue::CodeBlock(_) | NodeValue::Math(_) | NodeValue::MathBlock(_));
        if !opaque {
            continue;
        }
        let pos = data.sourcepos;
        let (Some(start_line), Some(end_line)) = (starts.get(pos.start.line.wrapping_sub(1)), starts.get(pos.end.line.wrapping_sub(1))) else { continue };
        let start = (start_line + pos.start.column.saturating_sub(1)).min(source.len());
        let end = (end_line + pos.end.column).min(source.len());
        if start < end {
            ranges.push((start, end));
        }
    }
    ranges.sort();
    // Nested ranges (a code span inside a math block) add nothing.
    let mut merged: Vec<(usize, usize)> = vec![];
    for (s, e) in ranges {
        match merged.last_mut() {
            Some(last) if s < last.1 => last.1 = last.1.max(e),
            _ => merged.push((s, e)),
        }
    }
    merged
}

/// The source with every opaque range blanked to spaces (newlines kept).
pub fn mask_code(source: &str) -> String {
    let mut out = String::with_capacity(source.len());
    let mut cursor = 0;
    for (start, end) in opaque_ranges(source) {
        if !source.is_char_boundary(start) || !source.is_char_boundary(end) || start < cursor {
            continue;
        }
        out.push_str(&source[cursor..start]);
        out.extend(source[start..end].chars().map(|c| if c == '\r' || c == '\n' { c } else { ' ' }));
        cursor = end;
    }
    out.push_str(&source[cursor..]);
    out
}
