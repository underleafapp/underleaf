//! A guard in front of rmcp's stdio transport so that no request goes unanswered.
//!
//! rmcp drops a line it cannot read as JSON without a reply, which leaves an agent waiting
//! forever on its request. Agents do send such lines: a lone UTF-16 surrogate escape (`\ud800`)
//! cut from a string, or a node tree nested deeper than serde_json's reader allows. The guard
//! repairs lone surrogates (to U+FFFD, as any JSON reader that accepts them would show them) and
//! answers every other unreadable line with a JSON-RPC parse error that carries the request's
//! id when one can be found at the top level of the line.

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;

/// What to do with one line from the client.
#[derive(Debug, PartialEq)]
pub enum Line {
    /// Pass it to rmcp as it is (or as repaired).
    Forward(String),
    /// Answer it here with this JSON-RPC error response.
    Answer(String),
}

/// Checks one line the client sent.
pub fn check_line(line: &str) -> Line {
    let trimmed = line.trim_end_matches(['\n', '\r']);
    if trimmed.trim().is_empty() {
        return Line::Forward(line.to_owned());
    }
    let error = match readable(trimmed) {
        Ok(message) => {
            // rmcp answers a tools/call whose arguments are not an object with "method not found".
            let arguments = &message["params"]["arguments"];
            if message["method"] == "tools/call" && !arguments.is_null() && !arguments.is_object() {
                let id = message.get("id").cloned().unwrap_or(Value::Null);
                return Line::Answer(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32602, "message": "params.arguments must be a JSON object of the tool's input, not a string or array." } }).to_string());
            }
            // rmcp drops a request whose id is neither a string nor an integer it can hold.
            if let Some(id) = message.get("id")
                && !(id.is_string() || id.is_i64() || id.is_u64() || id.is_null())
            {
                return Line::Answer(json!({ "jsonrpc": "2.0", "id": Value::Null, "error": { "code": -32600, "message": "The request id must be a string or a whole number (at most 64 bits)." } }).to_string());
            }
            // Sent as read: a key written twice (which rmcp refuses without a reply) keeps its last value, as JSON readers do.
            return Line::Forward(format!("{message}\n"));
        }
        Err(error) => error,
    };
    let repaired = repair_surrogates(trimmed);
    if repaired != trimmed {
        if readable(&repaired).is_ok() {
            return Line::Forward(format!("{repaired}\n"));
        }
    }
    let message = if error.contains("recursion limit") {
        "The request is nested too deeply for the JSON reader (more than 128 levels). Underleaf documents allow nodes 100 deep; send deep content as Markdown (insertMarkdown) or in smaller parts.".to_owned()
    } else {
        format!("The request is not valid JSON ({error}). Send one JSON-RPC message per line.")
    };
    let id = top_level_id(trimmed).unwrap_or(Value::Null);
    Line::Answer(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32700, "message": message } }).to_string())
}

fn readable(line: &str) -> Result<Value, String> {
    let line = line.strip_prefix('\u{feff}').unwrap_or(line);
    serde_json::from_str::<Value>(line).map_err(|error| error.to_string())
}

/// Replaces `\uD800`–`\uDFFF` escapes that are not a proper high/low pair with `�`.
fn repair_surrogates(line: &str) -> String {
    let bytes = line.as_bytes();
    let mut out = String::with_capacity(line.len());
    let mut i = 0;
    let mut in_string = false;
    let hex_at = |at: usize| -> Option<u32> {
        let digits = line.get(at..at + 4)?;
        if digits.bytes().all(|b| b.is_ascii_hexdigit()) { u32::from_str_radix(digits, 16).ok() } else { None }
    };
    let escape_at = |at: usize| -> Option<u32> { if bytes.get(at) == Some(&b'\\') && bytes.get(at + 1) == Some(&b'u') { hex_at(at + 2) } else { None } };
    while i < bytes.len() {
        let b = bytes[i];
        if !in_string {
            if b == b'"' {
                in_string = true;
            }
            let next = i + utf8_len(b);
            out.push_str(&line[i..next]);
            i = next;
            continue;
        }
        match b {
            b'"' => {
                in_string = false;
                out.push('"');
                i += 1;
            }
            b'\\' if bytes.get(i + 1) == Some(&b'u') => match hex_at(i + 2) {
                Some(0xD800..=0xDBFF) if matches!(escape_at(i + 6), Some(0xDC00..=0xDFFF)) => {
                    out.push_str(&line[i..i + 12]);
                    i += 12;
                }
                Some(0xD800..=0xDFFF) => {
                    out.push_str("\\ufffd");
                    i += 6;
                }
                _ => {
                    out.push_str(&line[i..i + 2]);
                    i += 2;
                }
            },
            b'\\' => {
                let next = (i + 2).min(bytes.len());
                let next = next + bytes.get(i + 1).map_or(0, |&c| utf8_len(c) - 1);
                out.push_str(&line[i..next.min(bytes.len())]);
                i = next;
            }
            _ => {
                let next = i + utf8_len(b);
                out.push_str(&line[i..next]);
                i = next;
            }
        }
    }
    out
}

fn utf8_len(first: u8) -> usize {
    match first {
        0xF0..=0xFF => 4,
        0xE0..=0xEF => 3,
        0xC0..=0xDF => 2,
        _ => 1,
    }
}

/// Finds `"id": <number|string>` among the top-level keys of a JSON object, without reading
/// the rest of the line (which may be what failed to read).
fn top_level_id(line: &str) -> Option<Value> {
    let bytes = line.as_bytes();
    let mut depth = 0usize;
    let mut i = 0;
    let mut expect_key = false;
    while i < bytes.len() {
        match bytes[i] {
            b'{' | b'[' => {
                depth += 1;
                expect_key = bytes[i] == b'{' && depth == 1;
                i += 1;
            }
            b'}' | b']' => {
                depth = depth.saturating_sub(1);
                i += 1;
            }
            b',' => {
                expect_key = depth == 1;
                i += 1;
            }
            b'"' => {
                let start = i + 1;
                let mut j = start;
                while j < bytes.len() && bytes[j] != b'"' {
                    j += if bytes[j] == b'\\' { 2 } else { 1 };
                }
                let key = line.get(start..j.min(bytes.len()));
                i = j + 1;
                if depth == 1 && expect_key {
                    expect_key = false;
                    if key == Some("id") {
                        let rest = line.get(i..)?.trim_start();
                        let rest = rest.strip_prefix(':')?.trim_start();
                        let mut stream = serde_json::Deserializer::from_str(rest).into_iter::<Value>();
                        return match stream.next()? {
                            Ok(value @ (Value::Number(_) | Value::String(_))) => Some(value),
                            _ => None,
                        };
                    }
                }
            }
            _ => i += 1,
        }
    }
    None
}

/// The longest line rmcp reads (its `DEFAULT_MAX_LINE_LENGTH`); a longer one it answers with a bare "Invalid request".
const MAX_LINE: usize = 16 * 1024 * 1024;

/// Reads one line into `buf`, keeping at most `MAX_LINE` bytes of it; returns the line's full length.
async fn read_line_bounded<R: AsyncRead + Unpin>(reader: &mut BufReader<R>, buf: &mut Vec<u8>) -> std::io::Result<usize> {
    let mut total = 0;
    loop {
        let available = reader.fill_buf().await?;
        if available.is_empty() {
            return Ok(total);
        }
        let (take, done) = match available.iter().position(|&b| b == b'\n') {
            Some(at) => (at + 1, true),
            None => (available.len(), false),
        };
        let room = (MAX_LINE + 1).saturating_sub(buf.len());
        buf.extend_from_slice(&available[..take.min(room)]);
        total += take;
        reader.consume(take);
        if done {
            return Ok(total);
        }
    }
}

/// The answer to a line longer than rmcp reads, with its id when the start of the line names one.
fn too_large(prefix: &str, size: usize) -> Line {
    let id = top_level_id(prefix).unwrap_or(Value::Null);
    let message = format!(
        "The request is {:.1} MB; one message can carry at most {} MB. Send large content in parts (several insertMarkdown operations), or put images and files in the document's folder and add them by path.",
        size as f64 / 1_048_576.0,
        MAX_LINE / 1_048_576
    );
    Line::Answer(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32600, "message": message } }).to_string())
}

/// A request sent before `initialize`: rmcp would answer with a confusing `_meta` error and close the
/// connection, so say what the client has to do first. Once `initialize` is seen, nothing is held back.
fn before_initialize(line: &str, initialized: &mut bool) -> Option<Line> {
    if *initialized {
        return None;
    }
    let message: Value = serde_json::from_str(line.trim().trim_start_matches('\u{feff}')).ok()?;
    let method = message.get("method").and_then(Value::as_str)?;
    if method == "initialize" {
        *initialized = true;
        return None;
    }
    let id = message.get("id")?;
    if method == "ping" {
        return Some(Line::Answer(json!({ "jsonrpc": "2.0", "id": id, "result": {} }).to_string()));
    }
    Some(Line::Answer(
        json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32002, "message": format!("The server is not initialized yet: send initialize first, then notifications/initialized, then {method}.") } }).to_string(),
    ))
}

/// Runs `serve` with a reader and writer that stand for stdin and stdout behind the guard.
pub fn guarded<I, O>(input: I, output: O) -> (impl AsyncRead + Send + Unpin + 'static, impl AsyncWrite + Send + Unpin + 'static)
where
    I: AsyncRead + Send + Unpin + 'static,
    O: AsyncWrite + Send + Unpin + 'static,
{
    let (server_in, mut feed) = tokio::io::duplex(1 << 20);
    let (server_out, from_server) = tokio::io::duplex(1 << 20);
    let (answers, mut answer_rx) = mpsc::unbounded_channel::<String>();

    tokio::spawn(async move {
        let mut reader = BufReader::new(input);
        let mut buf = Vec::new();
        let mut initialized = false;
        loop {
            buf.clear();
            let size = match read_line_bounded(&mut reader, &mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(size) => size,
            };
            let checked = if size > MAX_LINE {
                too_large(&String::from_utf8_lossy(&buf), size)
            } else {
                let line = String::from_utf8_lossy(&buf);
                match before_initialize(&line, &mut initialized) {
                    Some(answer) => answer,
                    None => check_line(&line),
                }
            };
            match checked {
                Line::Forward(line) => {
                    let mut line = line;
                    if !line.ends_with('\n') {
                        line.push('\n');
                    }
                    if feed.write_all(line.as_bytes()).await.is_err() {
                        break;
                    }
                }
                Line::Answer(answer) => {
                    if answers.send(answer).is_err() {
                        break;
                    }
                }
            }
        }
        let _ = feed.shutdown().await;
    });

    tokio::spawn(async move {
        let mut output = output;
        let mut lines = BufReader::new(from_server).lines();
        loop {
            let line = tokio::select! {
                line = lines.next_line() => match line { Ok(Some(line)) => line, _ => break },
                Some(answer) = answer_rx.recv() => answer,
            };
            if output.write_all(format!("{line}\n").as_bytes()).await.is_err() || output.flush().await.is_err() {
                break;
            }
        }
        let _ = output.shutdown().await;
    });

    (server_in, server_out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_for_initialize_first() {
        let mut initialized = false;
        let Some(Line::Answer(answer)) = before_initialize(r#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#, &mut initialized) else { panic!("not answered") };
        assert!(answer.contains("send initialize first"), "{answer}");
        assert_eq!(before_initialize(r#"{"jsonrpc":"2.0","id":2,"method":"ping"}"#, &mut initialized), Some(Line::Answer(r#"{"jsonrpc":"2.0","id":2,"result":{}}"#.into())));
        assert_eq!(before_initialize(r#"{"jsonrpc":"2.0","id":3,"method":"initialize","params":{}}"#, &mut initialized), None);
        assert_eq!(before_initialize(r#"{"jsonrpc":"2.0","id":4,"method":"tools/list"}"#, &mut initialized), None);
    }

    #[test]
    fn names_the_size_of_a_line_too_long_to_read() {
        let Line::Answer(answer) = too_large(r#"{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"x":"aaaa"#, 50 * 1_048_576) else { panic!() };
        let value: Value = serde_json::from_str(&answer).unwrap();
        assert_eq!(value["id"], 7);
        assert!(value["error"]["message"].as_str().unwrap().contains("50.0 MB"), "{answer}");
    }

    #[test]
    fn passes_good_lines() {
        let line = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n";
        assert_eq!(check_line(line), Line::Forward(line.to_owned()));
    }

    #[test]
    fn repairs_lone_surrogates_and_keeps_pairs() {
        let line = r#"{"jsonrpc":"2.0","id":2,"method":"x","params":{"t":"a\ud800b \ud83d\ude00 \udc00"}}"#;
        let Line::Forward(fixed) = check_line(line) else { panic!("not forwarded") };
        let value: Value = serde_json::from_str(&fixed).unwrap();
        assert_eq!(value["params"]["t"], "a\u{fffd}b 😀 \u{fffd}");
    }

    #[test]
    fn answers_unreadable_lines_with_their_id() {
        let line = r#"{"jsonrpc":"2.0","params":{"id":"inner"},"id":7,"method":"tools/call","x":{bad"#;
        let Line::Answer(answer) = check_line(line) else { panic!("not answered") };
        let value: Value = serde_json::from_str(&answer).unwrap();
        assert_eq!(value["id"], 7);
        assert_eq!(value["error"]["code"], -32700);
        let Line::Answer(answer) = check_line("{bad json") else { panic!("not answered") };
        assert_eq!(serde_json::from_str::<Value>(&answer).unwrap()["id"], Value::Null);
    }

    #[test]
    fn answers_odd_ids_and_reads_repeated_keys() {
        let Line::Answer(answer) = check_line(r#"{"jsonrpc":"2.0","id":{"a":1},"method":"ping"}"#) else { panic!() };
        assert_eq!(serde_json::from_str::<Value>(&answer).unwrap()["error"]["code"], -32600);
        let Line::Answer(_) = check_line(r#"{"jsonrpc":"2.0","id":123456789012345678901234567890,"method":"ping"}"#) else { panic!() };
        let Line::Forward(line) = check_line(r#"{"jsonrpc":"2.0","id":1,"method":"ping","method":"ping"}"#) else { panic!() };
        assert_eq!(line.matches("method").count(), 1);
    }

    #[test]
    fn answers_too_deep_requests() {
        let deep = format!(r#"{{"jsonrpc":"2.0","id":"d","method":"tools/call","params":{}{}}}"#, "[".repeat(200), "]".repeat(200));
        let Line::Answer(answer) = check_line(&deep) else { panic!("not answered") };
        let value: Value = serde_json::from_str(&answer).unwrap();
        assert_eq!(value["id"], "d");
        assert!(value["error"]["message"].as_str().unwrap().contains("nested too deeply"));
    }

    #[test]
    fn answers_tool_arguments_that_are_not_an_object() {
        let line = r#"{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"underleaf_read","arguments":"{}"}}"#;
        let Line::Answer(answer) = check_line(line) else { panic!("not answered") };
        let value: Value = serde_json::from_str(&answer).unwrap();
        assert_eq!((value["id"].clone(), value["error"]["code"].clone()), (json!(9), json!(-32602)));
    }
}
