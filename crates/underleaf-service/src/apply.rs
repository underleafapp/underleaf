//! The operation service:
//! one batch of native operations against one document, with the same
//! validation, revision checks, receipts and diagnostics whoever calls it.

use serde_json::{Map, Value, json};
use time::OffsetDateTime;
use underleaf_check::check_document;
use underleaf_document::canonical::{canonical_json, digest, document_revision};
use underleaf_document::design_policy::{AGENT_AUTHORING_OPERATIONS, enforce_agent_design_policy};
use underleaf_document::operations::apply_batch;
use underleaf_document::{DocumentState, UnderleafDocument};
use underleaf_markdown::expand::{Expanded, expand_markdown_operations};
use underleaf_store::history::iso;

use crate::changes::{ChangeSet, derive_document_changes, state_changed, summarize_change};
use crate::contracts::{AGENT_API_VERSION, Actor, AgentError, Envelope, OperationRequest, RevisionExpectation, diagnostic, failure_result, parse_envelope};
use crate::rebase::{Rebased, rebase_batch};
use crate::repository::{CommitOutcome, CommitRequest, LocalRepository, Receipt, Snapshot};

/// Operations whose arguments are Markdown or text to find: expanded into native operations first.
pub const MARKDOWN_OPERATIONS: [&str; 4] = ["insertMarkdown", "replaceWithMarkdown", "replaceText", "updatePublishing"];

/// The message of a write that another write overtook between its read and its commit.
const COMMIT_RACE: &str = "The selected document changed before the operation committed.";
const OPERATION_ID_REUSED: &str = "This operationId already applied a different batch. For a lost response, verify the change with underleaf_read document_read before retrying. For a new batch use a fresh operationId.";

/// A batch as the pure engine takes it.
pub struct NativeBatch {
    pub operations: Vec<(String, Map<String, Value>)>,
    pub diagnostics: Vec<Value>,
    /// Which operation of the request each native one came from, when Markdown was expanded.
    pub source_indexes: Option<Vec<usize>>,
}

pub struct ExpandFailure {
    pub error: String,
    pub operation_index: usize,
    pub failures: Vec<(usize, String)>,
}

/// Expands the batch's Markdown operations into native ones; a batch without any is taken as it is.
pub fn native_batch(state: &DocumentState, operations: &[OperationRequest], operation_id: &str) -> Result<NativeBatch, ExpandFailure> {
    if !operations.iter().any(|o| MARKDOWN_OPERATIONS.contains(&o.name.as_str())) {
        let operations = operations.iter().map(|o| (o.name.clone(), o.args.clone())).collect();
        return Ok(NativeBatch { operations, diagnostics: Vec::new(), source_indexes: None });
    }
    match expand_markdown_operations(state, operations, operation_id) {
        Expanded::Ok { operations, diagnostics, source_indexes } => Ok(NativeBatch {
            operations: operations.into_iter().map(|o| (o.name, o.args)).collect(),
            diagnostics: diagnostics.iter().map(|d| diagnostic(&d.code, &d.severity, &d.message, d.path.as_deref())).collect(),
            source_indexes: Some(source_indexes),
        }),
        Expanded::Err { error, operation_index, failures } => Err(ExpandFailure { error, operation_index, failures: failures.into_iter().map(|f| (f.operation_index, f.error)).collect() }),
    }
}

/// The commit's outcome is not known: the receipt tells.
fn commit_unknown(message: &str, operation_id: &str) -> AgentError {
    AgentError::new("COMMIT_UNKNOWN", message).retryable().recovery(format!("Look up operation {operation_id} before retrying."))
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
        let error = commit_unknown("The stored operation receipt is malformed or does not match this request.", &envelope.operation_id)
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

pub struct OperationService<'a> {
    pub repository: &'a LocalRepository,
}

impl<'a> OperationService<'a> {
    pub fn new(repository: &'a LocalRepository) -> OperationService<'a> {
        OperationService { repository }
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
            let result = self.apply_once(raw, actor, None);
            let lost_race = result["ok"] == json!(false) && result["error"]["code"] == "STALE_REVISION" && result["error"]["message"] == COMMIT_RACE;
            if !lost_race || attempt >= 20 {
                return result;
            }
            attempt += 1;
            std::thread::sleep(std::time::Duration::from_millis(5 * attempt));
        }
    }

    /// An edit anywhere in the document can invalidate a pagination decision.
    pub fn apply_measured(&self, raw: &Value, actor: &Actor, measured: &DocumentState) -> Value {
        self.apply_once(raw, actor, Some(measured))
    }

    fn apply_once(&self, raw: &Value, actor: &Actor, measured: Option<&DocumentState>) -> Value {
        let envelope = match parse_envelope(raw) {
            Ok(envelope) => envelope,
            Err(message) => return failure_result(&AgentError::new("INVALID_INPUT", message), None, None),
        };
        let target = envelope.target();
        let fail = |error: AgentError| failure_result(&error, Some(&envelope.operation_id), Some(&target));
        let hash = digest(&envelope.canonical());
        let intent = {
            let mut canonical = envelope.canonical();
            canonical.as_object_mut().map(|m| m.remove("expectedRevision"));
            digest(&canonical)
        };

        match self.repository.find_mutation_receipt(&envelope.path, &envelope.operation_id) {
            Ok(Some(receipt)) => {
                // The same change resent after a read (a lost answer): it was applied once, and that is the answer.
                if receipt.request_hash != hash && !receipt.intent_hash.is_empty() && receipt.intent_hash == intent {
                    return parse_receipt_result(&receipt, &envelope, &receipt.request_hash.clone());
                }
                if receipt.request_hash != hash {
                    return fail(AgentError::new("OPERATION_ID_REUSED", OPERATION_ID_REUSED));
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
            if measured.is_some() {
                return fail(AgentError::new("STALE_REVISION", "The document changed during layout measurement. Check layout again before optimizing."));
            }
            // Someone else wrote since the caller's revision. Apply only if provably what the caller meant.
            let stale = |message: String, conflicts: Option<(&[String], &[String])>| {
                let mut details = json!({ "currentRevision": current.revision, "expectedRevision": { "fileDigest": current.file_digest } });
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
            match rebase_batch(&base.state(), &current.document.state(), &envelope.operations, &envelope.operation_id) {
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
        let before = current.document.state();
        let expanded = match native_batch(&before, &envelope.operations, &envelope.operation_id) {
            Ok(expanded) => expanded,
            Err(failure) => {
                let mut details = json!({ "operationIndex": failure.operation_index });
                if failure.failures.len() > 1 {
                    details["failures"] = Value::Array(failure.failures.iter().map(|(i, e)| json!({ "operationIndex": i, "error": e })).collect());
                }
                return fail(AgentError::new("INVALID_INPUT", failure.error).details(details));
            }
        };
        let mut staged = match apply_batch(&before, &expanded.operations) {
            Ok(staged) => staged,
            Err(error) => {
                let mut result = AgentError::new("INVALID_INPUT", error.error);
                if let Some(index) = error.failed_index {
                    let source = expanded.source_indexes.as_ref().and_then(|s| s.get(index).copied()).unwrap_or(index);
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
        if measured.is_some_and(|state| state != &staged.state) {
            return fail(AgentError::new("DOCUMENT_INVALID", "The edit would differ from the measured layout. No changes saved."));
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
        reported.extend(expanded.diagnostics);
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
            // Commit against exactly what was read, also when the caller matched by revision.
            expected_digest: &current.file_digest,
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
            Ok(CommitOutcome::Committed(receipt)) => parse_receipt_result(&receipt, &envelope, &hash),
            Ok(CommitOutcome::Conflict { current_revision }) => fail(
                AgentError::new("STALE_REVISION", COMMIT_RACE)
                    .retryable()
                    .recovery("Read the latest document and apply a new operation against its revision.")
                    .details(json!({ "currentRevision": current_revision })),
            ),
            Ok(CommitOutcome::OperationIdReused) => fail(AgentError::new("OPERATION_ID_REUSED", OPERATION_ID_REUSED)),
            Ok(CommitOutcome::Unknown) => fail(commit_unknown("The commit result is unknown. Recover its receipt before retrying.", &envelope.operation_id)),
            Err(error) if error.code == "COMMIT_UNKNOWN" => fail(commit_unknown("The commit may have succeeded but its acknowledgement was lost.", &envelope.operation_id)),
            Err(error) => fail(error),
        }
    }
}
