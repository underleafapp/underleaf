//! Accounts and share links, from the app, the command line and the MCP server alike.
//!
//! Signing in opens Google's page on underleaf.xyz in the browser; the site sends a token back to a one-time loopback
//! address here (as `gh auth login` does), kept in `<config>/account.json`. Sharing copies the document, its pictures
//! inlined as data URLs, to underleaf.xyz, which answers with a link anyone can read (packages/accounts). Sharing the
//! same file again updates that link (`<config>/shares.json` remembers which link each file has).
//! `UNDERLEAF_SHARE_URL` points at another server (a local `cf dev` in worker/).

use std::collections::BTreeMap;
use std::io::{BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use underleaf_store::io::FileLock;

use crate::locations::config_dir;

const DEFAULT_SERVER: &str = "https://underleaf.xyz";
/// The server refuses more (packages/accounts/src/limits.ts).
pub const MAX_SHARE_BYTES: usize = 25 * 1024 * 1024;
const SIGN_IN_WAIT: Duration = Duration::from_secs(5 * 60);

pub fn server() -> String {
    std::env::var("UNDERLEAF_SHARE_URL").ok().filter(|s| !s.trim().is_empty()).unwrap_or_else(|| DEFAULT_SERVER.into()).trim_end_matches('/').to_string()
}

#[derive(Serialize, Deserialize, Clone)]
struct Account {
    server: String,
    token: String,
    email: String,
    name: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
struct ShareRecord {
    id: String,
    url: String,
    server: String,
    /// The account (its e-mail) that made the link: only it can update or turn it off.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    owner: Option<String>,
    /// The document the link was made from. Another document that later takes the same path does not get the link.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    document: Option<String>,
}

/// The id written in the document at `path`, if it can be read.
fn document_id(path: &Path) -> Option<String> {
    let value: Value = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
    value.get("id").and_then(Value::as_str).map(str::to_string)
}

/// Whether `record`, kept for `path`, was made from the document that is there now.
fn belongs(record: &ShareRecord, path: &Path) -> bool {
    record.document.as_ref().is_none_or(|id| document_id(path).as_ref() == Some(id))
}

/// The link of the document at `path`, on this server.
fn record_for(path: &Path) -> Option<ShareRecord> {
    read_shares().get(&file_key(path)).filter(|r| r.server == server() && belongs(r, path)).cloned()
}

/// The ids of the links made from any of `paths`, by path: what the home screen marks as shared.
pub(crate) fn links_of(paths: &[PathBuf]) -> Vec<Option<String>> {
    let shares = read_shares();
    let server = server();
    paths
        .iter()
        .map(|path| {
            if shares.is_empty() {
                return None;
            }
            shares.get(&file_key(path)).filter(|r| r.server == server && belongs(r, path)).map(|r| r.id.clone())
        })
        .collect()
}

/// A document about to be deleted: its link stays in the account's list, tied to this document only, so a new
/// document with the same name does not take it over.
pub(crate) fn deleting(path: &Path) {
    let key = file_key(path);
    if !read_shares().get(&key).is_some_and(|r| r.document.is_none()) {
        return;
    }
    let id = document_id(path);
    let _ = update_shares(|shares| {
        if let Some(record) = shares.get_mut(&key) {
            record.document = id;
        }
    });
}

/// Another account can't change a link, and the server answers it as if the link were gone: say so instead.
fn check_owner(record: &ShareRecord, account: &Account) -> Result<(), String> {
    match &record.owner {
        Some(owner) if owner != &account.email => Err(format!(
            "This document's link was made by {owner}, and you are signed in as {}. Sign in as {owner} to update it or turn it off (underleaf login, or Share in the app).",
            account.email
        )),
        _ => Ok(()),
    }
}

fn account_file() -> PathBuf {
    config_dir().join("account.json")
}

fn shares_file() -> PathBuf {
    config_dir().join("shares.json")
}

/// Written so only this person can read it: the token signs in as them.
fn write_private(path: &Path, bytes: &[u8]) -> Result<(), String> {
    std::fs::create_dir_all(path.parent().unwrap_or(Path::new("."))).map_err(|e| e.to_string())?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "file".into());
    let temporary = path.with_file_name(format!(".{name}.tmp.{}", uuid::Uuid::new_v4().simple()));
    let written = (|| -> Result<(), String> {
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&temporary).map_err(|e| e.to_string())?;
        file.write_all(bytes).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        Ok(())
    })();
    if let Err(error) = written {
        let _ = std::fs::remove_file(&temporary);
        return Err(error);
    }
    if let Err(error) = std::fs::rename(&temporary, path) {
        let _ = std::fs::remove_file(&temporary);
        return Err(error.to_string());
    }
    Ok(())
}

fn read_account() -> Option<Account> {
    let account: Account = serde_json::from_slice(&std::fs::read(account_file()).ok()?).ok()?;
    // A sign-in to another server (a test one) does not count here.
    (account.server == server()).then_some(account)
}

fn read_shares() -> BTreeMap<String, ShareRecord> {
    std::fs::read(shares_file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn write_shares(shares: &BTreeMap<String, ShareRecord>) -> Result<(), String> {
    write_private(&shares_file(), &serde_json::to_vec_pretty(shares).map_err(|e| e.to_string())?)
}

/// Changes the kept links under the lock on `shares.json`, held only while the file is read and written.
fn update_shares(change: impl FnOnce(&mut BTreeMap<String, ShareRecord>)) -> Result<(), String> {
    let _lock = FileLock::acquire(&shares_file()).map_err(|error| error.to_string())?;
    let mut shares = read_shares();
    change(&mut shares);
    write_shares(&shares)
}

/// One share or unshare of a file at a time, so two at once do not make two links. Other files are not held up.
fn document_lock(key: &str) -> Result<FileLock, String> {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(key.as_bytes());
    let name: String = digest.iter().take(8).map(|byte| format!("{byte:02x}")).collect();
    FileLock::acquire(&config_dir().join("share-locks").join(name)).map_err(|error| error.to_string())
}

pub(crate) fn file_key(path: &Path) -> String {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf()).to_string_lossy().into_owned()
}

/// A document renamed in the library keeps its link: `before` is its `file_key` from before the move.
pub(crate) fn moved(before: &str, now: &Path) {
    let after = file_key(now);
    if after == before || !read_shares().contains_key(before) {
        return;
    }
    if let Err(error) = update_shares(|shares| {
        rekey(shares, before, after);
    }) {
        eprintln!("underleaf: could not update share path after rename: {error}");
    }
}

fn rekey<T>(shares: &mut BTreeMap<String, T>, before: &str, after: String) {
    if let Some(record) = shares.remove(before) {
        shares.insert(after, record);
    }
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder().http_status_as_error(false).timeout_global(Some(Duration::from_secs(120))).build().into()
}

/// The server's own message for an error reply, or a plain one.
fn server_error(status: u16, body: &str) -> String {
    let message = serde_json::from_str::<Value>(body).ok().and_then(|v| v.pointer("/error/message").and_then(Value::as_str).map(str::to_string));
    match (status, message) {
        (401, _) => "Your Underleaf sign-in has ended. Sign in again to carry on: press Share in the app, or run underleaf login.".into(),
        (_, Some(message)) => message,
        (status, None) => format!("underleaf.xyz answered {status}."),
    }
}

struct RequestError {
    status: Option<u16>,
    message: String,
}

impl From<RequestError> for String {
    fn from(error: RequestError) -> Self {
        error.message
    }
}

fn call(method: &str, path: &str, token: Option<&str>, body: Option<&Value>) -> Result<Value, RequestError> {
    let encoded = match body {
        Some(value) => Some(serde_json::to_vec(value).map_err(|error| RequestError { status: None, message: error.to_string() })?),
        None => None,
    };
    call_bytes(method, path, token, encoded.as_deref())
}

fn call_bytes(method: &str, path: &str, token: Option<&str>, body: Option<&[u8]>) -> Result<Value, RequestError> {
    let url = format!("{}{path}", server());
    let agent = agent();
    let mut response = match (method, body) {
        ("GET" | "DELETE", _) => {
            let request = if method == "GET" { agent.get(&url) } else { agent.delete(&url) };
            let mut request = request.header("User-Agent", "underleaf-app");
            if let Some(token) = token {
                request = request.header("Authorization", &format!("Bearer {token}"));
            }
            request.call()
        }
        (method, body) => {
            let mut request = if method == "PUT" { agent.put(&url) } else { agent.post(&url) };
            request = request.header("User-Agent", "underleaf-app").header("Content-Type", "application/json");
            if let Some(token) = token {
                request = request.header("Authorization", &format!("Bearer {token}"));
            }
            request.send(body.unwrap_or(b"null"))
        }
    }
    .map_err(|error| RequestError { status: None, message: format!("Could not reach {}: {error}", server()) })?;
    let status = response.status().as_u16();
    let text = response.body_mut().with_config().limit(64 * 1024 * 1024).read_to_string().unwrap_or_default();
    if !(200..300).contains(&status) {
        // A sign-in the server no longer takes is forgotten, so the app offers to sign in again.
        if status == 401 && token.is_some() && read_account().is_some_and(|account| Some(account.token.as_str()) == token) {
            let _ = std::fs::remove_file(account_file());
        }
        return Err(RequestError { status: Some(status), message: server_error(status, &text) });
    }
    Ok(serde_json::from_str(&text).unwrap_or(Value::Null))
}

/// Who is signed in, without asking the server.
pub fn status() -> Value {
    match read_account() {
        Some(account) => json!({ "signedIn": true, "email": account.email, "name": account.name, "server": account.server }),
        None => json!({ "signedIn": false, "server": server() }),
    }
}

/// Opens Google's sign-in in the browser and waits (up to five minutes) for the site to send the token back.
/// `open` shows the address: the app's shell opens it, the command line prints it too.
pub fn sign_in(open: &dyn Fn(&str)) -> Result<Value, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("Could not listen for the sign-in: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let state = uuid::Uuid::new_v4().simple().to_string();
    open(&format!("{}/api/auth/google?app_port={port}&app_state={state}", server()));
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let started = Instant::now();
    let token = loop {
        if started.elapsed() > SIGN_IN_WAIT {
            return Err("Sign-in took longer than five minutes. Try again.".into());
        }
        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(outcome) = answer_callback(stream, &state) {
                    break outcome?;
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(e.to_string()),
        }
    };
    let me = call("GET", "/api/auth/me", Some(&token), None)?;
    let email = me.pointer("/user/email").and_then(Value::as_str).unwrap_or_default().to_string();
    let name = me.pointer("/user/name").and_then(Value::as_str).map(str::to_string);
    let account = Account { server: server(), token, email, name };
    write_private(&account_file(), &serde_json::to_vec_pretty(&account).map_err(|e| e.to_string())?)?;
    Ok(status())
}

/// One request to the loopback address: the sign-in's answer when it is `/callback` with our state, else nothing.
fn answer_callback(stream: TcpStream, state: &str) -> Option<Result<String, String>> {
    stream.set_nonblocking(false).ok()?;
    let mut reader = BufReader::new(stream);
    let head = crate::loopback::read_head(&mut reader, 16 * 1024, Duration::from_secs(5), false).ok()?;
    let mut headers = [httparse::EMPTY_HEADER; 100];
    let mut request = httparse::Request::new(&mut headers);
    if request.parse(&head).ok()?.is_partial() || request.method != Some("GET") {
        return None;
    }
    let query = request.path?.strip_prefix("/callback?")?;
    let mut stream = reader.into_inner();
    let params: BTreeMap<_, _> = form_urlencoded::parse(query.as_bytes()).into_owned().collect();
    if params.get("state").map(String::as_str) != Some(state) {
        let _ = reply(&mut stream, "This sign-in link is not the one Underleaf is waiting for.");
        return None;
    }
    let outcome = match (params.get("token"), params.get("error")) {
        (Some(token), _) if token.starts_with("ul_") => Ok(token.clone()),
        (_, Some(error)) if error == "denied" => Err("Sign-in was cancelled.".to_string()),
        (_, Some(error)) => Err(format!("Sign-in failed ({error}).")),
        _ => Err("Sign-in failed.".to_string()),
    };
    let _ = reply(&mut stream, if outcome.is_ok() { "You're signed in to Underleaf. You can close this tab." } else { "Sign-in didn't finish. You can close this tab and try again." });
    Some(outcome)
}

fn reply(stream: &mut TcpStream, message: &str) -> std::io::Result<()> {
    let body = format!("<!doctype html><meta charset=utf-8><title>Underleaf</title><body style=\"font:16px system-ui;display:grid;place-items:center;height:90vh;margin:0\"><p>{message}</p>");
    write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n{body}", body.len())
}

/// Signs out here and turns the token off on the server.
pub fn sign_out() -> Result<Value, String> {
    if let Some(account) = read_account() {
        let _ = call("POST", "/api/auth/signout", Some(&account.token), Some(&json!({})));
    }
    match std::fs::remove_file(account_file()) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.to_string()),
    }
    Ok(status())
}

fn signed_in() -> Result<Account, String> {
    read_account().ok_or_else(|| "Sign in to Underleaf to share: run underleaf login, or press Share in the app.".to_string())
}

/// The link a file was last shared at, if any.
pub fn share_status(path: &Path) -> Value {
    match record_for(path) {
        Some(record) => json!({ "shared": true, "id": record.id, "url": record.url }),
        None => json!({ "shared": false }),
    }
}

/// Shares the document at `path` (or publishes its newer state behind the link it already has).
pub fn publish(path: &Path) -> Result<Value, String> {
    let account = signed_in()?;
    let key = file_key(path);
    let _lock = document_lock(&key)?;
    let document = shareable_document(path)?;
    let title = document.get("title").and_then(Value::as_str).unwrap_or("").to_string();
    let body = serde_json::to_vec(&json!({ "document": document, "title": title })).map_err(|error| error.to_string())?;
    let size = body.len();
    if size > MAX_SHARE_BYTES {
        return Err(format!("This document is {} MB with its pictures; shared documents can be up to {} MB.", size / 1024 / 1024, MAX_SHARE_BYTES / 1024 / 1024));
    }
    let existing = record_for(path);
    if let Some(record) = &existing {
        check_owner(record, &account)?;
    }
    let (reply, updated) = match existing {
        Some(record) => match call_bytes("PUT", &format!("/api/shares/{}", record.id), Some(&account.token), Some(&body)) {
            Ok(reply) => (reply, true),
            // Create only when the server confirmed that the previous link is gone.
            Err(error) if error.status == Some(404) => (call_bytes("POST", "/api/shares", Some(&account.token), Some(&body))?, false),
            Err(error) => return Err(error.into()),
        },
        None => (call_bytes("POST", "/api/shares", Some(&account.token), Some(&body))?, false),
    };
    let id = reply.pointer("/share/id").and_then(Value::as_str).ok_or("underleaf.xyz did not answer with a link.")?.to_string();
    let url = reply.pointer("/share/url").and_then(Value::as_str).ok_or("underleaf.xyz did not answer with a link.")?.to_string();
    let record = ShareRecord { id: id.clone(), url: url.clone(), server: server(), owner: Some(account.email.clone()), document: document_id(path) };
    update_shares(|shares| {
        // A link another document left at this path stays in the list, apart from this file.
        if let Some(old) = shares.get(&key).filter(|old| old.id != record.id).cloned() {
            shares.insert(format!("{key}#{}", old.id), old);
        }
        shares.insert(key, record);
    })?;
    Ok(json!({ "shared": true, "id": id, "url": url, "updated": updated, "title": reply.pointer("/share/title").cloned().unwrap_or(Value::Null) }))
}

/// Turns the file's link off: it stops working and the copy on underleaf.xyz is deleted.
pub fn unpublish(path: &Path) -> Result<Value, String> {
    let key = file_key(path);
    let _lock = document_lock(&key)?;
    let Some(record) = record_for(path) else {
        return Ok(json!({ "shared": false }));
    };
    let account = signed_in()?;
    check_owner(&record, &account)?;
    match call("DELETE", &format!("/api/shares/{}", record.id), Some(&account.token), None) {
        Ok(_) => {}
        // Already gone on the server: forget it here too.
        Err(error) if error.status == Some(404) => {}
        Err(error) => return Err(error.into()),
    }
    update_shares(|shares| { shares.remove(&key); })?;
    Ok(json!({ "shared": false, "removed": record.url }))
}

/// The signed-in person's links, newest first: `{ shares: [{ id, url, title, updatedAt, path? }] }`, with the file on
/// this computer each was made from when it is known.
pub fn list() -> Result<Value, String> {
    let account = signed_in()?;
    let mut reply = call("GET", "/api/shares", Some(&account.token), None)?;
    // Only a file that is still there, still that document and not in the trash can be opened from the list.
    let files: BTreeMap<String, String> = read_shares()
        .into_iter()
        .filter(|(file, r)| {
            let file = Path::new(file);
            r.server == account.server && file.is_file() && belongs(r, file) && !underleaf_store::library::read_flags(file).trashed
        })
        .map(|(file, r)| (r.id, file))
        .collect();
    let mut shares = reply["shares"].take();
    for share in shares.as_array_mut().into_iter().flatten() {
        if let Some(file) = share["id"].as_str().and_then(|id| files.get(id)) {
            share["path"] = json!(file);
        }
    }
    Ok(json!({ "shares": if shares.is_array() { shares } else { json!([]) } }))
}

/// Turns off one of the person's links by its id, whether or not the file it was made from is still here.
pub fn turn_off(id: &str) -> Result<Value, String> {
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) {
        return Err("That is not a share link.".into());
    }
    let account = signed_in()?;
    match call("DELETE", &format!("/api/shares/{id}"), Some(&account.token), None) {
        Ok(_) => {}
        // Already off.
        Err(error) if error.status == Some(404) => {}
        Err(error) => return Err(error.into()),
    }
    update_shares(|shares| shares.retain(|_, record| record.id != id || record.server != account.server))?;
    Ok(json!({ "id": id, "shared": false }))
}

/// Deletes the account on the server, which turns every link off, and forgets both here.
pub fn delete_account() -> Result<Value, String> {
    let account = signed_in()?;
    call("DELETE", "/api/account", Some(&account.token), None)?;
    update_shares(|shares| shares.retain(|_, record| record.server != account.server || record.owner.as_ref().is_some_and(|owner| owner != &account.email)))?;
    sign_out()
}

/// The document as it is shared: checked, with each picture kept beside it inlined as a data URL, so the copy on
/// the web needs nothing from this computer.
pub fn shareable_document(path: &Path) -> Result<Value, String> {
    let raw = std::fs::read(path).map_err(|e| format!("Could not read {}: {e}", path.display()))?;
    let value: Value = serde_json::from_slice(&raw).map_err(|e| format!("{} is not an Underleaf document: {e}", path.display()))?;
    let document = underleaf_document::UnderleafDocument::parse(value)?;
    let mut value = serde_json::to_value(&document).map_err(|e| e.to_string())?;
    let folder = path.parent().map(Path::to_path_buf).unwrap_or_default();
    let mut budget = MAX_SHARE_BYTES;
    inline_pictures(&mut value, &folder, &mut budget)?;
    Ok(value)
}

/// The pictures a shared page can show.
fn mime_for(path: &Path) -> Option<&'static str> {
    underleaf_store::uleaf::image_mime(path).filter(|m| !matches!(*m, "image/tiff" | "image/heic" | "image/heif"))
}

/// A path relative to the document's folder that stays inside it: `x.assets/a.png`, never `../a.png` or `/etc/a.png`.
fn local_picture(folder: &Path, url: &str) -> Option<PathBuf> {
    if url.is_empty() || url.contains("://") || url.starts_with("data:") || url.starts_with('/') || url.starts_with('\\') || url.starts_with('#') || url.contains(':') {
        return None;
    }
    let decoded = underleaf_document::percent_decode(url.split(['?', '#']).next().unwrap_or(""));
    let relative = Path::new(&decoded);
    if relative.components().any(|c| !matches!(c, std::path::Component::Normal(_))) {
        return None;
    }
    let file = folder.join(relative);
    let inside = file.canonicalize().ok()?.starts_with(folder.canonicalize().ok()?);
    (inside && file.is_file()).then_some(file)
}

fn inline_pictures(value: &mut Value, folder: &Path, budget: &mut usize) -> Result<(), String> {
    match value {
        Value::Object(map) => {
            for (key, child) in map.iter_mut() {
                if let (true, Value::String(url)) = (matches!(key.as_str(), "url" | "src" | "logo" | "image"), &*child) {
                    if let Some(file) = local_picture(folder, url) {
                        if let (Some(mime), Ok(bytes)) = (mime_for(&file), std::fs::read(&file)) {
                            let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
                            // A picture left as a path would be missing on the web: refuse rather than share it broken.
                            if encoded.len() >= *budget {
                                return Err(format!("This document's pictures come to more than {} MB, the most a shared document can hold. Make them smaller or remove some, then share again.", MAX_SHARE_BYTES / 1024 / 1024));
                            }
                            *budget -= encoded.len();
                            *child = Value::String(format!("data:{mime};base64,{encoded}"));
                        }
                    }
                    continue;
                }
                inline_pictures(child, folder, budget)?;
            }
            Ok(())
        }
        Value::Array(items) => items.iter_mut().try_for_each(|item| inline_pictures(item, folder, budget)),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_renamed_document_keeps_its_link_and_no_other_moves() {
        let mut shares = BTreeMap::from([("/a.underleaf".to_string(), 1), ("/b.underleaf".to_string(), 2)]);
        rekey(&mut shares, "/a.underleaf", "/c.underleaf".into());
        rekey(&mut shares, "/not-shared.underleaf", "/d.underleaf".into());
        assert_eq!(shares, BTreeMap::from([("/b.underleaf".to_string(), 2), ("/c.underleaf".to_string(), 1)]));
    }

    #[test]
    fn pictures_beside_the_document_are_inlined_and_nothing_outside_it() {
        let dir = std::env::temp_dir().join(format!("ul-share-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(dir.join("Plan.assets")).unwrap();
        std::fs::write(dir.join("Plan.assets/pic.png"), b"\x89PNG").unwrap();
        std::fs::write(dir.join("secret.txt"), b"no").unwrap();
        let mut value = json!({ "content": [
            { "type": "img", "url": "Plan.assets/pic.png", "children": [{ "text": "" }] },
            { "type": "img", "url": "../etc/passwd", "children": [{ "text": "" }] },
            { "type": "img", "url": "https://example.com/a.png", "children": [{ "text": "" }] },
            { "type": "a", "url": "secret.txt", "children": [{ "text": "x" }] },
        ] });
        let mut budget = MAX_SHARE_BYTES;
        inline_pictures(&mut value, &dir, &mut budget).unwrap();
        assert_eq!(value["content"][0]["url"], "data:image/png;base64,iVBORw==");
        assert_eq!(value["content"][1]["url"], "../etc/passwd");
        assert_eq!(value["content"][2]["url"], "https://example.com/a.png");
        assert_eq!(value["content"][3]["url"], "secret.txt");
        // A picture past what is left is refused, not left as a path the web copy can't find.
        let mut big = json!({ "content": [{ "type": "img", "url": "Plan.assets/pic.png", "children": [{ "text": "" }] }] });
        let mut small_budget = 4;
        assert!(inline_pictures(&mut big, &dir, &mut small_budget).unwrap_err().contains("MB"));
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn only_the_account_that_made_a_link_may_change_it() {
        let account = |email: &str| Account { server: "s".into(), token: "t".into(), email: email.into(), name: None };
        let record = |owner: Option<&str>| ShareRecord { id: "i".into(), url: "u".into(), server: "s".into(), owner: owner.map(str::to_string), document: None };
        assert!(check_owner(&record(Some("a@x")), &account("a@x")).is_ok());
        assert!(check_owner(&record(None), &account("b@x")).is_ok());
        let refused = check_owner(&record(Some("a@x")), &account("b@x")).unwrap_err();
        assert!(refused.contains("a@x") && refused.contains("b@x"), "{refused}");
        // Links kept before owners were recorded still read.
        let old: ShareRecord = serde_json::from_str(r#"{"id":"i","url":"u","server":"s"}"#).unwrap();
        assert!(old.owner.is_none());
    }

    #[test]
    fn a_link_does_not_pass_to_another_document_at_the_same_path() {
        let file = std::env::temp_dir().join(format!("ul-share-{}.underleaf", uuid::Uuid::new_v4().simple()));
        let record = |document: Option<&str>| ShareRecord { id: "i".into(), url: "u".into(), server: "s".into(), owner: None, document: document.map(str::to_string) };
        std::fs::write(&file, r#"{"id":"one"}"#).unwrap();
        assert!(belongs(&record(Some("one")), &file));
        assert!(belongs(&record(None), &file));
        std::fs::write(&file, r#"{"id":"two"}"#).unwrap();
        assert!(!belongs(&record(Some("one")), &file));
        std::fs::remove_file(file).ok();
    }

    fn callback(request: &str) -> Option<Result<String, String>> {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        client.write_all(request.as_bytes()).unwrap();
        client.shutdown(std::net::Shutdown::Write).unwrap();
        answer_callback(listener.accept().unwrap().0, "expected")
    }

    #[test]
    fn the_callback_is_decoded() {
        assert_eq!(callback("GET /callback?state=exp%65cted&token=ul_a%20b+c%2Fd%zz%2 HTTP/1.1\r\n\r\n"), Some(Ok("ul_a b c/d%zz%2".into())));
        assert_eq!(callback("GET /callback?state=expected&error=denied HTTP/1.1\r\n\r\n"), Some(Err("Sign-in was cancelled.".into())));
    }

    #[test]
    fn only_a_complete_bounded_get_with_our_state_finishes_sign_in() {
        assert_eq!(callback("GET /callback?state=other&token=ul_x HTTP/1.1\r\n\r\n"), None);
        assert_eq!(callback("POST /callback?state=expected&token=ul_x HTTP/1.1\r\n\r\n"), None);
        assert_eq!(callback("GET /callback?state=expected&token=ul_x HTTP/1.1\r\n"), None);
        assert_eq!(callback(&format!("GET /callback?state=expected&token=ul_x HTTP/1.1\r\nX: {}\r\n\r\n", "x".repeat(16384))), None);
    }
}
