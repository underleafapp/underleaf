const TOOL_ACTIVITY_MESSAGES: Record<string, string> = {
  readDocument: "Reviewing the document",
  listSkills: "Checking built-in document skills",
  readSkill: "Loading built-in skill instructions",
  insertNodes: "Adding content to the document",
  replaceNode: "Updating content in the document",
  removeNodes: "Removing content from the document",
  moveNodes: "Reordering content in the document",
  setTitle: "Updating the document title",
  setPublishing: "Updating document settings",
  setVariables: "Updating document variables",
  selectTemplate: "Applying a document template",
  compileDocument: "Checking the document",
  showChanges: "Reviewing the document changes",
  askUser: "Preparing a question",
  complete: "Finishing up",
}

/** Return a user-facing activity message without exposing model tool names. */
export function agentToolActivityMessage(toolName: string): string {
  return TOOL_ACTIVITY_MESSAGES[toolName] ?? "Working on the document"
}

/** Normalize activity text from older workers that included internal tool names. */
export function normalizeAgentActivityMessage(message: string): string {
  const trimmed = message.trim()
  const prepared = trimmed.match(/^Prepared\s+([A-Za-z][A-Za-z0-9_]*)\s+in the staged document$/i)
  if (prepared) return agentToolActivityMessage(prepared[1])

  const executing = trimmed.match(/^(?:Executing|Using)\s+([A-Za-z][A-Za-z0-9_]*)$/i)
  if (executing) return agentToolActivityMessage(executing[1])

  // Keep descriptive activity text such as title and compile diagnostics intact.
  return trimmed
}
