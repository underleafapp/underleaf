//! The Underleaf MCP server: the tools agents drive documents with, over the Rust services.

pub mod actions;
pub mod asset_ops;
pub mod assets;
pub mod comment_ops;
pub mod edit_report;
pub mod extra;
pub mod format_spec;
pub mod input;
pub mod jobs;
pub mod preview;
pub mod result;
pub mod run_command;
pub mod runtime;
pub mod server;
pub mod shape;
pub mod template_ops;

pub use runtime::Runtime;
pub use server::{serve_stdio, serve_stdio_with};
