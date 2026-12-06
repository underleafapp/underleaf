//! Application services over local files: applying operation batches, reading
//! documents and managing the library, with the revision checks, receipts and
//! diagnostics the agent contract promises (`packages/application-core`).

pub mod apply;
pub mod changes;
pub mod contracts;
pub mod history;
pub mod lifecycle;
pub mod read;
pub mod rebase;
pub mod repository;
