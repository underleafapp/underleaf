//! A small HTTP/1.1 server for `underleaf open` (editor_server.rs): one thread per connection,
//! keep-alive, bodies by Content-Length only. It serves one person's browser on 127.0.0.1, so it
//! needs nothing more, and every response is written whole with its length.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;
use std::time::Duration;

/// The largest body a request may carry (an image pasted into the editor, as base64).
const MAX_BODY: usize = 64 * 1024 * 1024;
/// A connection with no request for this long is closed (the browser opens another when it needs one).
const IDLE: Duration = Duration::from_secs(120);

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
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        413 => "Payload Too Large",
        _ => "Error",
    }
}

/// Answers every connection to `listener` with `handler`, each on a thread of its own.
pub fn serve(listener: TcpListener, handler: impl Fn(&Request) -> Response + Send + Sync + 'static) {
    let handler = Arc::new(handler);
    for stream in listener.incoming().flatten() {
        let handler = handler.clone();
        std::thread::spawn(move || {
            let _ = connection(stream, &*handler);
        });
    }
}

fn connection(stream: TcpStream, handler: &dyn Fn(&Request) -> Response) -> std::io::Result<()> {
    stream.set_read_timeout(Some(IDLE))?;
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
        let keep_alive = !request.header("Connection").is_some_and(|c| c.eq_ignore_ascii_case("close"));
        let response = handler(&request);
        write_response(&mut writer, &request.method, response, keep_alive)?;
        if !keep_alive {
            return Ok(());
        }
    }
}

/// The next request, `None` when the browser closed the connection, or the status to refuse it with.
fn read_request(reader: &mut BufReader<TcpStream>) -> std::io::Result<Option<Result<Request, u16>>> {
    let mut line = String::new();
    // Browsers may send an empty line between requests.
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            return Ok(None);
        }
        if !line.trim().is_empty() {
            break;
        }
    }
    let mut parts = line.split_whitespace();
    let (Some(method), Some(target)) = (parts.next(), parts.next()) else { return Ok(Some(Err(400))) };
    let (method, target) = (method.to_ascii_uppercase(), target.to_string());
    let mut headers = vec![];
    loop {
        let mut header = String::new();
        if reader.read_line(&mut header)? == 0 {
            return Ok(None);
        }
        let header = header.trim_end_matches(['\r', '\n']);
        if header.is_empty() {
            break;
        }
        if headers.len() > 100 {
            return Ok(Some(Err(400)));
        }
        if let Some((name, value)) = header.split_once(':') {
            headers.push((name.trim().to_string(), value.trim().to_string()));
        }
    }
    let mut request = Request { method, target, headers, body: vec![] };
    if request.header("Transfer-Encoding").is_some() {
        return Ok(Some(Err(400)));
    }
    let length = request.header("Content-Length").and_then(|l| l.parse::<usize>().ok()).unwrap_or(0);
    if length > MAX_BODY {
        return Ok(Some(Err(413)));
    }
    request.body = vec![0; length];
    reader.read_exact(&mut request.body)?;
    Ok(Some(Ok(request)))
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

    #[test]
    fn header_values_cannot_split_the_response() {
        let response = Response::new(200, vec![]).header("Location", "/a\r\nSet-Cookie: x=1");
        assert_eq!(response.headers[0].1, "/aSet-Cookie: x=1");
    }
}
