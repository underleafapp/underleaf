import { useId } from "react"
import { AGENT_SKILL_CATALOG, type AgentSkillId, getAgentSkill, isAgentSkillId } from "@/contracts/agent/skills"

interface AgentSkillPickerProps {
  value: AgentSkillId | ""
  onChange: (skillId: AgentSkillId | "") => void
}

export function AgentSkillPicker({ value, onChange }: AgentSkillPickerProps) {
  const id = useId()
  const selectId = `${id}-skill`
  const descriptionId = `${id}-description`
  const selectedSkill = value ? getAgentSkill(value) : undefined

  return (
    <div className="mx-3 mb-2 rounded-xl border border-border/70 bg-muted/50 px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label htmlFor={selectId} className="text-xs font-medium text-foreground">
          Built-in skill
        </label>
        <select
          id={selectId}
          value={value}
          aria-describedby={descriptionId}
          onChange={(event) => {
            const nextValue = event.currentTarget.value
            if (nextValue === "") onChange("")
            else if (isAgentSkillId(nextValue)) onChange(nextValue)
          }}
          className="min-h-8 max-w-full rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <option value="">No skill</option>
          {AGENT_SKILL_CATALOG.map((skill) => (
            <option key={skill.id} value={skill.id}>{skill.name}</option>
          ))}
        </select>
      </div>
      <p id={descriptionId} className="mt-1 text-xs leading-snug text-muted-foreground" aria-live="polite">
        {selectedSkill
          ? selectedSkill.description
          : "Choose a guide for this request. Its instructions load only when the agent needs them."}
      </p>
    </div>
  )
}

/** Add the stable invocation marker while retaining the user's request verbatim. */
export function withAgentSkillInvocation(message: string, skillId: AgentSkillId | ""): string {
  return skillId ? `[Skill: ${skillId}]\n\n${message}` : message
}
