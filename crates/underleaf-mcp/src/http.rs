//! A small HTTP/1.1 server for `underleaf open` (editor_server.rs): one thread per connection,
//! keep-alive, bodies by Content-Length or chunked. It serves one person's browser on 127.0.0.1, so it
//! needs nothing more, and every response is written whole with its length. A request's head is
//! bounded in size and time, and so is the number of connections held at once.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use underleaf_engine::loopback::{read_error, read_head};

/// The largest body a request may carry (an image pasted into the editor, as base64).
const MAX_BODY: usize = 64 * 1024 * 1024;
/// A connection with no request for this long is closed (the browser opens another when it needs one).
const IDLE: Duration = Duration::from_secs(120);
/// A request's line and headers must arrive within this long once it has begun.
const HEAD_TIME: Duration = Duration::from_secs(20);
/// The most bytes a request's line and headers may take.
const MAX_HEAD: usize = 64 * 1024;
/// The most connections served at once; more are refused (a page needs a handful).
const MAX_CONNECTIONS: usize = 256;

pub struct Request {
    pub method: String,
    /// The path and query, as sent.
    pub target: String,
    headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    /// The first header with this name (names ignore case).
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(n, _)| n.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }

    pub fn headers_named<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a str> + 'a {
        self.headers.iter().filter(move |(n, _)| n.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }
}

pub struct Response {
    status: u16,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl Response {
    pub fn new(status: u16, body: Vec<u8>) -> Response {
        Response { status, headers: vec![], body }
    }

    pub fn header(mut self, name: &str, value: &str) -> Response {
        // A value never carries a line break into the response.
        let value: String = value.chars().filter(|c| *c != '\r' && *c != '\n').collect();
        self.headers.push((name.to_string(), value));
        self
    }
}

/// Answers every connection to `listener` with `handler`, each on a thread of its own, until `stop` is set: then the listener is closed (once one more connection wakes the
/// loop) and every connection closes after the response it is writing, so the port is free for another.
pub fn serve_until(listener: TcpListener, stop: Arc<AtomicBool>, handler: impl Fn(&Request) -> Response + Send + Sync + 'static) {
    let handler = Arc::new(handler);
    let open = Arc::new(AtomicUsize::new(0));
    for mut stream in listener.incoming().flatten() {
        if stop.load(Ordering::SeqCst) {
            break;
        }
        if open.fetch_add(1, Ordering::SeqCst) >= MAX_CONNECTIONS {
            open.fetch_sub(1, Ordering::SeqCst);
            let _ = stream.set_write_timeout(Some(Duration::from_secs(1)));
            let _ = write_response(&mut stream, "GET", Response::new(503, b"Too many connections.".to_vec()), false);
            continue;
        }
        let (handler, open, stop) = (handler.clone(), open.clone(), stop.clone());
        std::thread::spawn(move || {
            let _ = connection(stream, &*handler, &stop);
            open.fetch_sub(1, Ordering::SeqCst);
        });
    }
}

fn connection(stream: TcpStream, handler: &dyn Fn(&Request) -> Response, stop: &AtomicBool) -> std::io::Result<()> {
    let _ = stream.set_nodelay(true);
    let mut reader = BufReader::new(stream);
    loop {
        reader.get_ref().set_read_timeout(Some(IDLE))?;
        if reader.fill_buf()?.is_empty() {
            return Ok(());
        }
        let (request, persistent) = match read_request(&mut reader) {
            Ok(request) => request,
            Err(status) => {
                write_response(reader.get_mut(), "GET", Response::new(status, vec![]), false)?;
                return Ok(());
            }
        };
        let response = handler(&request);
        // Once stopped, the browser opens a new connection, which reaches whoever has the port now.
        let keep_alive = persistent && !stop.load(Ordering::SeqCst);
        write_response(reader.get_mut(), &request.method, response, keep_alive)?;
        if !keep_alive {
            return Ok(());
        }
    }
}

fn parse_error(error: httparse::Error) -> u16 {
    if error == httparse::Error::TooManyHeaders { 431 } else { 400 }
}

fn read_request(reader: &mut BufReader<TcpStream>) -> Result<(Request, bool), u16> {
    let head = read_head(reader, MAX_HEAD, HEAD_TIME, false)?;
    let mut slots = [httparse::EMPTY_HEADER; 100];
    let mut parsed = httparse::Request::new(&mut slots);
    if parsed.parse(&head).map_err(parse_error)?.is_partial() {
        return Err(400);
    }
    let mut headers = Vec::with_capacity(parsed.headers.len());
    for header in parsed.headers.iter() {
        let value = std::str::from_utf8(header.value).map_err(|_| 400u16)?;
        headers.push((header.name.to_string(), value.to_string()));
    }
    let mut request = Request {
        method: parsed.method.ok_or(400u16)?.to_ascii_uppercase(),
        target: parsed.path.ok_or(400u16)?.to_string(),
        headers,
        body: vec![],
    };
    // A single interpretation of routing, authorization and body length on a shared connection.
    for name in ["Host", "Origin", "X-Underleaf-Key", "Content-Length", "Transfer-Encoding"] {
        if request.headers_named(name).nth(1).is_some() {
            return Err(400);
        }
    }
    reader.get_ref().set_read_timeout(Some(HEAD_TIME)).map_err(read_error)?;
    match (request.header("Transfer-Encoding"), request.header("Content-Length")) {
        (Some(encoding), None) if encoding.eq_ignore_ascii_case("chunked") => request.body = read_chunked(reader)?,
        (Some(_), _) => return Err(400),
        (None, Some(length)) => {
            if !length.bytes().all(|b| b.is_ascii_digit()) {
                return Err(400);
            }
            let length = length.parse::<usize>().map_err(|_| 400u16)?;
            if length > MAX_BODY {
                return Err(413);
            }
            request.body.resize(length, 0);
            reader.read_exact(&mut request.body).map_err(read_error)?;
        }
        (None, None) => {}
    }
    // HTTP/1.0 clients expect EOF unless they explicitly request persistence.
    let connection = |token: &str| request.headers_named("Connection").flat_map(|v| v.split(',')).any(|v| v.trim().eq_ignore_ascii_case(token));
    let persistent = (parsed.version == Some(1) || connection("keep-alive")) && !connection("close");
    Ok((request, persistent))
}

/// A chunked body (`Transfer-Encoding: chunked`), as fetch sends a streamed one.
fn read_chunked(reader: &mut BufReader<TcpStream>) -> Result<Vec<u8>, u16> {
    let mut body = Vec::new();
    let mut size = Vec::new();
    loop {
        size.clear();
        reader.by_ref().take(1024).read_until(b'\n', &mut size).map_err(read_error)?;
        // httparse also accepts an empty size as zero. Require at least one hex digit.
        if !size.first().is_some_and(u8::is_ascii_hexdigit) {
            return Err(400);
        }
        let Ok(httparse::Status::Complete((_, length))) = httparse::parse_chunk_size(&size) else { return Err(400) };
        if length > (MAX_BODY - body.len()) as u64 {
            return Err(413);
        }
        if length == 0 {
            let trailers = read_head(reader, MAX_HEAD, HEAD_TIME, true)?;
            if httparse::parse_headers(&trailers, &mut [httparse::EMPTY_HEADER; 100]).map_err(parse_error)?.is_partial() {
                return Err(400);
            }
            return Ok(body);
        }
        let start = body.len();
        body.resize(start + length as usize, 0);
        reader.read_exact(&mut body[start..]).map_err(read_error)?;
        let mut end = [0u8; 2];
        reader.read_exact(&mut end).map_err(read_error)?;
        if &end != b"\r\n" {
            return Err(400);
        }
    }
}

fn write_response(writer: &mut TcpStream, method: &str, response: Response, keep_alive: bool) -> std::io::Result<()> {
    let status = http::StatusCode::from_u16(response.status).unwrap_or(http::StatusCode::INTERNAL_SERVER_ERROR);
    let mut head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\n", response.body.len());
    head.push_str(if keep_alive { "Connection: keep-alive\r\n" } else { "Connection: close\r\n" });
    for (name, value) in &response.headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    writer.write_all(head.as_bytes())?;
    if method != "HEAD" {
        writer.write_all(&response.body)?;
    }
    writer.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn serve(listener: TcpListener, handler: impl Fn(&Request) -> Response + Send + Sync + 'static) {
        serve_until(listener, Arc::new(AtomicBool::new(false)), handler)
    }

    #[test]
    fn requests_are_answered_on_one_connection_in_turn() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || serve(listener, |request| Response::new(200, format!("{} {} {}", request.method, request.target, request.body.len()).into_bytes())));
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.write_all(b"GET /a HTTP/1.1\r\nHost: x\r\n\r\nPOST /b HTTP/1.1\r\nHost: x\r\nContent-Length: 3\r\n\r\nabcGET /c HTTP/1.1\r\nConnection: close\r\n\r\n").unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        assert!(answer.contains("GET /a 0"), "{answer}");
        assert!(answer.contains("POST /b 3"), "{answer}");
        assert!(answer.ends_with("GET /c 0"), "{answer}");
        assert!(answer.contains("Connection: close"));
    }

    fn exchange(request: &[u8]) -> String {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            let stream = listener.accept().unwrap().0;
            let _ = connection(stream, &|request| Response::new(200, request.body.clone()), &AtomicBool::new(false));
        });
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.write_all(request).unwrap();
        let _ = stream.shutdown(std::net::Shutdown::Write);
        let mut answer = String::new();
        let _ = stream.read_to_string(&mut answer);
        answer
    }

    #[test]
    fn persistence_depends_on_the_request_version_and_connection_tokens() {
        assert!(exchange(b"GET / HTTP/1.0\r\n\r\n").contains("Connection: close"));
        assert!(exchange(b"GET / HTTP/1.0\r\nConnection: Keep-Alive\r\n\r\n").contains("Connection: keep-alive"));
        assert!(exchange(b"GET / HTTP/1.1\r\nConnection: keep-alive, close\r\n\r\n").contains("Connection: close"));
    }

    #[test]
    fn chunked_bodies_are_read_and_smuggling_is_refused() {
        let answer = exchange(b"POST /a HTTP/1.1\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n3\r\nabc\r\n2;x=1\r\nde\r\n0\r\n\r\n");
        assert!(answer.starts_with("HTTP/1.1 200") && answer.ends_with("abcde"), "{answer}");
        let answer = exchange(b"POST /a HTTP/1.1\r\nTransfer-Encoding: chunked\r\nContent-Length: 3\r\n\r\n0\r\n\r\n");
        assert!(answer.starts_with("HTTP/1.1 400"), "{answer}");
    }

    #[test]
    fn invalid_or_ambiguous_headers_are_refused() {
        for headers in [
            "Content-Length: 0\r\ncontent-length: 1",
            "Transfer-Encoding: chunked\r\nTransfer-Encoding: gzip",
            "Content-Length: +0",
            "Host: localhost\r\nHost: example.com",
            "Origin: http://localhost\r\norigin: https://example.com",
            "Content-Length : 0",
        ] {
            let answer = exchange(format!("POST / HTTP/1.1\r\n{headers}\r\n\r\n").as_bytes());
            assert!(answer.starts_with("HTTP/1.1 400"), "{headers}: {answer}");
        }
    }

    #[test]
    fn chunk_sizes_and_trailers_are_bounded() {
        let post = |chunks: &str| exchange(format!("POST / HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n{chunks}").as_bytes());
        assert!(post("1\r\na\r\nffffffffffffffff\r\n").starts_with("HTTP/1.1 413"));
        assert!(post("\r\n\r\n").starts_with("HTTP/1.1 400"));
        assert!(post("0\r\n").starts_with("HTTP/1.1 400"));
        assert!(post(&format!("0\r\nX: {}\r\n\r\n", "a".repeat(MAX_HEAD))).starts_with("HTTP/1.1 431"));
        let answer = post("0\r\nX: trailer\r\n\r\n\r\nPOST / HTTP/1.1\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok");
        assert_eq!(answer.matches("HTTP/1.1 200").count(), 2, "{answer}");
        assert!(answer.ends_with("ok"));
    }

    #[test]
    fn a_huge_head_is_refused() {
        let mut request = b"GET / HTTP/1.1\r\nX: ".to_vec();
        request.extend(std::iter::repeat_n(b'a', 200_000));
        request.extend(b"\r\n\r\n");
        assert!(exchange(&request).starts_with("HTTP/1.1 431"));
    }

    #[test]
    fn header_values_cannot_split_the_response() {
        let response = Response::new(200, vec![]).header("Location", "/a\r\nSet-Cookie: x=1");
        assert_eq!(response.headers[0].1, "/aSet-Cookie: x=1");
    }
}
