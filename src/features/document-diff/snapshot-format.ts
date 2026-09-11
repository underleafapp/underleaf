import type { DocumentVersionSnapshot } from "@/editor/document/storage"

function formatSnapshotDate(timestamp: number): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return "Unknown date"
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date)
}

export function snapshotLabel(snapshot: DocumentVersionSnapshot): string {
  const title = snapshot.label?.trim() || snapshot.title.trim() || "Untitled document"
  const type = snapshot.type === "manual_save" ? "Manual save" : "Auto-save"
  return `${title} · ${type} · ${snapshot.nodeCount} blocks · ${formatSnapshotDate(snapshot.timestamp)}`
}
