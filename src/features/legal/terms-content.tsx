import { LegalSection, type LegalDocument } from "./legal-document"

function TermsOfServiceContent() {
  return (
    <>
      <LegalSection id="acceptance" title="1. Acceptance of Terms">
        <p>
          By downloading or using Underleaf (the desktop app, the <code>underleaf</code> command line tool and MCP server, and the website at underleaf.xyz, together the "Service"), you agree to these Terms and to the Privacy Policy. If you do not agree, do not use the Service.
        </p>
      </LegalSection>

      <LegalSection id="description" title="2. Description of Service">
        <p>
          Underleaf is a free, open-source document editor that lays documents out as print-ready pages, built to be edited by people and by their AI assistants.
        </p>
        <ul>
          <li><strong>Local.</strong> The app works with document files on your own computer. You need no account, and your documents are not sent to Underleaf unless you share one with a link, which needs an account made with Google sign-in.</li>
          <li><strong>Website.</strong> The website describes the app, hosts its templates and help, and offers an editor in your browser that keeps one draft on your device.</li>
          <li><strong>Exports.</strong> You can export documents as PDF or as <code>.uleaf</code> files.</li>
        </ul>
      </LegalSection>

      <LegalSection id="license" title="3. License">
        <p>
          Underleaf's source code is published under the GNU General Public License, version 3 or later, and the license that comes with each release governs your use, copying and modification of the software. Components it includes are used under their own licenses, whose notices ship with the app.
        </p>
      </LegalSection>

      <LegalSection id="content" title="4. Your Content">
        <p>
          You own everything you create with Underleaf. Underleaf claims no rights over your documents, and because they stay on your computer, keeping and backing them up is up to you.
        </p>
        <p>
          You are responsible for your content and for having the rights to what you put in it.
        </p>
        <p>
          When you share a document with a link, you let Underleaf store a copy and show it to anyone who has the link, until you turn the link off or delete your account. Don't share what you may not publish. We may turn off links that break these terms or the law.
        </p>
      </LegalSection>

      <LegalSection id="agents" title="5. AI Assistants">
        <p>
          Underleaf can run an AI assistant you install and sign in to yourself, such as Claude, Codex, Antigravity or OpenCode. The assistant runs under your account with its provider and that provider's terms. You choose what it can reach and whether it may run commands, and you are responsible for the changes and commands you allow.
        </p>
        <p>
          AI output can be wrong, incomplete or inappropriate. Review it before you rely on it. Each change an assistant makes is kept in the document's version history, so you can undo it.
        </p>
      </LegalSection>

      <LegalSection id="templates" title="6. Templates">
        <p>
          Templates in the app's catalog are provided as starting points that you may use and change in your own documents.
        </p>
      </LegalSection>

      <LegalSection id="acceptable-use" title="7. Acceptable Use">
        <p>You agree not to use the Service to break the law, to infringe others' rights, or to disrupt the website, share links or the update and template services.</p>
      </LegalSection>

      <LegalSection id="analytics" title="8. Analytics and Updates">
        <p>
          The app checks for and installs updates, fetches the template catalog, and sends anonymous usage analytics, as described in the Privacy Policy. Each can be turned off; analytics in Settings → General.
        </p>
      </LegalSection>

      <LegalSection id="third-party" title="9. Third-Party Services">
        <p>
          The Service relies on PostHog (anonymous analytics), Cloudflare (website hosting) and GitHub (downloads and updates), and on the AI provider you choose. Each operates under its own terms, and Underleaf is not responsible for their practices.
        </p>
      </LegalSection>

      <LegalSection id="disclaimer" title="10. Disclaimer of Warranties">
        <p>
          The Service is provided "as is" and "as available", without warranty of any kind, express or implied, including merchantability, fitness for a particular purpose and non-infringement, to the extent the law allows. We do not promise that it will be uninterrupted or free of errors, or that what it prints will suit every purpose.
        </p>
      </LegalSection>

      <LegalSection id="liability" title="11. Limitation of Liability">
        <p>
          To the fullest extent the law allows, Underleaf is not liable for indirect, incidental, special, consequential or exemplary damages arising from your use of the Service, including lost data, lost profits, or changes made by an AI assistant or a command you allowed. Underleaf is free, and its total liability for any claim is limited to the amount you paid for it.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="12. Changes to These Terms">
        <p>
          We may update these Terms. We will change the "Last updated" date above and note material changes in the release notes. Using the Service after a change means you accept the new Terms.
        </p>
      </LegalSection>

      <LegalSection id="governing-law" title="13. Governing Law">
        <p>
          These Terms are governed by the laws of the State of California, without regard to its conflict of law rules. Disputes are resolved in the courts of San Francisco County, California.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="14. Contact">
        <p>
          For questions about these Terms, open an issue on the <a href="https://github.com/underleafapp/underleaf/issues" target="_blank" rel="noreferrer">Underleaf GitHub repository</a>.
        </p>
      </LegalSection>
    </>
  )
}

const TERMS_ITEMS = [
  { title: "1. Acceptance of Terms", href: "#acceptance" },
  { title: "2. Description of Service", href: "#description" },
  { title: "3. License", href: "#license" },
  { title: "4. Your Content", href: "#content" },
  { title: "5. AI Assistants", href: "#agents" },
  { title: "6. Templates", href: "#templates" },
  { title: "7. Acceptable Use", href: "#acceptable-use" },
  { title: "8. Analytics and Updates", href: "#analytics" },
  { title: "9. Third-Party Services", href: "#third-party" },
  { title: "10. Disclaimer of Warranties", href: "#disclaimer" },
  { title: "11. Limitation of Liability", href: "#liability" },
  { title: "12. Changes to These Terms", href: "#changes" },
  { title: "13. Governing Law", href: "#governing-law" },
  { title: "14. Contact", href: "#contact" },
]

export const termsDocument: LegalDocument = {
  title: "Terms of Service",
  lastUpdated: "December 18, 2026",
  initialActiveId: "acceptance",
  items: TERMS_ITEMS,
  content: <TermsOfServiceContent />,
}
