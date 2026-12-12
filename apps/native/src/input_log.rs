//! A short log of clicks, keys and focus in the editor window, kept in
//! <data dir>/Underleaf/input.log (newest last, cut at 256 KB), so a problem
//! with input on one machine can be read back without a debugger.

use std::io::Write;

pub fn log(line: impl AsRef<str>) {
    let path = crate::home::user_data_dir().join("input.log");
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > 256 * 1024) {
        let _ = std::fs::remove_file(&path);
    }
    let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(&path) else { return };
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let _ = writeln!(file, "{ms} {}", line.as_ref());
}
