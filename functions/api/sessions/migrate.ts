/** Anonymous-to-account migration was intentionally removed with V1 storage. */
export const onRequestPost: PagesFunction = async () => new Response(JSON.stringify({
  error: "Document and session migration is not supported",
  code: "MIGRATION_REMOVED",
}), { status: 410, headers: { "Content-Type": "application/json" } })
