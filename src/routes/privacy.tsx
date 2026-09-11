import { createFileRoute } from "@tanstack/react-router"

import { LegalPageLayout } from "@/components/legal-page-layout"
import { LegalDocumentContent } from "@/features/legal/legal-document"
import { privacyDocument } from "@/features/legal/privacy-content"

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
})

function PrivacyPage() {
  return (
    <LegalPageLayout
      alternatePage={{ label: "Terms", to: "/terms" }}
      initialActiveId={privacyDocument.initialActiveId}
      items={privacyDocument.items}
    >
      <LegalDocumentContent document={privacyDocument} />
    </LegalPageLayout>
  )
}
