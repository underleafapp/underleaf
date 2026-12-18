//! Lock files: none are left behind, and the lock still keeps writers apart (round 5: `.lock` files piled up
//! beside pictures, attachments and chats files).

use std::fs;
use std::sync::Arc;
use underleaf_store::io::FileLock;

#[test]
fn locks_keep_writers_apart_and_leave_no_lock_files() {
    let dir = std::env::temp_dir().join(format!("ul-locks-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let target = Arc::new(dir.join("count.txt"));
    fs::write(&*target, "0").unwrap();
    let threads: Vec<_> = (0..8)
        .map(|_| {
            let target = Arc::clone(&target);
            std::thread::spawn(move || {
                for _ in 0..50 {
                    let _lock = FileLock::acquire(&target).unwrap();
                    let n: u32 = fs::read_to_string(&*target).unwrap().parse().unwrap();
                    std::thread::yield_now();
                    fs::write(&*target, (n + 1).to_string()).unwrap();
                }
            })
        })
        .collect();
    for thread in threads {
        thread.join().unwrap();
    }
    assert_eq!(fs::read_to_string(&*target).unwrap(), "400");
    if cfg!(unix) {
        let left: Vec<_> = fs::read_dir(&dir).unwrap().filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.ends_with(".lock")).collect();
        assert!(left.is_empty(), "lock files left: {left:?}");
    }
    let _ = fs::remove_dir_all(&dir);
}
