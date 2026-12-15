//! Resolving a path the page or an agent names to a real file inside the
//! library root, refusing anything that escapes it, symlinks included (`files/paths.ts`).

use std::path::{Component, Path, PathBuf};

use crate::{Result, StoreError};

fn contained(root: &Path, candidate: &Path) -> bool {
    candidate.starts_with(root)
}

/// Lexical normalisation: no `.` or `..` left, no filesystem access.
fn normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// Resolves existing ancestors before accepting a path, including new output
/// files. With `allow_missing` the final parts may not exist yet.
pub fn resolve_project_path(root: &Path, input: &str, allow_missing: bool) -> Result<PathBuf> {
    if input.is_empty() {
        return Err(StoreError::InvalidInput("The path is empty: give a file path.".into()));
    }
    if input.contains('\0') {
        return Err(StoreError::InvalidInput("The path holds a NUL character (\\u0000), which no file name can contain.".into()));
    }
    let lexical_root = normalize(&std::path::absolute(root)?);
    let canonical_root = dunce::canonicalize(root)?;
    let given = Path::new(input);
    let joined = if given.is_absolute() { given.to_path_buf() } else { lexical_root.join(given) };
    // `a/../b` is read as the system reads it: `a` must be a folder that exists, not just a word to cancel out.
    let mut walked = PathBuf::new();
    for component in joined.components() {
        if component == std::path::Component::ParentDir && !walked.is_dir() {
            return Err(StoreError::NotFound(format!("{} is not a folder, so the path cannot go up from it.", walked.display())));
        }
        walked.push(component);
    }
    let candidate = normalize(&joined);
    if !contained(&lexical_root, &candidate) && !contained(&canonical_root, &candidate) {
        return Err(StoreError::Forbidden(format!("The path is outside the configured project root ({}). Use a path inside it.", lexical_root.display())));
    }
    let mut ancestor = candidate.clone();
    let mut missing: Vec<std::ffi::OsString> = vec![];
    loop {
        match dunce::canonicalize(&ancestor) {
            Ok(resolved) => {
                if !contained(&canonical_root, &resolved) {
                    return Err(StoreError::Forbidden("The path is outside the configured project root.".into()));
                }
                let mut result = resolved;
                for part in missing.iter().rev() {
                    result.push(part);
                }
                if !contained(&canonical_root, &result) {
                    return Err(StoreError::Forbidden("The path is outside the configured project root.".into()));
                }
                if !allow_missing && !missing.is_empty() {
                    return Err(StoreError::NotFound("The requested file does not exist.".into()));
                }
                return Ok(result);
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let Some(parent) = ancestor.parent().map(Path::to_path_buf) else {
                    return Err(StoreError::NotFound("The requested path could not be resolved.".into()));
                };
                if let Some(name) = ancestor.file_name() {
                    missing.push(name.to_os_string());
                }
                ancestor = parent;
            }
            Err(e) => return Err(e.into()),
        }
    }
}

pub fn assert_regular_file(file: &Path) -> Result<()> {
    let meta = std::fs::symlink_metadata(file)?;
    if meta.is_file() { Ok(()) } else { Err(StoreError::InvalidInput("A regular file is required.".into())) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stays_inside_the_root() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("a.underleaf"), "{}").unwrap();
        assert!(resolve_project_path(root, "a.underleaf", false).unwrap().ends_with("a.underleaf"));
        assert!(matches!(resolve_project_path(root, "../x", true), Err(StoreError::Forbidden(_))));
        assert!(matches!(resolve_project_path(root, "/etc/passwd", false), Err(StoreError::Forbidden(_))));
        assert!(matches!(resolve_project_path(root, "nope.underleaf", false), Err(StoreError::NotFound(_))));
        assert!(resolve_project_path(root, "sub/new.underleaf", true).unwrap().ends_with("sub/new.underleaf"));
        assert!(matches!(resolve_project_path(root, "", true), Err(StoreError::InvalidInput(_))));
    }

    #[cfg(unix)]
    #[test]
    fn refuses_a_symlink_out_of_the_root() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("secret.underleaf"), "{}").unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.path().join("link")).unwrap();
        assert!(matches!(resolve_project_path(dir.path(), "link/secret.underleaf", false), Err(StoreError::Forbidden(_))));
    }
}
