import { LegalSection, type LegalDocument } from "./legal-document"

function PrivacyPolicyContent() {
  return (
    <>
      <p>
        Underleaf is a document editor that runs on your computer. You need no account to use it, and your documents are never sent to Underleaf unless you share one with a link. This policy explains the little data that does leave your computer, and how to turn it off. It covers:
      </p>
      <ul>
        <li><strong>The desktop app</strong> for macOS, Windows and Linux, with the <code>underleaf</code> command line tool and the MCP server that ship with it.</li>
        <li><strong>The website</strong> at underleaf.xyz, including the editor in your browser at <code>/write</code>.</li>
      </ul>

      <LegalSection id="documents" title="Your Documents">
        <p>
          Documents are <code>.underleaf</code> files in folders you choose. Their images and attachments are kept in a <code>&lt;name&gt;.assets</code> folder beside the file, and their version history in a hidden <code>.&lt;name&gt;.history</code> folder beside it. PDFs are printed on your computer. Underleaf's servers keep a document only when you share it (below).
        </p>
        <p>
          The editor on the website keeps its draft in your browser's storage on your device. Clearing your browser's site data deletes it.
        </p>
      </LegalSection>

      <LegalSection id="sharing" title="Accounts and Share Links">
        <p>
          Sharing a document with a link is optional and needs an Underleaf account, made by signing in with Google. We keep your Google account's e-mail address, name and picture, a record of each signed-in browser or computer, and the documents you share.
        </p>
        <p>
          When you share a document, we store a copy with its pictures in Cloudflare Workers KV. We store the link and its details in Cloudflare D1. Anyone with the link can read that copy without signing in and sees your name as the person who shared it. Sharing again replaces the copy. Shared pages are kept out of search engines.
        </p>
        <p>
          Under Settings → Account you can see your links, turn them off or delete your account. Turning a link off stops access through it immediately. Deleting your account turns off all your links. We delete replaced and revoked copies from storage and retry failed deletions hourly.
        </p>
      </LegalSection>

      <LegalSection id="agents" title="AI Agents">
        <p>
          Underleaf has no AI service of its own. Chipi, quick edits and find by meaning run an assistant you install and sign in to yourself, such as Claude, Codex, Antigravity or OpenCode, under your own account with that provider. What you ask, and the parts of the document the assistant reads to answer, go to that provider under its own terms and privacy policy. Underleaf does not receive them.
        </p>
        <p>
          An assistant reaches your documents only through Underleaf's tools on your computer: the open document, files you attach, and folders you add as sources. It can run a command only when you approve it, or when you switch Chipi to Turbo.
        </p>
      </LegalSection>

      <LegalSection id="analytics" title="Anonymous Usage Analytics">
        <p>
          To learn which features are used, the app and the website send anonymous usage events to <strong>PostHog</strong> (posthog.com), hosted in the EU. An event says what happened, never what you wrote:
        </p>
        <ul>
          <li>Which screen was open (for example the home screen, the editor or Settings), with any document name, path or address removed</li>
          <li>Which feature was used, such as an export, a theme change or a step of the tour</li>
          <li>The app version, operating system, browser engine and screen size</li>
          <li>In the app, a random install identifier, so one computer counts once; on the website, a random identifier kept in your browser</li>
        </ul>
        <p>
          Events never contain document text, titles, file names, paths, attachments, prompts, agent conversations or anything you type. There are no person profiles, no session recordings, no click or heatmap capture, and no advertising identifiers. We do not sell data or share it for advertising.
        </p>
        <p>
          <strong>Turning it off.</strong> In the app, switch off <strong>Settings → General → Usage analytics</strong>, or set <code>DO_NOT_TRACK=1</code> or <code>UNDERLEAF_TELEMETRY=0</code> in your environment. Nothing is sent after that. On the website, analytics are off when your browser sends Do Not Track.
        </p>
        <p>
          The website also uses <strong>Cloudflare Web Analytics</strong>, which counts page visits without cookies or identifiers.
        </p>
      </LegalSection>

      <LegalSection id="network" title="Other Network Requests">
        <p>Apart from analytics, the app connects to the internet only to:</p>
        <ul>
          <li><strong>Check for updates</strong> every few hours on GitHub (github.com) and download new versions from there. Set <code>UNDERLEAF_NO_AUTO_UPDATE=1</code> to turn this off.</li>
          <li><strong>Fetch the template catalog</strong> from underleaf.xyz at most every few hours. Set <code>UNDERLEAF_NO_MARKETPLACE=1</code> to turn this off.</li>
          <li><strong>Install an assistant</strong> when you ask it to, using that vendor's own installer and sign-in.</li>
        </ul>
        <p>
          Like any server, these services see your IP address when you connect. Underleaf does not keep it, and no crash or error reports are sent.
        </p>
      </LegalSection>

      <LegalSection id="storage" title="Cookies and Local Storage">
        <p>
          The website sets one cookie of its own, and only when you sign in to share links: <code>__session</code>, which keeps you signed in for 30 days. It sets no advertising or social media cookies. Your browser's local storage holds your preferences (theme, accent, panel layout), the website editor's draft and the analytics identifier described above. You can clear it at any time in your browser's settings. The app keeps the same preferences, and its analytics choice and install identifier, in its own settings on your computer.
        </p>
      </LegalSection>

      <LegalSection id="processors" title="Service Providers">
        <ul>
          <li><strong>PostHog</strong>: anonymous usage analytics (can be turned off)</li>
          <li><strong>Cloudflare</strong>: website hosting, cookieless page counts, and storing accounts and shared documents</li>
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
          <strong>Use Underleaf offline.</strong> With analytics, updates and the template catalog turned off, the app makes no network requests of its own.
        </p>
        <p>
          Analytics events are anonymous, so we cannot link them to you. Depending on where you live, you may still have rights over personal data; contact us with any request.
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
  { title: "Anonymous Usage Analytics", href: "#analytics" },
  { title: "Other Network Requests", href: "#network" },
  { title: "Cookies and Local Storage", href: "#storage" },
  { title: "Service Providers", href: "#processors" },
  { title: "Your Choices", href: "#rights" },
  { title: "Changes to This Policy", href: "#changes" },
  { title: "Contact", href: "#contact" },
]

export const privacyDocument: LegalDocument = {
  title: "Privacy Policy",
  lastUpdated: "December 28, 2026",
  initialActiveId: "documents",
  items: PRIVACY_ITEMS,
  content: <PrivacyPolicyContent />,
}
