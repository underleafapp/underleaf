//! Applying a write envelope for the tools.

use serde_json::Value;

use crate::runtime::Runtime;

/// Applies an envelope and returns the service's result.
pub fn apply(runtime: &Runtime, envelope: &Value) -> Value {
    runtime.service().apply(envelope, &runtime.actor())
}
