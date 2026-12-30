//! The browser editor's copy of the Rust document code, as WebAssembly with no JavaScript glue:
//! `src/lib/markdown-parse.ts` loads it. The page writes a JSON request into memory from `alloc`, calls
//! a function with its pointer and length, and reads the JSON answer at `result_ptr`/`result_len`.
//! The app and `underleaf open` call the same functions through the engine instead.

use std::cell::RefCell;

thread_local! {
    static RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// Room for `len` bytes of input; the page frees it with `dealloc`.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buffer = Vec::<u8>::with_capacity(len.max(1));
    let ptr = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    ptr
}

/// # Safety
/// `ptr` and `len` come from one `alloc` call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    drop(unsafe { Vec::from_raw_parts(ptr, 0, len.max(1)) });
}

#[unsafe(no_mangle)]
pub extern "C" fn result_ptr() -> *const u8 {
    RESULT.with(|r| r.borrow().as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn result_len() -> usize {
    RESULT.with(|r| r.borrow().len())
}

fn answer(ptr: *const u8, len: usize, f: impl FnOnce(&serde_json::Value) -> serde_json::Value) {
    let input = unsafe { std::slice::from_raw_parts(ptr, len) };
    let output = match serde_json::from_slice::<serde_json::Value>(input) {
        Ok(request) => f(&request),
        Err(_) => serde_json::Value::Null,
    };
    RESULT.with(|r| *r.borrow_mut() = serde_json::to_vec(&output).unwrap_or_else(|_| b"null".to_vec()));
}

/// `markdown_parse_paste`: `{ markdown, existingIds, citationKeys, hasBibliography }` to `{ nodes, bibtexImports }` or null.
///
/// # Safety
/// `ptr` and `len` name a JSON request written into memory from `alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn parse_paste(ptr: *const u8, len: usize) {
    answer(ptr, len, underleaf_markdown::paste::parse_paste);
}

/// Serialize the live editor's content and front matter to Underleaf Markdown.
///
/// # Safety
/// `ptr` and `len` name a JSON request written into memory from `alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn export_markdown(ptr: *const u8, len: usize) {
    answer(ptr, len, underleaf_markdown::export::export_markdown);
}

/// `document_parse_bibtex`: `{ source, existing?, replaceExisting? }` to `{ entries, diagnostics, merged? }`.
///
/// # Safety
/// `ptr` and `len` name a JSON request written into memory from `alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn parse_bibtex(ptr: *const u8, len: usize) {
    answer(ptr, len, underleaf_document::bibtex::parse_bibtex_request);
}

/// `document_compile_drawing_shapes`: `{ shapes }` to compiled stroke array.
///
/// # Safety
/// `ptr` and `len` name a JSON request written into memory from `alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn compile_drawing_shapes(ptr: *const u8, len: usize) {
    answer(ptr, len, underleaf_document::drawing_shapes::compile_drawing_shapes_request);
}

/// Sample each curve once per plot, using the same parser as Markdown imports.
///
/// # Safety
/// `ptr` and `len` name a JSON request written into memory from `alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sample_plot(ptr: *const u8, len: usize) {
    use serde_json::{Value, json};
    use underleaf_document::function_expression::compile_expression;

    answer(ptr, len, |request| {
        let Some(expressions) = request["expressions"].as_array() else { return Value::Null };
        let (Some(min), Some(max)) = (request["xMin"].as_f64(), request["xMax"].as_f64()) else { return Value::Null };
        const STEPS: usize = 480;
        let results: Vec<Value> = expressions.iter().take(8).map(|value| {
            let source = value.as_str().unwrap_or_default();
            if source.trim().is_empty() {
                return Value::Null;
            }
            match compile_expression(source) {
                Ok(curve) => {
                    let samples: Vec<f64> = (0..=STEPS).map(|i| {
                        let x = min + (max - min) * (i as f64 / STEPS as f64);
                        curve.eval(x)
                    }).collect();
                    // JSON encodes non-finite values as null, which lifts the pen at gaps.
                    json!({ "samples": samples })
                }
                Err(error) => json!({ "error": error }),
            }
        }).collect();
        json!(results)
    });
}

#[cfg(target_arch = "wasm32")]
mod random {
    #[link(wasm_import_module = "env")]
    unsafe extern "C" {
        /// `crypto.getRandomValues` over `len` bytes of memory at `ptr`.
        fn random_fill(ptr: *mut u8, len: usize);
    }

    /// getrandom's custom source (`--cfg getrandom_backend="custom"`, .cargo/config.toml), for new node IDs.
    #[unsafe(no_mangle)]
    unsafe extern "Rust" fn __getrandom_v03_custom(dest: *mut u8, len: usize) -> Result<(), getrandom::Error> {
        unsafe { random_fill(dest, len) };
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_in_memory_gets_its_answer_in_memory() {
        let request = br##"{"markdown":"# Title\n\nSome **bold** text."}"##;
        let ptr = alloc(request.len());
        unsafe {
            std::ptr::copy_nonoverlapping(request.as_ptr(), ptr, request.len());
            parse_paste(ptr, request.len());
            dealloc(ptr, request.len());
        }
        let answer: serde_json::Value = serde_json::from_slice(unsafe { std::slice::from_raw_parts(result_ptr(), result_len()) }).unwrap();
        assert_eq!(answer["nodes"][0]["type"], "h1");
        assert_eq!(answer["nodes"][1]["children"][1]["bold"], true);
    }

    #[test]
    fn bibtex_parse_and_merge_round_trips_through_memory() {
        let request = br#"{"source":"@article{a, title={Alpha}, author={Doe, Jane}, year={2025}}","existing":[{"key":"b","type":"misc","title":"Beta"}],"replaceExisting":false}"#;
        let ptr = alloc(request.len());
        unsafe {
            std::ptr::copy_nonoverlapping(request.as_ptr(), ptr, request.len());
            parse_bibtex(ptr, request.len());
            dealloc(ptr, request.len());
        }
        let answer: serde_json::Value = serde_json::from_slice(unsafe { std::slice::from_raw_parts(result_ptr(), result_len()) }).unwrap();
        assert_eq!(answer["entries"][0]["key"], "a");
        assert_eq!(answer["merged"]["added"], serde_json::json!(["a"]));
        assert_eq!(answer["merged"]["entries"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn drawing_shapes_compile_through_memory() {
        let request = br##"{"shapes":[{"kind":"text","text":"Hi","at":[10,20],"size":3,"color":"#111111"}]}"##;
        let ptr = alloc(request.len());
        unsafe {
            std::ptr::copy_nonoverlapping(request.as_ptr(), ptr, request.len());
            compile_drawing_shapes(ptr, request.len());
            dealloc(ptr, request.len());
        }
        let answer: serde_json::Value = serde_json::from_slice(unsafe { std::slice::from_raw_parts(result_ptr(), result_len()) }).unwrap();
        let strokes = answer.as_array().unwrap();
        assert!(!strokes.is_empty());
        assert_eq!(strokes[0]["color"], "#111111");
    }
}
