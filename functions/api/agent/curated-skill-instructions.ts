import {
  MAX_AGENT_SKILL_INSTRUCTIONS_CHARS,
  type AgentSkillId,
} from "../../../src/contracts/agent/skills"

const CURATED_SKILL_INSTRUCTIONS: Record<AgentSkillId, string> = {
  "academic-report": `# Academic report · version 1.0.0

Use this workflow when the user asks to create or reorganize an academic paper, lab report, or research report.

1. Read the document before editing. Preserve useful existing content and native Plate structure. Ask a focused question only when the topic, scope, or required format is too ambiguous to proceed.
2. Organize the report around its discipline and the user's brief. A research report may need a title, abstract, introduction, method, results, discussion, conclusion, and references; adapt this structure when the task calls for another form.
3. Make claims traceable to information the user supplied or to references already in the document. Never fabricate sources, quotations, data, findings, or citation details. If key evidence is missing, ask for it or mark the precise gap clearly when a draft is still useful.
4. Use stable node IDs and complete native Plate nodes. Preserve marks, links, tables, equations, media metadata, and untouched nodes. Use a trusted academic template only when the document is empty and a template is useful.
5. Keep terminology and citation style consistent. Do not imply that grammar or compilation verifies the truth of a claim or the quality of a source.
6. Review the changes, compile after the final edit, and repair compile errors. Compilation verifies Typst validity for the current content; it does not verify factual accuracy or citation quality. Complete with a concise account of what changed and what evidence remains unverified.`,
  "improve-document": `# Improve document · version 1.0.0

Use this workflow when the user asks to polish, clarify, restructure, or shorten an existing document.

1. Read the relevant native nodes and identify the requested level of editing. Preserve the author's claims, intent, terminology, and voice unless the user asks to change them.
2. Make direct, minimal edits. Fix grammar and awkward phrasing; improve transitions and headings; remove repetition only when meaning is preserved. Do not add unsupported facts or alter conclusions.
3. Replace nodes using their existing stable IDs. Keep marks, links, nested elements, tables, equations, and media metadata intact. Do not convert content through Markdown or replace whole sections when smaller edits are sufficient.
4. Reorder sections only when the user requests structural improvement or the current order clearly blocks understanding. Preserve unaffected nodes and all stable IDs.
5. Review the changed node IDs and compare the edited content with the original for meaning drift. Compile after the last edit and repair any diagnostics.
6. Complete with a short description of the edits. A successful compile verifies document validity, not the editorial quality of every change.`,
  "check-pdf-layout": `# Check PDF layout · version 1.0.0

Use this workflow when the user asks to review page setup, spacing, headers, pagination, or layout before PDF export.

1. Read the document and its publishing settings. Inspect heading hierarchy, long paragraphs, tables, equations, images, captions, lists, and section boundaries for likely layout pressure.
2. Separate observable facts from layout risks. You can inspect source structure and settings, but do not invent page counts, exact page breaks, clipping, overlap, or visual appearance.
3. If the user asks for fixes, make only targeted changes using native nodes or supported publishing settings. Change page size, margins, font, headers, or footers only to the extent requested, and preserve any unspecified settings.
4. Compile after the final change and use the returned diagnostics to fix Typst errors. A successful compile confirms that the current document and settings compile; it does not show rendered pages or prove that the layout looks correct.
5. Claim a visual layout review only when actual rendered PDF pages or screenshots are available as evidence. If they are unavailable, say that you reviewed source-level layout risks and compilation, then identify any remaining visual checks without claiming page-by-page verification.
6. Review changes and complete with findings, adjustments, compile status, and the limits of the evidence.`,
}

export function readCuratedSkillInstructions(skillId: AgentSkillId): string | undefined {
  if (!Object.hasOwn(CURATED_SKILL_INSTRUCTIONS, skillId)) return undefined
  const instructions = CURATED_SKILL_INSTRUCTIONS[skillId]
  if (!instructions || instructions.length > MAX_AGENT_SKILL_INSTRUCTIONS_CHARS) return undefined
  return instructions
}
