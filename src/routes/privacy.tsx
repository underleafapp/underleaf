import { createFileRoute, Link } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { ListBulletsIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { LineNav, type LineNavItem } from "@/components/line-nav"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
})

const TOC_ITEMS: LineNavItem[] = [
  { title: "Document Storage", href: "#document-storage" },
  { title: "AI Agent", href: "#ai-agent" },
  { title: "Chat Session Storage", href: "#chat-sessions" },
  { title: "Network & App Loading", href: "#network-loading" },
  { title: "Cookies & Local Storage", href: "#cookies" },
  { title: "Error Monitoring & Performance", href: "#error-monitoring" },
  { title: "Product Analytics", href: "#analytics" },
  { title: "Billing Information", href: "#billing" },
  { title: "Rate Limiting", href: "#rate-limiting" },
  { title: "Your Rights & Control", href: "#rights" },
  { title: "Contact", href: "#contact" },
]

function PrivacyPage() {
  const [activeId, setActiveId] = useState("document-storage")
  const [mobileTocOpen, setMobileTocOpen] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  const handleScroll = () => {
    const scrollPosition = 140
    let current = TOC_ITEMS[0].href.replace("#", "")

    for (const entry of TOC_ITEMS) {
      const id = entry.href.replace("#", "")
      const el = document.getElementById(id)
      if (el && el.getBoundingClientRect().top <= scrollPosition) {
        current = id
      }
    }
    setActiveId(current)
  }

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.addEventListener("scroll", handleScroll, { passive: true })
    return () => el.removeEventListener("scroll", handleScroll)
  }, [handleScroll])

  return (
    <div className="flex flex-col h-dvh bg-background">
      <nav className="sticky top-0 z-10 flex items-center justify-between w-full max-w-6xl px-6 py-3 md:py-4 mx-auto bg-background/80 backdrop-blur-md">
        <Link to="/" className="flex items-center gap-2">
          <img src="/underleaf-icon.png" alt="Underleaf" className="h-5" />
          <span className="text-sm font-medium tracking-tight">Underleaf</span>
        </Link>
        <div className="flex items-center gap-3">
          <Link
            to="/terms"
            className="text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Terms
          </Link>
        </div>
      </nav>

      <div className="flex-1 flex justify-center min-h-0">
        <div className="flex w-full max-w-6xl px-4 md:px-6 gap-8 md:gap-12 lg:gap-16">
          <aside className="hidden md:block shrink-0 w-48 pt-12">
            <div className="space-y-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                On this page
              </p>
              <LineNav
                items={TOC_ITEMS}
                activeHref={activeId ? `#${activeId}` : undefined}
                scrollActiveIntoView={false}
                onItemClick={(item) => {
                  const id = item.href.replace("#", "")
                  const el = document.getElementById(id)
                  if (el) {
                    el.scrollIntoView({ behavior: "smooth", block: "start" })
                  }
                  setActiveId(id)
                }}
              />
            </div>
          </aside>

          <div ref={scrollRef} className="flex-1 min-w-0 overflow-y-auto scroll-fade">
            <main className="pt-10 pb-20">
              <div className="mb-10">
                <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">Privacy Policy</h1>
                <p className="mt-2 text-muted-foreground text-sm">
                  Last updated: August 2026
                </p>
              </div>

              <div className="prose prose-neutral dark:prose-invert max-w-none
                prose-headings:scroll-mt-24 prose-headings:font-medium
                prose-a:text-primary prose-a:no-underline hover:prose-a:underline
                prose-strong:text-foreground prose-strong:font-medium
                prose-h2:text-xl prose-h2:mt-10
                prose-h3:text-lg prose-h3:mt-6
                prose-p:text-foreground/80 prose-p:leading-relaxed
                prose-li:text-foreground/80
                prose-ul:mt-2
              ">
                <p>
                  Underleaf is designed to respect your privacy. This policy explains what data we collect, how it's used, and your rights.
                </p>

                <h2 id="document-storage">Document Storage</h2>
                <p>
                  Your documents, images, and version history are stored securely in the cloud via Cloudflare's global network (R2 object storage and D1 database). Drafts are automatically saved to the cloud as you edit, so they're always backed up. PDF compilation runs entirely in-browser via WebAssembly.
                </p>

                <h2 id="ai-agent">AI Agent</h2>
                <p>
                  Underleaf includes optional AI features, including the AI Agent chat assistant, inline rewrites, automatic document titles, text extraction from images and PDFs, and AI-assisted resolution of compilation errors. The AI Agent requires a signed-in account. When you send a message to the AI Agent, the following is transmitted to our server:
                </p>
                <ul>
                  <li>Your chat message, the full content of your document (blocks, title, and PDF options), and any image descriptions</li>
                  <li>Your signed-in account identifier</li>
                </ul>
                <p>
                  This data is received by a Cloudflare Pages Function, which forwards it to the selected AI provider (<strong>OpenAI</strong> or <strong>Google</strong>) solely to generate a response. Your document data is never used for training or retained by the AI provider beyond the duration of the request. Image attachments in the chat are not sent to the AI model; images may be sent to providers only when you use text extraction.
                </p>
                <p>
                  Some lightweight AI features (automatic document titles, inline rewrites, and compile-error fixes) are powered by Groq, Google, and OpenAI and transmit only the relevant excerpts of your document.
                </p>
                <p>
                  AI features are entirely optional. You can use all core features of Underleaf (creating documents, compiling PDFs, exporting Word files) without ever using them. No document content is sent anywhere unless you use one of these features.
                </p>

                <h2 id="chat-sessions">Chat Session Storage</h2>
                <p>
                  When you use the AI Agent, your chat session is stored in the cloud (a Cloudflare D1 database). Each session stores your messages, the document state (blocks, title, PDF options) at the time of the conversation, and is linked to your user ID (or an anonymous user ID if you're not signed in). Sessions are retained so you can resume previous conversations. We do not access, analyze, or share these stored sessions.
                </p>
                <p>
                  You can start a new chat at any time by clicking the "+" button in the AI Agent panel. Sessions are retained up to per-plan limits (10 for anonymous users, 30 on the free plan, 500 on Premium), and the oldest sessions are pruned automatically.
                </p>

                <h2 id="network-loading">Network & App Loading</h2>
                <p>
                  Underleaf requires an internet connection to load the application. When you visit the app, the browser fetches JavaScript, WASM binaries, fonts, and Typst compiler assets from Cloudflare Pages and a CDN. Your documents and edits are stored securely in the cloud (Cloudflare R2 object storage with a D1 database index) and auto-save as you type. PDF compilation runs entirely in-browser via WebAssembly with no server-side processing.
                </p>

                <h2 id="cookies">Cookies & Local Storage</h2>
                <p>
                  Underleaf uses only essential first-party cookies for authentication and security purposes. These are:
                </p>
                <ul>
                  <li><strong>__session</strong>: Authentication cookie (essential, 30 days, HttpOnly, SameSite=Lax)</li>
                </ul>
                <p>
                  No third-party cookies, advertising cookies, or social media pixels are used. Local storage is used solely for user preferences (theme, panel layout, privacy settings) and an anonymous user ID for AI agent sessions. You can clear all local data at any time through your browser settings.
                </p>

                <h2 id="error-monitoring">Error Monitoring & Performance</h2>
                <p>
                  Underleaf uses <strong>Axiom</strong> (axiom.co), a privacy-respecting observability platform, for error monitoring and performance analytics. When an error occurs in the application, a report containing the error message, error type, stack trace, page URL, browser version, and IP address is sent to Axiom. We also keep short-lived request logs (including your IP address and a Cloudflare request identifier) so we can diagnose outages and rate-limit abuse. This data is used solely to diagnose and fix issues, is never used for profiling, and is stored in accordance with Axiom's security practices.
                </p>
                <p>
                  We also use <strong>Sentry</strong> (sentry.io) for client-side error and crash reporting. Reports include stack traces, page URL, and browser version, and session replays may be captured at a low sampling rate (10% of sessions).
                </p>
                <p>
                  Core Web Vitals (page load performance metrics such as Largest Contentful Paint and Cumulative Layout Shift) are collected anonymously to monitor application performance. This data is aggregated and cannot be linked to individual users.
                </p>

                <h2 id="analytics">Product Analytics</h2>
                <p>
                  Underleaf uses <strong>PostHog</strong> (posthog.com), a product analytics platform, to understand how the application is used and to guide product improvements. The following data is collected:
                </p>
                <ul>
                  <li>Page views and feature usage (which block types are used, compilation events, exports, AI agent interactions)</li>
                  <li>Session recordings of UI interactions (text content and inputs are masked, so document text is never recorded)</li>
                  <li>Anonymous user ID (a random UUID stored in your browser, with no personal identifiers)</li>
                  <li>Browser version, device type, and approximate location (country-level only, from IP)</li>
                </ul>
                <p>
                  This data is used solely to improve the product. It is never sold or shared for marketing purposes. You can opt out at any time in your <strong>Settings → Privacy</strong> panel.
                </p>
                <p>
                  The application does not include advertising trackers or social media pixels. No data is sold or shared for marketing purposes.
                </p>

                <h2 id="billing">Billing Information</h2>
                <p>
                  If you subscribe to a paid plan, payment processing is handled by <strong>Dodo Payments</strong> (dodopayments.com). Dodo Payments receives your payment details; we store only your subscription status and billing history. When you sign in with Google, Google shares your email address, name, and profile picture with us, and our email provider <strong>Resend</strong> (resend.com) receives your email address to deliver account notifications.
                </p>

                <h2 id="rate-limiting">Rate Limiting</h2>
                <p>
                  The AI Agent API endpoint is rate-limited by IP address to prevent abuse. This is a temporary check and no IP data is stored beyond the rate limit window.
                </p>

                <h2 id="rights">Your Rights & Control</h2>
                <p>
                  <strong>Complete control.</strong> Your documents are stored securely in the cloud, and you own them. Delete documents individually from the dashboard at any time. Deleting your account deactivates it and signs you out; your data is retained so your account can be restored if you sign in again.
                </p>
                <p>
                  <strong>Accounts are optional.</strong> You can use Underleaf without signing up; an anonymous user ID (a random UUID stored in localStorage) is used for AI sessions and lower usage limits. Signing in with Google links your documents to your account and unlocks higher limits.
                </p>
                <p>
                  <strong>Export anytime.</strong> Export documents as PDF or Word (.docx) files. These are your documents.
                </p>
                <p>
                  <strong>Opt out of AI.</strong> You can use the full editor, compile PDFs, and manage documents without ever using the AI Agent. No document data is sent anywhere unless you explicitly open and use the AI chat.
                </p>
                <p>
                  <strong>Opt out of analytics.</strong> Usage analytics help us improve the product. You can disable them anytime in <strong>Settings → Privacy</strong>; no data will be collected after opting out.
                </p>

                <h2 id="contact">Contact</h2>
                <p>
                  If you have questions about this privacy policy, please open an issue on the Underleaf GitHub repository.
                </p>
              </div>
            </main>

            <footer className="w-full max-w-3xl px-6 py-8 mt-16 border-t border-border/40">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>&copy; {new Date().getFullYear()} Underleaf</span>
                <div className="flex items-center gap-4">
                  <Link to="/" className="hover:text-foreground transition-colors">Home</Link>
                  <Link to="/terms" className="hover:text-foreground transition-colors">Terms</Link>
                </div>
              </div>
            </footer>
          </div>
        </div>
      </div>

      <div className="md:hidden fixed bottom-4 right-4 z-20">
        <Button
          variant="outline"
          size="sm"
          className="rounded-full shadow-lg bg-background/80 backdrop-blur-md h-10 px-4 gap-2"
          onClick={() => setMobileTocOpen((o) => !o)}
        >
          <ListBulletsIcon className="size-3.5" />
          Sections
        </Button>
      </div>

      <AnimatePresence>
        {mobileTocOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-30 md:hidden"
          >
            <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" onClick={() => setMobileTocOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.95 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className="absolute bottom-20 right-4 left-4 rounded-xl border bg-card p-4 shadow-xl"
            >
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">
                On this page
              </p>
              <nav className="space-y-1">
                {TOC_ITEMS.map((entry) => {
                  const isActive = activeId === entry.href.replace("#", "")
                  return (
                    <button type="button"
                      key={entry.href}
                      className={cn(
                        "block w-full text-left text-sm px-3 py-1.5 rounded-lg transition-colors",
                        isActive
                          ? "bg-accent text-foreground font-medium"
                          : "text-muted-foreground hover:text-foreground hover:bg-accent/50",
                      )}
                      onClick={() => {
                        const id = entry.href.replace("#", "")
                        const el = document.getElementById(id)
                        if (el) {
                          el.scrollIntoView({ behavior: "smooth", block: "start" })
                        }
                        setActiveId(id)
                        setMobileTocOpen(false)
                      }}
                    >
                      {entry.title}
                    </button>
                  )
                })}
              </nav>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
