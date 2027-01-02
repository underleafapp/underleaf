//! The Agent panel's saved conversations for one document. They live beside the file as
//! `.<name>.chats.json`, travel with it (rename, duplicate, delete) and are packed into `.uleaf`
//! as `chats.json`. The page owns the shape; the store only checks it is a JSON object of a sane size.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::Value;

use crate::io::{read_bounded, write_atomic, WriteOptions};
use crate::{Result, StoreError};

pub const MAX_CHATS_BYTES: usize = 20 * 1024 * 1024;

pub fn chats_file(file: &Path) -> PathBuf {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    file.with_file_name(format!(".{name}.chats.json"))
}

fn parse(bytes: &[u8]) -> Option<Value> {
    serde_json::from_slice::<Value>(bytes).ok().filter(Value::is_object)
}

/// The saved conversations, or `None` when there are none (or the file is unreadable).
pub fn read_chats(file: &Path) -> Option<Value> {
    parse(&read_bounded(&chats_file(file), MAX_CHATS_BYTES as u64).ok()?)
}

/// The same, but a file that is there and can't be read is an error, so nobody saves over it as if it were empty.
pub fn read_chats_checked(file: &Path) -> Result<Option<Value>> {
    let path = chats_file(file);
    if fs::symlink_metadata(&path).is_err() {
        return Ok(None);
    }
    let bytes = read_bounded(&path, MAX_CHATS_BYTES as u64).map_err(|_| StoreError::InvalidInput("The saved conversations are too large or can't be read; they are left as they are.".into()))?;
    parse(&bytes).map(Some).ok_or_else(|| StoreError::InvalidInput("The saved conversations are damaged; they are left as they are.".into()))
}

pub fn write_chats(file: &Path, chats: &Value) -> Result<()> {
    write_chats_with_options(file, chats, &WriteOptions { overwrite: true, ..Default::default() })
}

pub(crate) fn write_chats_with_options(file: &Path, chats: &Value, options: &WriteOptions) -> Result<()> {
    if !chats.is_object() {
        return Err(StoreError::InvalidInput("The saved conversations must be an object.".into()));
    }
    let bytes = serde_json::to_vec(chats).map_err(|e| StoreError::InvalidInput(e.to_string()))?;
    if bytes.len() > MAX_CHATS_BYTES {
        return Err(StoreError::InvalidInput("The saved conversations are too large.".into()));
    }
    write_atomic(&chats_file(file), &bytes, options)?;
    Ok(())
}

/// Validates bytes taken from a `.uleaf`.
pub fn parse_packed(bytes: &[u8]) -> Option<Value> {
    if bytes.len() > MAX_CHATS_BYTES {
        return None;
    }
    parse(bytes)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn round_trips_and_rejects_non_objects() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("A.underleaf");
        assert!(read_chats(&file).is_none());
        write_chats(&file, &json!({"version": 1, "chats": []})).unwrap();
        assert_eq!(read_chats(&file).unwrap()["version"], 1);
        write_chats(&file, &json!({"version": 2, "chats": []})).unwrap();
        assert_eq!(read_chats(&file).unwrap()["version"], 2);
        assert!(write_chats(&file, &json!([1])).is_err());
        assert!(parse_packed(b"[1]").is_none());
    }
}
