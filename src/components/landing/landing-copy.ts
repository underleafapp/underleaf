/** Copy the landing page shows that search engines and agents also get as text (src/site). */

export const FAQ_ITEMS: ReadonlyArray<{ value: string; question: string; answer: string }> = [
  {
    value: "how-pdf",
    question: "Is my writing private?",
    answer:
      "Yes. Your documents stay on your computer and Underleaf never uploads them. Your agent works under your own account.",
  },
  {
    value: "export",
    question: "What formats can I export?",
    answer:
      "A PDF that matches the page, or the Underleaf file itself, images included, to open on another computer.",
  },
  {
    value: "import",
    question: "Can I bring in what I’ve already written?",
    answer:
      "Paste Markdown and it becomes the page. You can also drop in images, import a BibTeX library, or open an Underleaf file from another computer.",
  },
  {
    value: "agents",
    question: "Which agents work with Underleaf?",
    answer:
      "Claude, Codex, Antigravity and OpenCode. Underleaf installs and signs in to the ones you choose the first time you open it, and you pick one in the side panel. Any agent that speaks MCP can also use Underleaf from your terminal.",
  },
  {
    value: "platforms",
    question: "Which computers does it run on?",
    answer:
      "Mac, Windows and Linux. The app keeps itself up to date.",
  },
  {
    value: "local",
    question: "Do I need an account?",
    answer:
      "No. Install it, open it, and start writing.",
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
      "Yes. Every feature, no plans, no limits.",
  },
]

/** The three promises under the features headline. */
export const PROMISES: ReadonlyArray<{ title: string; body: string }> = [
  { title: "Laid out as you type", body: "Every page looks the way it will print, from the first line. No compile step and no surprises in the PDF." },
  { title: "The AI you already pay for", body: "Sign in with your own account. Underleaf sets it up for you." },
  { title: "Files, not accounts", body: "Documents are files on your computer, with every version kept beside them. Nothing is uploaded." },
]
