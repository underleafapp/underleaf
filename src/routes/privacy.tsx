import { createFileRoute } from "@tanstack/react-router"
import { ArrowLeft, Shield, Database, Globe, Lock, FileCode, Bot, Server } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
})

function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="max-w-3xl mx-auto px-4 md:px-8 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Shield className="size-5 text-primary" />
            <h1 className="text-lg font-semibold">Privacy Policy</h1>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={() => window.open("/help", "_self")}>
            <ArrowLeft className="size-4" />
          </Button>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 md:px-8 py-12">
        <div className="space-y-10">
          <div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              talex is designed to respect your privacy. This policy explains what data we collect, how it's used, and your rights.
            </p>
          </div>

          <Separator />

          <section>
            <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
              <Database className="size-4 text-primary" />
              Document Storage
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Your documents, images, and version history are stored exclusively in your browser's IndexedDB — a local database on your device. They are never automatically synced or uploaded anywhere. If you clear your browser storage, your documents will be permanently deleted.
            </p>
          </section>

          <Separator />

          <section>
            <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
              <Bot className="size-4 text-primary" />
              AI Assistant
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              talex includes an optional AI Assistant feature (Sparkles icon). When you send a message to the AI Assistant, the following is transmitted to our server:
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
              This data is received by a Cloudflare Pages Function, which forwards it to a third-party AI provider (Groq with Llama 3.3 70B, or Google Gemini as fallback). The AI provider processes your content solely to generate a response. Your document data is never used for training or retained by the AI provider beyond the duration of the request.
            </p>
            <p className="text-sm text-muted-foreground leading-relaxed mt-3">
              The AI Assistant is entirely optional. You can use all core features of talex (creating documents, compiling PDFs, exporting Word files) without ever opening the AI Assistant. No document content is sent anywhere unless you explicitly use this feature.
            </p>
          </section>

          <Separator />

          <section>
            <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
              <Server className="size-4 text-primary" />
              Chat Session Storage (Cloudflare KV)
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              When you use the AI Assistant, your chat session is stored in Cloudflare KV — a key-value data store. Each session stores your messages, the document state (blocks, title, PDF options) at the time of the conversation, and is linked to an anonymous user ID. Sessions are retained so you can resume previous conversations. We do not access, analyze, or share these stored sessions.
            </p>
            <p className="text-sm text-muted-foreground leading-relaxed mt-3">
              You can start a new chat at any time by clicking the "+" button in the AI Assistant panel. Sessions not actively used may be automatically pruned.
            </p>
          </section>

          <Separator />

          <section>
            <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
              <Globe className="size-4 text-primary" />
              Network & App Loading
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              When you first load talex, the browser fetches the application code (JavaScript, WASM binaries, fonts, Typst compiler assets) from Cloudflare Pages and a CDN. After the initial page load, document editing works offline. PDF compilation requires the Typst compiler (WASM binary and font assets) to have been loaded successfully—compilation may not work if you navigate to the page while offline or if initialization fails. PDF compilation runs entirely in-browser via WebAssembly — no server-side processing.
            </p>
          </section>

          <Separator />

          <section>
            <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
              <Lock className="size-4 text-primary" />
              Tracking & Analytics
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              talex does not include any tracking scripts, analytics, telemetry, cookies, or third-party monitoring. There is no user profiling, session recording, or behavior analysis. The application has no backend that logs your activity beyond standard Cloudflare request metadata (IP address, user agent, request timing) which is used solely to serve the application files and is not used for profiling.
            </p>
          </section>

          <Separator />

          <section>
            <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
              <FileCode className="size-4 text-primary" />
              Rate Limiting
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              The AI Assistant API endpoint is rate-limited by IP address to prevent abuse. This is a temporary check and no IP data is stored beyond the rate limit window.
            </p>
          </section>

          <Separator />

          <section>
            <h2 className="text-lg font-semibold mb-3">Your Rights & Control</h2>
            <div className="space-y-3 text-sm text-muted-foreground leading-relaxed">
              <p>
                <strong className="text-foreground font-medium">Complete control.</strong> Your documents are stored in your browser — you own them. Delete drafts individually from the landing page, or clear browser storage to remove everything.
              </p>
              <p>
                <strong className="text-foreground font-medium">No account required.</strong> talex has no user accounts or sign-up. The anonymous user ID used for AI sessions is a random UUID generated on first use and stored in localStorage — it cannot be linked to your identity.
              </p>
              <p>
                <strong className="text-foreground font-medium">Export anytime.</strong> Export documents as PDF or Word (.docx) files. These are your documents.
              </p>
              <p>
                <strong className="text-foreground font-medium">Opt out of AI.</strong> You can use the full editor, compile PDFs, and manage documents without ever using the AI Assistant. No document data is sent anywhere unless you explicitly open and use the AI chat.
              </p>
            </div>
          </section>

          <Separator />

          <section>
            <h2 className="text-lg font-semibold mb-3">Contact</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              If you have questions about this privacy policy, please open an issue on the talex GitHub repository.
            </p>
            <p className="text-xs text-muted-foreground mt-6">
              Last updated: July 2026
            </p>
          </section>
        </div>
      </main>
    </div>
  )
}
