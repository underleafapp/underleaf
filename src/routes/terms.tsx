import { createFileRoute, Link } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { ListBulletsIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { LineNav, type LineNavItem } from "@/components/line-nav"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/terms")({
  component: TermsPage,
})

const TOC_ITEMS: LineNavItem[] = [
  { title: "1. Acceptance of Terms", href: "#acceptance" },
  { title: "2. Description of Service", href: "#description" },
  { title: "3. Eligibility", href: "#eligibility" },
  { title: "4. User Content", href: "#content" },
  { title: "5. Acceptable Use", href: "#acceptable-use" },
  { title: "6. AI Features", href: "#ai" },
  { title: "7. Intellectual Property", href: "#ip" },
  { title: "8. Third-Party Services", href: "#third-party" },
  { title: "9. Disclaimer of Warranties", href: "#disclaimer" },
  { title: "10. Limitation of Liability", href: "#liability" },
  { title: "11. Termination", href: "#termination" },
  { title: "12. Changes to Terms", href: "#changes" },
  { title: "13. Governing Law", href: "#governing-law" },
  { title: "14. Contact", href: "#contact" },
]

function TermsPage() {
  const [activeId, setActiveId] = useState("acceptance")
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
            to="/privacy"
            className="text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Privacy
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
                <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">Terms of Service</h1>
                <p className="mt-2 text-muted-foreground text-sm">
                  Last updated: July 2026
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
                <h2 id="acceptance">1. Acceptance of Terms</h2>
                <p>
                  By accessing or using Underleaf ("the Service"), you agree to be bound by these Terms of Service. If you do not agree, do not use the Service.
                </p>

                <h2 id="description">2. Description of Service</h2>
                <p>
                  Underleaf is an AI-powered document editor that lets you compose documents as blocks, arrange them on a visual canvas, and compile them to PDF in-browser using Typst WebAssembly. Key characteristics:
                </p>
                <ul>
                  <li><strong>Cloud-first.</strong> Your documents, images, and version history are stored securely in the cloud via Cloudflare's global network. They are automatically saved as you edit.</li>
                  <li><strong>No account required.</strong> Underleaf has no user accounts or sign-up. A random anonymous ID is generated locally for optional AI features.</li>
                  <li><strong>Optional AI Agent.</strong> An AI assistant can help edit documents when explicitly activated. This is entirely optional — all core features work without it.</li>
                  <li><strong>In-browser compilation.</strong> PDFs are compiled locally via WebAssembly. No document content is sent to a server for compilation.</li>
                </ul>

                <h2 id="eligibility">3. Eligibility</h2>
                <p>
                  You must be at least 13 years of age to use the Service. By using Underleaf, you represent that you meet this requirement. No registration or account is needed.
                </p>

                <h2 id="content">4. User Content</h2>
                <p>
                  You retain full ownership of all content you create using Underleaf, including documents, images, and any other materials ("User Content"). Underleaf does not claim any ownership rights over your content.
                </p>
                <p>
                  You are solely responsible for your User Content. You represent and warrant that:
                </p>
                <ul>
                  <li>You own or have the necessary rights to your content</li>
                  <li>Your content does not violate any applicable law or regulation</li>
                  <li>Your content does not infringe on the rights of any third party</li>
                </ul>
                <p>
                  Your documents are stored in the cloud so they're available across devices. Access is tied to your anonymous user ID — we cannot view your document content. You can delete your documents at any time.
                </p>

                <h2 id="acceptable-use">5. Acceptable Use</h2>
                <p>You agree not to misuse the Service. Prohibited conduct includes:</p>
                <ul>
                  <li>Using the Service for any illegal purpose or in violation of any applicable laws</li>
                  <li>Attempting to reverse engineer, decompile, or extract the source code of the application</li>
                  <li>Abusing the AI Agent endpoint (e.g., automated scraping, excessive requests, or bypassing rate limits)</li>
                  <li>Uploading or generating content that is harmful, abusive, harassing, or otherwise objectionable</li>
                  <li>Interfering with or disrupting the integrity or performance of the Service</li>
                </ul>

                <h2 id="ai">6. AI Features</h2>
                <p>
                  Underleaf includes an optional AI Agent that can help draft, edit, and refine document content. This feature is powered by multiple third-party AI providers:
                </p>
                <ul>
                  <li><strong>OpenAI</strong> — GPT-5 and o-series models (including GPT-5.4-nano, GPT-5.4-mini, GPT-5.4, GPT-5.6-sol, GPT-5.6-terra, GPT-5.6-luna, o3, o3-mini, and o4-mini)</li>
                  <li><strong>Google</strong> — Gemini models (including Gemini 3.5 Flash Lite and Gemini 3.6 Flash)</li>
                  <li><strong>Groq</strong> — Llama 3.3 70B Versatile</li>
                </ul>
                <p>
                  When you use the AI Agent, your message and relevant document context are sent to a Cloudflare Pages Function, which forwards them to the selected AI provider solely to generate a response. By using the AI Agent, you acknowledge and agree that:
                </p>
                <ul>
                  <li>Your content is processed by the AI provider in accordance with their terms and privacy policies</li>
                  <li>AI-generated content may be inaccurate, incomplete, or inappropriate — you should review all output before use</li>
                  <li>Your document data is not used for training or retained by the AI provider beyond the duration of the request</li>
                  <li>Underleaf is not responsible for the accuracy, legality, or appropriateness of AI-generated content</li>
                </ul>
                <p>
                  You may bring your own API keys for OpenAI and Gemini models. When using your own key, your requests are sent under your own account with that provider.
                </p>

                <h2 id="ip">7. Intellectual Property</h2>
                <p>
                  The Service, including its code, design, branding, and underlying technology, is the intellectual property of Underleaf. The name "Underleaf," the Underleaf logo, and related branding are trademarks of Underleaf.
                </p>
                <p>
                  The Service incorporates open-source components, including Typst (MIT License), TipTap, and others. These are used in accordance with their respective licenses.
                </p>

                <h2 id="third-party">8. Third-Party Services</h2>
                <p>
                  Underleaf relies on several third-party services to operate:
                </p>
                <ul>
                  <li><strong>Cloudflare</strong> — hosting, Pages Functions, KV storage for chat sessions, and rate limiting</li>
                  <li><strong>OpenAI, Google, and Groq</strong> — AI processing (see Section 6)</li>
                  <li><strong>Axiom</strong> — error monitoring and performance analytics</li>
                  <li><strong>PostHog</strong> — product analytics (opt-out available in Settings → Privacy)</li>
                </ul>
                <p>
                  Each third-party service operates under its own terms of service and privacy policy. Underleaf is not responsible for the practices of these third parties.
                </p>

                <h2 id="disclaimer">9. Disclaimer of Warranties</h2>
                <p>
                  THE SERVICE IS PROVIDED "AS IS" AND "AS AVAILABLE," WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED. UNDERLEAF DISCLAIMS ALL WARRANTIES, INCLUDING BUT NOT LIMITED TO MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT.
                </p>
                <p>
                  Underleaf does not warrant that the Service will be uninterrupted, error-free, secure, or that defects will be corrected. PDF compilation depends on your browser and device capabilities. AI-generated content may not meet your expectations.
                </p>

                <h2 id="liability">10. Limitation of Liability</h2>
                <p>
                  TO THE MAXIMUM EXTENT PERMITTED BY LAW, UNDERLEAF SHALL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR EXEMPLARY DAMAGES ARISING OUT OF OR IN CONNECTION WITH YOUR USE OF THE SERVICE.
                </p>
                <p>
                  This includes, but is not limited to: loss of data (documents are stored locally and you are responsible for backups), loss of profits, or damages resulting from reliance on AI-generated content. Underleaf's total liability for any claim arising from the Service shall not exceed the amount paid by you to use the Service.
                </p>

                <h2 id="termination">11. Termination</h2>
                <p>
                  Underleaf reserves the right to restrict, suspend, or terminate your access to the Service at any time, without prior notice, for conduct that violates these Terms or is otherwise harmful to the Service or others.
                </p>
                <p>
                  Upon termination, your right to use the Service ceases immediately. Your documents (stored locally in your browser) are unaffected by termination of access to the web application.
                </p>

                <h2 id="changes">12. Changes to Terms</h2>
                <p>
                  Underleaf may update these Terms of Service from time to time. We will notify users of material changes by updating the "Last updated" date at the top of this page. Your continued use of the Service after changes constitutes acceptance of the new terms.
                </p>

                <h2 id="governing-law">13. Governing Law</h2>
                <p>
                  These Terms shall be governed by and construed in accordance with the laws of the State of California, without regard to its conflict of law provisions. Any disputes arising under these Terms shall be resolved in the courts of San Francisco County, California.
                </p>

                <h2 id="contact">14. Contact</h2>
                <p>
                  If you have questions about these Terms of Service, please open an issue on the Underleaf GitHub repository.
                </p>
              </div>
            </main>

            <footer className="w-full max-w-3xl px-6 py-8 mt-16 border-t border-border/40">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>&copy; {new Date().getFullYear()} Underleaf</span>
                <div className="flex items-center gap-4">
                  <Link to="/" className="hover:text-foreground transition-colors">Home</Link>
                  <Link to="/privacy" className="hover:text-foreground transition-colors">Privacy</Link>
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
