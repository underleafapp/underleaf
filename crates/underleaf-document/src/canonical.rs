//! Canonical JSON and its SHA-256 digest, byte for byte what `canonicalJson`
//! and `digest` in `packages/document-core/src/digest.ts` produce: keys sorted
//! by UTF-16 code unit, `JSON.stringify` strings, ECMAScript number text.

use serde_json::Value;
use sha2::{Digest, Sha256};

/// Canonical text of a value. Numbers must be finite (JSON already guarantees it).
pub fn canonical_json(value: &Value) -> String {
    let mut out = String::new();
    write(value, &mut out);
    out
}

pub fn digest(value: &Value) -> String {
    hex::encode(Sha256::digest(canonical_json(value).as_bytes()))
}

pub fn digest_bytes(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

fn write(value: &Value, out: &mut String) {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => out.push_str(&number(n)),
        Value::String(s) => out.push_str(&serde_json::to_string(s).unwrap_or_default()),
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write(item, out);
            }
            out.push(']');
        }
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
            out.push('{');
            for (i, key) in keys.into_iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&serde_json::to_string(key).unwrap_or_default());
                out.push(':');
                write(&map[key], out);
            }
            out.push('}');
        }
    }
}

/// `JSON.stringify` for a number: integers without a fraction, floats the way ECMAScript prints them.
fn number(n: &serde_json::Number) -> String {
    if let Some(i) = n.as_i64() {
        return i.to_string();
    }
    if let Some(u) = n.as_u64() {
        return u.to_string();
    }
    let f = n.as_f64().unwrap_or(0.0);
    ryu_js::Buffer::new().format_finite(f).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sorts_keys_and_prints_numbers_like_javascript() {
        let v = json!({"b": 1.0, "a": [1.5, 1e21, -0.0, "é\n"], "c": null});
        assert_eq!(canonical_json(&v), r#"{"a":[1.5,1e+21,0,"é\n"],"b":1,"c":null}"#);
    }

    #[test]
    fn digest_is_sha256_of_the_canonical_text() {
        assert_eq!(digest(&json!({})), "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a");
    }
}

/// `documentRevision`: `sha256:` plus the digest of content, title, publishing and variables.
/// Ids and timestamps are left out so every runtime derives the same value.
pub fn document_revision(content: &[Value], title: &str, publishing: &serde_json::Map<String, Value>, variables: &[crate::Variable]) -> String {
    let value = serde_json::json!({
        "content": content,
        "title": title,
        "publishing": publishing,
        "variables": variables,
    });
    format!("sha256:{}", digest(&value))
}
