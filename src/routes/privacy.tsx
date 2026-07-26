import { createFileRoute } from "@tanstack/react-router"
import { DatabaseIcon, GlobeIcon, LockIcon, FileCodeIcon, RobotIcon, HardDrivesIcon, ChartBarHorizontalIcon } from "@phosphor-icons/react"
import { Separator } from "@/components/ui/separator"
import { AppSidebar } from "@/components/app-sidebar"

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
})

function PrivacyPage() {
  return (
    <div className="flex flex-col h-dvh overflow-hidden overscroll-none bg-muted dark:bg-card">
      <div className="flex flex-1 min-h-0 relative">
        <AppSidebar />
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-2xl mb-3 mr-3 mt-3">
          <div className="flex items-center px-6 py-3 shrink-0 border-b border-border/50">
            <h1 className="text-lg font-semibold tracking-tight">Privacy Policy</h1>
          </div>
          <div className="flex-1 overflow-y-auto">
            <div className="max-w-2xl px-4 md:px-8 py-12">
              <div className="space-y-10">
                <div>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    Underleaf is designed to respect your privacy. This policy explains what data we collect, how it's used, and your rights.
                  </p>
                </div>

                <Separator />

                <section>
                  <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
                    <DatabaseIcon className="size-4 text-primary" />
                    Document Storage
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    Your documents, images, and version history are stored exclusively in your browser's IndexedDB — a local database on your device. They are never automatically synced or uploaded anywhere. If you clear your browser storage, your documents will be permanently deleted.
                  </p>
                </section>

                <Separator />

                <section>
                  <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
                    <RobotIcon className="size-4 text-primary" />
                    AI Agent
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    Underleaf includes an optional AI Agent feature (Sparkles icon). When you send a message to the AI Agent, the following is transmitted to our server:
                  </p>
                  <div className="space-y-2 text-sm text-muted-foreground mt-3">
                    <div className="flex items-start gap-2">
                      <span className="text-muted-foreground/40 mt-1 shrink-0">{"\u2022"}</span>
                      <span>Your chat message and the current block content, title, and PDF options from your document</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-muted-foreground/40 mt-1 shrink-0">{"\u2022"}</span>
                      <span>A randomly-generated anonymous user ID stored in your browser (no personal identifiers)</span>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed mt-3">
                    This data is received by a Cloudflare Pages Function, which forwards it to Google Gemini. The AI provider processes your content solely to generate a response. Your document data is never used for training or retained by the AI provider beyond the duration of the request.
                  </p>
                  <p className="text-sm text-muted-foreground leading-relaxed mt-3">
                    The AI Agent is entirely optional. You can use all core features of Underleaf (creating documents, compiling PDFs, exporting Word files) without ever opening the AI Agent. No document content is sent anywhere unless you explicitly use this feature.
                  </p>
                </section>

                <Separator />

                <section>
                  <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
                    <HardDrivesIcon className="size-4 text-primary" />
                    Chat Session Storage (Cloudflare KV)
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    When you use the AI Agent, your chat session is stored in Cloudflare KV — a key-value data store. Each session stores your messages, the document state (blocks, title, PDF options) at the time of the conversation, and is linked to an anonymous user ID. Sessions are retained so you can resume previous conversations. We do not access, analyze, or share these stored sessions.
                  </p>
                  <p className="text-sm text-muted-foreground leading-relaxed mt-3">
                    You can start a new chat at any time by clicking the "+" button in the AI Agent panel. Sessions not actively used may be automatically pruned.
                  </p>
                </section>

                <Separator />

                <section>
                  <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
                    <GlobeIcon className="size-4 text-primary" />
                    Network & App Loading
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    Underleaf requires an internet connection to load the application and compile PDFs. When you visit the app, the browser fetches JavaScript, WASM binaries, fonts, and Typst compiler assets from Cloudflare Pages and a CDN. Your documents and edits are stored locally in IndexedDB, but a network connection is needed to load the app and initialize the Typst compiler. PDF compilation runs entirely in-browser via WebAssembly — no server-side processing.
                  </p>
                </section>

                <Separator />

                <section>
                  <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
                    <FileCodeIcon className="size-4 text-primary" />
                    Cookies & Local Storage
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    Underleaf uses only essential first-party cookies for authentication and security purposes. These are:
                  </p>
                  <div className="space-y-2 text-sm text-muted-foreground mt-3">
                    <div className="flex items-start gap-2">
                      <span className="text-muted-foreground/40 mt-1 shrink-0">{"\u2022"}</span>
                      <span><strong className="text-foreground font-medium">__session</strong> — Authentication cookie (essential, 30 days, HttpOnly, SameSite=Lax)</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-muted-foreground/40 mt-1 shrink-0">{"\u2022"}</span>
                      <span><strong className="text-foreground font-medium">auth_state</strong> — OAuth security cookie (essential, 10 minutes, HttpOnly, SameSite=Lax)</span>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed mt-3">
                    No third-party cookies, advertising cookies, or social media pixels are used. Local storage is used solely for user preferences (theme, panel layout, privacy settings) and an anonymous user ID for AI agent sessions. You can clear all local data at any time through your browser settings.
                  </p>
                </section>

                <Separator />

                <section>
                  <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
                    <LockIcon className="size-4 text-primary" />
                    Error Monitoring & Performance
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    Underleaf uses <strong className="text-foreground font-medium">Axiom</strong> (axiom.co), a privacy-respecting observability platform, for error monitoring and performance analytics. When an error occurs in the application, a report containing the error message, stack trace, page URL, and browser version is sent to Axiom. This data is used solely to diagnose and fix issues. It contains no personal identifiers, is never used for profiling, and is stored in accordance with Axiom's security practices.
                  </p>
                  <p className="text-sm text-muted-foreground leading-relaxed mt-3">
                    Core Web Vitals (page load performance metrics such as Largest Contentful Paint and Cumulative Layout Shift) are collected anonymously to monitor application performance. This data is aggregated and cannot be linked to individual users.
                  </p>
                </section>

                <Separator />

                <section>
                  <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
                    <ChartBarHorizontalIcon className="size-4 text-primary" />
                    Product Analytics
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    Underleaf uses <strong className="text-foreground font-medium">PostHog</strong> (posthog.com), a product analytics platform, to understand how the application is used and to guide product improvements. The following data is collected:
                  </p>
                  <div className="space-y-2 text-sm text-muted-foreground mt-3">
                    <div className="flex items-start gap-2">
                      <span className="text-muted-foreground/40 mt-1 shrink-0">{"\u2022"}</span>
                      <span>Page views and feature usage (which block types are used, compilation events, exports, AI agent interactions)</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-muted-foreground/40 mt-1 shrink-0">{"\u2022"}</span>
                      <span>Session recordings of UI interactions (text content and inputs are masked — document text is never recorded)</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-muted-foreground/40 mt-1 shrink-0">{"\u2022"}</span>
                      <span>Anonymous user ID (a random UUID stored in your browser — no personal identifiers)</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-muted-foreground/40 mt-1 shrink-0">{"\u2022"}</span>
                      <span>Browser version, device type, and approximate location (country-level only, from IP)</span>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed mt-3">
                    This data is used solely to improve the product. It is never sold or shared for marketing purposes. You can opt out at any time in your <strong className="text-foreground font-medium">Settings → Privacy</strong> panel.
                  </p>
                  <p className="text-sm text-muted-foreground leading-relaxed mt-3">
                    The application does not include advertising trackers or social media pixels. No data is sold or shared for marketing purposes.
                  </p>
                </section>

                <Separator />

                <section>
                  <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
                    <FileCodeIcon className="size-4 text-primary" />
                    Rate Limiting
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    The AI Agent API endpoint is rate-limited by IP address to prevent abuse. This is a temporary check and no IP data is stored beyond the rate limit window.
                  </p>
                </section>

                <Separator />

                <section>
                  <h2 className="text-lg font-semibold mb-3">Your Rights & Control</h2>
                  <div className="space-y-3 text-sm text-muted-foreground leading-relaxed">
                    <p>
                      <strong className="text-foreground font-medium">Complete control.</strong> Your documents are stored in your browser — you own them. Delete documents individually from the landing page, or clear browser storage to remove everything.
                    </p>
                    <p>
                      <strong className="text-foreground font-medium">No account required.</strong> Underleaf has no user accounts or sign-up. The anonymous user ID used for AI sessions is a random UUID generated on first use and stored in localStorage — it cannot be linked to your identity.
                    </p>
                    <p>
                      <strong className="text-foreground font-medium">Export anytime.</strong> Export documents as PDF or Word (.docx) files. These are your documents.
                    </p>
                    <p>
                      <strong className="text-foreground font-medium">Opt out of AI.</strong> You can use the full editor, compile PDFs, and manage documents without ever using the AI Agent. No document data is sent anywhere unless you explicitly open and use the AI chat.
                    </p>
                    <p>
                      <strong className="text-foreground font-medium">Opt out of analytics.</strong> Usage analytics help us improve the product. You can disable them anytime in <strong className="text-foreground font-medium">Settings → Privacy</strong> — no data will be collected after opting out.
                    </p>
                  </div>
                </section>

                <Separator />

                <section>
                  <h2 className="text-lg font-semibold mb-3">Contact</h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    If you have questions about this privacy policy, please open an issue on the Underleaf GitHub repository.
                  </p>
                  <p className="text-xs text-muted-foreground mt-6">
                    Last updated: July 2026
                  </p>
                </section>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}
