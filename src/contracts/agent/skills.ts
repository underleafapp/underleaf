import { z } from "zod"

/** Small, runtime-neutral metadata exposed in the prompt and composer. */
export const AGENT_SKILL_CATALOG = [
  {
    id: "academic-report",
    version: "1.0.0",
    name: "Academic report",
    description: "Structure an evidence-based academic report with clear sections, careful citations, and a consistent academic tone.",
    trigger: "Drafting or reorganizing an academic paper, lab report, or research report.",
    requiredTools: ["readDocument", "insertNodes", "replaceNode", "moveNodes", "setTitle", "setPublishing", "setVariables", "selectTemplate", "compileDocument", "showChanges", "askUser", "complete"],
    verification: "Compile after edits. Compilation checks Typst validity; factual accuracy and citation quality require source review.",
  },
  {
    id: "improve-document",
    version: "1.0.0",
    name: "Improve document",
    description: "Improve clarity, organization, grammar, and consistency while preserving meaning and native content.",
    trigger: "Polishing, restructuring, or shortening an existing document.",
    requiredTools: ["readDocument", "replaceNode", "moveNodes", "showChanges", "compileDocument", "complete"],
    verification: "Compare edited sections with their original meaning, then compile. Compilation checks validity, not editorial correctness.",
  },
  {
    id: "check-pdf-layout",
    version: "1.0.0",
    name: "Check PDF layout",
    description: "Review layout risks in document structure and publishing settings, make requested adjustments, and compile.",
    trigger: "Checking page setup, spacing, headers, pagination, or layout before export.",
    requiredTools: ["readDocument", "setPublishing", "compileDocument", "showChanges", "complete"],
    verification: "Successful compilation confirms that the current content and settings compile; visual review requires actual rendered pages or screenshots.",
  },
] as const

export const AGENT_SKILL_IDS = ["academic-report", "improve-document", "check-pdf-layout"] as const
export const agentSkillIdSchema = z.enum(AGENT_SKILL_IDS)
export type AgentSkillId = z.infer<typeof agentSkillIdSchema>
export type AgentSkillMetadata = (typeof AGENT_SKILL_CATALOG)[number]

export const MAX_AGENT_SKILL_ID_LENGTH = 64
export const MAX_AGENT_SKILL_INSTRUCTIONS_CHARS = 8_000

export function isAgentSkillId(value: unknown): value is AgentSkillId {
  return typeof value === "string" && agentSkillIdSchema.safeParse(value).success
}

export function getAgentSkill(skillId: string): AgentSkillMetadata | undefined {
  return AGENT_SKILL_CATALOG.find((skill) => skill.id === skillId)
}

/** Compact metadata for the system prompt. Full instructions stay server-side. */
export function formatAgentSkillCatalogForPrompt(): string {
  return AGENT_SKILL_CATALOG.map((skill) => (
    `- ${skill.id}@${skill.version} (${skill.name}): ${skill.description} Trigger: ${skill.trigger} Required tools: ${skill.requiredTools.join(", ")}. Verification: ${skill.verification}`
  )).join("\n")
}
