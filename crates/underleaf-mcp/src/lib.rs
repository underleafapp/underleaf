//! The Underleaf MCP server: the tools agents drive documents with, over the Rust services.

pub mod actions;
pub mod asset_ops;
pub mod assets;
mod brief;
pub mod cli;
pub mod edit_report;
pub mod editor_lasting;
mod editor_selection;
pub mod editor_server;
pub mod export_pdf;
pub mod extra;
pub mod http;
pub mod input;
pub mod result;
pub mod run_command;
pub mod runtime;
pub mod server;
pub mod shape;
pub mod skill;
pub mod sources;
pub mod stdio_guard;
pub mod template_ops;

pub use runtime::Runtime;
pub use server::serve_stdio_full;

/// The release's version, or the crate's in a build from source.
pub const VERSION: &str = match option_env!("UNDERLEAF_VERSION") {
    Some(version) => version,
    None => env!("CARGO_PKG_VERSION"),
};

/// Per-user state shared with the app: `UNDERLEAF_CONFIG_DIR`, else `~/.config/underleaf`.
pub fn state_directory() -> std::path::PathBuf {
    if let Some(dir) = std::env::var_os("UNDERLEAF_CONFIG_DIR") {
        return dir.into();
    }
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(std::path::PathBuf::from).unwrap_or_else(|| std::path::PathBuf::from("."));
    home.join(".config").join("underleaf")
}

mod surface;
mod outline;
mod inspect;
mod optimize;
mod continuity;
