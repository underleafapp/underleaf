/** Copy the landing page shows that search engines and agents also get as text (src/site). */

/** The line under the hero's headline. */
export const HERO_LINE = "Ask your agent for a report, a paper or a plan. Underleaf turns it into a real document you can print or share."

export const FAQ_ITEMS: ReadonlyArray<{ value: string; question: string; answer: string }> = [
  {
    value: "agents",
    question: "Which agents work with Underleaf?",
    answer:
      "Connect Claude, Codex, Cursor or another app that runs local MCP servers. Paste a setup prompt into an agent that can configure its own tools, or enter the server details by hand in ChatGPT Work on desktop. Underleaf’s own side panel supports Claude, Codex, Antigravity and OpenCode.",
  },
  {
    value: "share",
    question: "How does sharing work?",
    answer:
      "Press Share and sign in with Google once, and you get a link. Anyone who opens it reads the document as one clean page in their browser, with no app and no account. Share again and the same link shows the latest version. Turn it off whenever you like.",
  },
  {
    value: "views",
    question: "Pages or one long page?",
    answer:
      "Both. Continuous view reads like a web page. Switch to pages to see exactly how it will print. The PDF always comes out as pages.",
  },
  {
    value: "how-pdf",
    question: "Is my writing private?",
    answer:
      "Underleaf stores your documents on your computer. Publishing a share link uploads a copy to Underleaf. If you use AI, your prompts and the material the assistant reads can go to its provider.",
  },
  {
    value: "export",
    question: "What formats can I export?",
    answer:
      "A PDF that matches the page, Word, Markdown, HTML and plain text. Or the Underleaf file itself, images included, to open on another computer.",
  },
  {
    value: "import",
    question: "Can I bring in what I’ve already written?",
    answer:
      "Yes. Import a Word or Markdown file and it becomes an Underleaf document, or paste Markdown straight onto the page. You can also drop in images, a BibTeX library, or an Underleaf file from another computer.",
  },
  {
    value: "platforms",
    question: "Do I need the app?",
    answer:
      "Your agent can write, open and share documents with just the command line. The app for Mac, Windows and Linux is where they all live, and it keeps itself up to date.",
  },
  {
    value: "local",
    question: "Do I need an account?",
    answer:
      "Not to write. Share links ask you to sign in with Google once, so you can take a link down later. Reading a shared page needs nothing.",
  },
  {
    value: "open-source",
    question: "Can I see the code?",
    answer: "Yes. It is on GitHub at github.com/underleafapp/underleaf, under the GPL.",
  },
  {
    value: "cost",
    question: "Is Underleaf free?",
    answer:
      "Yes. There are no paid plans. An account can have up to 10 active share links, and each shared copy can be up to 25 MiB, including pictures.",
  },
]

/** The three promises under the features headline. */
export const PROMISES: ReadonlyArray<{ title: string; body: string }> = [
  { title: "Works with your agent", body: "Connect Claude, Codex, Cursor and other apps that support local MCP servers." },
  { title: "Share with a link", body: "Send anyone a clean page to read. They don’t need the app or an account." },
  { title: "Files, not accounts", body: "The desktop app keeps your documents and their history on your computer. Writing doesn’t require an account." },
]

/** The feature cards, in order, with the words search engines and agents also get. */
export const FEATURES = {
  agent: { label: "Agent", title: "Ask any agent. Get a real document.", body: "Numbered sections, equations, figures and citations, set like a journal page. Your agent writes it. Underleaf makes it look finished." },
  share: { label: "Share", title: "Share it with a link.", body: "Anyone can read it in their browser, as one calm page. Share again, and the same link shows the latest." },
  views: { label: "Views", title: "One long page, or pages.", body: "Read in continuous view, like the web. Switch to pages to see exactly how it will print." },
  browser: { label: "Browser", title: "Opens right beside the chat.", body: "Ask your agent to open a document and it hands you a local link. Edit in a browser on the same computer, including a compatible browser inside your agent’s app, and your changes save to the file." },
  live: { label: "Live", title: "Write alongside your agent.", body: "Watch its edits land on the page as it makes them, and keep typing while it works." },
  markdown: { label: "Markdown", title: "Type Markdown, get the page.", body: "Markdown becomes the finished page as you type or paste it. Your agent writes the same Markdown, so you both work on the same text." },
  history: { label: "History", title: "Go back to earlier versions.", body: "Open History to see what changed and restore a saved version." },
  look: { label: "Look", title: "Change the whole look at once.", body: "Pick a typeface, a color and a layout in the side panel, and every page follows." },
  pdf: { label: "PDF", title: "The page on screen is the PDF.", body: "The editor and the PDF come from the same layout, so what you see is exactly what prints." },
  files: { label: "Files", title: "Bring it in, take it out.", body: "Import Word and Markdown, drop in images, add a BibTeX library. Take out a PDF, Word, Markdown, HTML or plain text, or the file itself with its images." },
} as const

/** The desktop app section: where every document lives. */
export const DESKTOP = {
  title: "And a home for every one of them.",
  body: "The Underleaf app for Mac, Windows and Linux gives your documents a local library. Open one, and your agent can write beside you.",
  library: { label: "Library", title: "A library for your documents.", body: "Search titles and text in your library, pick up where you left off, or describe a new document for your agent to draft." },
  agent: { label: "Side panel", title: "Your AI, right beside the page.", body: "Set up Claude, Codex, Antigravity or OpenCode in Underleaf. The app can install an assistant and open its own sign-in when needed." },
} as const
