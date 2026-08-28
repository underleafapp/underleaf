import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import {
  Questionnaire,
  QuestionnaireProgress,
  QuestionnaireItem,
  QuestionnaireTitle,
  QuestionnaireDescription,
  QuestionnaireChoices,
  QuestionnaireChoice,
  QuestionnaireInput,
  QuestionnaireError,
  QuestionnaireActions,
  QuestionnairePrevious,
  QuestionnaireSkip,
  QuestionnaireNext,
  QuestionnaireSubmit,
  type QuestionnaireItemDef,
} from "./questionnaire"

describe("Questionnaire", () => {
  const items: QuestionnaireItemDef[] = [
    {
      name: "framework",
      prompt: "What framework do you prefer?",
      description: "Pick your primary frontend stack.",
      required: true,
      choices: [
        { value: "react", label: "React", description: "Vite + React 19", shortcut: "r" },
        { value: "vue", label: "Vue", description: "Vue 3", shortcut: "v" },
      ],
      input: { placeholder: "Other framework…" },
    },
    {
      name: "features",
      prompt: "Select features to include",
      multiple: true,
      choices: [
        { value: "auth", label: "Authentication" },
        { value: "db", label: "Database" },
      ],
    },
  ]

  it("renders single-step questionnaire with title, description and choices", () => {
    render(
      <Questionnaire items={items}>
        <QuestionnaireProgress showLabel />
        <QuestionnaireItem name="framework" required>
          <QuestionnaireTitle>{items[0].prompt}</QuestionnaireTitle>
          <QuestionnaireDescription>{items[0].description}</QuestionnaireDescription>
          <QuestionnaireChoices>
            {items[0].choices?.map((c) => (
              <QuestionnaireChoice key={c.value} value={c.value} shortcut={c.shortcut}>
                <span>{c.label}</span>
                <span>{c.description}</span>
              </QuestionnaireChoice>
            ))}
            <QuestionnaireInput placeholder={items[0].input?.placeholder} />
          </QuestionnaireChoices>
          <QuestionnaireError />
        </QuestionnaireItem>
        <QuestionnaireActions>
          <QuestionnairePrevious />
          <QuestionnaireSkip />
          <QuestionnaireNext />
          <QuestionnaireSubmit />
        </QuestionnaireActions>
      </Questionnaire>
    )

    expect(screen.getByText("What framework do you prefer?")).toBeInTheDocument()
    expect(screen.getByText("Pick your primary frontend stack.")).toBeInTheDocument()
    expect(screen.getByText("React")).toBeInTheDocument()
    expect(screen.getByText("Vue")).toBeInTheDocument()
    expect(screen.getByPlaceholderText("Other framework…")).toBeInTheDocument()
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1")
  })

  it("selects a choice on click and clears validation error", () => {
    const onAnswersChange = vi.fn()
    render(
      <Questionnaire items={items} onAnswersChange={onAnswersChange}>
        <QuestionnaireItem name="framework" required>
          <QuestionnaireTitle>{items[0].prompt}</QuestionnaireTitle>
          <QuestionnaireChoices>
            <QuestionnaireChoice value="react">React</QuestionnaireChoice>
            <QuestionnaireChoice value="vue">Vue</QuestionnaireChoice>
          </QuestionnaireChoices>
          <QuestionnaireError />
        </QuestionnaireItem>
        <QuestionnaireActions>
          <QuestionnaireSubmit />
        </QuestionnaireActions>
      </Questionnaire>
    )

    const reactChoice = screen.getByRole("radio", { name: /react/i })
    expect(reactChoice).toHaveAttribute("aria-checked", "false")

    fireEvent.click(reactChoice)
    expect(reactChoice).toHaveAttribute("aria-checked", "true")
    expect(onAnswersChange).toHaveBeenCalledWith({ framework: "react" })
  })

  it("supports multi-selection for items with multiple=true", () => {
    const onAnswersChange = vi.fn()
    render(
      <Questionnaire items={items} defaultActiveItem="features" onAnswersChange={onAnswersChange}>
        <QuestionnaireItem name="features" multiple>
          <QuestionnaireTitle>Select features</QuestionnaireTitle>
          <QuestionnaireChoices>
            <QuestionnaireChoice value="auth">Authentication</QuestionnaireChoice>
            <QuestionnaireChoice value="db">Database</QuestionnaireChoice>
          </QuestionnaireChoices>
        </QuestionnaireItem>
      </Questionnaire>
    )

    const authChoice = screen.getByRole("checkbox", { name: /authentication/i })
    const dbChoice = screen.getByRole("checkbox", { name: /database/i })

    fireEvent.click(authChoice)
    expect(onAnswersChange).toHaveBeenCalledWith({ features: ["auth"] })

    fireEvent.click(dbChoice)
    expect(onAnswersChange).toHaveBeenCalledWith({ features: ["auth", "db"] })

    // Unchecking
    fireEvent.click(authChoice)
    expect(onAnswersChange).toHaveBeenCalledWith({ features: ["db"] })
  })

  it("navigates across multi-step questionnaire and submits on last step", () => {
    const onComplete = vi.fn()
    render(
      <Questionnaire items={items} onComplete={onComplete}>
        <QuestionnaireProgress showLabel />
        <QuestionnaireItem name="framework" required>
          <QuestionnaireTitle>{items[0].prompt}</QuestionnaireTitle>
          <QuestionnaireChoices>
            <QuestionnaireChoice value="react">React</QuestionnaireChoice>
          </QuestionnaireChoices>
          <QuestionnaireError />
        </QuestionnaireItem>
        <QuestionnaireItem name="features">
          <QuestionnaireTitle>{items[1].prompt}</QuestionnaireTitle>
          <QuestionnaireChoices>
            <QuestionnaireChoice value="auth">Authentication</QuestionnaireChoice>
          </QuestionnaireChoices>
        </QuestionnaireItem>
        <QuestionnaireActions>
          <QuestionnairePrevious />
          <QuestionnaireSkip />
          <QuestionnaireNext />
          <QuestionnaireSubmit />
        </QuestionnaireActions>
      </Questionnaire>
    )

    // First step: Next button is visible, Back button is hidden
    expect(screen.getByRole("button", { name: /next/i })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /back/i })).not.toBeInTheDocument()

    // Required check: Clicking Next without answer shows error
    fireEvent.click(screen.getByRole("button", { name: /next/i }))
    expect(screen.getByText("This question is required.")).toBeInTheDocument()

    // Answer first question
    fireEvent.click(screen.getByRole("radio", { name: /react/i }))

    // Move to step 2
    fireEvent.click(screen.getByRole("button", { name: /next/i }))
    expect(screen.getByText("Select features to include")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /back/i })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /submit/i })).toBeInTheDocument()

    // Select auth and submit
    fireEvent.click(screen.getByRole("radio", { name: /authentication/i }))
    fireEvent.click(screen.getByRole("button", { name: /submit/i }))

    expect(onComplete).toHaveBeenCalledWith({
      framework: "react",
      features: "auth",
    })
  })

  it("triggers keyboard shortcuts for choices", () => {
    const onAnswersChange = vi.fn()
    render(
      <Questionnaire items={items} onAnswersChange={onAnswersChange}>
        <QuestionnaireItem name="framework">
          <QuestionnaireTitle>{items[0].prompt}</QuestionnaireTitle>
          <QuestionnaireChoices>
            <QuestionnaireChoice value="react" shortcut="r">React</QuestionnaireChoice>
            <QuestionnaireChoice value="vue" shortcut="v">Vue</QuestionnaireChoice>
          </QuestionnaireChoices>
        </QuestionnaireItem>
      </Questionnaire>
    )

    fireEvent.keyDown(window, { key: "r" })
    expect(screen.getByRole("radio", { name: /react/i })).toHaveAttribute("aria-checked", "true")
  })

  it("handles freeform input and Enter to proceed", () => {
    const onAnswersChange = vi.fn()
    const onComplete = vi.fn()
    render(
      <Questionnaire defaultAnswers={{}} onAnswersChange={onAnswersChange} onComplete={onComplete}>
        <QuestionnaireItem name="custom">
          <QuestionnaireTitle>Custom Answer</QuestionnaireTitle>
          <QuestionnaireChoices>
            <QuestionnaireInput placeholder="Type your answer…" />
          </QuestionnaireChoices>
        </QuestionnaireItem>
        <QuestionnaireActions>
          <QuestionnaireSubmit />
        </QuestionnaireActions>
      </Questionnaire>
    )

    const input = screen.getByPlaceholderText("Type your answer…")
    fireEvent.change(input, { target: { value: "My custom solution" } })
    expect(onAnswersChange).toHaveBeenCalledWith({ custom: "My custom solution" })

    fireEvent.keyDown(input, { key: "Enter" })
    expect(onComplete).toHaveBeenCalledWith({ custom: "My custom solution" })
  })

  it("supports explicit skip", () => {
    const onActiveItemChange = vi.fn()
    render(
      <Questionnaire items={items} onActiveItemChange={onActiveItemChange}>
        <QuestionnaireItem name="framework">
          <QuestionnaireTitle>Framework</QuestionnaireTitle>
        </QuestionnaireItem>
        <QuestionnaireItem name="features">
          <QuestionnaireTitle>Features</QuestionnaireTitle>
        </QuestionnaireItem>
        <QuestionnaireActions>
          <QuestionnaireSkip />
        </QuestionnaireActions>
      </Questionnaire>
    )

    fireEvent.click(screen.getByRole("button", { name: /skip/i }))
    expect(onActiveItemChange).toHaveBeenCalledWith("features")
  })
})
