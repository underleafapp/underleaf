import type { LiveDocumentToolsState } from "./use-live-document-tools"

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function shortText(value: unknown, limit = 280): string {
  if (typeof value === "string") return value.length > limit ? `${value.slice(0, limit)}…` : value
  if (value === undefined) return ""
  let serialized: string
  try { serialized = JSON.stringify(value) ?? String(value) } catch { serialized = String(value) }
  return serialized.length > limit ? `${serialized.slice(0, limit)}…` : serialized
}

function reviewEntries(review: LiveDocumentToolsState["review"]): Array<Record<string, unknown>> {
  const changes = record(review?.changes)
  const entries = changes?.details ?? changes?.entries ?? changes?.nodeChanges
  return Array.isArray(entries) ? entries.flatMap((entry) => {
    const parsed = record(entry)
    return parsed ? [parsed] : []
  }).slice(0, 20) : []
}

function metadataEntries(review: LiveDocumentToolsState["review"]): Array<Record<string, unknown>> {
  const changes = record(review?.changes)
  const metadata = record(changes?.metadata)
  if (!metadata) return []
  return (["title", "publishing", "variables"] as const).flatMap((field) => {
    const entry = record(metadata[field])
    if (!entry) return []
    return [{ field, ...entry }]
  })
}

function ReviewDetails({ review }: { review: LiveDocumentToolsState["review"] }) {
  const nodes = reviewEntries(review)
  const metadata = metadataEntries(review)
  const changes = record(review?.changes)
  const changedIds = Array.isArray(changes?.changedNodeIds)
    ? changes.changedNodeIds.filter((id): id is string => typeof id === "string").slice(0, 20)
    : []

  if (!review) return null
  if (!review.success) {
    return <p role="alert" className="mt-2 text-xs text-destructive">{review.error?.message ?? "Could not review the document changes."}</p>
  }
  if (nodes.length === 0 && metadata.length === 0 && changedIds.length === 0) {
    return <p className="mt-2 text-xs text-muted-foreground">No document changes to review.</p>
  }

  return (
    <div className="mt-2 max-h-64 space-y-2 overflow-y-auto rounded-md border border-border/70 bg-background/70 p-2 text-xs">
      {nodes.map((entry, index) => {
        const before = record(entry.before)
        const after = record(entry.after)
        const id = typeof entry.id === "string" ? entry.id : `change-${index + 1}`
        const kind = typeof entry.kind === "string" ? entry.kind : "modified"
        return (
          <article key={`${id}-${index}`} className="space-y-1 border-b border-border/60 pb-2 last:border-b-0 last:pb-0">
            <p className="font-medium text-foreground">{kind}: {id}</p>
            {before && <p className="break-words text-muted-foreground"><span className="font-medium">Before: </span>{shortText(before.preview ?? before.type)}</p>}
            {after && <p className="break-words text-foreground"><span className="font-medium">After: </span>{shortText(after.preview ?? after.type)}</p>}
          </article>
        )
      })}
      {nodes.length === 0 && changedIds.map((id) => <p key={id} className="break-all text-muted-foreground">Changed block: {id}</p>)}
      {metadata.map((entry, index) => (
        <article key={`metadata-${index}`} className="border-t border-border/60 pt-2">
          <p className="font-medium text-foreground">Document {typeof entry.field === "string" ? entry.field : "settings"} changed</p>
          <p className="break-words text-muted-foreground"><span className="font-medium">Before: </span>{shortText(entry.before ?? entry.oldValue)}</p>
          <p className="break-words text-foreground"><span className="font-medium">After: </span>{shortText(entry.after ?? entry.newValue)}</p>
        </article>
      ))}
      {(changes?.truncated === true || metadata.some((entry) => entry.truncated === true)) && <p className="text-muted-foreground">Some changes are omitted from this compact review.</p>}
    </div>
  )
}

/** A small, opt-in control surface shown only on WebMCP-capable top-level pages. */
export function LiveDocumentToolsPanel({ tools }: { tools: LiveDocumentToolsState }) {
  if (!tools.supported) return null

  const activity = tools.activity
  const running = activity?.status === "running"
  const result = activity?.result
  const canUndo = Boolean(tools.undoRevision ?? activity?.appliedRevision ?? result?.appliedRevision)
  const canReview = Boolean(result?.applied || result?.changes || canUndo)
  const statusText = tools.registered
    ? activity?.message ?? "Connected to this document."
    : tools.connected ? "Connecting to this document…" : tools.registrationError ? "AI tools could not be enabled." : "AI tools are off."

  return (
    <details className="fixed bottom-3 right-3 z-50 w-[min(23rem,calc(100vw-1.5rem))] rounded-lg border border-border bg-card/95 text-card-foreground shadow-lg backdrop-blur">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span>Live page AI tools</span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
          {tools.registered ? "Connected" : tools.connected ? "Connecting" : "Off"}
        </span>
      </summary>
      <div className="space-y-3 border-t border-border/70 px-3 py-3">
        <label className="flex items-start gap-2 text-xs leading-relaxed">
          <input
            type="checkbox"
            className="mt-0.5 accent-primary"
            checked={tools.connected}
            onChange={(event) => tools.setConnected(event.currentTarget.checked)}
          />
          <span><span className="font-medium">Enable AI tools for this document</span><br /><span className="text-muted-foreground">Allows the connected assistant to read the open document.</span></span>
        </label>
        <label className="flex items-start gap-2 text-xs leading-relaxed">
          <input
            type="checkbox"
            className="mt-0.5 accent-primary"
            checked={tools.editingEnabled}
            disabled={!tools.connected || !tools.registered}
            onChange={(event) => tools.setEditingEnabled(event.currentTarget.checked)}
          />
          <span><span className="font-medium">Allow AI edits</span><br /><span className="text-muted-foreground">Changes use the document undo history and normal save flow.</span></span>
        </label>

        <p role="status" aria-live="polite" aria-atomic="true" className="text-xs text-muted-foreground">
          {statusText}
        </p>
        {tools.registrationError && <p role="alert" className="text-xs text-destructive">{tools.registrationError}</p>}
        {activity?.result?.error && activity.toolName !== "showChanges" && <p role="alert" className="text-xs text-destructive">{activity.result.error.message}</p>}
        {activity?.result?.diagnostics?.length ? (
          <ul className="max-h-24 list-disc space-y-1 overflow-y-auto pl-4 text-xs text-muted-foreground" aria-label="Compilation diagnostics">
            {activity.result.diagnostics.slice(0, 5).map((diagnostic, index) => <li key={`${index}-${diagnostic}`}>{shortText(diagnostic, 220)}</li>)}
          </ul>
        ) : null}

        {tools.connected && (
          <div className="flex flex-wrap gap-2">
            {running && <button type="button" className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={tools.stop}>Stop</button>}
            {canReview && <button type="button" className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void tools.reviewChanges()}>Review changes</button>}
            {canUndo && tools.editingEnabled && <button type="button" className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void tools.undoChanges()}>Undo changes</button>}
          </div>
        )}
        <ReviewDetails review={tools.review} />
      </div>
    </details>
  )
}
