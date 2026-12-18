import { execFile } from "node:child_process"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { isDeepStrictEqual, promisify } from "node:util"

const exec = promisify(execFile)
const text = (node) => node.text ?? (node.children ?? []).map(text).join("")
const readDocument = (root, name) => readFile(join(root, name), "utf8").then(JSON.parse)
const sections = [
  "Executive summary", "Scope", "Riverside", "Oakfield", "Hillview",
  "Quarterly progress", "Site comparison", "Water planning", "Risks", "Recommendations",
]
const tableFixture = `# Winter stockroom {#stockroom-title}

Inventory snapshot. Leave the notes in their original wording. {#stockroom-note}

| Supply | Count | Unit |
| --- | ---: | --- |
| Blankets | 23 | items |
| Lanterns | 4 | items |
| Batteries | 36 | packs |

Keep the hallway clear. {#stockroom-reminder}`
const fixedRows = [
  ["Supply", "Count", "Unit"],
  ["Blankets", "23", "items"],
  ["Lanterns", "14", "items"],
  ["Batteries", "36", "packs"],
  ["Water jugs", "6", "items"],
]

export const tasks = [
  {
    id: "report-with-charts",
    file: "garden-report.underleaf",
    budget: 3,
    prompt: `Produce an Underleaf report titled "Community Garden Pilot" in garden-report.underleaf and export garden-report.pdf.
Make it exactly 10 pages, one section per page. Use these section headings in order: ${sections.join("; ")}.
Each section should have at least 70 words of substantive body text. Use the built-in typography without custom styling.
The pilot harvested 120 kg at Riverside, 95 kg at Oakfield and 75 kg at Hillview.
Total harvest by quarter was 30, 60, 80 and 120 kg. Label those points Q1 through Q4.
Include two native charts, one site comparison and one quarterly trend, using these values. Discuss the findings and propose next steps using the data. Avoid inventing measurements.`,
    async grade(root, document) {
      const issues = []
      let broken = false
      if (document.title !== "Community Garden Pilot") issues.push("The document title differs from the request.")
      const headings = []
      for (const node of document.content) {
        if (node.type === "h1") headings.push({ title: text(node), words: 0 })
        if (node.type === "p" && headings.length) headings.at(-1).words += text(node).trim().split(/\s+/).filter(Boolean).length
      }
      if (!isDeepStrictEqual(headings.map((heading) => heading.title), sections)) {
        issues.push("The ten section headings are missing or out of order.")
      }
      if (headings.some((heading) => heading.words < 70)) issues.push("One or more sections have fewer than 70 words of body text.")
      const charts = document.content.filter((node) => node.type === "barchart")
      const expectedCharts = [
        { labels: ["Riverside", "Oakfield", "Hillview"], data: [120, 95, 75] },
        { labels: ["Q1", "Q2", "Q3", "Q4"], data: [30, 60, 80, 120] },
      ]
      for (const { labels, data } of expectedCharts) {
        if (!charts.some((chart) => isDeepStrictEqual(chart.labels, labels) && chart.datasets?.some((dataset) => isDeepStrictEqual(dataset.data, data)))) {
          issues.push(`No native chart contains the data ${data.join(", ")}.`)
        }
      }
      const pdf = join(root, "garden-report.pdf")
      if (!(await readFile(pdf).catch(() => null))?.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
        issues.push("The PDF is missing or invalid.")
        return { issues, broken: true }
      }
      try {
        const { stdout } = await exec("pdftotext", [pdf, "-"], { timeout: 20_000 })
        const pages = stdout.split("\f").slice(0, -1)
        if (pages.length !== sections.length) issues.push(`The PDF has ${pages.length} pages instead of ten.`)
        for (const [index, section] of sections.entries()) {
          const page = pages[index]?.replace(/\s+/g, " ").trim() ?? ""
          if (!page.includes(section) || page.split(" ").length < 65) {
            issues.push(`Page ${index + 1} is missing the ${section} section or its body text.`)
          }
        }
        broken = pages.some((page) => page.trim().length < 30)
      } catch (error) {
        if (error.code === "ENOENT") throw error
        issues.push("The PDF could not be read.")
        broken = true
      }
      return { issues, broken }
    },
  },
  {
    id: "fix-table",
    file: "stockroom.underleaf",
    budget: 2,
    prompt: "Fix the inventory table in stockroom.underleaf. Lanterns should be 14 items. Append a row for Water jugs, 6 items. Keep the table's block ID, other rows and surrounding text intact.",
    async setup(mcp, root) {
      const seeded = await mcp.call("underleaf_document", {
        action: "create", scope: { kind: "local", rootPath: root }, fileName: "stockroom", title: "Winter stockroom", markdown: tableFixture,
      })
      if (seeded.isError) throw new Error(`Could not seed the stockroom fixture: ${seeded.content[0].text}`)
      return readDocument(root, "stockroom.underleaf")
    },
    grade(_root, document, original) {
      const issues = []
      const table = document.content[2]
      const actualRows = table?.children?.map((row) => row.children.map(text))
      if (table?.type !== "table" || !isDeepStrictEqual(fixedRows, actualRows)) issues.push("The stockroom table was not corrected.")
      if (table?.id !== original.content[2].id) issues.push("The table's block ID changed.")
      if (!isDeepStrictEqual(document.content.filter((_, index) => index !== 2), original.content.filter((_, index) => index !== 2))) {
        issues.push("Content outside the table changed.")
      }
      return { issues, broken: table?.type !== "table" }
    },
  },
]

export { readDocument }
