import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Analytics } from "@/lib/analytics"
import { captureSentryException } from "@/lib/sentry"
import { logger } from "@/lib/client-logger"
import { listMarketplaceTemplates, toggleUpvote } from "@/lib/marketplace"
import { TEMPLATES_CHANGED_EVENT } from "@/features/change-feed/use-application-change-feed"
import type { TemplateDefinition } from "@/types/template"
import type { MarketplaceCategory, MarketplaceSort } from "./home-template-view"

export function useMarketplaceTemplates(
  active: boolean,
  category: MarketplaceCategory,
  sort: MarketplaceSort,
  search: string,
  onTemplateUpdated?: (template: TemplateDefinition) => void,
) {
  const [templates, setTemplates] = useState<TemplateDefinition[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [upvotingIds, setUpvotingIds] = useState<Set<string>>(new Set())
  const requestIdRef = useRef(0)
  const refreshRef = useRef(fetchTemplatesOnChange)
  function fetchTemplatesOnChange() { void fetchTemplates(false) }
  refreshRef.current = fetchTemplatesOnChange

  useEffect(() => {
    if (!active) return
    const changed = () => refreshRef.current()
    window.addEventListener(TEMPLATES_CHANGED_EVENT, changed)
    return () => window.removeEventListener(TEMPLATES_CHANGED_EVENT, changed)
  }, [active])

  const fetchTemplates = useCallback(async (append = false, overrideSearch?: string) => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    setError(null)
    try {
      const result = await listMarketplaceTemplates({
        category: category === "all" ? undefined : category,
        sort,
        search: (overrideSearch ?? search) || undefined,
        cursor: append ? cursor ?? undefined : undefined,
      })
      if (requestId !== requestIdRef.current) return
      setTemplates((previous) => append ? [...previous, ...result.templates] : result.templates)
      setCursor(result.nextCursor)
    } catch (caught) {
      if (requestId !== requestIdRef.current) return
      logger.warn(`[home] fetchMarketTemplates failed: ${caught instanceof Error ? caught.message : String(caught)}`)
      captureSentryException(caught instanceof Error ? caught : new Error(String(caught)), { context: "fetchMarketTemplates" })
      setError("Failed to load templates")
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }, [category, cursor, search, sort])

  useEffect(() => {
    if (!active) return
    setCursor(null)
    void fetchTemplates(false)
  }, [active, category, sort]) // fetchTemplates reads the latest normalized search/cursor

  useEffect(() => {
    if (active) Analytics.marketplaceOpened()
  }, [active])

  const handleSearch = useCallback((event: React.FormEvent) => {
    event.preventDefault()
    if (search.trim()) Analytics.marketplaceSearched(search.trim())
    setCursor(null)
    void fetchTemplates(false)
  }, [fetchTemplates, search])

  const clearSearch = useCallback(() => {
    setCursor(null)
    void fetchTemplates(false, "")
  }, [fetchTemplates])

  const upvote = useCallback(async (template: TemplateDefinition) => {
    if (upvotingIds.has(template.id)) return
    setUpvotingIds((previous) => new Set(previous).add(template.id))
    try {
      const result = await toggleUpvote(template.id)
      Analytics.templateUpvoted(template.id)
      const updated = { ...template, upvotes: result.upvotes, hasUpvoted: result.upvoted }
      setTemplates((previous) => previous.map((entry) => entry.id === template.id ? updated : entry))
      onTemplateUpdated?.(updated)
    } catch (caught) {
      logger.warn(`[home] toggleUpvote failed: ${caught instanceof Error ? caught.message : String(caught)}`)
      toast.error("Failed to toggle upvote. Please try again.")
    } finally {
      setUpvotingIds((previous) => {
        const next = new Set(previous)
        next.delete(template.id)
        return next
      })
    }
  }, [onTemplateUpdated, upvotingIds])

  return {
    templates,
    loading,
    error,
    cursor,
    upvotingIds,
    fetchTemplates,
    handleSearch,
    clearSearch,
    upvote,
  }
}
