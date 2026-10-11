import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { AGENT_SKILL_CATALOG } from "@/contracts/agent/skills"
import { AgentSkillPicker, withAgentSkillInvocation } from "./agent-skill-picker"

describe("agent skill picker", () => {
  it("exposes the current choice and description through a labeled native select", () => {
    render(<AgentSkillPicker value="academic-report" onChange={() => {}} />)

    const picker = screen.getByRole("combobox", { name: "Built-in skill" })
    expect(picker).toHaveValue("academic-report")
    const descriptionId = picker.getAttribute("aria-describedby")
    expect(descriptionId).toBeTruthy()
    expect(document.getElementById(descriptionId!)).toHaveTextContent(AGENT_SKILL_CATALOG[0].description)
    expect(screen.getByText(AGENT_SKILL_CATALOG[0].description)).toBeInTheDocument()
    expect(screen.getByRole("option", { name: "No skill" })).toBeInTheDocument()
  })

  it("supports changing and clearing the selected guide", () => {
    const onChange = vi.fn()
    render(<AgentSkillPicker value="" onChange={onChange} />)

    fireEvent.change(screen.getByRole("combobox", { name: "Built-in skill" }), {
      target: { value: "check-pdf-layout" },
    })
    expect(onChange).toHaveBeenLastCalledWith("check-pdf-layout")

    fireEvent.change(screen.getByRole("combobox", { name: "Built-in skill" }), {
      target: { value: "" },
    })
    expect(onChange).toHaveBeenLastCalledWith("")
  })

  it("keeps labels and descriptions associated when multiple pickers are mounted", () => {
    const { container } = render(
      <>
        <AgentSkillPicker value="academic-report" onChange={() => {}} />
        <AgentSkillPicker value="check-pdf-layout" onChange={() => {}} />
      </>,
    )
    const selects = Array.from(container.querySelectorAll("select"))
    const labels = Array.from(container.querySelectorAll("label"))
    const descriptionIds = selects.map((select) => select.getAttribute("aria-describedby"))
    const descriptions = Array.from(container.querySelectorAll("p[id]"))

    expect(selects).toHaveLength(2)
    expect(new Set(selects.map((select) => select.id)).size).toBe(2)
    expect(new Set(descriptionIds).size).toBe(2)
    expect(labels.map((label) => label.htmlFor)).toEqual(selects.map((select) => select.id))
    expect(descriptionIds).toEqual(descriptions.map((description) => description.id))
  })

  it("adds an explicit stable-ID marker without changing the user's request", () => {
    expect(withAgentSkillInvocation("Keep my wording and improve the structure.", "improve-document"))
      .toBe("[Skill: improve-document]\n\nKeep my wording and improve the structure.")
    expect(withAgentSkillInvocation("Review this layout", ""))
      .toBe("Review this layout")
  })
})
