import { randomUUID } from "node:crypto"
import { createBlankDocument } from "@underleaf/document-core/create"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { RuntimeError } from "../errors"

/** A starting point offered on the Open screen: Underleaf Markdown plus the document's page settings. */
export interface LocalTemplate {
  id: string
  name: string
  description: string
  /** Publishing settings the template sets (theme, margin, columns, numbering). */
  publishing: Record<string, unknown>
  markdown: string
}

export const LOCAL_TEMPLATES: readonly LocalTemplate[] = [
  {
    id: "essay",
    name: "Essay",
    description: "A title, an argument and a works cited list.",
    publishing: { theme: "humanities" },
    markdown: `---
title: Essay Title
author: Your Name
date: Today
---

# Introduction

Open with the question your essay answers, then say in a sentence or two how you will answer it. A good introduction earns the reader's attention before it asks for their patience.

# The Argument

Make one point per paragraph. Begin with the claim, give the evidence, then say why it matters. Quote sparingly:

> A short quotation sits in its own block, with its source after it.

# Counterpoint

Take the strongest objection seriously and answer it.

# Conclusion

Return to the question and say what the reader now knows that they did not.
`,
  },
  {
    id: "report",
    name: "Report",
    description: "Summary, findings and next steps, with numbered sections.",
    publishing: { theme: "report", headingNumbering: "1" },
    markdown: `---
title: Quarterly Report
subtitle: Findings and recommendations
author: Your Team
date: Today
number-sections: true
---

# Summary

Put the conclusion first: what happened, what it means and what you recommend, in four sentences or fewer.

# Findings

## What we measured

Describe the data and how it was gathered.

| Measure | Last quarter | This quarter |
| --- | --- | --- |
| Active users | 1,200 | 1,640 |
| Retention | 62% | 68% |

## What changed

- The first thing worth noting
- The second thing, with its cause
- The third, and what it affects

# Recommendations

1. Do the most valuable thing first.
2. Then the next.

# Next steps

Who does what, and by when.
`,
  },
  {
    id: "paper",
    name: "Paper with math",
    description: "Abstract, numbered sections, equations and citations.",
    publishing: { theme: "classic", headingNumbering: "1" },
    markdown: `---
title: A Title That Names the Result
author:
  - name: Your Name
    affiliation: Your Institution
date: Today
abstract: |
  State the problem, the method and the main result in a few sentences.
keywords: [keyword one, keyword two]
number-sections: true
---

# Introduction

Say what is known, what is not, and what this paper adds. Cost grows as $O(n^2)$ in the input size $n$.

# Method

We estimate the quantity of interest by

$$
\\hat{\\theta} = \\arg\\min_{\\theta} \\sum_{i=1}^{n} \\ell(y_i, f_\\theta(x_i)).
$$

Describe the setup so another person could repeat it.

# Results

Report what you found, with a table or a figure and one sentence on what to notice.

# Conclusion

Restate the result and its limits.
`,
  },
  {
    id: "letter",
    name: "Letter",
    description: "A clean one-page letter.",
    publishing: { theme: "memo" },
    markdown: `Your Name
Your Address
City, Postcode

Today's date

Recipient Name
Their Organization
Their Address

Dear Recipient,

Say why you are writing in the first sentence. Use the next paragraph for the detail they need, and the last for what you would like them to do.

Thank you for your time. I look forward to hearing from you.

Sincerely,

Your Name
`,
  },
  {
    id: "resume",
    name: "Résumé",
    description: "One page: summary, experience, education, skills.",
    publishing: { theme: "memo", margin: "compact" },
    markdown: `# Your Name

email@example.com · City · yourwebsite.com

## Summary

Two lines on who you are and what you do best.

## Experience

**Job Title**, Company — 2023 to now

- Led a change, with the number that shows it worked
- Built or shipped something people use

**Earlier Title**, Earlier Company — 2020 to 2023

- A result, not a duty
- Another result

## Education

**Degree**, University — 2020

## Skills

Writing, analysis, a language, a tool
`,
  },
  {
    id: "notes",
    name: "Notes",
    description: "Meeting or lecture notes with action items.",
    publishing: { theme: "editorial" },
    markdown: `---
title: Meeting Notes
date: Today
---

# Agenda

- First topic
- Second topic

# Notes

Write freely here. Headings keep it easy to scan afterward.

# Decisions

- What was decided, and by whom

# Action items

- [ ] Who will do what, by when
- [ ] Another item
`,
  },
]

export function findLocalTemplate(id: unknown): LocalTemplate | undefined {
  return typeof id === "string" ? LOCAL_TEMPLATES.find((template) => template.id === id) : undefined
}

/** A new document from a template, validated as any document is. */
export async function documentFromTemplate(template: LocalTemplate, title: string): Promise<UnderleafDocument> {
  const { underleafMarkdown } = await import("@underleaf/document-export/headless-underleaf-markdown")
  const parsed = underleafMarkdown.parse(template.markdown)
  const blank = createBlankDocument(title.trim() || parsed.frontMatter?.title || template.name, { id: randomUUID(), createdAt: new Date().toISOString() })
  const publishing: Record<string, unknown> = { ...template.publishing }
  if (parsed.frontMatter) {
    // The title block names the template's own title; a person's title replaces it.
    publishing.frontMatter = title.trim() && parsed.frontMatter.title ? { ...parsed.frontMatter, title: title.trim() } : parsed.frontMatter
  }
  const { UNDERLEAF_DOCUMENT_SCHEMA } = await import("@underleaf/document-core/schema")
  const result = UNDERLEAF_DOCUMENT_SCHEMA.safeParse({ ...blank, content: parsed.content, publishing })
  if (!result.success) throw new RuntimeError("INTERNAL", `The ${template.name} template is not a valid document: ${result.error.message}`)
  return result.data
}
