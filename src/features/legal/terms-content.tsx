import { LegalSection, type LegalDocument } from "./legal-document"

function TermsOfServiceContent() {
  return (
    <>
      <LegalSection id="acceptance" title="1. Acceptance of Terms">
        <p>
          By accessing or using Underleaf (the "Service"), you agree to be bound by these Terms of Service and the Privacy Policy. If you do not agree, do not use the Service.
        </p>
      </LegalSection>

      <LegalSection id="description" title="2. Description of Service">
        <p>
          Underleaf is a document editor for structured documents that are typeset to PDF with Typst, built to be edited by people and by their agents. It is offered in two forms:
        </p>
        <ul>
          <li><strong>Local tools.</strong> The <code>underleaf</code> command line tool, its MCP server, and the editor it serves on your computer work with document files on your own device. They need no account and do not send your documents to Underleaf. Local use has no export limits.</li>
          <li><strong>Cloud service.</strong> With an Underleaf account at underleaf.xyz, your documents, images and version history are stored by Underleaf, saved automatically and available across your devices. You can share documents with other people, edit them together live, and use the template marketplace and AI features.</li>
          <li><strong>Copies between the two.</strong> You can copy a local file to the cloud and a cloud document to a local file. Copies are independent; changing one does not change the other.</li>
          <li><strong>In-browser rendering.</strong> PDFs are rendered in your browser or by the local tools using WebAssembly. No document content is sent to a server to be rendered.</li>
          <li><strong>Exports.</strong> You can export PDF, Word (DOCX), HTML, Markdown and Typst. Word exports of cloud documents are limited per plan.</li>
          <li><strong>Plans and limits.</strong> The cloud service offers free and paid plans with different feature and usage limits, described on the pricing page.</li>
        </ul>
      </LegalSection>

      <LegalSection id="eligibility" title="3. Eligibility">
        <p>
          You must be at least 13 years of age to use the Service. By using Underleaf, you represent that you meet this requirement. You can use the local tools without an account; the cloud service's sync, sharing, AI and marketplace features require you to sign in.
        </p>
      </LegalSection>

      <LegalSection id="accounts" title="4. Accounts and Anonymous Use">
        <p>
          <strong>Sign-in.</strong> You can sign in to Underleaf with your Google account. Your Google email address, name, and profile picture are used to create and identify your account. We do not offer passwords, magic links, or other sign-in methods.
        </p>
        <p>
          <strong>Anonymous use.</strong> If you do not sign in, the Service generates a random identifier stored in your browser's local storage. This identifier associates your documents and usage limits with your browser. Anonymous documents are tied to the browser where they were created, and anonymous users are subject to lower usage limits than signed-in accounts.
        </p>
        <p>
          <strong>Signing in later.</strong> When you sign in, some data created anonymously (such as uploads) may be linked to your account. Anonymous documents remain associated with your browser.
        </p>
        <p>
          <strong>Deleting your account.</strong> You can deactivate your account at any time, which signs you out and prevents further access. Your data is retained so your account can be restored if you sign in again. To remove your documents, delete them individually. If you have a paid subscription, cancel it before deactivating your account.
        </p>
      </LegalSection>

      <LegalSection id="content" title="5. User Content">
        <p>
          You retain full ownership of all content you create using Underleaf, including documents, images, and any other materials ("User Content"). Underleaf does not claim any ownership rights over your content. You grant Underleaf only the rights needed to store, process, render and display your cloud content to you and to the people you share it with, in order to provide the Service.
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
          Cloud documents are stored by Underleaf so they are available across your devices. Access is tied to your account (or your browser identifier if you are not signed in) and to the people you share a document with. You can delete your documents at any time. Deleted content may continue to exist in backups or version records for a reasonable period. Local documents are files on your device and are your responsibility to keep and back up.
        </p>
        <p>
          If you publish a template to the template marketplace, you keep ownership of it and grant Underleaf a non-exclusive, worldwide, royalty-free license to host, display, and distribute it through the marketplace. You represent that published templates do not infringe any third-party rights.
        </p>
      </LegalSection>

      <LegalSection id="sharing" title="6. Sharing, Collaborators and Agents">
        <p>
          <strong>Sharing.</strong> The owner of a cloud document can invite other people by email as editors or viewers, change their role, and remove them. Editors can change the document; viewers can only read it. Everyone with access can see who else has access, the version history, and who made each change. Only share documents with people you trust with their contents, and only invite people whose email address you are entitled to use.
        </p>
        <p>
          <strong>Collaborators' changes.</strong> Editors' changes, and changes made by agents connected by you or by your collaborators, are applied to the shared document. Version history lets the document's collaborators review and restore earlier versions. The owner remains responsible for the document and for who has access to it.
        </p>
        <p>
          <strong>Agents.</strong> You can connect agents (AI coding assistants or other programs) to Underleaf through the command line tool or MCP server. An agent acts on your behalf with the permissions you approve, and you are responsible for what it does with your account and documents. Agents run under their own providers' terms. You can revoke an agent connection at any time in Settings.
        </p>
      </LegalSection>

      <LegalSection id="acceptable-use" title="7. Acceptable Use">
        <p>You agree not to misuse the Service. Prohibited conduct includes:</p>
        <ul>
          <li>Using the Service for any illegal purpose or in violation of any applicable laws</li>
          <li>Attempting to reverse engineer, decompile, or extract the source code of the Service, except where the license of a component permits it or the law allows it</li>
          <li>Abusing AI features or the agent API (e.g., automated scraping, excessive requests, or bypassing rate limits)</li>
          <li>Circumventing usage limits, quotas, or rate limits, including through multiple accounts or identifiers</li>
          <li>Uploading or generating content that is harmful, abusive, harassing, or otherwise objectionable, or using sharing to send unwanted content to other people</li>
          <li>Publishing to the template marketplace content that is unlawful or infringing (marketplace publishing requires a premium subscription)</li>
          <li>Interfering with or disrupting the integrity or performance of the Service</li>
        </ul>
        <p>
          We may remove any content, including marketplace templates, at our discretion and without notice.
        </p>
      </LegalSection>

      <LegalSection id="ai" title="8. AI Features">
        <p>
          The cloud service includes optional AI features, including inline rewrites, automatic document titles, text extraction from images and PDFs, and suggested fixes for render errors. These features are powered by third-party AI providers (currently OpenAI, Google, and Groq). They are entirely optional, and all core features of the Service work without them. Underleaf does not provide the agents you connect yourself; their output is governed by their own providers.
        </p>
        <p>
          AI features require a signed-in account. When you use an AI feature, the relevant part of your document is sent to a Cloudflare Pages Function, which forwards it to an AI provider solely to generate a response.
        </p>
        <p>
          By using AI features, you acknowledge and agree that:
        </p>
        <ul>
          <li>Your content is processed by the AI provider in accordance with their terms and privacy policies</li>
          <li>AI-generated content may be inaccurate, incomplete, or inappropriate; you should review all output before use</li>
          <li>Underleaf is not responsible for the accuracy, legality, or appropriateness of AI-generated content</li>
          <li>Daily token budgets and other usage limits apply to AI features and vary by plan</li>
        </ul>
        <p>
          Chat sessions created before the in-app AI chat was removed remain stored in the cloud. They can no longer be opened in the app.
        </p>
      </LegalSection>

      <LegalSection id="pricing" title="9. Pricing, Subscriptions and Payments">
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
          <strong>Price changes.</strong> We may change subscription prices and plan structure from time to time, as described in Section 15.
        </p>
      </LegalSection>

      <LegalSection id="ip" title="10. Intellectual Property">
        <p>
          The Service, including its code, design, branding, and underlying technology, is the intellectual property of Underleaf. The name "Underleaf," the Underleaf logo, and related branding are trademarks of Underleaf.
        </p>
        <p>
          The Service incorporates open-source components, including Typst (Apache License 2.0), Plate, and others. These are used in accordance with their respective licenses. The command line tool includes the license notices for the components it ships.
        </p>
      </LegalSection>

      <LegalSection id="third-party" title="11. Third-Party Services">
        <p>
          Underleaf relies on several third-party services to operate:
        </p>
        <ul>
          <li><strong>Cloudflare</strong>: hosting, storage, database, live editing, serverless functions, and rate limiting</li>
          <li><strong>OpenAI, Google, and Groq</strong>: AI processing (see Section 8)</li>
          <li><strong>Google</strong>: account sign-in</li>
          <li><strong>Dodo Payments</strong>: subscription billing and payment processing (see Section 9)</li>
          <li><strong>Axiom</strong>: server-side logging and performance analytics</li>
          <li><strong>Sentry</strong>: client-side error and crash reporting</li>
          <li><strong>PostHog</strong>: product analytics (opt-out available in Settings, Privacy)</li>
          <li><strong>jsDelivr and unpkg</strong>: delivery of the in-browser Typst engine</li>
          <li><strong>npm</strong>: distribution and updates of the command line tool</li>
        </ul>
        <p>
          Each third-party service operates under its own terms of service and privacy policy. Underleaf is not responsible for the practices of these third parties.
        </p>
      </LegalSection>

      <LegalSection id="disclaimer" title="12. Disclaimer of Warranties">
        <p>
          THE SERVICE IS PROVIDED "AS IS" AND "AS AVAILABLE," WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED. UNDERLEAF DISCLAIMS ALL WARRANTIES, INCLUDING BUT NOT LIMITED TO MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT.
        </p>
        <p>
          Underleaf does not warrant that the Service will be uninterrupted, error-free, secure, or that defects will be corrected. PDF rendering depends on your browser and device capabilities. AI-generated content may not meet your expectations.
        </p>
      </LegalSection>

      <LegalSection id="liability" title="13. Limitation of Liability">
        <p>
          TO THE MAXIMUM EXTENT PERMITTED BY LAW, UNDERLEAF SHALL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR EXEMPLARY DAMAGES ARISING OUT OF OR IN CONNECTION WITH YOUR USE OF THE SERVICE.
        </p>
        <p>
          This includes, but is not limited to: loss of data (you are responsible for your own backups, including of local files), changes made by collaborators or by agents you or they connect, loss of profits, or damages resulting from reliance on AI-generated content. Underleaf's total liability for any claim arising from the Service shall not exceed the amount paid by you to use the Service.
        </p>
      </LegalSection>

      <LegalSection id="termination" title="14. Termination">
        <p>
          Underleaf reserves the right to restrict, suspend, or terminate your access to the Service at any time, without prior notice, for conduct that violates these Terms or is otherwise harmful to the Service or others.
        </p>
        <p>
          If you cancel your subscription, or if a payment fails, your account returns to the free plan and premium features become unavailable immediately.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="15. Changes to Terms and Prices">
        <p>
          Underleaf may update these Terms of Service from time to time. We will notify users of material changes by updating the "Last updated" date at the top of this page and, where practicable, by in-app notice or email. Your continued use of the Service after changes constitutes acceptance of the new terms.
        </p>
        <p>
          We may also change our pricing, plans, features, and usage limits. If a change affects the price of your subscription, we will give you at least 30 days notice (by email if you have an account, or in-app otherwise), and the change will take effect at your next renewal period. If you do not agree with a change, you may cancel your subscription before it takes effect. Changes to free plan features and usage limits take effect when announced.
        </p>
      </LegalSection>

      <LegalSection id="governing-law" title="16. Governing Law">
        <p>
          These Terms shall be governed by and construed in accordance with the laws of the State of California, without regard to its conflict of law provisions. Any disputes arising under these Terms shall be resolved in the courts of San Francisco County, California.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="17. Contact">
        <p>
          If you have questions about these Terms of Service, please open an issue on the <a href="https://github.com/underleafapp" target="_blank" rel="noreferrer">Underleaf GitHub repository</a>.
        </p>
      </LegalSection>
    </>
  )
}

const TERMS_ITEMS = [
  { title: "1. Acceptance of Terms", href: "#acceptance" },
  { title: "2. Description of Service", href: "#description" },
  { title: "3. Eligibility", href: "#eligibility" },
  { title: "4. Accounts and Anonymous Use", href: "#accounts" },
  { title: "5. User Content", href: "#content" },
  { title: "6. Sharing, Collaborators and Agents", href: "#sharing" },
  { title: "7. Acceptable Use", href: "#acceptable-use" },
  { title: "8. AI Features", href: "#ai" },
  { title: "9. Pricing, Subscriptions and Payments", href: "#pricing" },
  { title: "10. Intellectual Property", href: "#ip" },
  { title: "11. Third-Party Services", href: "#third-party" },
  { title: "12. Disclaimer of Warranties", href: "#disclaimer" },
  { title: "13. Limitation of Liability", href: "#liability" },
  { title: "14. Termination", href: "#termination" },
  { title: "15. Changes to Terms and Prices", href: "#changes" },
  { title: "16. Governing Law", href: "#governing-law" },
  { title: "17. Contact", href: "#contact" },
]

export const termsDocument: LegalDocument = {
  title: "Terms of Service",
  lastUpdated: "November 2026",
  initialActiveId: "acceptance",
  items: TERMS_ITEMS,
  content: <TermsOfServiceContent />,
}
