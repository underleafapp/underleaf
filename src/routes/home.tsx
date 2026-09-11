import { createFileRoute } from "@tanstack/react-router"
import { DocumentsPage } from "@/features/home/documents-page"

export const Route = createFileRoute("/home")({
  validateSearch: () => ({}),
  component: DocumentsPage,
})
