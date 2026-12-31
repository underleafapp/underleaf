import { LegalSection, type LegalDocument } from "./legal-document"

function PrivacyPolicyContent() {
  return (
    <>
      <p>
        Underleaf is a document editor that keeps your work on your computer. You don’t need an Underleaf account to write. Publishing a share link sends a copy to Underleaf; using AI can send prompts and document material to your chosen provider. This policy explains what is sent and the choices you have. It covers:
      </p>
      <ul>
        <li><strong>The desktop app</strong> for macOS, Windows and Linux, with the <code>underleaf</code> command line tool and the MCP server that ship with it.</li>
        <li><strong>The website</strong> at underleaf.xyz, including the editor in your browser at <code>/write</code>.</li>
      </ul>

      <LegalSection id="documents" title="Your Documents">
        <p>
          Documents are <code>.underleaf</code> files in folders you choose. For <code>paper.underleaf</code>, images and attachments go in <code>paper.assets</code> and versions go in the hidden <code>.paper.underleaf.history</code> folder. Both folders sit beside the file. PDFs are printed on your computer.
        </p>
        <p>
          The editor on the website keeps its draft in IndexedDB on your device. Clearing the website’s data in your browser deletes the draft.
        </p>
      </LegalSection>

      <LegalSection id="sharing" title="Accounts and Share Links">
        <p>
          Sharing a document with a link is optional and needs an Underleaf account, made by signing in with Google. We keep your Google account ID, email address, name and profile picture URL, records of browser sessions and app or command-line sign-ins, and the documents you share.
        </p>
        <p>
          When you share a document, we store a copy with its local pictures in Cloudflare Workers KV. We store the link and its details in Cloudflare D1. Anyone with the link can read that copy without signing in. Your name and the document title can also appear in the link preview. Sharing again replaces the copy. Shared pages ask search engines not to index them.
        </p>
        <p>
          Under Settings → Account you can see your links, turn them off or delete your account. Turning a link off stops access through it immediately. Deleting your account turns off all your links. We delete replaced and revoked copies from storage and retry failed deletions hourly.
        </p>
        <p>The sign-in service stores your IP address with a rate-limit counter in Cloudflare D1 to limit repeated sign-in attempts.</p>
      </LegalSection>

      <LegalSection id="agents" title="AI Agents">
        <p>
          Underleaf has no AI service of its own. Chipi, quick edits and find by meaning run your chosen assistant on your computer, such as Claude, Codex, Antigravity or OpenCode. What you ask and the material the assistant uses to answer can go to its provider under that provider’s terms and privacy policy. Underleaf does not receive those conversations.
        </p>
        <p>
          Chipi gives the assistant Underleaf tools for the open document, files you attach and folders you add as sources. Underleaf’s command tool asks for approval unless you switch Chipi to Turbo. Codex also has its own read-only shell. An assistant you connect from another app can use whatever tools that app gives it, alongside Underleaf’s MCP tools.
        </p>
      </LegalSection>

      <LegalSection id="analytics" title="Usage Analytics">
        <p>
          To learn which features are used, the app and website can send usage events to <strong>PostHog</strong> (posthog.com) under a random identifier. These events can include:
        </p>
        <ul>
          <li>Which screen or page was open. App document paths, query strings and fragments are removed. A visit to a shared page can include its share link.</li>
          <li>Which feature was used, such as an export, a theme change or a step of the tour</li>
          <li>The app version, operating system, browser engine and screen size</li>
          <li>In the app, a random install identifier, so one computer counts once; on the website, a random identifier kept in your browser</li>
        </ul>
        <p>
          Analytics do not collect document text, titles, local file names or paths, attachments, prompts or agent conversations. There are no person profiles, session recordings, automatic click or heatmap capture, or advertising identifiers. We do not sell data or share it for advertising.
        </p>
        <p>
          <strong>Turning it off.</strong> In the app, switch off <strong>Settings → General → Usage analytics</strong>, or set <code>DO_NOT_TRACK=1</code> or <code>UNDERLEAF_TELEMETRY=0</code> in your environment. On the website, PostHog respects your browser’s Do Not Track setting.
        </p>
      </LegalSection>

      <LegalSection id="network" title="Other Network Requests">
        <p>Besides analytics, sign-in and sharing, the app connects to the internet to:</p>
        <ul>
          <li><strong>Check for updates</strong> every few hours on GitHub (github.com) and download new versions from there. Set <code>UNDERLEAF_NO_AUTO_UPDATE=1</code> to turn this off.</li>
          <li><strong>Fetch the template catalog</strong> from underleaf.xyz at most every few hours. Set <code>UNDERLEAF_NO_MARKETPLACE=1</code> to turn this off.</li>
          <li><strong>Install an assistant</strong> when you ask it to, using the vendor’s installer or distribution channel.</li>
          <li><strong>Load external media</strong>, such as embedded videos. The browser editor and shared pages can also load media from other sites.</li>
        </ul>
        <p>
          These services receive your IP address when you connect. The app does not send automatic crash or error reports.
        </p>
      </LegalSection>

      <LegalSection id="storage" title="Cookies and Local Storage">
        <p>
          A website sign-in sets the <code>__session</code> cookie for 30 days. The app and command line instead keep a token on your computer; it lasts a year and is renewed with use. Underleaf sets no advertising or social media cookies. Browser local storage holds preferences such as theme and accent and the website’s analytics identifier. The website editor stores the draft separately in IndexedDB. You can clear both by deleting the website’s data in your browser. The app keeps its preferences, analytics choice and install identifier on your computer.
        </p>
      </LegalSection>

      <LegalSection id="processors" title="Service Providers">
        <ul>
          <li><strong>PostHog</strong>: usage analytics (can be turned off)</li>
          <li><strong>Cloudflare</strong>: website hosting, accounts, sign-in rate limiting and shared documents</li>
          <li><strong>Google</strong>: signing in, if you make an account to share links</li>
          <li><strong>GitHub</strong>: downloads, updates and the source code</li>
        </ul>
        <p>Each provider handles data under its own terms and privacy policy. The AI assistant you choose is your own provider, not ours.</p>
      </LegalSection>

      <LegalSection id="rights" title="Your Choices">
        <p>
          <strong>Your documents are yours.</strong> They are ordinary files on your computer: copy, back up, move or delete them as you like, and export them as PDF or <code>.uleaf</code> at any time.
        </p>
        <p>
          <strong>Use Underleaf without AI.</strong> Every editing feature works without an assistant, and nothing goes to an AI provider unless you use one.
        </p>
        <p>
          <strong>Use Underleaf offline.</strong> You can edit local documents and print PDFs without an internet connection. Sign-in, sharing, external media and online AI providers need a connection.
        </p>
        <p>
          Analytics use a random identifier separate from your Underleaf account. Depending on where you live, you may have rights over personal data; contact us with any request.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="Changes to This Policy">
        <p>
          We will update the "Last updated" date when this policy changes, and note material changes in the release notes.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="Contact">
        <p>
          For privacy questions or requests, open an issue on the <a href="https://github.com/underleafapp/underleaf/issues" target="_blank" rel="noreferrer">Underleaf GitHub repository</a>.
        </p>
      </LegalSection>
    </>
  )
}

const PRIVACY_ITEMS = [
  { title: "Your Documents", href: "#documents" },
  { title: "Accounts and Share Links", href: "#sharing" },
  { title: "AI Agents", href: "#agents" },
  { title: "Usage Analytics", href: "#analytics" },
  { title: "Other Network Requests", href: "#network" },
  { title: "Cookies and Local Storage", href: "#storage" },
  { title: "Service Providers", href: "#processors" },
  { title: "Your Choices", href: "#rights" },
  { title: "Changes to This Policy", href: "#changes" },
  { title: "Contact", href: "#contact" },
]

export const privacyDocument: LegalDocument = {
  title: "Privacy Policy",
  lastUpdated: "December 31, 2026",
  initialActiveId: "documents",
  items: PRIVACY_ITEMS,
  content: <PrivacyPolicyContent />,
}
