import { createFileRoute, redirect } from "@tanstack/react-router"
import { isLocalMode } from "@/lib/product-mode"
import { DocumentsPage } from "@/features/home/documents-page"

export const Route = createFileRoute("/home")({
  validateSearch: () => ({}),
  // The local editor has no document list: files are opened from the CLI.
  beforeLoad: () => { if (isLocalMode()) throw redirect({ to: "/" }) },
  component: DocumentsPage,
})
