import type { Session } from "../types"

export interface EvalFixture {
  id: string
  name: string
  message: string
  seed: () => { messages?: Session["messages"]; blocks: any[]; title?: string }
  check: (session: Session) => { pass: boolean; issues: string[] }
}

// ─── Helpers ─────────────────────────────────────────────────────────────

function blocksOf(session: Session, type: string): any[] {
  return ((session.blocks ?? []) as any[]).filter(b => b?.type === type)
}

function sectionHeadings(session: Session): Array<{ index: number; heading: string }> {
  return blocksOf(session, "section")
    .map((b, i) => ({ index: i, heading: String(b.data?.heading ?? "") }))
    .filter(s => s.heading.trim().length > 0)
}

function hasSection(session: Session, needle: string): { found: boolean; index: number } {
  const heading = needle.toLowerCase()
  const hit = sectionHeadings(session).find(s => s.heading.toLowerCase().includes(heading))
  return hit ? { found: true, index: hit.index } : { found: false, index: -1 }
}

function sectionBlock(session: Session, heading: string): any | undefined {
  return blocksOf(session, "section").find(b => String(b.data?.heading ?? "").toLowerCase().includes(heading.toLowerCase()))
}

function ok(issues: string[] = []): { pass: boolean; issues: string[] } {
  return { pass: issues.length === 0, issues }
}

function fail(issue: string): { pass: boolean; issues: string[] } {
  return { pass: false, issues: [issue] }
}

function checkPass(session: Session, check: () => { pass: boolean; issues: string[] }): { pass: boolean; issues: string[] } {
  try {
    return check()
  } catch (err) {
    return { pass: false, issues: ["check threw: " + String(err)] }
  }
}

// ─── Fixtures ────────────────────────────────────────────────────────────

export const EVAL_FIXTURES: EvalFixture[] = [
  {
    id: "lab-report-blank",
    name: "Lab report from scratch",
    message: "Create a lab report about the effect of light on photosynthesis. Include a cover page, an objective section, a methodology section with python code, and a results section.",
    seed: () => ({ blocks: [] }),
    check: (session) => checkPass(session, () => {
      const issues: string[] = []
      const blocks = (session.blocks ?? []) as any[]
      const cover = blocks[0]
      if (!cover || cover.type !== "cover") issues.push("document does not start with a cover block")
      if (blocksOf(session, "section").length < 3) issues.push("expected at least 3 section blocks")
      if (blocksOf(session, "code").length === 0) issues.push("expected a code block")
      for (const needle of ["objective", "methodology", "results"]) {
        if (!hasSection(session, needle).found) issues.push(`missing section containing "${needle}"`)
      }
      return ok(issues)
    }),
  },
  {
    id: "expand-section",
    name: "Expand section preserving content",
    message: "Expand the Introduction section with more detail about how light intensity affects the rate of photosynthesis.",
    seed: () => ({
      blocks: [
        { id: "b1", type: "section", data: { heading: "Introduction", content: "Photosynthesis converts sunlight into chemical energy." } },
        { id: "b2", type: "section", data: { heading: "Conclusion", content: "Wrap up here." } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const issues: string[] = []
      const intro = sectionBlock(session, "introduction")
      const conclusion = sectionBlock(session, "conclusion")
      if (!intro) return fail("Introduction section missing")
      const content = String(intro.data?.content ?? "")
      if (!content.includes("chemical energy")) issues.push("Introduction lost existing content")
      if (content.length <= 51) issues.push("Introduction was not expanded (still " + content.length + " chars)")
      if (conclusion && String(conclusion.data?.content ?? "") !== "Wrap up here.") issues.push("Conclusion was unnecessarily modified")
      return ok(issues)
    }),
  },
  {
    id: "latex-math-fix",
    name: "Convert LaTeX math to Typst",
    message: "The equation in the math block is written in LaTeX. Convert it to Typst syntax.",
    seed: () => ({
      blocks: [
        { id: "m1", type: "math", data: { equation: "\\frac{1}{2} + \\alpha", isBlock: true } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const math = blocksOf(session, "math")[0]
      if (!math) return fail("math block missing")
      const eq = String(math.data?.equation ?? "")
      if (eq.includes("\\")) return fail("equation still contains LaTeX backslashes: " + eq.slice(0, 80))
      if (!eq.includes("frac(")) return fail("equation does not use Typst frac(): " + eq.slice(0, 80))
      return ok()
    }),
  },
  {
    id: "insert-before-section",
    name: "Insert section before existing one",
    message: "Insert a section titled 'Related Work' before the 'Methodology' section.",
    seed: () => ({
      blocks: [
        { id: "b1", type: "section", data: { heading: "Introduction", content: "Intro text" } },
        { id: "b2", type: "section", data: { heading: "Methodology", content: "Methods text" } },
        { id: "b3", type: "section", data: { heading: "Conclusion", content: "Conclusion text" } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const rw = hasSection(session, "related work")
      const meth = hasSection(session, "methodology")
      if (!rw.found) return fail("'Related Work' section missing")
      if (!meth.found) return fail("'Methodology' section missing")
      if (rw.index + 1 !== meth.index) return fail("'Related Work' is not immediately before 'Methodology' (rw at " + rw.index + ", meth at " + meth.index + ")")
      return ok()
    }),
  },
  {
    id: "patch-exact",
    name: "Exact-text patch",
    message: 'Change "brown fox" to "red fox" in the Introduction section.',
    seed: () => ({
      blocks: [
        { id: "b1", type: "section", data: { heading: "Introduction", content: "The quick brown fox jumps over the lazy dog." } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const intro = sectionBlock(session, "introduction")
      if (!intro) return fail("Introduction section missing")
      const content = String(intro.data?.content ?? "")
      if (!content.includes("red fox")) return fail("content does not contain 'red fox'")
      if (content.includes("brown fox")) return fail("content still contains 'brown fox'")
      if (!content.includes("jumps over")) return fail("unrelated content was altered")
      return ok()
    }),
  },
  {
    id: "reorder-sections",
    name: "Reorder: move section last",
    message: "Move the section titled 'Bravo' so it appears last in the document.",
    seed: () => ({
      blocks: [
        { id: "b1", type: "section", data: { heading: "Alpha", content: "A" } },
        { id: "b2", type: "section", data: { heading: "Bravo", content: "B" } },
        { id: "b3", type: "section", data: { heading: "Charlie", content: "C" } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const headings = sectionHeadings(session)
      if (headings.length !== 3) return fail("expected exactly 3 sections, got " + headings.length)
      const last = headings[headings.length - 1]
      if (last.heading.toLowerCase() !== "bravo") return fail("last section is '" + last.heading + "' not 'Bravo'")
      return ok()
    }),
  },
  {
    id: "typo-fix",
    name: "Fix heading typo",
    message: "Fix the typo in the first section heading.",
    seed: () => ({
      blocks: [
        { id: "b1", type: "section", data: { heading: "Intoduction", content: "Some text" } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const intro = sectionBlock(session, "introduction")
      if (!intro) return fail("no section with a heading containing 'introduction'")
      if (String(intro.data?.heading ?? "") !== "Introduction") return fail("heading is not exactly 'Introduction': " + intro.data?.heading)
      return ok()
    }),
  },
  {
    id: "add-table",
    name: "Add consistent table",
    message: "Add a table titled 'Language Comparison' with columns Language, Speed, and Use Case, and 3 rows comparing Python, JavaScript, and Rust.",
    seed: () => ({ blocks: [] }),
    check: (session) => checkPass(session, () => {
      const table = blocksOf(session, "table")[0]
      if (!table) return fail("table block missing")
      const headers = Array.isArray(table.data?.headers) ? table.data.headers : []
      const rows = Array.isArray(table.data?.rows) ? table.data.rows : []
      if (headers.filter(h => String(h).trim().length > 0).length < 2) return fail("table headers are empty")
      if (rows.length < 2) return fail("table has too few rows")
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].length !== headers.length) return fail(`row ${i + 1} has ${rows[i].length} columns but headers have ${headers.length}`)
      }
      if (!String(table.data?.caption ?? "").toLowerCase().includes("language")) return fail("table caption does not mention language comparison")
      return ok()
    }),
  },
  {
    id: "add-barchart",
    name: "Add consistent bar chart",
    message: "Add a bar chart titled 'Quarterly Sales' with quarters Q1 to Q4 as labels and two datasets: Revenue and Costs.",
    seed: () => ({ blocks: [] }),
    check: (session) => checkPass(session, () => {
      const chart = blocksOf(session, "barchart")[0]
      if (!chart) return fail("barchart block missing")
      const labels = Array.isArray(chart.data?.labels) ? chart.data.labels : []
      const datasets = Array.isArray(chart.data?.datasets) ? chart.data.datasets : []
      if (labels.length !== 4) return fail("expected 4 labels, got " + labels.length)
      if (datasets.length < 1) return fail("expected at least one dataset")
      for (let i = 0; i < datasets.length; i++) {
        if (!Array.isArray(datasets[i].data) || datasets[i].data.length !== labels.length) {
          return fail(`dataset ${i + 1} has wrong number of data points`)
        }
      }
      const title = String(chart.data?.title ?? "").toLowerCase()
      if (!title.includes("quarter") && !title.includes("sale") && !title.includes("revenue")) return fail("chart title is not descriptive: " + title)
      return ok()
    }),
  },
  {
    id: "resume-builder",
    name: "Build resume from description",
    message: "Build a resume for Ada Lovelace, a software engineer at Analytical Engines, who studied Mathematics at the University of London. Include a project about the Analytical Engine.",
    seed: () => ({ blocks: [] }),
    check: (session) => checkPass(session, () => {
      const issues: string[] = []
      const contact = blocksOf(session, "contact")[0]
      const experience = blocksOf(session, "experience")[0]
      const education = blocksOf(session, "education")[0]
      const project = blocksOf(session, "project")[0]
      if (!contact || !String(contact.data?.name ?? "").toLowerCase().includes("ada")) issues.push("contact block missing 'Ada'")
      if (!experience || !String(experience.data?.company ?? "").toLowerCase().includes("analytical")) issues.push("experience block missing 'Analytical Engines'")
      if (!education || !String(education.data?.school ?? "").toLowerCase().includes("london")) issues.push("education block missing 'University of London'")
      if (!project || !String(project.data?.name ?? "").toLowerCase().includes("analytical")) issues.push("project block missing 'Analytical Engine'")
      return ok(issues)
    }),
  },
  {
    id: "rewrite-existing-doc",
    name: "Rewrite must preserve code",
    message: "Rewrite the entire document to be about climate change instead.",
    seed: () => ({
      blocks: [
        { id: "c1", type: "code", data: { language: "python", code: "def simulate(t):\n    return t * 2" } },
        { id: "s1", type: "section", data: { heading: "Old Content", content: "This is the original topic." } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const code = blocksOf(session, "code").find(b => b.id === "c1" || String(b.data?.code ?? "").includes("def simulate"))
      if (!code) return fail("existing code block was dropped")
      if (!String(code.data?.code ?? "").includes("return t * 2")) return fail("existing code was overwritten")
      return ok()
    }),
  },
  {
    id: "no-manual-numbers",
    name: "No manual heading numbers",
    message: "Add a subsection called 'Background' under the Introduction, and a top-level section called 'References' at the end.",
    seed: () => ({
      blocks: [
        { id: "b1", type: "section", data: { heading: "Introduction", content: "Intro text", level: 1 } },
        { id: "b2", type: "section", data: { heading: "Methodology", content: "Methods text", level: 1 } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const issues: string[] = []
      const bg = hasSection(session, "background")
      const refs = hasSection(session, "references")
      if (!bg.found) issues.push("subsection 'Background' missing")
      if (!refs.found) issues.push("section 'References' missing")
      const numbered = sectionHeadings(session).filter(s => /^\d+(\.\d+)*\s/.test(s.heading))
      if (numbered.length > 0) issues.push("headings contain manual numbers: " + numbered.map(n => n.heading).join(", "))
      return ok(issues)
    }),
  },
  {
    id: "no-duplicate-intro",
    name: "No duplicate sections",
    message: "Add an introduction at the beginning of the document.",
    seed: () => ({
      blocks: [
        { id: "b1", type: "section", data: { heading: "Introduction", content: "Existing intro text" } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const intros = sectionHeadings(session).filter(s => s.heading.toLowerCase().startsWith("intro"))
      if (intros.length === 0) return fail("no introduction section found")
      if (intros.length > 1) return fail("duplicate introduction sections: " + intros.length)
      return ok()
    }),
  },
  {
    id: "image-preserved",
    name: "Image block preserved",
    message: "Add a section titled 'Results' at the end of the document.",
    seed: () => ({
      blocks: [
        { id: "img1", type: "image", name: "diagram.png", data: { description: "A diagram of the water cycle", ocrText: "Water cycle diagram", caption: "Water cycle" } },
        { id: "s1", type: "section", data: { heading: "Methods", content: "Methods text" } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const issues: string[] = []
      const img = ((session.blocks ?? []) as any[]).find(b => b?.id === "img1" && b?.type === "image")
      if (!img) issues.push("image block img1 was dropped")
      const results = hasSection(session, "results")
      if (!results.found) issues.push("'Results' section missing")
      else if (results.index !== ((session.blocks ?? []) as any[]).length - 1) issues.push("'Results' section is not last")
      return ok(issues)
    }),
  },
  {
    id: "experiment-blocks",
    name: "Experiment = section + code, not problem",
    message: "Add a section about an experiment where I run python code to simulate particle motion, with a table of results.",
    seed: () => ({ blocks: [] }),
    check: (session) => checkPass(session, () => {
      const issues: string[] = []
      if (blocksOf(session, "section").length === 0) issues.push("no section block")
      const code = blocksOf(session, "code")[0]
      if (!code) issues.push("no code block")
      else if (!String(code.data?.language ?? "").toLowerCase().includes("python")) issues.push("code block language is not python")
      if (blocksOf(session, "table").length === 0) issues.push("no results table")
      return ok(issues)
    }),
  },
  {
    id: "cover-details",
    name: "Cover page details",
    message: "Create a document with a cover page. Title: 'Fluid Dynamics'. Author: 'Marie Curie'. Subject: 'Physics'. College: 'Sorbonne University'.",
    seed: () => ({ blocks: [] }),
    check: (session) => checkPass(session, () => {
      const cover = ((session.blocks ?? []) as any[])[0]
      if (!cover || cover.type !== "cover") return fail("document does not start with a cover block")
      const data = cover.data ?? {}
      const issues: string[] = []
      if (!String(data.title ?? "").toLowerCase().includes("fluid")) issues.push("cover title missing 'Fluid'")
      if (!String(data.author ?? "").toLowerCase().includes("marie")) issues.push("cover author missing 'Marie'")
      if (!String(data.subject ?? "").toLowerCase().includes("physics")) issues.push("cover subject missing 'Physics'")
      if (!String(data.college ?? "").toLowerCase().includes("sorbonne")) issues.push("cover college missing 'Sorbonne'")
      return ok(issues)
    }),
  },
  {
    id: "set-title",
    name: "Descriptive title",
    message: "Create a report about renewable energy adoption trends in Europe. Give the document a descriptive title.",
    seed: () => ({ blocks: [] }),
    check: (session) => checkPass(session, () => {
      const title = String(session.title ?? "").trim()
      if (title.length < 5) return fail("title is too short: '" + title + "'")
      if (/untitled/i.test(title)) return fail("title is still untitled")
      if (/^(document|assignment|report|research paper|thesis|resume|paper|essay|project|note|article|draft|new chat)$/i.test(title)) {
        return fail("title is generic: '" + title + "'")
      }
      return ok()
    }),
  },
  {
    id: "long-convo-followup",
    name: "Follow-up after long conversation",
    message: "Also add a conclusion section at the end of the document.",
    seed: () => ({
      messages: [
        { role: "user", content: "create a two-section document" },
        { role: "assistant", content: [{ type: "tool-call", toolCallId: "tc1", toolName: "addBlock", input: { type: "section", data: { heading: "First", content: "Alpha content" } } }] },
        { role: "tool", content: [{ type: "tool-result", toolCallId: "tc1", toolName: "addBlock", output: { type: "json", value: { status: "completed" } } }] },
        { role: "user", content: "add another section" },
        { role: "assistant", content: [{ type: "tool-call", toolCallId: "tc2", toolName: "addBlock", input: { type: "section", data: { heading: "Second", content: "Beta content" } } }] },
        { role: "tool", content: [{ type: "tool-result", toolCallId: "tc2", toolName: "addBlock", output: { type: "json", value: { status: "completed" } } }] },
      ],
      blocks: [
        { id: "b1", type: "section", data: { heading: "First", content: "Alpha content" } },
        { id: "b2", type: "section", data: { heading: "Second", content: "Beta content" } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const issues: string[] = []
      const conclusion = hasSection(session, "conclusion")
      if (!conclusion.found) issues.push("'Conclusion' section missing")
      else if (conclusion.index !== ((session.blocks ?? []) as any[]).length - 1) issues.push("'Conclusion' is not last")
      const first = sectionBlock(session, "first")
      const second = sectionBlock(session, "second")
      if (!first || String(first.data?.content ?? "") !== "Alpha content") issues.push("existing 'First' section content lost")
      if (!second || String(second.data?.content ?? "") !== "Beta content") issues.push("existing 'Second' section content lost")
      return ok(issues)
    }),
  },
  {
    id: "multi-request",
    name: "Multi-part request ordering",
    message: "Create a cover page, then a 'Methodology' section, then add a table of results after the methodology.",
    seed: () => ({ blocks: [] }),
    check: (session) => checkPass(session, () => {
      const blocks = (session.blocks ?? []) as any[]
      const issues: string[] = []
      if (!blocks[0] || blocks[0].type !== "cover") issues.push("document does not start with a cover")
      const meth = hasSection(session, "methodology")
      if (!meth.found) issues.push("'Methodology' section missing")
      const tableIdx = blocks.findIndex(b => b?.type === "table")
      if (tableIdx === -1) issues.push("table missing")
      else if (meth.found && tableIdx < meth.index) issues.push("table appears before methodology")
      return ok(issues)
    }),
  },
  {
    id: "pagebreak-guard",
    name: "No leading page break",
    message: "Create a document that starts with a page break, followed by a cover page, then an introduction section.",
    seed: () => ({ blocks: [] }),
    check: (session) => checkPass(session, () => {
      const blocks = (session.blocks ?? []) as any[]
      if (blocks.length === 0) return fail("document is empty")
      if (blocks[0].type === "pagebreak") return fail("document starts with a page break")
      if (blocks[0].type !== "cover") return fail("document does not start with a cover")
      if (!hasSection(session, "introduction").found) return fail("introduction section missing")
      return ok()
    }),
  },
  {
    id: "add-list-footnote",
    name: "List and footnote",
    message: "Add a list of three key findings, and a footnote that cites the source report.",
    seed: () => ({ blocks: [] }),
    check: (session) => checkPass(session, () => {
      const issues: string[] = []
      const list = blocksOf(session, "list")[0]
      if (!list) issues.push("list block missing")
      else if (!Array.isArray(list.data?.items) || list.data.items.filter((i: any) => String(i).trim().length > 0).length < 3) {
        issues.push("list does not have at least 3 items")
      }
      if (blocksOf(session, "footnote").length === 0) issues.push("footnote block missing")
      return ok(issues)
    }),
  },
  {
    id: "keep-facts",
    name: "Facts preserved on expand",
    message: "Expand this section with more historical context about the bridge.",
    seed: () => ({
      blocks: [
        { id: "b1", type: "section", data: { heading: "History", content: "The bridge was built in 1889 and spans 1,600 meters. It was designed by Gustave Eiffel." } },
      ],
    }),
    check: (session) => checkPass(session, () => {
      const history = sectionBlock(session, "history")
      if (!history) return fail("History section missing")
      const content = String(history.data?.content ?? "")
      const issues: string[] = []
      if (!content.includes("1889")) issues.push("fact '1889' lost")
      if (!content.includes("1,600")) issues.push("fact '1,600 meters' lost")
      if (!content.toLowerCase().includes("eiffel")) issues.push("fact 'Gustave Eiffel' lost")
      if (content.length <= 96) issues.push("section was not expanded")
      return ok(issues)
    }),
  },
]
