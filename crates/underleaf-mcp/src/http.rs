//! Axum serves the browser editor. Configure Hyper directly to bound connections
//! and request headers and to release the listener promptly during a port handoff.
use std::net::TcpListener;
use std::time::Duration;

use axum::Router;
use axum::body::{Bytes, HttpBody, to_bytes};
use axum::extract::Request;
use axum::http::{StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use hyper::server::conn::http1;
use hyper_util::rt::{TokioIo, TokioTimer};
use hyper_util::service::TowerToHyperService;
use tokio::task::JoinSet;
use tokio::time::timeout;
use tokio_util::sync::CancellationToken;

const MAX_BODY: usize = 64 * 1024 * 1024;
const MAX_HEAD: usize = 64 * 1024;
const MAX_CONNECTIONS: usize = 256;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(20);
const DRAIN_TIMEOUT: Duration = Duration::from_secs(2);

pub type EditorRequest = axum::http::Request<Bytes>;

pub fn start(
    listener: TcpListener,
    stop: CancellationToken,
    app: Router,
) -> std::io::Result<()> {
    listener.set_nonblocking(true)?;
    let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build()?;
    let listener = {
        let _guard = runtime.enter();
        tokio::net::TcpListener::from_std(listener)?
    };
    let app = app.layer(middleware::from_fn(validate_request));
    std::thread::Builder::new().name("underleaf-editor-http".into()).spawn(move || {
        runtime.block_on(serve(listener, stop, app));
        // A filesystem operation that outlives connection drain can still finish.
        runtime.shutdown_background();
    })?;
    Ok(())
}

async fn serve(listener: tokio::net::TcpListener, stop: CancellationToken, app: Router) {
    let mut connections = JoinSet::new();
    let mut http = http1::Builder::new();
    http.timer(TokioTimer::new())
        .header_read_timeout(REQUEST_TIMEOUT)
        .max_headers(100)
        .max_buf_size(MAX_HEAD)
        .half_close(true);
    loop {
        tokio::select! {
            biased;
            _ = stop.cancelled() => break,
            _ = connections.join_next(), if !connections.is_empty() => {}
            socket = listener.accept(), if connections.len() < MAX_CONNECTIONS => {
                let Ok((socket, _)) = socket else {
                    tokio::select! {
                        _ = stop.cancelled() => break,
                        _ = tokio::time::sleep(Duration::from_millis(100)) => {}
                    }
                    continue;
                };
                let _ = socket.set_nodelay(true);
                let connection = http.serve_connection(TokioIo::new(socket), TowerToHyperService::new(app.clone()));
                let stop = stop.clone();
                connections.spawn(async move {
                    let mut connection = std::pin::pin!(connection);
                    tokio::select! {
                        _ = &mut connection => {}
                        _ = stop.cancelled() => {
                            connection.as_mut().graceful_shutdown();
                            let _ = timeout(DRAIN_TIMEOUT, connection).await;
                        }
                    }
                });
            }
        }
    }
    drop(listener);
    while connections.join_next().await.is_some() {}
}

async fn validate_request(request: Request, next: Next) -> Response {
    let headers = request.headers();
    if headers.values().any(|value| value.to_str().is_err())
        || [header::HOST, header::ORIGIN, header::HeaderName::from_static("x-underleaf-key")]
            .iter().any(|name| headers.get_all(name).iter().nth(1).is_some())
    {
        return StatusCode::BAD_REQUEST.into_response();
    }
    if request.body().size_hint().lower() > MAX_BODY as u64 {
        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
    }

    next.run(request).await
}

pub async fn read_body(request: Request) -> Result<EditorRequest, StatusCode> {
    let (parts, body) = request.into_parts();
    let bytes = match timeout(REQUEST_TIMEOUT, to_bytes(body, MAX_BODY)).await {
        Ok(Ok(bytes)) => bytes,
        Ok(Err(error)) => {
            use std::error::Error;
            return Err(if error.source().is_some_and(|e| e.is::<http_body_util::LengthLimitError>()) {
                StatusCode::PAYLOAD_TOO_LARGE
            } else {
                StatusCode::BAD_REQUEST
            });
        }
        Err(_) => return Err(StatusCode::REQUEST_TIMEOUT),
    };
    Ok(EditorRequest::from_parts(parts, bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::{Shutdown, TcpStream};

    fn exchange(request: &[u8]) -> String {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let address = listener.local_addr().unwrap();
        let stop = CancellationToken::new();
        let app = Router::new().fallback(|request: Request| async {
            let request = match read_body(request).await {
                Ok(request) => request,
                Err(status) => return status.into_response(),
            };
            format!("{} {} {}", request.method(), request.uri(), String::from_utf8_lossy(request.body())).into_response()
        });
        start(listener, stop.clone(), app).unwrap();
        let mut stream = TcpStream::connect(address).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        stream.write_all(request).unwrap();
        stream.shutdown(Shutdown::Write).unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        stop.cancel();
        answer
    }

    #[test]
    fn serves_multiple_requests_on_one_connection() {
        let answer = exchange(b"GET /a HTTP/1.1\r\nHost: localhost\r\n\r\nPOST /b HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n3\r\nabc\r\n0\r\n\r\n");
        assert_eq!(answer.matches("HTTP/1.1 200").count(), 2, "{answer}");
        assert!(answer.contains("GET /a ") && answer.ends_with("POST /b abc"), "{answer}");
    }

    #[test]
    fn head_returns_length_without_a_body() {
        let answer = exchange(b"HEAD /a HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
        assert!(answer.starts_with("HTTP/1.1 200"), "{answer}");
        assert!(answer.contains("content-length: 8\r\n"), "{answer}");
        assert!(answer.ends_with("\r\n\r\n"), "{answer}");
    }

    #[test]
    fn enforces_request_limits_and_unambiguous_editor_headers() {
        let body = format!("POST / HTTP/1.1\r\nHost: localhost\r\nContent-Length: {}\r\n\r\n", MAX_BODY + 1);
        assert!(exchange(body.as_bytes()).starts_with("HTTP/1.1 413"));
        let head = format!("GET / HTTP/1.1\r\nHost: localhost\r\nX-Long: {}\r\n\r\n", "a".repeat(2 * MAX_HEAD));
        assert!(exchange(head.as_bytes()).starts_with("HTTP/1.1 431"));
        let duplicate = b"GET / HTTP/1.1\r\nHost: localhost\r\nX-Underleaf-Key: a\r\nX-Underleaf-Key: b\r\n\r\n";
        assert!(exchange(duplicate).starts_with("HTTP/1.1 400"));
    }

    #[test]
    fn stops_listening_and_drains_an_idle_browser_connection() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let address = listener.local_addr().unwrap();
        let stop = CancellationToken::new();
        start(listener, stop.clone(), Router::new().fallback(|| async { StatusCode::NO_CONTENT })).unwrap();
        let mut socket = TcpStream::connect(address).unwrap();
        socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        socket.write_all(b"GET / HTTP/1.1\r\nHost: localhost\r\n\r\n").unwrap();
        let mut reader = BufReader::new(socket);
        let mut line = String::new();
        reader.read_line(&mut line).unwrap();
        assert!(line.starts_with("HTTP/1.1 204"), "{line}");
        stop.cancel();
        reader.read_to_string(&mut String::new()).unwrap();
        assert!(crate::editor_lasting::bind_after_handoff(address.port()).is_some());
    }
}
