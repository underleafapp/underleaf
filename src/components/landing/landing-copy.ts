/** Copy the landing page shows that search engines and agents also get as text (src/site). */

/** The line under the hero's headline. */
export const HERO_LINE = "Like Claude Docs, but local-first, open source, and built for any agent."

export const FAQ_ITEMS: ReadonlyArray<{ value: string; question: string; answer: string }> = [
  {
    value: "agents",
    question: "Which agents are supported?",
    answer:
      "Any MCP client works — including Claude, Codex, and Cursor — using a short setup prompt (or manual config in ChatGPT Work on desktop). The app’s built-in side panel supports Claude, Codex, Antigravity, and OpenCode.",
  },
  {
    value: "share",
    question: "What happens when I publish a share link?",
    answer:
      "Sign in with Google once to create a read-only web link; readers need no app or account. Republishing updates the same link, and you can turn it off whenever you like. Accounts can keep up to 10 active links, each up to 25 MB including images.",
  },
  {
    value: "privacy",
    question: "Does my writing leave my computer?",
    answer:
      "No, unless you publish a share link (which uploads a copy) or send text to an AI provider. Anonymous usage stats never include document content and can be turned off in Settings.",
  },
  {
    value: "platforms",
    question: "Can I use Underleaf without the desktop app?",
    answer:
      "Yes. Install just the command line and MCP server to let your agent write, open, and share documents directly from the terminal.",
  },
  {
    value: "local",
    question: "Do I need an account?",
    answer:
      "Only to publish or manage share links. Writing, editing, and exporting all work locally with no account.",
  },
  {
    value: "import",
    question: "Can I paste existing Markdown or BibTeX?",
    answer:
      "Yes. Pasting Markdown converts it straight into formatted blocks, and pasting BibTeX into a bibliography adds those references. You can also add images or bring in an Underleaf file from another computer.",
  },
  {
    value: "open-source",
    question: "Is it free and open source?",
    answer:
      "Yes, with no paid plans. The source code is on GitHub at github.com/underleafapp/underleaf, under the GPL.",
  },
]

/** The feature cards, in order, with the words search engines and agents also get. */
export const FEATURES = {
  agent: { label: "Agent", title: "From a prompt to a finished page.", body: "Describe what you need and give your agent your notes or data. It builds the structure and Underleaf typesets it for print." },
  share: { label: "Share", title: "Share it with a link.", body: "Anyone can read it in their browser as one calm page. Republish, and the same link shows the latest." },
  views: { label: "Views", title: "Scroll or paginate.", body: "Read long drafts as one continuous page while thinking, then switch to pages when layout matters." },
  browser: { label: "In your agent", title: "Open from your chat.", body: "Connect any MCP agent and ask using your project context. It hands back a local link that saves straight to disk." },
  live: { label: "Live", title: "Edit at the same time.", body: "Keep typing in one paragraph while your agent drafts another. Its changes land live without locking your cursor." },
  agents: { label: "Desktop app", title: "Or keep everything in the app.", body: "Your documents stay as local files on your computer. Add your own agent to the side panel and Underleaf handles setup and sign-in." },
  markdown: { label: "Markdown", title: "Write in Markdown.", body: "Format headings, lists, and math as you type. Your agent reads and writes the same structure cleanly." },
  history: { label: "History", title: "Go back to earlier versions.", body: "Open History to see what changed and restore a saved version." },
  look: { label: "Look", title: "Change the whole look at once.", body: "Pick a typeface, a color, and a layout in the side panel, and every page follows." },
  pdf: { label: "PDF", title: "True-to-page PDF.", body: "The PDF exports from the exact same layout engine as the editor, so line breaks and margins never drift." },
  files: { label: "Files", title: "Standard files, kept locally.", body: "Bring in images or Markdown files. Export to PDF, HTML, Markdown, plain text, or a single file with your images." },
} as const
