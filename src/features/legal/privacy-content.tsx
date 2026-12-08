import { AnalyticsPreference } from "./analytics-preference"
import { LegalSection, type LegalDocument } from "./legal-document"

function PrivacyPolicyContent() {
  return (
    <>
      <p>
        This policy explains what data Underleaf collects, how it is used, who processes it, and the choices you have. Underleaf comes in two forms, and they handle data very differently:
      </p>
      <ul>
        <li><strong>Local</strong>: the <code>underleaf</code> command line tool, its MCP server for agents, and the editor it serves on your own computer (<code>underleaf open</code>). It needs no account, and your documents stay on your computer.</li>
        <li><strong>Cloud</strong>: the website at underleaf.xyz with an Underleaf account. Documents are stored by Underleaf so they can sync across devices and be shared with people you invite.</li>
      </ul>

      <LegalSection id="local" title="Local Use (CLI, MCP and Local Editor)">
        <p>
          Local documents are <code>.underleaf</code> files in folders you choose. Their images are stored in a <code>&lt;name&gt;.assets</code> folder beside the file, and their version history in a hidden <code>.&lt;name&gt;.history</code> folder beside it. The local editor is served from your computer on a <code>127.0.0.1</code> address and only accepts connections from your own machine. PDF rendering, exports, PDF text extraction and OCR all run on your computer.
        </p>
        <p>
          The local tools do not send your documents, analytics, error reports or usage data to Underleaf. They make network requests only in these cases:
        </p>
        <ul>
          <li><strong>Update checks.</strong> At most once a day, an interactive command asks the npm registry (registry.npmjs.org) for the latest version number. Set <code>UNDERLEAF_NO_UPDATE_CHECK=1</code> to turn this off. Installing or updating also downloads the program from npm.</li>
          <li><strong>Mermaid diagrams.</strong> If you render a Mermaid diagram and no Chrome or Edge browser is installed, a headless Chromium browser is downloaded once from Playwright's download servers.</li>
          <li><strong>Cloud commands you run.</strong> Commands that target a cloud document, or that sign in, push or pull, talk to underleaf.xyz as described below.</li>
        </ul>
        <p>
          If you sign in from the command line, the resulting credential is stored in your operating system's credential store (such as the macOS Keychain) and shared by the CLI and MCP server. It is never written into your documents or agent configuration.
        </p>
      </LegalSection>

      <LegalSection id="agents" title="Agents">
        <p>
          Underleaf does not include its own chat assistant. You can connect an agent of your choice (such as Claude, Codex or another MCP client) to the Underleaf CLI or MCP server. That agent runs under your own account with the AI provider you chose, and that provider's terms and privacy policy apply to what the agent reads and writes. Underleaf does not receive your agent's conversation.
        </p>
        <p>
          On your computer, the MCP server only reads and writes files inside the folder you give it as its root. For cloud documents, an agent acts through a connection you approve in your browser, limited to the permissions shown when you approve it. Each change an agent makes is recorded in version history under that connection's name. You can see and revoke agent connections at any time in <strong>Settings → Agent connections</strong>.
        </p>
      </LegalSection>

      <LegalSection id="document-storage" title="Cloud Document Storage">
        <p>
          Cloud documents, their images, and their version history are stored on Cloudflare's network (R2 object storage and a D1 database). Documents save automatically as you edit. PDF rendering runs in your browser with WebAssembly; your document is not sent to a server to be rendered. Live editing sessions run on Cloudflare Durable Objects, which hold the open document while people are editing it.
        </p>
      </LegalSection>

      <LegalSection id="sharing" title="Sharing and Collaboration">
        <p>
          When you share a document, you enter the other person's email address and choose whether they can edit or only view. We store that email address, the role, and who sent the invite, so the person gets access when they sign in with that address, even if they do not have an account yet. We do not send email invitations.
        </p>
        <p>
          Everyone with access to a document can see the names, email addresses and profile pictures of the other people who have access. While a document is open, the people editing it see each other's names, cursors and selections live, and the version history shows who made each change. The owner can change roles or remove people at any time, which ends their access immediately.
        </p>
      </LegalSection>

      <LegalSection id="history" title="Version History">
        <p>
          Every save of a cloud document is kept as a version, with the time, who made it (a person or a named agent connection) and a short summary of what changed. Versions let you and your collaborators review and restore earlier states of the document. Everyone with access to a document can see its version history.
        </p>
      </LegalSection>

      <LegalSection id="ai-features" title="AI Features">
        <p>
          In cloud documents, Underleaf offers optional AI features: inline rewrites and suggestions, automatic document titles, text extraction from uploaded images and PDFs during import, and suggested fixes for render errors. These features require a signed-in account and are not available in the local editor.
        </p>
        <p>
          When you use one, the relevant part of your document (for example the selected text or block) and your account identifier are sent to our server, a Cloudflare Pages Function, which forwards the content to an AI provider (<strong>OpenAI</strong>, <strong>Google</strong> or <strong>Groq</strong>) solely to produce the response. No document content is sent to an AI provider unless you use one of these features.
        </p>
      </LegalSection>

      <LegalSection id="chat-sessions" title="Previous Chat Sessions">
        <p>
          Underleaf previously offered an in-app AI chat. Chat sessions created before that feature was removed remain stored in a Cloudflare D1 database, linked to your user ID, and include the messages and the document state at the time. They can no longer be opened in the app. We do not access, analyze or share them.
        </p>
      </LegalSection>

      <LegalSection id="account" title="Account and Sign-In">
        <p>
          You sign in to underleaf.xyz with Google. Google shares your email address, name and profile picture with us, and we use them to create and identify your account and to show you to collaborators. If you use the website without signing in, a random identifier is stored in your browser so your documents and usage limits can be tied to that browser.
        </p>
      </LegalSection>

      <LegalSection id="cookies" title="Cookies and Local Storage">
        <p>
          The website uses only essential first-party cookies:
        </p>
        <ul>
          <li><strong>__session</strong>: keeps you signed in (essential, 30 days, HttpOnly, SameSite=Lax)</li>
          <li>A short-lived sign-in state cookie used only while you complete Google sign-in (10 minutes)</li>
        </ul>
        <p>
          No third-party, advertising or social media cookies are used. Browser local storage holds your preferences (theme, panel layout, sidebar, privacy choices) and the anonymous identifier described above. You can clear it at any time in your browser settings.
        </p>
      </LegalSection>

      <LegalSection id="error-monitoring" title="Error Monitoring and Performance">
        <p>
          The website sends error reports and request logs to <strong>Axiom</strong> (axiom.co) so we can diagnose outages and abuse. These include the error message and stack trace, the page URL, browser version, IP address and a request identifier. Client-side errors may also be reported to <strong>Sentry</strong> (sentry.io) with a stack trace, page URL and browser version; Sentry session replay is turned off.
        </p>
        <p>
          Page load performance metrics (Core Web Vitals) are collected without identifying you. This data is used only to find and fix problems and is never used for profiling. The local editor does not send any of this.
        </p>
      </LegalSection>

      <LegalSection id="analytics" title="Product Analytics">
        <p>
          The website uses <strong>PostHog</strong> (posthog.com) to understand how Underleaf is used. It collects:
        </p>
        <ul>
          <li>Page views and feature usage (for example which blocks are used, renders, exports and AI feature use)</li>
          <li>Recordings of interface interactions, with text and inputs masked so document content is not recorded</li>
          <li>A random identifier stored in your browser, linked to your account if you sign in</li>
          <li>Browser, device type and approximate country from your IP address</li>
        </ul>
        <p>
          You can turn analytics off at any time below (on the website) or in <strong>Settings → General → Usage analytics</strong> (in the desktop app); nothing is collected after that. We do not sell data or share it for advertising.
        </p>
        <AnalyticsPreference />
      </LegalSection>

      <LegalSection id="billing" title="Billing">
        <p>
          Paid plans are processed by <strong>Dodo Payments</strong> (dodopayments.com), which receives your payment details. We store only your subscription status and billing history, never your card details.
        </p>
      </LegalSection>

      <LegalSection id="processors" title="Service Providers">
        <p>We use these providers to run the cloud service:</p>
        <ul>
          <li><strong>Cloudflare</strong>: hosting, document and image storage, database, live editing, serverless functions and rate limiting</li>
          <li><strong>Google</strong>: sign-in, and AI processing when you use AI features</li>
          <li><strong>OpenAI</strong> and <strong>Groq</strong>: AI processing when you use AI features</li>
          <li><strong>Dodo Payments</strong>: subscription billing</li>
          <li><strong>Axiom</strong> and <strong>Sentry</strong>: logs and error reports</li>
          <li><strong>PostHog</strong>: product analytics (can be turned off)</li>
          <li><strong>npm</strong>: distribution and update checks for the command line tool</li>
        </ul>
        <p>Each provider handles data under its own terms and privacy policy.</p>
      </LegalSection>

      <LegalSection id="rate-limiting" title="Rate Limiting">
        <p>
          AI, sharing and other API endpoints are rate limited by account or IP address to prevent abuse. The IP address is used only for the duration of the rate limit window.
        </p>
      </LegalSection>

      <LegalSection id="retention" title="Retention and Deletion">
        <p>
          Local documents and their history are files on your computer; deleting them removes them. Cloud documents are kept until you delete them. Moving a document to the trash lets you restore it; deleting it permanently removes it from your document list, and copies may remain in backups and version records for a limited period. Deactivating your account signs you out and blocks access; your data is kept so the account can be restored if you sign in again. To have your account data erased, contact us.
        </p>
      </LegalSection>

      <LegalSection id="rights" title="Your Rights and Choices">
        <p>
          <strong>Your documents are yours.</strong> Export them at any time as PDF, Word, HTML or Markdown, or copy a cloud document to a local file with <code>underleaf pull</code>.
        </p>
        <p>
          <strong>Use Underleaf without an account.</strong> The local CLI and editor need no account and keep everything on your computer.
        </p>
        <p>
          <strong>Use Underleaf without AI.</strong> Every core feature works without the AI features, and nothing is sent to an AI provider unless you use one.
        </p>
        <p>
          <strong>Turn off analytics</strong> on the <a href="#analytics">Product Analytics</a> section of this page (website) or in <strong>Settings → General → Usage analytics</strong> (desktop app), and <strong>revoke agent connections</strong> in <strong>Settings → AI agents</strong>.
        </p>
        <p>
          Depending on where you live, you may have the right to access, correct, export or erase your personal data, or to object to its processing. Contact us to make a request.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="Changes to This Policy">
        <p>
          We will update the "Last updated" date when this policy changes, and give notice in the app or by email for material changes.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="Contact">
        <p>
          For privacy questions or requests, open an issue on the Underleaf GitHub repository.
        </p>
      </LegalSection>
    </>
  )
}

const PRIVACY_ITEMS = [
  { title: "Local Use", href: "#local" },
  { title: "Agents", href: "#agents" },
  { title: "Cloud Document Storage", href: "#document-storage" },
  { title: "Sharing and Collaboration", href: "#sharing" },
  { title: "Version History", href: "#history" },
  { title: "AI Features", href: "#ai-features" },
  { title: "Previous Chat Sessions", href: "#chat-sessions" },
  { title: "Account and Sign-In", href: "#account" },
  { title: "Cookies and Local Storage", href: "#cookies" },
  { title: "Error Monitoring", href: "#error-monitoring" },
  { title: "Product Analytics", href: "#analytics" },
  { title: "Billing", href: "#billing" },
  { title: "Service Providers", href: "#processors" },
  { title: "Rate Limiting", href: "#rate-limiting" },
  { title: "Retention and Deletion", href: "#retention" },
  { title: "Your Rights and Choices", href: "#rights" },
  { title: "Changes to This Policy", href: "#changes" },
  { title: "Contact", href: "#contact" },
]

export const privacyDocument: LegalDocument = {
  title: "Privacy Policy",
  lastUpdated: "November 2026",
  initialActiveId: "local",
  items: PRIVACY_ITEMS,
  content: <PrivacyPolicyContent />,
}
