// bun crates/underleaf-markdown/tests/gen-front-matter.ts
import { writeFileSync } from "node:fs"
import { splitFrontMatter } from "../../../packages/document-export/src/underleaf-md-front-matter"

const sources = [
  "No front matter here",
  "---\ntitle: Routed Sparse Attention\n---\n\nBody",
  "---\ntitle: \"Quoted: title\"\nsubtitle: 'It''s'\ndate: October 2026\n---\nBody",
  "---\ntitle: T\nauthor:\n  - name: Maya Chen\n    affiliation: Northfield University\n    email: maya@example.org\n    orcid: 0000-0002-1825-0097\n    corresponding: true\n  - Jo Doe\n---\nBody",
  "---\ntitle: T\nauthor:\n  - name: A\n    affiliations: [One, Two]\n  - name: B\n    affiliation: Two\n---\n",
  "---\ntitle: T\nabstract: |\n  First line.\n\n  Second paragraph.\nkeywords: [attention, \"sparse, dense\"]\n---\nBody",
  "---\ntitle: T\nabstract: >\n  folded\n  text here\n---\nBody",
  "---\ntitle: T\nnumber-sections: true\nmax-pages: 2\n---\nBody",
  "---\ntitle: T\nmax-pages: none\n---\nBody",
  "---\ntitle: T\nmax-pages: lots\n---\nBody",
  "---\ntitle: T\ncover: true\n---\nBody",
  "---\ntitle: T\ncover:\n  variant: fancy\n---\nBody",
  "---\ntitle: T\ncover:\n  organization: Acme\n  variant: academic\n  lines:\n    - Course: CS 101\n    - label: Prof\n      value: Ng\n---\nBody",
  "---\ntitle: T\ncover:\n  flavour: sweet\n---\nBody",
  "---\ntitle: T\nauthor:\n  - name: A\n    email: not-an-email\n---\nBody",
  "---\ntitle: T\nlicense: MIT\n---\nBody",
  "---\nnot a key line\n---\nBody",
  "---\nHello there\n---\nBody",
  "---\ntitle: never closed\nBody",
  "---\naffiliations: [Lab One, Lab Two]\nauthor:\n  - name: A\n    affiliation: 1\n  - name: B\n    affiliation: 2\n---\nBody",
  "---\n: no key\ntitle: Kept\n---\nBody",
  "---\ntitle: \"Unclosed quote\nauthor: [broken\n---\n\nBody",
  "---\ntitle: Unterminated front matter\n\nBody text",
  "﻿---\ntitle: With BOM\n---\nBody",
  "---\r\ntitle: Windows\r\n---\r\nBody",
  "---\n# comment\ntitle: T # trailing\n---\nBody",
]
const out = sources.map((source) => ({ source, result: splitFrontMatter(source) }))
writeFileSync(new URL("front-matter.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`)
console.log(`${out.length} cases`)
