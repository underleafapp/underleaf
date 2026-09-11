export interface DeepSeekEffortConfig {
  thinking: "enabled" | "disabled"
  effort?: "low" | "high" | "max"
}

export interface ReasoningConfig {
  openaiEffort?: string | null
  geminiThinking: boolean
  deepseek?: DeepSeekEffortConfig
}

export function mapReasoningEffort(effort: string | undefined): ReasoningConfig {
  if (!effort || effort === "none") return { openaiEffort: null, geminiThinking: false, deepseek: { thinking: "disabled" } }
  if (effort === "low") return { openaiEffort: "low", geminiThinking: true, deepseek: { thinking: "enabled", effort: "low" } }
  if (effort === "medium") return { openaiEffort: "medium", geminiThinking: true, deepseek: { thinking: "enabled", effort: "high" } }
  if (effort === "high" || effort === "xhigh") return { openaiEffort: "high", geminiThinking: true, deepseek: { thinking: "enabled", effort: "high" } }
  if (effort === "max") return { openaiEffort: "high", geminiThinking: true, deepseek: { thinking: "enabled", effort: "max" } }
  return { openaiEffort: "medium", geminiThinking: true, deepseek: { thinking: "enabled", effort: "low" } }
}
