//! The few JavaScript string and number behaviours the recorded fixtures depend on.

/// JavaScript's `String.length`.
pub fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

/// JavaScript's `String.prototype.trim`.
pub fn js_trim(text: &str) -> &str {
    text.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
}

/// A number as JavaScript prints it.
pub fn js_number(n: f64) -> String {
    ryu_js::Buffer::new().format(n).to_string()
}
