//! Bounded reads and atomic writes.

use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::{Result, StoreError};

pub const DEFAULT_FILE_LIMIT: u64 = 50 * 1024 * 1024;

pub fn file_digest(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

/// A file's metadata captured from the open handle that was read, used to skip redundant re-hashing
/// without racing against a concurrent replacement.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileStamp {
    pub modified: std::time::SystemTime,
    pub len: u64,
    #[cfg(unix)]
    pub dev: u64,
    #[cfg(unix)]
    pub ino: u64,
}

impl FileStamp {
    pub fn from_metadata(meta: &fs::Metadata) -> Option<Self> {
        let modified = meta.modified().ok()?;
        let len = meta.len();
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            Some(Self { modified, len, dev: meta.dev(), ino: meta.ino() })
        }
        #[cfg(not(unix))]
        {
            Some(Self { modified, len })
        }
    }

    pub fn from_path(path: &Path) -> Option<Self> {
        Self::from_metadata(&fs::metadata(path).ok()?)
    }
}

/// Reads a regular file (never a symlink) of at most `max` bytes, returning the stamp of the handle read.
pub fn read_bounded_with_stamp(file: &Path, max: u64) -> Result<(Vec<u8>, Option<FileStamp>)> {
    let meta = fs::symlink_metadata(file)?;
    if meta.is_dir() {
        return Err(StoreError::InvalidInput(format!("{} is a folder, not a document.", file.display())));
    }
    if meta.file_type().is_symlink() {
        return Err(StoreError::InvalidInput(format!("{} is a link; open the file it points to.", file.display())));
    }
    if !meta.is_file() {
        return Err(StoreError::InvalidInput(format!("{} is not a regular file.", file.display())));
    }
    if meta.len() > max {
        return Err(StoreError::InvalidInput(format!("The file is {} MiB, over the {} MiB limit.", meta.len().div_ceil(1024 * 1024), max / (1024 * 1024))));
    }
    let handle = File::open(file)?;
    let handle_meta = handle.metadata()?;
    if !handle_meta.is_file() {
        return Err(StoreError::InvalidInput(format!("{} is not a regular file.", file.display())));
    }
    let stamp = FileStamp::from_metadata(&handle_meta);
    let mut bytes = Vec::with_capacity(handle_meta.len().min(max) as usize);
    handle.take(max + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > max {
        return Err(StoreError::InvalidInput("The file grew beyond the read limit.".into()));
    }
    Ok((bytes, stamp))
}

/// Reads a regular file (never a symlink) of at most `max` bytes.
pub fn read_bounded(file: &Path, max: u64) -> Result<Vec<u8>> {
    read_bounded_with_stamp(file, max).map(|(bytes, _)| bytes)
}

/// How long `FileLock::acquire` waits for another writer.
pub const LOCK_WAIT: std::time::Duration = std::time::Duration::from_secs(30);

/// An exclusive advisory lock on `<file>.lock`'s directory entry, held until dropped. On Unix the lock file is
/// removed again when the lock is let go, so none are left beside documents, pictures and chats files: whoever
/// locks checks afterwards that the file it locked is still the one at that name, and tries again if not.
pub struct FileLock {
    file: File,
    path: PathBuf,
}

/// Whether `file` (open) is still the file at `path`.
#[cfg(unix)]
fn still_at(file: &File, path: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (file.metadata(), fs::metadata(path)) {
        (Ok(open), Ok(named)) => open.dev() == named.dev() && open.ino() == named.ino(),
        _ => false,
    }
}

#[cfg(not(unix))]
fn still_at(_file: &File, _path: &Path) -> bool {
    true
}

impl FileLock {
    pub fn acquire(target: &Path) -> Result<FileLock> {
        let name = target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let path = target.with_file_name(format!(".{name}.lock"));
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        // Writes hold the lock for milliseconds; one held far longer belongs to a stuck process.
        // Wait a while, then say so, rather than leave the caller waiting with no answer.
        let started = std::time::Instant::now();
        loop {
            let file = OpenOptions::new().create(true).truncate(false).write(true).open(&path)?;
            loop {
                match file.try_lock() {
                    Ok(()) => break,
                    Err(TryLockError::WouldBlock) => {}
                    Err(TryLockError::Error(error)) => return Err(error.into()),
                }
                if started.elapsed() >= LOCK_WAIT {
                    return Err(StoreError::Storage(format!(
                        "Another process has been writing this document for over {} seconds ({} is locked). Retry shortly; if it stays locked, close other programs using the document.",
                        LOCK_WAIT.as_secs(),
                        target.display()
                    )));
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            // The holder before removed the file as it let go: this lock is on a name nobody else sees.
            if still_at(&file, &path) {
                return Ok(FileLock { file, path });
            }
        }
    }
}

impl Drop for FileLock {
    fn drop(&mut self) {
        // Removed while still held, so a process waiting on this file finds it gone and locks a new one.
        #[cfg(unix)]
        let _ = fs::remove_file(&self.path);
        let _ = self.file.unlock();
    }
}

#[derive(Default, Clone)]
pub struct WriteOptions {
    pub overwrite: bool,
    /// The digest the file must still have (optimistic concurrency).
    pub expected_digest: Option<String>,
}

/// Publishes a complete file. Creating refuses to replace; replacing needs
/// `overwrite` or `expected_digest`, which must match the bytes on disk.
/// Call with the destination's lock held (`write_atomic` takes it).
pub fn publish_under_lock(file: &Path, bytes: &[u8], options: &WriteOptions) -> Result<String> {
    let existing = match fs::symlink_metadata(file) {
        Ok(meta) if meta.is_file() => Some(meta),
        Ok(_) => return Err(StoreError::InvalidInput("Output must be a regular file.".into())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(e.into()),
    };
    if existing.is_some() && !options.overwrite && options.expected_digest.is_none() {
        return Err(StoreError::Conflict("The output already exists. Choose another path or explicitly allow replacement.".into()));
    }
    if let Some(expected) = &options.expected_digest {
        let current = existing.as_ref().map(|_| read_bounded(file, DEFAULT_FILE_LIMIT)).transpose()?;
        if current.map(|c| file_digest(&c)).as_deref() != Some(expected.as_str()) {
            return Err(StoreError::StaleRevision("The file changed after it was read. Read the current file before editing it.".into()));
        }
    }
    if let Some(meta) = &existing {
        // A file the person (or the system) made read-only, or one this user may not write, is never replaced.
        if meta.permissions().readonly() || OpenOptions::new().write(true).open(file).is_err() {
            return Err(StoreError::InvalidInput(format!("{} is read-only, so it was not changed. Make it writable, or save a copy.", file.display())));
        }
        // A file with more than one name (a hard link) is written in place, so every name keeps the new content.
        #[cfg(unix)]
        if std::os::unix::fs::MetadataExt::nlink(meta) > 1 {
            write_in_place(file, bytes)?;
            return Ok(file_digest(bytes));
        }
    }
    let directory = file.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    fs::create_dir_all(directory)?;
    let mut temporary = tempfile::Builder::new().prefix(".underleaf-").suffix(".tmp").tempfile_in(directory)?;
    temporary.write_all(bytes)?;
    temporary.as_file().sync_all()?;
    #[cfg(unix)]
    if let Some(meta) = &existing {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(temporary.path(), fs::Permissions::from_mode(std::os::unix::fs::MetadataExt::mode(meta) & 0o7777))?;
        // Keep the file's group (and owner, where allowed): a rename would otherwise give it this user's.
        use std::os::unix::fs::MetadataExt;
        let _ = std::os::unix::fs::chown(temporary.path(), Some(meta.uid()), Some(meta.gid()));
        let _ = std::os::unix::fs::chown(temporary.path(), None, Some(meta.gid()));
    }
    if existing.is_some() {
        temporary.persist(file).map_err(|e| StoreError::Io(e.error))?;
    } else {
        // Hard-link create: fails if another writer created the destination meanwhile.
        match fs::hard_link(temporary.path(), file) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => return Err(StoreError::Conflict("Another writer created the output file.".into())),
            Err(e) => return Err(e.into()),
        }
    }
    #[cfg(unix)]
    File::open(directory).and_then(|d| d.sync_all()).ok();
    Ok(file_digest(bytes))
}

/// Writes a hard-linked file in place without ever leaving it half written: the new bytes must first fit in a
/// copy beside it (on a full disk nothing is touched), and if writing in place still fails, the old bytes go back.
/// Truncating first left a full disk's document empty or cut off mid-JSON.
#[cfg(unix)]
fn write_in_place(file: &Path, bytes: &[u8]) -> Result<()> {
    let old = fs::read(file)?;
    let directory = file.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    {
        let mut room = tempfile::Builder::new().prefix(".underleaf-").suffix(".tmp").tempfile_in(directory)?;
        room.write_all(bytes)?;
        room.as_file().sync_all()?;
        // Dropped here: its space is free again for the file to grow into.
    }
    let attempt = (|| -> std::io::Result<()> {
        let mut out = OpenOptions::new().write(true).open(file)?;
        out.write_all(bytes)?;
        out.set_len(bytes.len() as u64)?;
        out.sync_all()
    })();
    if let Err(error) = attempt {
        let restored = OpenOptions::new().write(true).open(file).and_then(|mut out| {
            out.write_all(&old)?;
            out.set_len(old.len() as u64)?;
            out.sync_all()
        });
        return Err(StoreError::Storage(format!(
            "{} could not be written ({error}){}",
            file.display(),
            if restored.is_ok() { "; it was left as it was." } else { "; restore it from Version history." }
        )));
    }
    Ok(())
}

pub fn write_atomic(file: &Path, bytes: &[u8], options: &WriteOptions) -> Result<String> {
    let _lock = FileLock::acquire(file)?;
    publish_under_lock(file, bytes, options)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn create_replace_and_stale_digest() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.underleaf");
        let first = write_atomic(&file, b"one", &WriteOptions::default()).unwrap();
        assert_eq!(first, file_digest(b"one"));
        assert!(matches!(write_atomic(&file, b"two", &WriteOptions::default()), Err(StoreError::Conflict(_))));
        write_atomic(&file, b"two", &WriteOptions { overwrite: true, ..Default::default() }).unwrap();
        let stale = WriteOptions { expected_digest: Some(first), ..Default::default() };
        assert!(matches!(write_atomic(&file, b"three", &stale), Err(StoreError::StaleRevision(_))));
        let fresh = WriteOptions { expected_digest: Some(file_digest(b"two")), ..Default::default() };
        write_atomic(&file, b"three", &fresh).unwrap();
        assert_eq!(read_bounded(&file, 100).unwrap(), b"three");
        assert!(read_bounded(&file, 2).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn read_only_files_are_never_replaced_and_links_keep_their_content() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.underleaf");
        fs::write(&file, "one").unwrap();
        fs::set_permissions(&file, fs::Permissions::from_mode(0o444)).unwrap();
        let replace = WriteOptions { overwrite: true, ..Default::default() };
        assert!(write_atomic(&file, b"two", &replace).is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "one");
        fs::set_permissions(&file, fs::Permissions::from_mode(0o644)).unwrap();
        let other = dir.path().join("b.underleaf");
        fs::hard_link(&file, &other).unwrap();
        write_atomic(&file, b"three", &replace).unwrap();
        assert_eq!(fs::read_to_string(&other).unwrap(), "three");
    }
}
