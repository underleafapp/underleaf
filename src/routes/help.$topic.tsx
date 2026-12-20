import { Link, createFileRoute, useParams } from "@tanstack/react-router"
import { ArrowLeftIcon, ArrowRightIcon } from "@underleaf/document-export/product-icons"
import { useEffect, useMemo } from "react"

import { LegalPageLayout } from "@/components/legal-page-layout"
import { PROSE_CLASS_NAME } from "@/features/legal/legal-document"
import { HelpBlock, proseRuns } from "@/features/help/help-blocks"
import { HelpGuideNav } from "@/features/help/help-guide-nav"
import { guideContent, guides } from "@/lib/help-content"
import { slugify } from "@/lib/help-search"

export const Route = createFileRoute("/help/$topic")({
  component: HelpTopicPage,
})

function HelpTopicPage() {
  const { topic } = useParams({ from: "/help/$topic" })
  const content = guideContent[topic]
  const guideIndex = guides.findIndex((guide) => guide.slug === topic)
  const guide = guides[guideIndex]
  const previous = guideIndex > 0 ? guides[guideIndex - 1] : undefined
  const next = guideIndex >= 0 && guideIndex < guides.length - 1 ? guides[guideIndex + 1] : undefined

  const items = useMemo(
    () => (content?.sections ?? []).map((section) => ({ title: section.heading, href: `#${slugify(section.heading)}` })),
    [content],
  )

  if (!content) {
    return (
      <LegalPageLayout current="/help" initialActiveId="" items={[]} asideBefore={<HelpGuideNav />}>
        <main className="pt-10 pb-20">
          <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">Guide not found</h1>
          <p className="mt-3 text-muted-foreground">
            There is no help guide at this address. <Link to="/help" className="text-primary hover:underline">See all guides</Link>.
          </p>
        </main>
      </LegalPageLayout>
    )
  }

  return (
    <LegalPageLayout
      key={topic}
      current="/help"
      initialActiveId={items[0]?.href.slice(1) ?? ""}
      items={items}
      asideBefore={<HelpGuideNav activeSlug={topic} />}
    >
      <ScrollToHash />
      <main className="pt-10 pb-12">
        <div className="mb-10">
          <Link to="/help" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeftIcon className="size-3.5" />
            Help Center
          </Link>
          <h1 className="mt-4 text-2xl md:text-3xl font-semibold tracking-tight">{content.title}</h1>
          {guide && <p className="mt-2 text-muted-foreground">{guide.description}</p>}
        </div>

        <div>
          {content.sections.map((section) => (
            <section key={section.heading} className="mt-10 first:mt-0">
              {/* The heading opens the first prose run, so it keeps prose's spacing. */}
              {proseRuns(section.content, true).map((run, runIndex) => run.prose
                ? (
                  <div key={runIndex} className={PROSE_CLASS_NAME}>
                    {runIndex === 0 && <h2 id={slugify(section.heading)}>{section.heading}</h2>}
                    {run.blocks.map((block, index) => <HelpBlock key={index} block={block} />)}
                  </div>
                )
                : run.blocks.map((block, index) => <HelpBlock key={`${runIndex}-${index}`} block={block} />))}
            </section>
          ))}
        </div>

        {(previous || next) && (
          <nav aria-label="More guides" className="mt-16 grid gap-3 sm:grid-cols-2">
            {previous ? (
              <Link to="/help/$topic" params={{ topic: previous.slug }} className="group rounded-lg border border-border px-4 py-3 transition-colors hover:border-border hover:bg-muted/30">
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><ArrowLeftIcon className="size-3" />Previous</span>
                <span className="mt-1 block text-sm font-medium">{previous.title}</span>
              </Link>
            ) : <span />}
            {next && (
              <Link to="/help/$topic" params={{ topic: next.slug }} className="group rounded-lg border border-border px-4 py-3 text-right transition-colors hover:border-border hover:bg-muted/30">
                <span className="flex items-center justify-end gap-1.5 text-xs text-muted-foreground">Next<ArrowRightIcon className="size-3" /></span>
                <span className="mt-1 block text-sm font-medium">{next.title}</span>
              </Link>
            )}
          </nav>
        )}
      </main>
    </LegalPageLayout>
  )
}

/** Search results link to a section by hash; bring it into view once rendered. */
function ScrollToHash() {
  useEffect(() => {
    const hash = window.location.hash
    if (!hash) return
    const frame = requestAnimationFrame(() => document.getElementById(hash.replace(/^#/, ""))?.scrollIntoView({ block: "start" }))
    return () => cancelAnimationFrame(frame)
  }, [])
  return null
}
