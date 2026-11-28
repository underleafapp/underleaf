import { createFileRoute } from "@tanstack/react-router"

import { LegalPageLayout } from "@/components/legal-page-layout"
import { LegalDocumentContent } from "@/features/legal/legal-document"
import { termsDocument } from "@/features/legal/terms-content"

export const Route = createFileRoute("/terms")({
  component: TermsPage,
})

function TermsPage() {
  return (
    <LegalPageLayout
      current="/terms"
      initialActiveId={termsDocument.initialActiveId}
      items={termsDocument.items}
    >
      <LegalDocumentContent document={termsDocument} />
    </LegalPageLayout>
  )
}
