//! Files on disk, the way `packages/runtime-node/src/{files,history}` keep them:
//! atomic publication under a lock, and version history in `.<name>.history/`
//! (`objects/<sha256>.json` plus `log.jsonl`). The formats are the same, so
//! history written by the TypeScript engine reads here and the other way round.

pub mod chats;
pub mod comment_anchor;
pub mod comments;
pub mod history;
pub mod io;
pub mod library;
pub mod paths;
pub mod uleaf;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("{0}")]
    InvalidInput(String),
    #[error("{0}")]
    Forbidden(String),
    #[error("{0}")]
    Conflict(String),
    #[error("{0}")]
    StaleRevision(String),
    #[error("{0}")]
    NotFound(String),
    #[error("{0}")]
    Storage(String),
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

pub type Result<T> = std::result::Result<T, StoreError>;
