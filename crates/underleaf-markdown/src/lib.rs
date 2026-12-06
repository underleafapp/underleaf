//! The Underleaf Markdown dialect: one grammar for agent reads and writes and for paste.

pub mod blocks;
pub mod chat;
pub mod div;
pub mod front_matter;
pub mod inline;
pub mod mdast;
pub mod preprocess;
pub mod shared;
pub mod syntax;
pub mod visual;

pub use blocks::{CompactBlock, join_blocks, serialize_blocks};
