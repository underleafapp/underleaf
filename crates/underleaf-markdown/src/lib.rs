//! The Underleaf Markdown dialect: one grammar for agent reads and writes and for paste.

pub mod blocks;
pub mod inline;
pub mod mdast;
pub mod shared;
pub mod visual;

pub use blocks::{CompactBlock, join_blocks, serialize_blocks};
