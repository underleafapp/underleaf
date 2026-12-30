//! Framing for the local editor and the browser sign-in callback.
use std::io::{BufRead, BufReader};
use std::net::TcpStream;
use std::time::{Duration, Instant};

pub fn read_error(error: std::io::Error) -> u16 {
    match error.kind() {
        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut => 408,
        _ => 400,
    }
}

/// Leave body bytes and pipelined requests buffered for the next read. Only a request
/// can have leading empty lines. Each refill gets the remainder of one time budget.
pub fn read_head(reader: &mut BufReader<TcpStream>, limit: usize, timeout: Duration, trailers: bool) -> Result<Vec<u8>, u16> {
    let deadline = Instant::now() + timeout;
    let mut head = Vec::new();
    let mut start = 0;
    let mut leading = !trailers;
    while head.len() < limit {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(408);
        }
        reader.get_ref().set_read_timeout(Some(remaining)).map_err(read_error)?;
        let bytes = reader.fill_buf().map_err(read_error)?;
        if Instant::now() >= deadline {
            return Err(408);
        }
        if bytes.is_empty() {
            return Err(400);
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
                return Ok(head);
            }
            leading &= blank;
            start = head.len();
        }
        reader.consume(count);
    }
    Err(431)
}
