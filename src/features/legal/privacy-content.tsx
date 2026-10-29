import { LegalSection, type LegalDocument } from "./legal-document"

function PrivacyPolicyContent() {
  return (
    <>
      <p>
        Underleaf is designed to respect your privacy. This policy explains what data we collect, how it's used, and your rights.
      </p>

      <LegalSection id="document-storage" title="Document Storage">
        <p>
          Your documents, images, and version history are stored securely in the cloud via Cloudflare's global network (R2 object storage and D1 database). Drafts are automatically saved to the cloud as you edit, so they're always backed up. PDF compilation runs entirely in-browser via WebAssembly.
        </p>
      </LegalSection>

      <LegalSection id="ai-features" title="AI Features">
        <p>
          Underleaf includes optional AI features, including inline rewrites, automatic document titles, text extraction from images and PDFs, and AI-assisted resolution of compilation errors. These features require a signed-in account. When you use one, the relevant excerpt of your document and your signed-in account identifier are transmitted to our server.
        </p>
        <p>
          This data is received by a Cloudflare Pages Function, which forwards the request to the selected AI provider (<strong>OpenAI</strong>, <strong>Google</strong>, or <strong>Groq</strong>) solely to generate a response.
        </p>
        <p>
          Underleaf does not include a built-in AI chat assistant. You can connect an external coding agent of your choice through the Underleaf command line or MCP server. Those agents run on your computer under your own account with the AI provider you choose, and the documents and operations they access are governed by the scopes you approve when you connect them.
        </p>
        <p>
          AI features are entirely optional. You can use all core features of Underleaf (creating documents, compiling PDFs, exporting Word files) without ever using them. No document content is sent anywhere unless you use one of these features.
        </p>
      </LegalSection>

      <LegalSection id="chat-sessions" title="Previous Chat Sessions">
        <p>
          Underleaf previously offered an in-app AI chat. Chat sessions created before that feature was removed remain stored in the cloud (a Cloudflare D1 database), are linked to your signed-in user ID, and include the messages and the document state at the time of the conversation. They can no longer be opened in the app. We do not access, analyze, or share these stored sessions.
        </p>
      </LegalSection>

      <LegalSection id="network-loading" title="Network & App Loading">
        <p>
          Underleaf requires an internet connection to load the application. When you visit the app, the browser fetches JavaScript, WASM binaries, fonts, and Typst compiler assets from Cloudflare Pages and a CDN. Your documents and edits are stored securely in the cloud (Cloudflare R2 object storage with a D1 database index) and auto-save as you type. PDF compilation runs entirely in-browser via WebAssembly with no server-side processing.
        </p>
      </LegalSection>

      <LegalSection id="cookies" title="Cookies & Local Storage">
        <p>
          Underleaf uses only essential first-party cookies for authentication and security purposes. These are:
        </p>
        <ul>
          <li><strong>__session</strong>: Authentication cookie (essential, 30 days, HttpOnly, SameSite=Lax)</li>
        </ul>
        <p>
          No third-party cookies, advertising cookies, or social media pixels are used. Local storage is used solely for user preferences (theme, panel layout, privacy settings) and an anonymous user ID. You can clear all local data at any time through your browser settings.
        </p>
      </LegalSection>

      <LegalSection id="error-monitoring" title="Error Monitoring & Performance">
        <p>
          Underleaf uses <strong>Axiom</strong> (axiom.co), a privacy-respecting observability platform, for error monitoring and performance analytics. When an error occurs in the application, a report containing the error message, error type, stack trace, page URL, browser version, and IP address is sent to Axiom. We also keep short-lived request logs (including your IP address and a Cloudflare request identifier) so we can diagnose outages and rate-limit abuse. This data is used solely to diagnose and fix issues, is never used for profiling, and is stored in accordance with Axiom's security practices.
        </p>
        <p>
          We also use <strong>Sentry</strong> (sentry.io) for client-side error and crash reporting. Reports include stack traces, page URL, and browser version, and session replays may be captured at a low sampling rate (10% of sessions).
        </p>
        <p>
          Core Web Vitals (page load performance metrics such as Largest Contentful Paint and Cumulative Layout Shift) are collected anonymously to monitor application performance. This data is aggregated and cannot be linked to individual users.
        </p>
      </LegalSection>

      <LegalSection id="analytics" title="Product Analytics">
        <p>
          Underleaf uses <strong>PostHog</strong> (posthog.com), a product analytics platform, to understand how the application is used and to guide product improvements. The following data is collected:
        </p>
        <ul>
          <li>Page views and feature usage (which block types are used, compilation events, exports, AI feature interactions)</li>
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
      </LegalSection>

      <LegalSection id="billing" title="Billing Information">
        <p>
          If you subscribe to a paid plan, payment processing is handled by <strong>Dodo Payments</strong> (dodopayments.com). Dodo Payments receives your payment details; we store only your subscription status and billing history. When you sign in with Google, Google shares your email address, name, and profile picture with us.
        </p>
      </LegalSection>

      <LegalSection id="rate-limiting" title="Rate Limiting">
        <p>
          The AI API endpoints are rate-limited by IP address to prevent abuse. This is a temporary check and no IP data is stored beyond the rate limit window.
        </p>
      </LegalSection>

      <LegalSection id="rights" title="Your Rights & Control">
        <p>
          <strong>Complete control.</strong> Your documents are stored securely in the cloud, and you own them. Delete documents individually from the dashboard at any time. Deleting your account deactivates it and signs you out; your data is retained so your account can be restored if you sign in again.
        </p>
        <p>
          <strong>Accounts are optional for core editing.</strong> You can write and compile without signing up. AI features require sign-in so ownership and usage limits can be enforced safely.
        </p>
        <p>
          <strong>Export anytime.</strong> Export documents as PDF or Word (.docx) files. These are your documents.
        </p>
        <p>
          <strong>Opt out of AI.</strong> You can use the full editor, compile PDFs, and manage documents without ever using AI features. No document data is sent anywhere unless you explicitly use one of them.
        </p>
        <p>
          <strong>Opt out of analytics.</strong> Usage analytics help us improve the product. You can disable them anytime in <strong>Settings → Privacy</strong>; no data will be collected after opting out.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="Contact">
        <p>
          If you have questions about this privacy policy, please open an issue on the Underleaf GitHub repository.
        </p>
      </LegalSection>
    </>
  )
}

const PRIVACY_ITEMS = [
  { title: "Document Storage", href: "#document-storage" },
  { title: "AI Features", href: "#ai-features" },
  { title: "Previous Chat Sessions", href: "#chat-sessions" },
  { title: "Network & App Loading", href: "#network-loading" },
  { title: "Cookies & Local Storage", href: "#cookies" },
  { title: "Error Monitoring & Performance", href: "#error-monitoring" },
  { title: "Product Analytics", href: "#analytics" },
  { title: "Billing Information", href: "#billing" },
  { title: "Rate Limiting", href: "#rate-limiting" },
  { title: "Your Rights & Control", href: "#rights" },
  { title: "Contact", href: "#contact" },
]

export const privacyDocument: LegalDocument = {
  title: "Privacy Policy",
  lastUpdated: "August 2026",
  initialActiveId: "document-storage",
  items: PRIVACY_ITEMS,
  content: <PrivacyPolicyContent />,
}
