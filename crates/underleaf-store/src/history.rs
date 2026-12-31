//! Local version history for one document file, kept beside it in
//! `.<name>.history/`: one content-addressed copy per distinct state in
//! `objects/`, and an ordered list of versions in `log.jsonl`.

use std::borrow::Cow;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;

use crate::io::{DEFAULT_FILE_LIMIT, FileLock, WriteOptions, file_digest, publish_under_lock, read_bounded};
use crate::{Result, StoreError};

pub const LOCAL_HISTORY_LIMIT: usize = 1000;
/// Editor saves fold into one version per session of this length.
pub const EDITOR_SESSION_MS: i128 = 10 * 60 * 1000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Author {
    #[serde(rename = "type")]
    pub kind: AuthorKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AuthorKind {
    Person,
    Agent,
    Unknown,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Entry {
    pub version: u64,
    pub created_at: String,
    /// Digest of the file bytes this version was recorded from.
    pub file_digest: String,
    /// Name of the stored copy in `objects/`.
    pub object: String,
    pub author: Author,
    pub summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub operation_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_started_at: Option<String>,
}

pub fn history_directory(file: &Path) -> PathBuf {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    file.with_file_name(format!(".{name}.history"))
}

fn log_file(file: &Path) -> PathBuf {
    history_directory(file).join("log.jsonl")
}

fn object_file(file: &Path, object: &str) -> PathBuf {
    history_directory(file).join("objects").join(format!("{object}.json"))
}

/// Versions larger than this are kept compressed (`<digest>.json.gz`): an agent making a hundred small
/// edits to a long document would otherwise leave a hundred full copies of it beside the file.
const COMPRESS_FROM: usize = 16 * 1024;

fn compressed_object_file(file: &Path, object: &str) -> PathBuf {
    history_directory(file).join("objects").join(format!("{object}.json.gz"))
}

/// The digest an object file stands for, whether it is kept plain or compressed.
fn object_name(name: &str) -> Option<&str> {
    name.strip_suffix(".json.gz").or_else(|| name.strip_suffix(".json"))
}

/// The versions, oldest first. A torn or invalid line (a crash mid-append) is skipped.
fn read_log(file: &Path) -> Result<Vec<Entry>> {
    let text = match read_bounded(&log_file(file), DEFAULT_FILE_LIMIT) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(StoreError::Io(e)) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e),
    };
    Ok(text.lines().filter(|l| !l.trim().is_empty()).filter_map(|l| serde_json::from_str::<Entry>(l).ok()).collect())
}

fn store_object(file: &Path, bytes: &[u8]) -> Result<String> {
    let object = file_digest(bytes);
    if object_file(file, &object).exists() || compressed_object_file(file, &object).exists() {
        return Ok(object);
    }
    let (path, stored) = if bytes.len() >= COMPRESS_FROM {
        let mut encoder = flate2::write::GzEncoder::new(Vec::with_capacity(bytes.len() / 4), flate2::Compression::fast());
        encoder.write_all(bytes)?;
        (compressed_object_file(file, &object), Cow::Owned(encoder.finish()?))
    } else {
        (object_file(file, &object), Cow::Borrowed(bytes))
    };
    match publish_under_lock(&path, &stored, &WriteOptions::default()) {
        Ok(_) | Err(StoreError::Conflict(_)) => Ok(object),
        Err(e) => Err(e),
    }
}

fn rewrite_log(file: &Path, entries: &[Entry]) -> Result<()> {
    let mut text = String::new();
    for entry in entries {
        text.push_str(&serde_json::to_string(entry).map_err(|e| StoreError::Storage(e.to_string()))?);
        text.push('\n');
    }
    publish_under_lock(&log_file(file), text.as_bytes(), &WriteOptions { overwrite: true, ..Default::default() })?;
    Ok(())
}

fn remove_if_unused(file: &Path, entries: &[Entry], object: &str) {
    if entries.iter().any(|e| e.object == object) {
        return;
    }
    let _ = fs::remove_file(object_file(file, object));
    let _ = fs::remove_file(compressed_object_file(file, object));
}

fn remove_unreferenced(file: &Path, entries: &[Entry]) {
    let keep: std::collections::HashSet<&str> = entries.iter().map(|e| e.object.as_str()).collect();
    let Ok(names) = fs::read_dir(history_directory(file).join("objects")) else { return };
    for name in names.flatten() {
        let name = name.file_name().to_string_lossy().into_owned();
        if let Some(object) = object_name(&name)
            && !keep.contains(object)
        {
            let _ = fs::remove_file(history_directory(file).join("objects").join(&name));
        }
    }
}

/// `Date.prototype.toISOString`: UTC with milliseconds.
pub fn iso(now: OffsetDateTime) -> String {
    let now = now.to_offset(time::UtcOffset::UTC);
    format!("{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z", now.year(), u8::from(now.month()), now.day(), now.hour(), now.minute(), now.second(), now.millisecond())
}

pub struct RecordInput<'a> {
    /// The bytes now on disk.
    pub bytes: &'a [u8],
    pub author: Author,
    pub summary: String,
    pub operation_id: Option<String>,
    pub label: Option<String>,
    /// The file's state just before this write, recorded first if history lacks it.
    pub previous: Option<&'a [u8]>,
    /// Fold into the latest version when it is part of the same editor session.
    pub coalesce: bool,
    pub now: Option<OffsetDateTime>,
}

/// Appends a version; returns the entry that now describes `bytes`.
pub fn record_version(file: &Path, input: &RecordInput) -> Result<Entry> {
    fs::create_dir_all(history_directory(file).join("objects"))?;
    let _lock = FileLock::acquire(&log_file(file))?;
    let mut entries = read_log(file)?;
    let now = input.now.unwrap_or_else(OffsetDateTime::now_utc);
    let mut appended: Vec<Entry> = vec![];
    let push = |entries: &mut Vec<Entry>, appended: &mut Vec<Entry>, mut entry: Entry, bytes: &[u8]| -> Result<Entry> {
        entry.version = entries.last().map_or(0, |e| e.version) + 1;
        entry.object = store_object(file, bytes)?;
        entries.push(entry.clone());
        appended.push(entry.clone());
        Ok(entry)
    };
    let blank = |created_at: String, file_digest: String, author: Author, summary: String| Entry {
        version: 0,
        created_at,
        file_digest,
        object: String::new(),
        author,
        summary,
        operation_id: None,
        label: None,
        session_started_at: None,
    };

    if let Some(previous) = input.previous {
        let digest = file_digest(previous);
        if entries.last().map(|e| e.file_digest.as_str()) != Some(digest.as_str()) {
            let summary = if entries.is_empty() { "Before the first tracked change" } else { "Changed outside Underleaf" };
            let entry = blank(iso(now), digest, Author { kind: AuthorKind::Unknown, name: None }, summary.into());
            push(&mut entries, &mut appended, entry, previous)?;
        }
    }
    let digest = file_digest(input.bytes);
    if let Some(head) = entries.last()
        && head.file_digest == digest
        && input.label.is_none()
    {
        return Ok(head.clone());
    }

    if input.coalesce
        && appended.is_empty()
        && let Some(head) = entries.last().cloned()
        && let Some(started) = head.session_started_at.as_deref().and_then(|s| OffsetDateTime::parse(s, &Rfc3339).ok())
        && head.summary == input.summary
        && head.author.kind == input.author.kind
        && (now - started).whole_milliseconds() <= EDITOR_SESSION_MS
    {
        let replaced = Entry { created_at: iso(now), file_digest: digest, object: store_object(file, input.bytes)?, ..head.clone() };
        if let Some(slot) = entries.last_mut() {
            *slot = replaced.clone();
        }
        rewrite_log(file, &entries)?;
        // Avoid scanning the entire objects/ directory on every coalesced autosave: only the replaced object can be orphaned.
        if head.object != replaced.object {
            remove_if_unused(file, &entries, &head.object);
        }
        return Ok(replaced);
    }

    let mut entry = blank(iso(now), digest, input.author.clone(), input.summary.clone());
    entry.operation_id = input.operation_id.clone();
    entry.label = input.label.clone();
    if input.coalesce {
        entry.session_started_at = Some(iso(now));
    }
    let recorded = push(&mut entries, &mut appended, entry, input.bytes)?;

    if entries.len() > LOCAL_HISTORY_LIMIT {
        let kept = thin(entries, LOCAL_HISTORY_LIMIT);
        rewrite_log(file, &kept)?;
        remove_unreferenced(file, &kept);
    } else {
        let mut log = OpenOptions::new().create(true).append(true).open(log_file(file))?;
        for entry in &appended {
            writeln!(log, "{}", serde_json::to_string(entry).map_err(|e| StoreError::Storage(e.to_string()))?)?;
        }
    }
    Ok(recorded)
}

/// Brings the log down to `limit` versions. The first version (the document as it was before anything was
/// tracked) and labelled checkpoints always stay. Versions inside a burst (within a minute of the ones before and
/// after, such as an agent's run of edits) go first, oldest first, keeping where each burst began and ended; only
/// then the oldest of the rest. So a long run of
/// quick edits never pushes out the original text or the versions spread over the days before it.
fn thin(entries: Vec<Entry>, limit: usize) -> Vec<Entry> {
    let time = |e: &Entry| OffsetDateTime::parse(&e.created_at, &time::format_description::well_known::Rfc3339).ok();
    // The first version, and the one right after it when the first came a moment before (a new, empty document
    // and then its first text: without it, a long run of edits pushed out the original text).
    let filled_at_once = entries.len() > 1 && matches!((time(&entries[0]), time(&entries[1])), (Some(a), Some(b)) if (b - a).whole_seconds() < 60);
    let protected = |index: usize, e: &Entry| index == 0 || (index == 1 && filled_at_once) || e.label.is_some();
    let mut excess = entries.len().saturating_sub(limit);
    let mut drop = vec![false; entries.len()];
    // Never the newest: it is the current version.
    let last = entries.len().saturating_sub(1);
    // The inside of a burst goes first: its first version (the text before the run began) and its last stay.
    for index in 1..last {
        if excess == 0 {
            break;
        }
        let (Some(before), Some(at), Some(next)) = (time(&entries[index - 1]), time(&entries[index]), time(&entries[index + 1])) else { continue };
        if !protected(index, &entries[index]) && (next - at).whole_seconds() < 60 && (at - before).whole_seconds() < 60 {
            drop[index] = true;
            excess -= 1;
        }
    }
    for index in 0..last {
        if excess == 0 {
            break;
        }
        if !drop[index] && !protected(index, &entries[index]) {
            drop[index] = true;
            excess -= 1;
        }
    }
    entries.into_iter().zip(drop).filter(|(_, gone)| !gone).map(|(e, _)| e).collect()
}

/// The versions, newest first.
pub fn list_versions(file: &Path) -> Result<Vec<Entry>> {
    let mut entries = read_log(file)?;
    entries.reverse();
    Ok(entries)
}

/// The stored bytes for a digest, if history kept them and they still hash to it.
pub fn read_object(file: &Path, digest: &str) -> Option<Vec<u8>> {
    if digest.len() != 64 || !digest.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return None;
    }
    let bytes = match read_bounded(&object_file(file, digest), DEFAULT_FILE_LIMIT) {
        Ok(bytes) => bytes,
        Err(_) => {
            use std::io::Read as _;
            let packed = read_bounded(&compressed_object_file(file, digest), DEFAULT_FILE_LIMIT).ok()?;
            let mut bytes = Vec::new();
            flate2::read::GzDecoder::new(packed.as_slice()).take(DEFAULT_FILE_LIMIT + 1).read_to_end(&mut bytes).ok()?;
            bytes
        }
    };
    (file_digest(&bytes) == digest).then_some(bytes)
}

pub fn read_version(file: &Path, version: u64) -> Result<(Entry, Vec<u8>)> {
    let entry = read_log(file)?.into_iter().find(|e| e.version == version).ok_or_else(|| StoreError::NotFound(format!("Version {version} does not exist in this file's history.")))?;
    let bytes = read_object(file, &entry.object).ok_or_else(|| StoreError::Storage(format!("The stored copy of version {version} is missing.")))?;
    Ok((entry, bytes))
}

/// Digests of every version history keeps, for resolving a short revision exactly.
pub fn stored_digests(file: &Path) -> Vec<String> {
    fs::read_dir(history_directory(file).join("objects"))
        .map(|dir| dir.flatten().filter_map(|e| object_name(&e.file_name().to_string_lossy()).map(str::to_string)).collect())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn person() -> Author {
        Author { kind: AuthorKind::Person, name: None }
    }

    fn input<'a>(bytes: &'a [u8], summary: &str) -> RecordInput<'a> {
        RecordInput { bytes, author: person(), summary: summary.into(), operation_id: None, label: None, previous: None, coalesce: false, now: None }
    }

    #[test]
    fn a_thousand_quick_edits_keep_the_text_before_them() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.underleaf");
        let start = OffsetDateTime::now_utc() - time::Duration::hours(2);
        let at = |seconds: i64| RecordInput { now: Some(start + time::Duration::seconds(seconds)), ..input(b"", "") };
        record_version(&file, &RecordInput { bytes: b"{}", ..at(0) }).unwrap();
        // The original text, written minutes after the empty document was made.
        record_version(&file, &RecordInput { bytes: b"{\"text\":\"original\"}", ..at(600) }).unwrap();
        for n in 0..1010 {
            let bytes = format!("{{\"text\":\"edit {n}\"}}");
            record_version(&file, &RecordInput { bytes: bytes.as_bytes(), ..at(601 + n) }).unwrap();
        }
        let kept: Vec<Vec<u8>> = list_versions(&file).unwrap().iter().map(|e| read_version(&file, e.version).unwrap().1).collect();
        assert!(kept.len() <= LOCAL_HISTORY_LIMIT);
        assert!(kept.iter().any(|b| b == b"{\"text\":\"original\"}"), "the original text is still in History");
        assert!(kept.iter().any(|b| b == b"{\"text\":\"edit 1009\"}"));
    }

    #[test]
    fn records_lists_and_reads_versions() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.underleaf");
        let one = record_version(&file, &input(b"{\"n\":1}", "first")).unwrap();
        assert_eq!(one.version, 1);
        // The same bytes again are not a new version.
        assert_eq!(record_version(&file, &input(b"{\"n\":1}", "again")).unwrap().version, 1);
        let two = record_version(&file, &input(b"{\"n\":2}", "second")).unwrap();
        assert_eq!(two.version, 2);
        let listed = list_versions(&file).unwrap();
        assert_eq!(listed.iter().map(|e| e.version).collect::<Vec<_>>(), vec![2, 1]);
        assert_eq!(read_version(&file, 1).unwrap().1, b"{\"n\":1}");
        assert!(matches!(read_version(&file, 9), Err(StoreError::NotFound(_))));
        assert_eq!(stored_digests(&file).len(), 2);
    }

    #[test]
    fn records_the_state_before_an_outside_change() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.underleaf");
        record_version(&file, &input(b"A", "first")).unwrap();
        let mut next = input(b"C", "after");
        next.previous = Some(b"B");
        record_version(&file, &next).unwrap();
        let summaries: Vec<_> = list_versions(&file).unwrap().into_iter().map(|e| e.summary).collect();
        assert_eq!(summaries, vec!["after", "Changed outside Underleaf", "first"]);
    }

    #[test]
    fn editor_saves_fold_into_one_session_version() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.underleaf");
        let t0 = OffsetDateTime::from_unix_timestamp(1_700_000_000).unwrap();
        for (n, bytes) in [b"1", b"2", b"3"].iter().enumerate() {
            let mut save = input(*bytes as &[u8], "Edited in the editor");
            save.coalesce = true;
            save.now = Some(t0 + time::Duration::seconds(n as i64 * 30));
            record_version(&file, &save).unwrap();
        }
        assert_eq!(list_versions(&file).unwrap().len(), 1);
        assert_eq!(read_version(&file, 1).unwrap().1, b"3");
        assert_eq!(stored_digests(&file).len(), 1, "folded-over copies are removed");
        let mut later = input(b"4", "Edited in the editor");
        later.coalesce = true;
        later.now = Some(t0 + time::Duration::minutes(30));
        assert_eq!(record_version(&file, &later).unwrap().version, 2);
    }

    #[test]
    fn a_torn_last_line_is_skipped() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.underleaf");
        record_version(&file, &input(b"A", "first")).unwrap();
        let mut log = OpenOptions::new().append(true).open(log_file(&file)).unwrap();
        write!(log, "{{\"version\":2,\"createdAt\":").unwrap();
        assert_eq!(list_versions(&file).unwrap().len(), 1);
    }

    #[test]
    fn the_oldest_unlabelled_versions_go_first() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.underleaf");
        let mut keep = input(b"0", "checkpoint");
        keep.label = Some("keep".into());
        record_version(&file, &keep).unwrap();
        for n in 1..=LOCAL_HISTORY_LIMIT {
            record_version(&file, &input(n.to_string().as_bytes(), "w")).unwrap();
        }
        let listed = list_versions(&file).unwrap();
        assert_eq!(listed.len(), LOCAL_HISTORY_LIMIT);
        assert!(listed.iter().any(|e| e.label.as_deref() == Some("keep")));
    }

    #[test]
    fn a_burst_of_edits_never_pushes_out_the_first_version() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.underleaf");
        record_version(&file, &input(b"original", "first")).unwrap();
        for n in 1..=LOCAL_HISTORY_LIMIT + 5 {
            record_version(&file, &input(n.to_string().as_bytes(), "w")).unwrap();
        }
        let listed = list_versions(&file).unwrap();
        assert_eq!(listed.len(), LOCAL_HISTORY_LIMIT);
        let oldest = listed.last().unwrap();
        assert_eq!(oldest.version, 1);
        assert_eq!(read_object(&file, &oldest.object).unwrap(), b"original");
        assert_eq!(listed.first().unwrap().version as usize, LOCAL_HISTORY_LIMIT + 6);
    }

    #[test]
    fn iso_matches_javascript() {
        let t = OffsetDateTime::from_unix_timestamp_nanos(1_700_000_000_123_000_000).unwrap();
        assert_eq!(iso(t), "2023-11-14T22:13:20.123Z");
    }
}

#[cfg(test)]
mod compressed_tests {
    use super::*;

    #[test]
    fn large_versions_are_kept_compressed_and_read_back() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("d.underleaf");
        let bytes = format!("{{\"text\":\"{}\"}}", "words ".repeat(20_000)).into_bytes();
        std::fs::create_dir_all(history_directory(&file).join("objects")).unwrap();
        let object = store_object(&file, &bytes).unwrap();
        let packed = compressed_object_file(&file, &object);
        assert!(packed.exists() && !object_file(&file, &object).exists());
        assert!(std::fs::metadata(&packed).unwrap().len() < bytes.len() as u64 / 10);
        assert_eq!(read_object(&file, &object).unwrap(), bytes);
        assert_eq!(stored_digests(&file), vec![object.clone()]);
        remove_unreferenced(&file, &[]);
        assert!(!packed.exists());
    }
}
