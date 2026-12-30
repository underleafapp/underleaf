//! Bounded request framing for the browser sign-in callback.
use std::io::{BufRead, BufReader};
use std::net::TcpStream;
use std::time::{Duration, Instant};

/// Each refill gets the remainder of one time budget.
pub fn read_head(reader: &mut BufReader<TcpStream>, limit: usize, timeout: Duration) -> Option<Vec<u8>> {
    let deadline = Instant::now() + timeout;
    let mut head = Vec::new();
    let mut start = 0;
    let mut leading = true;
    while head.len() < limit {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return None;
        }
        reader.get_ref().set_read_timeout(Some(remaining)).ok()?;
        let bytes = reader.fill_buf().ok()?;
        if bytes.is_empty() || Instant::now() >= deadline {
            return None;
        }
        let count = bytes.len().min(limit - head.len());
        for (i, &byte) in bytes[..count].iter().enumerate() {
            head.push(byte);
            if byte != b'\n' {
                continue;
            }
            let blank = matches!(&head[start..], b"\r\n" | b"\n");
            if blank && !leading {
                reader.consume(i + 1);
                return Some(head);
            }
            leading &= blank;
            start = head.len();
        }
        reader.consume(count);
    }
    None
}
