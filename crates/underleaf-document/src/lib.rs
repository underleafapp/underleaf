//! The Underleaf V2 document model in Rust: what `packages/document-core`
//! (schema, operations, digest) does in TypeScript. A document is a Plate
//! value (JSON nodes) plus a title, publishing settings and variables.
//! Nodes stay `serde_json::Value`: the node types carry open-ended data
//! (`passthrough` in the TypeScript schemas), so the model validates structure
//! and identity and leaves block-specific data to the converters that read it.

pub mod canonical;
pub mod bibtex;
pub mod bibtex_text;
pub mod delta;
pub mod design_policy;
pub mod diff;
pub mod drawing_glyphs;
pub mod drawing_shapes;
pub mod extended;
pub mod function_expression;
pub mod import_bibtex;
pub mod node_schemas;
pub mod operations;
pub mod publishing;
pub mod references;
pub mod schema;
pub mod state;
pub mod theme;
pub mod title;
pub mod validate;

pub use canonical::{canonical_json, digest};
pub use operations::{Operation, apply, apply_all};
pub use state::{DocumentState, UnderleafDocument, Variable, create_blank_document};
pub use validate::validate_state;
