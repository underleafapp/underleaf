import type { ReactNode } from "react"

import type { LineNavItem } from "@/components/line-nav"

export type LegalDocument = {
  title: string
  lastUpdated: string
  initialActiveId: string
  items: LineNavItem[]
  content: ReactNode
}

export type LegalSectionProps = {
  id: string
  title: string
  children: ReactNode
}

/** Keep section markup identical while giving legal copy a typed boundary. */
export function LegalSection({ id, title, children }: LegalSectionProps) {
  return (
    <>
      <h2 id={id}>{title}</h2>
      {children}
    </>
  )
}

export const PROSE_CLASS_NAME = `prose prose-neutral dark:prose-invert max-w-none
  prose-headings:scroll-mt-24 prose-headings:font-medium
  prose-a:text-primary prose-a:no-underline hover:prose-a:underline
  prose-strong:text-foreground prose-strong:font-medium
  prose-h2:text-xl prose-h2:mt-10
  prose-h3:text-lg prose-h3:mt-6
  prose-p:text-foreground/80 prose-p:leading-relaxed
  prose-li:text-foreground/80
  prose-ul:mt-2
  prose-code:font-normal prose-code:text-[0.9em] prose-code:before:content-none prose-code:after:content-none
`

export function LegalDocumentContent({ document }: { document: LegalDocument }) {
  return (
    <main className="pt-10 pb-20">
      <div className="mb-10">
        <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">{document.title}</h1>
        <p className="mt-2 text-muted-foreground text-sm">
          Last updated: {document.lastUpdated}
        </p>
      </div>

      <div className={PROSE_CLASS_NAME}>
        {document.content}
      </div>
    </main>
  )
}
