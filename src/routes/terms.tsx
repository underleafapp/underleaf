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
  { title: "4. Accounts and Anonymous Use", href: "#accounts" },
  { title: "5. User Content", href: "#content" },
  { title: "6. Acceptable Use", href: "#acceptable-use" },
  { title: "7. AI Features", href: "#ai" },
  { title: "8. Pricing, Subscriptions and Payments", href: "#pricing" },
  { title: "9. Intellectual Property", href: "#ip" },
  { title: "10. Third-Party Services", href: "#third-party" },
  { title: "11. Disclaimer of Warranties", href: "#disclaimer" },
  { title: "12. Limitation of Liability", href: "#liability" },
  { title: "13. Termination", href: "#termination" },
  { title: "14. Changes to Terms and Prices", href: "#changes" },
  { title: "15. Governing Law", href: "#governing-law" },
  { title: "16. Contact", href: "#contact" },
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
                <h2 id="acceptance">1. Acceptance of Terms</h2>
                <p>
                  By accessing or using Underleaf (the "Service"), you agree to be bound by these Terms of Service and the Privacy Policy. If you do not agree, do not use the Service.
                </p>

                <h2 id="description">2. Description of Service</h2>
                <p>
                  Underleaf is an AI-assisted document editor that lets you compose documents with native rich-text content and compile them to PDF in your browser. Key characteristics:
                </p>
                <ul>
                  <li><strong>Cloud-first.</strong> Your documents, images, and version history are stored securely in the cloud via Cloudflare's global network. They are automatically saved as you edit and are available across your devices.</li>
                  <li><strong>In-browser compilation.</strong> PDFs are compiled locally in your browser using WebAssembly. No document content is sent to a server for compilation.</li>
                  <li><strong>Exports.</strong> You can download PDFs and export Word (DOCX) documents. Export limits apply per plan.</li>
                  <li><strong>Desktop app.</strong> A desktop application is available in which documents are stored as files on your own device and can be used offline. Desktop documents live locally and are not synced to the cloud.</li>
                  <li><strong>Accounts are optional for editing.</strong> You can use the editor and compile documents without signing up. Some features, including the AI Agent and DOCX export, require a signed-in account.</li>
                  <li><strong>Plans and limits.</strong> The Service offers free and paid plans with different feature and usage limits, described on the pricing page.</li>
                </ul>

                <h2 id="eligibility">3. Eligibility</h2>
                <p>
                  You must be at least 13 years of age to use the Service. By using Underleaf, you represent that you meet this requirement. You can use the Service without an account, but some features require you to sign in.
                </p>

                <h2 id="accounts">4. Accounts and Anonymous Use</h2>
                <p>
                  <strong>Sign-in.</strong> You can sign in to Underleaf with your Google account. Your Google email address, name, and profile picture are used to create and identify your account. We do not offer passwords, magic links, or other sign-in methods.
                </p>
                <p>
                  <strong>Anonymous use.</strong> If you do not sign in, the Service generates a random identifier stored in your browser's local storage. This identifier associates your documents and usage limits with your browser. Anonymous documents are tied to the browser where they were created, and anonymous users are subject to lower usage limits than signed-in accounts.
                </p>
                <p>
                  <strong>Signing in later.</strong> When you sign in, some data created anonymously (such as chat sessions and uploads) may be linked to your account. Anonymous documents remain associated with your browser.
                </p>
                <p>
                  <strong>Deleting your account.</strong> You can deactivate your account at any time, which signs you out and prevents further access. Your data is retained so your account can be restored if you sign in again. To remove your documents, delete them individually. If you have a paid subscription, cancel it before deactivating your account.
                </p>

                <h2 id="content">5. User Content</h2>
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
                  Your documents are stored in the cloud so they're available across devices. Access is tied to your account (or your browser identifier if you're not signed in). You can delete your documents at any time. Deleted content may continue to exist in backups or related records for a reasonable period.
                </p>
                <p>
                  If you publish a template to the template marketplace, you keep ownership of it and grant Underleaf a non-exclusive, worldwide, royalty-free license to host, display, and distribute it through the marketplace. You represent that published templates do not infringe any third-party rights.
                </p>

                <h2 id="acceptable-use">6. Acceptable Use</h2>
                <p>You agree not to misuse the Service. Prohibited conduct includes:</p>
                <ul>
                  <li>Using the Service for any illegal purpose or in violation of any applicable laws</li>
                  <li>Attempting to reverse engineer, decompile, or extract the source code of the application</li>
                  <li>Abusing AI features (e.g., automated scraping, excessive requests, or bypassing rate limits)</li>
                  <li>Circumventing usage limits, quotas, or rate limits, including through multiple accounts or identifiers</li>
                  <li>Uploading or generating content that is harmful, abusive, harassing, or otherwise objectionable</li>
                  <li>Publishing to the template marketplace content that is unlawful or infringing (marketplace publishing requires a premium subscription)</li>
                  <li>Interfering with or disrupting the integrity or performance of the Service</li>
                </ul>
                <p>
                  We may remove any content, including marketplace templates, at our discretion and without notice.
                </p>

                <h2 id="ai">7. AI Features</h2>
                <p>
                  Underleaf includes optional AI features, including the AI Agent chat assistant, inline rewrites, automatic document titles, text extraction from images and PDFs, and AI-assisted resolution of compilation errors. These features are powered by third-party AI providers (currently OpenAI, Google, and Groq). They are entirely optional, and all core features of the Service work without them.
                </p>
                <p>
                  The AI Agent requires a signed-in account. When you use an AI feature, your message and relevant document content are sent to a Cloudflare Pages Function, which forwards them to the selected AI provider solely to generate a response. Image attachments are not sent to the AI Agent; images may be sent to providers when you use text extraction.
                </p>
                <p>
                  By using AI features, you acknowledge and agree that:
                </p>
                <ul>
                  <li>Your content is processed by the AI provider in accordance with their terms and privacy policies</li>
                  <li>AI-generated content may be inaccurate, incomplete, or inappropriate; you should review all output before use</li>
                  <li>Your document data is not used for training or retained by the AI provider beyond the duration of the request</li>
                  <li>Underleaf is not responsible for the accuracy, legality, or appropriateness of AI-generated content</li>
                  <li>Daily token budgets and other usage limits apply to AI features and vary by plan</li>
                </ul>
                <p>
                  AI chat sessions are stored in the cloud so you can resume them. Sessions are retained up to per-plan limits, and the oldest sessions are pruned automatically.
                </p>

                <h2 id="pricing">8. Pricing, Subscriptions and Payments</h2>
                <p>
                  Underleaf is free to use. Paid plans add higher usage limits and premium features. Current plans, prices, and features are listed on the pricing page, which forms part of these Terms. Premium is currently offered at $5 per month, billed monthly. Dodo Payments may present and collect the equivalent amount in a supported local currency at checkout.
                </p>
                <p>
                  <strong>Free trial.</strong> New Premium subscriptions begin with a 7-day free trial. If you do not cancel before the trial ends, you will be charged for your subscription. You can cancel at any time.
                </p>
                <p>
                  <strong>Payment processing.</strong> Subscriptions are billed through our payment provider, Dodo Payments, which processes payments on our behalf. By subscribing, you agree to their terms and privacy policy. We do not store your payment card details.
                </p>
                <p>
                  <strong>Cancellation and failure.</strong> You can cancel your subscription at any time from the billing portal. If you cancel your subscription, or if a payment fails, your premium access ends and your account returns to the free plan.
                </p>
                <p>
                  <strong>Refunds and taxes.</strong> Subscription fees are non-refundable except where required by law. Any applicable taxes are in addition to the listed price.
                </p>
                <p>
                  <strong>Price changes.</strong> We may change subscription prices and plan structure from time to time, as described in Section 14.
                </p>

                <h2 id="ip">9. Intellectual Property</h2>
                <p>
                  The Service, including its code, design, branding, and underlying technology, is the intellectual property of Underleaf. The name "Underleaf," the Underleaf logo, and related branding are trademarks of Underleaf.
                </p>
                <p>
                  The Service incorporates open-source components, including Typst (MIT License), TipTap, and others. These are used in accordance with their respective licenses.
                </p>

                <h2 id="third-party">10. Third-Party Services</h2>
                <p>
                  Underleaf relies on several third-party services to operate:
                </p>
                <ul>
                  <li><strong>Cloudflare</strong>: hosting, storage, database, serverless functions, and rate limiting</li>
                  <li><strong>OpenAI, Google, and Groq</strong>: AI processing (see Section 7)</li>
                  <li><strong>Google</strong>: account sign-in</li>
                  <li><strong>Dodo Payments</strong>: subscription billing and payment processing (see Section 8)</li>
                  <li><strong>Resend</strong>: transactional email for account notifications</li>
                  <li><strong>Axiom</strong>: server-side logging and performance analytics</li>
                  <li><strong>Sentry</strong>: client-side error and crash reporting</li>
                  <li><strong>PostHog</strong>: product analytics (opt-out available in Settings, Privacy)</li>
                  <li><strong>jsDelivr</strong>: delivery of in-browser compiler assets</li>
                  <li><strong>Tesseract</strong>: in-browser text extraction from images</li>
                </ul>
                <p>
                  Each third-party service operates under its own terms of service and privacy policy. Underleaf is not responsible for the practices of these third parties.
                </p>

                <h2 id="disclaimer">11. Disclaimer of Warranties</h2>
                <p>
                  THE SERVICE IS PROVIDED "AS IS" AND "AS AVAILABLE," WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED. UNDERLEAF DISCLAIMS ALL WARRANTIES, INCLUDING BUT NOT LIMITED TO MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT.
                </p>
                <p>
                  Underleaf does not warrant that the Service will be uninterrupted, error-free, secure, or that defects will be corrected. PDF compilation depends on your browser and device capabilities. AI-generated content may not meet your expectations.
                </p>

                <h2 id="liability">12. Limitation of Liability</h2>
                <p>
                  TO THE MAXIMUM EXTENT PERMITTED BY LAW, UNDERLEAF SHALL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR EXEMPLARY DAMAGES ARISING OUT OF OR IN CONNECTION WITH YOUR USE OF THE SERVICE.
                </p>
                <p>
                  This includes, but is not limited to: loss of data (documents are stored in the cloud; you are responsible for your own backups), loss of profits, or damages resulting from reliance on AI-generated content. Underleaf's total liability for any claim arising from the Service shall not exceed the amount paid by you to use the Service.
                </p>

                <h2 id="termination">13. Termination</h2>
                <p>
                  Underleaf reserves the right to restrict, suspend, or terminate your access to the Service at any time, without prior notice, for conduct that violates these Terms or is otherwise harmful to the Service or others.
                </p>
                <p>
                  If you cancel your subscription, or if a payment fails, your account returns to the free plan and premium features become unavailable immediately.
                </p>

                <h2 id="changes">14. Changes to Terms and Prices</h2>
                <p>
                  Underleaf may update these Terms of Service from time to time. We will notify users of material changes by updating the "Last updated" date at the top of this page and, where practicable, by in-app notice or email. Your continued use of the Service after changes constitutes acceptance of the new terms.
                </p>
                <p>
                  We may also change our pricing, plans, features, and usage limits. If a change affects the price of your subscription, we will give you at least 30 days notice (by email if you have an account, or in-app otherwise), and the change will take effect at your next renewal period. If you do not agree with a change, you may cancel your subscription before it takes effect. Changes to free plan features and usage limits take effect when announced.
                </p>

                <h2 id="governing-law">15. Governing Law</h2>
                <p>
                  These Terms shall be governed by and construed in accordance with the laws of the State of California, without regard to its conflict of law provisions. Any disputes arising under these Terms shall be resolved in the courts of San Francisco County, California.
                </p>

                <h2 id="contact">16. Contact</h2>
                <p>
                  If you have questions about these Terms of Service, please open an issue on the <a href="https://github.com/underleafapp" target="_blank" rel="noreferrer">Underleaf GitHub repository</a>.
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

      <div className="md:hidden fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] right-4 z-20">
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
