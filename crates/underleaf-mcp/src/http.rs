//! A small HTTP/1.1 server for `underleaf open` (editor_server.rs): one thread per connection,
//! keep-alive, bodies by Content-Length or chunked. It serves one person's browser on 127.0.0.1, so it
//! needs nothing more, and every response is written whole with its length. A request's head is
//! bounded in size and time, and so is the number of connections held at once.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// The largest body a request may carry (an image pasted into the editor, as base64).
const MAX_BODY: usize = 64 * 1024 * 1024;
/// A connection with no request for this long is closed (the browser opens another when it needs one).
const IDLE: Duration = Duration::from_secs(120);
/// A request's line and headers must arrive within this long once it has begun.
const HEAD_TIME: Duration = Duration::from_secs(20);
/// The most bytes a request's line and headers may take.
const MAX_HEAD: u64 = 64 * 1024;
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

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        302 => "Found",
        400 => "Bad Request",
        408 => "Request Timeout",
        431 => "Request Header Fields Too Large",
        503 => "Service Unavailable",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        413 => "Payload Too Large",
        _ => "Error",
    }
}

/// Answers every connection to `listener` with `handler`, each on a thread of its own.
pub fn serve(listener: TcpListener, handler: impl Fn(&Request) -> Response + Send + Sync + 'static) {
    serve_until(listener, Arc::new(AtomicBool::new(false)), handler)
}

/// The same, until `stop` is set: then the listener is closed (once one more connection wakes the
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
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut writer = stream;
    loop {
        let Some(request) = read_request(&mut reader)? else { return Ok(()) };
        let request = match request {
            Ok(request) => request,
            Err(status) => {
                write_response(&mut writer, "GET", Response::new(status, vec![]), false)?;
                return Ok(());
            }
        };
        let response = handler(&request);
        // Once stopped, the browser opens a new connection, which reaches whoever has the port now.
        let keep_alive = !request.header("Connection").is_some_and(|c| c.eq_ignore_ascii_case("close")) && !stop.load(Ordering::SeqCst);
        write_response(&mut writer, &request.method, response, keep_alive)?;
        if !keep_alive {
            return Ok(());
        }
    }
}

/// One line of a request's head, counted against `budget`; `None` when the browser closed the connection.
fn head_line(reader: &mut BufReader<TcpStream>, budget: &mut u64, started: Instant) -> std::io::Result<Option<Result<String, u16>>> {
    let mut line = Vec::new();
    let read = reader.by_ref().take(*budget).read_until(b'\n', &mut line)?;
    if read == 0 {
        return Ok(if *budget == 0 { Some(Err(431)) } else { None });
    }
    *budget -= read as u64;
    if !line.ends_with(b"\n") {
        // The connection closed mid-line, or the head outgrew its budget.
        return Ok(if *budget == 0 { Some(Err(431)) } else { None });
    }
    if started.elapsed() > HEAD_TIME {
        return Ok(Some(Err(408)));
    }
    Ok(Some(String::from_utf8(line).map_err(|_| 400)))
}

/// The next request, `None` when the browser closed the connection, or the status to refuse it with.
fn read_request(reader: &mut BufReader<TcpStream>) -> std::io::Result<Option<Result<Request, u16>>> {
    let mut budget = MAX_HEAD;
    let mut started;
    // Browsers may send an empty line between requests.
    let line = loop {
        reader.get_ref().set_read_timeout(Some(IDLE))?;
        if reader.fill_buf()?.is_empty() {
            return Ok(None);
        }
        // A request has begun: its head must arrive soon.
        started = Instant::now();
        reader.get_ref().set_read_timeout(Some(HEAD_TIME))?;
        match head_line(reader, &mut budget, started)? {
            None => return Ok(None),
            Some(Err(status)) => return Ok(Some(Err(status))),
            Some(Ok(line)) if line.trim().is_empty() => continue,
            Some(Ok(line)) => break line,
        }
    };
    let mut parts = line.split_whitespace();
    let (Some(method), Some(target)) = (parts.next(), parts.next()) else { return Ok(Some(Err(400))) };
    let (method, target) = (method.to_ascii_uppercase(), target.to_string());
    let mut headers = vec![];
    loop {
        let header = match head_line(reader, &mut budget, started)? {
            None => return Ok(None),
            Some(Err(status)) => return Ok(Some(Err(status))),
            Some(Ok(header)) => header,
        };
        let header = header.trim_end_matches(['\r', '\n']);
        if header.is_empty() {
            break;
        }
        if headers.len() > 100 {
            return Ok(Some(Err(431)));
        }
        if let Some((name, value)) = header.split_once(':') {
            headers.push((name.trim().to_string(), value.trim().to_string()));
        }
    }
    let mut request = Request { method, target, headers, body: vec![] };
    if let Some(encoding) = request.header("Transfer-Encoding") {
        // Both lengths at once could smuggle a second request; only plain chunked bodies are read.
        if request.header("Content-Length").is_some() || !encoding.eq_ignore_ascii_case("chunked") {
            return Ok(Some(Err(400)));
        }
        return Ok(Some(match read_chunked(reader)? {
            Ok(body) => Ok(Request { body, ..request }),
            Err(status) => Err(status),
        }));
    }
    let Ok(length) = request.header("Content-Length").map_or(Ok(0), |l| l.trim().parse::<usize>()) else { return Ok(Some(Err(400))) };
    if length > MAX_BODY {
        return Ok(Some(Err(413)));
    }
    request.body = vec![0; length];
    reader.read_exact(&mut request.body)?;
    Ok(Some(Ok(request)))
}

/// A chunked body (`Transfer-Encoding: chunked`), as fetch sends a streamed one.
fn read_chunked(reader: &mut BufReader<TcpStream>) -> std::io::Result<Result<Vec<u8>, u16>> {
    let mut body = Vec::new();
    loop {
        let mut size = String::new();
        reader.by_ref().take(1024).read_line(&mut size)?;
        let Ok(length) = usize::from_str_radix(size.trim().split(';').next().unwrap_or("").trim(), 16) else { return Ok(Err(400)) };
        if body.len() + length > MAX_BODY {
            return Ok(Err(413));
        }
        if length == 0 {
            // Trailers, up to the empty line.
            loop {
                let mut trailer = String::new();
                if reader.by_ref().take(8192).read_line(&mut trailer)? == 0 || trailer.trim().is_empty() {
                    return Ok(Ok(body));
                }
            }
        }
        let start = body.len();
        body.resize(start + length, 0);
        reader.read_exact(&mut body[start..])?;
        let mut end = [0u8; 2];
        reader.read_exact(&mut end)?;
        if &end != b"\r\n" {
            return Ok(Err(400));
        }
    }
}

fn write_response(writer: &mut TcpStream, method: &str, response: Response, keep_alive: bool) -> std::io::Result<()> {
    let mut head = format!("HTTP/1.1 {} {}\r\nContent-Length: {}\r\n", response.status, reason(response.status), response.body.len());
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
        std::thread::spawn(move || serve(listener, |request| Response::new(200, request.body.clone())));
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.write_all(request).unwrap();
        let mut answer = String::new();
        let _ = stream.read_to_string(&mut answer);
        answer
    }

    #[test]
    fn chunked_bodies_are_read_and_smuggling_is_refused() {
        let answer = exchange(b"POST /a HTTP/1.1\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n3\r\nabc\r\n2;x=1\r\nde\r\n0\r\n\r\n");
        assert!(answer.starts_with("HTTP/1.1 200") && answer.ends_with("abcde"), "{answer}");
        let answer = exchange(b"POST /a HTTP/1.1\r\nTransfer-Encoding: chunked\r\nContent-Length: 3\r\n\r\n0\r\n\r\n");
        assert!(answer.starts_with("HTTP/1.1 400"), "{answer}");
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
