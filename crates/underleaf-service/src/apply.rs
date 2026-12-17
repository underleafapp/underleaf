//! The operation service (`packages/application-core/src/services/operations.ts`):
//! one batch of native operations against one document, with the same
//! validation, revision checks, receipts and diagnostics whoever calls it.

use serde_json::{Map, Value, json};
use time::OffsetDateTime;
use underleaf_check::check_document;
use underleaf_document::canonical::{canonical_json, digest, document_revision};
use underleaf_document::design_policy::{AGENT_AUTHORING_OPERATIONS, enforce_agent_design_policy};
use underleaf_document::operations::apply_batch;
use underleaf_document::{DocumentState, UnderleafDocument};
use underleaf_markdown::expand::{Expanded, OpRequest, expand_markdown_operations};
use underleaf_store::history::iso;

use crate::changes::{ChangeSet, derive_document_changes, state_changed, summarize_change};
use crate::contracts::{AGENT_API_VERSION, Actor, AgentError, Envelope, OperationRequest, RevisionExpectation, diagnostic, failure_result, next_expectation, parse_envelope};
use crate::rebase::{Rebased, rebase_batch};
use crate::repository::{CommitOutcome, CommitRequest, LocalRepository, Receipt, Snapshot, request_hash};

/// Operations whose arguments are Markdown or text to find: expanded into native operations first.
pub const MARKDOWN_OPERATIONS: [&str; 4] = ["insertMarkdown", "replaceWithMarkdown", "replaceText", "updatePublishing"];

pub struct ExpandedBatch {
    pub operations: Vec<OperationRequest>,
    pub diagnostics: Vec<Value>,
    pub source_indexes: Vec<usize>,
}

pub struct ExpandFailure {
    pub error: String,
    pub operation_index: usize,
    pub failures: Vec<(usize, String)>,
}

/// Expands Markdown operations into native ones before the pure engine runs.
pub type Expander = dyn Fn(&DocumentState, &[OperationRequest], &str) -> Result<ExpandedBatch, ExpandFailure>;

/// The Underleaf Markdown codec as an `Expander`.
/// The message of a write that another write overtook between its read and its commit.
const COMMIT_RACE: &str = "The selected document changed before the operation committed.";

pub fn markdown_expander(state: &DocumentState, operations: &[OperationRequest], operation_id: &str) -> Result<ExpandedBatch, ExpandFailure> {
    let requests: Vec<OpRequest> = operations.iter().map(|o| OpRequest { name: o.name.clone(), args: o.args.clone() }).collect();
    match expand_markdown_operations(state, &requests, operation_id) {
        Expanded::Ok { operations, diagnostics, source_indexes } => Ok(ExpandedBatch {
            operations: operations.into_iter().map(|o| OperationRequest { name: o.name, args: o.args }).collect(),
            diagnostics: diagnostics.iter().map(|d| diagnostic(&d.code, &d.severity, &d.message, d.path.as_deref())).collect(),
            source_indexes,
        }),
        Expanded::Err { error, operation_index, failures } => Err(ExpandFailure { error, operation_index, failures: failures.into_iter().map(|f| (f.operation_index, f.error)).collect() }),
    }
}

pub fn run_expander(expand: &Expander, state: &DocumentState, operations: &[OperationRequest], operation_id: &str) -> Result<ExpandedBatch, ExpandFailure> {
    expand(state, operations, operation_id)
}

fn same_target(a: &Value, b: &Value) -> bool {
    canonical_json(a) == canonical_json(b)
}

fn expected_revision_matches(expected: &RevisionExpectation, current: &Snapshot) -> bool {
    if expected.revision.as_ref().is_some_and(|r| *r != current.revision) {
        return false;
    }
    // A local file is also matched by its document revision, passed as revision or, commonly, in the
    // fileDigest field: the content is identical, and the commit re-checks the digest it read.
    let wanted = expected.file_digest.as_deref().or(expected.revision.as_deref());
    expected.file_digest.as_deref() == Some(current.file_digest.as_str()) || Some(current.revision.as_str()) == wanted
}

/// Design lint is about what this write touched: report `design-*` findings only for inserted or
/// updated blocks (and document-level ones), so an agent is not charged for every old problem.
fn write_diagnostics(diagnostics: Vec<Value>, changes: &ChangeSet) -> Vec<Value> {
    diagnostics
        .into_iter()
        .filter(|d| {
            if !d["code"].as_str().is_some_and(|c| c.starts_with("design-")) {
                return true;
            }
            match d["path"].as_array().and_then(|p| p.first()).and_then(Value::as_str) {
                None => true,
                Some(id) => changes.inserted.iter().chain(&changes.updated).any(|touched| touched == id),
            }
        })
        .collect()
}

fn parse_receipt_result(receipt: &Receipt, envelope: &Envelope, request_hash: &str) -> Value {
    let result = &receipt.result;
    let target = envelope.target();
    let matches = result["ok"] == true && result["operationId"].as_str() == Some(envelope.operation_id.as_str()) && same_target(&result["target"], &target);
    if !matches {
        let error = AgentError::new("COMMIT_UNKNOWN", "The stored operation receipt is malformed or does not match this request.")
            .retryable()
            .recovery(format!("Look up operation {} before retrying.", envelope.operation_id))
            .details(json!({ "requestHash": request_hash }));
        return failure_result(&error, Some(&envelope.operation_id), Some(&target));
    }
    if result["writeKnown"] != true {
        let error = AgentError::new("COMMIT_UNKNOWN", "The operation may have committed, but its write result is not yet known.")
            .retryable()
            .recovery(format!("Look up operation {} to recover the commit result.", envelope.operation_id));
        return failure_result(&error, Some(&envelope.operation_id), Some(&target));
    }
    result.clone()
}

fn state_of(document: &UnderleafDocument) -> DocumentState {
    document.state()
}

pub struct OperationService<'a> {
    pub repository: &'a LocalRepository,
    pub expand: Option<&'a Expander>,
}

impl<'a> OperationService<'a> {
    /// The service with the Underleaf Markdown codec wired in.
    pub fn new(repository: &'a LocalRepository) -> OperationService<'a> {
        OperationService { repository, expand: Some(&markdown_expander) }
    }

    /// Operation diagnostics plus the compile-free check, reported with every write so an agent learns
    /// about broken refs, equations and avoided blocks from the edit itself.
    fn document_diagnostics(content: &[Value], publishing: &Map<String, Value>, operation_diagnostics: Vec<Value>) -> Vec<Value> {
        let mut out: Vec<Value> = operation_diagnostics
            .into_iter()
            .take(500)
            .map(|mut d| {
                if let Some(message) = d["message"].as_str() {
                    let clipped: String = message.chars().take(2000).collect();
                    d["message"] = clipped.into();
                }
                d
            })
            .collect();
        let checked = check_document(&Value::Array(content.to_vec()), Some(&Value::Object(publishing.clone())));
        out.extend(checked.iter().take(500).map(|d| d.to_json()));
        out
    }

    /// Applies one operation envelope (`OperationResult` JSON comes back, ok or not). A write that lost
    /// a race with another one landing at the same moment is tried again against the new file, so it
    /// is merged exactly as the same stale revision sent a moment later would be.
    pub fn apply(&self, raw: &Value, actor: &Actor) -> Value {
        let mut attempt = 0;
        loop {
            let result = self.apply_once(raw, actor);
            let lost_race = result["ok"] == json!(false) && result["error"]["code"] == "STALE_REVISION" && result["error"]["message"] == COMMIT_RACE;
            if !lost_race || attempt >= 20 {
                return result;
            }
            attempt += 1;
            std::thread::sleep(std::time::Duration::from_millis(5 * attempt));
        }
    }

    fn apply_once(&self, raw: &Value, actor: &Actor) -> Value {
        let envelope = match parse_envelope(raw) {
            Ok(envelope) => envelope,
            Err(message) => return failure_result(&AgentError::new("INVALID_INPUT", message), None, None),
        };
        let target = envelope.target();
        let fail = |error: AgentError| failure_result(&error, Some(&envelope.operation_id), Some(&target));
        let hash = request_hash(&envelope.canonical());
        let intent = {
            let mut canonical = envelope.canonical();
            canonical.as_object_mut().map(|m| m.remove("expectedRevision"));
            request_hash(&canonical)
        };

        match self.repository.find_mutation_receipt(&envelope.path, &envelope.operation_id) {
            Ok(Some(receipt)) => {
                // The same change resent after a read (a lost answer): it was applied once, and that is the answer.
                if receipt.request_hash != hash && !receipt.intent_hash.is_empty() && receipt.intent_hash == intent {
                    return parse_receipt_result(&receipt, &envelope, &receipt.request_hash.clone());
                }
                if receipt.request_hash != hash {
                    return fail(AgentError::new(
                        "OPERATION_ID_REUSED",
                        "This operationId already applied a different batch, so nothing was done. If you are retrying a change whose answer was lost, look it up with underleaf_read action receipt before resending it under a new operationId; otherwise use a new operationId.",
                    ));
                }
                return parse_receipt_result(&receipt, &envelope, &hash);
            }
            Ok(None) => {}
            // A target that is not there yet has no receipt; the read below reports it.
            Err(e) if e.code == "TARGET_NOT_FOUND" => {}
            Err(mut e) => {
                if e.code == "STORAGE_UNAVAILABLE" {
                    e = AgentError::new(e.code, "The operation receipt could not be checked safely.").retryable();
                }
                return fail(e);
            }
        }

        let current = match self.repository.read(&envelope.path) {
            Ok(Some(snapshot)) => snapshot,
            Ok(None) => return fail(AgentError::new("TARGET_NOT_FOUND", "The selected document target does not exist.")),
            Err(e) => return fail(e),
        };
        if let Ok(file) = self.repository.resolve(&envelope.path, false) {
            if underleaf_store::library::read_flags(&file).trashed {
                return fail(AgentError::new("FORBIDDEN", "This document is in the trash. Restore it (underleaf_document restore) before editing it."));
            }
        }

        let mut rebased_over = 0;
        if !expected_revision_matches(&envelope.expected, &current) {
            // Someone else wrote since the caller's revision. Apply only if provably what the caller meant.
            let stale = |message: String, conflicts: Option<(&[String], &[String])>| {
                let mut details = json!({ "currentRevision": current.revision, "expectedRevision": next_expectation(&current.revision, Some(&current.file_digest)).to_json() });
                if let Some((blocks, settings)) = conflicts {
                    details["conflictingBlocks"] = json!(blocks);
                    details["conflictingSettings"] = json!(settings);
                }
                fail(AgentError::new("STALE_REVISION", message).recovery("Read the current document and submit the batch again against its revision.").details(details))
            };
            let base = envelope.expected.file_digest.as_deref().and_then(|digest| self.repository.read_revision(&envelope.path, digest));
            let Some(base) = base else {
                return stale("The document changed since it was read. Read the latest revision and retry with a new operationId.".into(), None);
            };
            match rebase_batch(&state_of(&base), &state_of(&current.document), &envelope.operations, &envelope.operation_id, self.expand) {
                Rebased::Ok { kept_blocks } => rebased_over = kept_blocks,
                // Not a matter of the revision: resending it after a read would fail the same way.
                Rebased::Invalid { message } => return fail(AgentError::new("INVALID_INPUT", format!("{message} (the batch fails on the revision it was written against too, so nothing was applied)"))),
                Rebased::Conflict { message, blocks, settings } => {
                    let named: Vec<String> = blocks.iter().map(|id| format!("{{#{id}}}")).chain(settings.iter().cloned()).take(12).collect();
                    let named = if named.is_empty() { String::new() } else { format!(" Changed: {}.", named.join(", ")) };
                    return stale(format!("The document changed since your revision and nothing was applied. {message}{named} Read it again and resend the batch."), Some((&blocks, &settings)));
                }
            }
        }
        // Commit against exactly what was read: for a local file matched by revision, that is its digest.
        let commit_expectation = RevisionExpectation { revision: None, file_digest: Some(current.file_digest.clone()) };

        let before = state_of(&current.document);
        let mut operations = envelope.operations.clone();
        let mut source_indexes: Option<Vec<usize>> = None;
        let mut expansion_diagnostics: Vec<Value> = Vec::new();
        if operations.iter().any(|o| MARKDOWN_OPERATIONS.contains(&o.name.as_str())) {
            let Some(expand) = self.expand else {
                return fail(AgentError::new("CAPABILITY_UNAVAILABLE", "This runtime cannot convert Markdown operations. Use insertNodes with native content instead."));
            };
            match expand(&before, &operations, &envelope.operation_id) {
                Ok(expanded) => {
                    operations = expanded.operations;
                    source_indexes = Some(expanded.source_indexes);
                    expansion_diagnostics = expanded.diagnostics;
                }
                Err(failure) => {
                    let mut details = json!({ "operationIndex": failure.operation_index });
                    if failure.failures.len() > 1 {
                        details["failures"] = Value::Array(failure.failures.iter().map(|(i, e)| json!({ "operationIndex": i, "error": e })).collect());
                    }
                    return fail(AgentError::new("INVALID_INPUT", failure.error).details(details));
                }
            }
        }
        let batch: Vec<(String, Map<String, Value>)> = operations.iter().map(|o| (o.name.clone(), o.args.clone())).collect();
        let mut staged = match apply_batch(&before, &batch) {
            Ok(staged) => staged,
            Err(error) => {
                let mut result = AgentError::new("INVALID_INPUT", error.error);
                if let Some(index) = error.failed_index {
                    let source = source_indexes.as_ref().and_then(|s| s.get(index).copied()).unwrap_or(index);
                    result = result.details(json!({ "operationIndex": source }));
                }
                return fail(result);
            }
        };
        // Agents author structure, not styling: hand styling an agent write adds is dropped (and reported)
        // so every agent doc stays on its theme.
        let mut policy_diagnostics: Vec<Value> = Vec::new();
        if actor.source.is_agent() && envelope.operations.iter().any(|o| AGENT_AUTHORING_OPERATIONS.contains(&o.name.as_str())) {
            let policed = enforce_agent_design_policy(&before, &staged.state);
            staged.state = policed.state;
            policy_diagnostics = policed.diagnostics.iter().map(|d| diagnostic(&d.code, d.severity, &d.message, d.path.as_deref())).collect();
        }
        let applied = state_changed(&before, &staged.state);
        let changes = derive_document_changes(&before, &staged.state);
        let updated_at = if applied { iso(OffsetDateTime::now_utc()) } else { current.document.updated_at.clone() };
        let mut candidate = current.document.clone();
        candidate.content = staged.state.content.clone();
        candidate.title = staged.state.title.clone();
        candidate.publishing = staged.state.publishing.clone();
        candidate.variables = staged.state.variables.clone();
        candidate.updated_at = updated_at;
        let candidate = match serde_json::to_value(&candidate).map_err(|e| e.to_string()).and_then(UnderleafDocument::parse) {
            Ok(candidate) => candidate,
            Err(message) => return fail(AgentError::new("DOCUMENT_INVALID", if message.is_empty() { "The edited document failed V2 validation.".to_string() } else { message })),
        };

        let mut reported: Vec<Value> = Vec::new();
        if rebased_over > 0 {
            reported.push(diagnostic(
                "revision-merged",
                "info",
                &format!(
                    "The document changed since your revision ({rebased_over} block{} or settings edited by someone else). Your batch touched none of them and gives the same result on the current document, so it was applied there; their edits are kept.",
                    if rebased_over == 1 { "" } else { "s" }
                ),
                None,
            ));
        }
        reported.extend(expansion_diagnostics);
        reported.extend(staged.diagnostics.iter().map(|d| diagnostic(&d.code, d.severity, &d.message, d.path.as_deref())));
        reported.extend(policy_diagnostics);
        let diagnostics = write_diagnostics(Self::document_diagnostics(&candidate.content, &candidate.publishing, reported), &changes);

        let candidate_revision = document_revision(&candidate.content, &candidate.title, &candidate.publishing, &candidate.variables);
        let prepared = json!({
            "apiVersion": AGENT_API_VERSION,
            "ok": true,
            "operationId": envelope.operation_id,
            "target": target,
            "applied": applied,
            "persisted": false,
            "writeKnown": false,
            "revision": candidate_revision,
            "changes": changes.to_json(),
            "diagnostics": diagnostics,
        });
        let summary = summarize_change(&changes, envelope.reason.as_deref());
        let outcome = self.repository.commit_mutation(&CommitRequest {
            path: &envelope.path,
            expected: &commit_expectation,
            operation_id: &envelope.operation_id,
            request_hash: &hash,
            intent_hash: &intent,
            document: &candidate,
            actor,
            applied,
            summary: &summary,
            prepared_result: &prepared,
        });
        match outcome {
            Ok(CommitOutcome::Committed(receipt)) => {
                if receipt.operation_id != envelope.operation_id {
                    return fail(
                        AgentError::new("COMMIT_UNKNOWN", "The repository returned a receipt for a different operation.")
                            .retryable()
                            .recovery(format!("Look up operation {} before retrying.", envelope.operation_id)),
                    );
                }
                if receipt.request_hash != hash {
                    return fail(AgentError::new("OPERATION_ID_REUSED", "The repository receipt is bound to a different operation request."));
                }
                parse_receipt_result(&receipt, &envelope, &hash)
            }
            Ok(CommitOutcome::Conflict { current_revision }) => fail(
                AgentError::new("STALE_REVISION", COMMIT_RACE)
                    .retryable()
                    .recovery("Read the latest document and apply a new operation against its revision.")
                    .details(json!({ "currentRevision": current_revision })),
            ),
            Ok(CommitOutcome::OperationIdReused) => fail(AgentError::new("OPERATION_ID_REUSED", "This operationId already applied a different batch, so nothing was done. If you are retrying a change whose answer was lost, look it up with underleaf_read action receipt before resending it under a new operationId; otherwise use a new operationId.")),
            Ok(CommitOutcome::Unknown) => fail(
                AgentError::new("COMMIT_UNKNOWN", "The commit result is unknown. Recover its receipt before retrying.")
                    .retryable()
                    .recovery(format!("Look up operation {} before retrying.", envelope.operation_id)),
            ),
            Err(error) if error.code == "COMMIT_UNKNOWN" => fail(
                AgentError::new("COMMIT_UNKNOWN", "The commit may have succeeded but its acknowledgement was lost.")
                    .retryable()
                    .recovery(format!("Look up operation {} before retrying.", envelope.operation_id)),
            ),
            Err(error) => fail(error),
        }
    }
}

/// A random operation ID for callers that do not bring their own.
pub fn new_operation_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

/// The digest of an envelope, exposed for tests and tools that look up receipts.
pub fn envelope_digest(envelope: &Envelope) -> String {
    digest(&envelope.canonical())
}
