import type { ReactNode } from "react"

export type BlogContentBlock =
  | { type: "md"; content: string }
  | { type: "component"; component: () => ReactNode }

export interface BlogPostMeta {
  slug: string
  title: string
  date: string
  excerpt: string
}

export interface BlogPost extends BlogPostMeta {
  blocks: BlogContentBlock[]
}

export interface TocEntry {
  level: number
  title: string
  href: string
}

export function extractHeadings(blocks: BlogContentBlock[]): TocEntry[] {
  const headings: TocEntry[] = []
  for (const block of blocks) {
    if (block.type === "md") {
      const regex = /^(#{2,3})\s+(.+)$/gm
      let match
      while ((match = regex.exec(block.content)) !== null) {
        const level = match[1].length
        const title = match[2].trim()
        const href = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
        headings.push({ level, title, href })
      }
    }
  }
  return headings
}

export const blogPosts: BlogPost[] = [
  {
    slug: "underleaf-how-it-works",
    title: "Writing with Underleaf",
    date: "July 26, 2026",
    excerpt:
      "What it feels like to write a paper when the page is already finished and your agent does the first draft.",
    blocks: [
      {
        type: "md",
        content: `Most of the time spent on a paper isn't spent writing it. It goes to margins that won't behave, figures that drift to the wrong page, a citation that turns into a question mark the night before it's due. Underleaf is built so that time goes back to the writing.`,
      },
      {
        type: "md",
        content: `## The page is the document

You write on the page as it will print. Headings, equations, figures and footnotes look the way they will in the PDF while you type. There's nothing to compile and nothing to preview. When you're done, you're done.

Pick a template for an article, a conference paper or a thesis, and switch whenever you like. Your writing follows.`,
      },
      {
        type: "md",
        content: `## Numbers that keep up

Number an equation, refer to a figure, cite a source. Then move things around. Figure 3 stays Figure 3 wherever you mention it, the bibliography rebuilds itself, and you choose the citation style with one click.`,
      },
      {
        type: "md",
        content: `## Your agent writes the first draft

Ask Claude Code or Codex for a section, a figure or the whole first draft, and watch it appear on the page. If it mentions a figure that isn't there or cites a source you don't have, it notices and fixes it before you ever see it.

Then you take over. Edit what it wrote, ask for another pass, or select a sentence and have it tightened. Every change is kept, so nothing you liked is ever lost.`,
      },
      {
        type: "md",
        content: `## Write together

Share a document and write in it at the same time as your co-authors and your agent. Everyone's changes show up as they happen, and you can go back to any earlier version whenever you need to.`,
      },
      {
        type: "md",
        content: `## Yours, on your terms

Start on your own computer with no account at all. Sign in when you want your documents everywhere or want to write with others. Send the finished paper as a PDF or a Word file.

Questions? The [help center](/help) has a guide for everything.`,
      },
    ],
  },
]

export function getBlogPost(slug: string): BlogPost | undefined {
  return blogPosts.find((post) => post.slug === slug)
}
