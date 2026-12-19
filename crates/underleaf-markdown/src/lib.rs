//! The Underleaf Markdown dialect: one grammar for agent reads and writes and for paste.

pub mod agent_habits;
pub mod blocks;
pub mod chat;
pub mod codec;
pub mod div;
pub mod export;
pub mod expand;
pub mod replace_text;
pub mod front_matter;
pub mod inline;
pub mod lint;
pub mod mdast;
pub mod parse;
pub mod paste;
pub mod preprocess;
pub mod shared;
pub mod syntax;
pub mod visual;
pub mod visual_parse;

pub use blocks::{CompactBlock, join_blocks, serialize_blocks};
