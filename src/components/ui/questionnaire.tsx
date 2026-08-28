"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon } from "@phosphor-icons/react"

// ─── Context & Types ────────────────────────────────────────────────────────

export interface QuestionnaireItemDef {
  name: string
  required?: boolean
  prompt?: string
  description?: string
  multiple?: boolean
  disabled?: boolean
  choices?: Array<{
    value: string
    label: string
    description?: string
    shortcut?: string
  }>
  input?: {
    label?: string
    placeholder?: string
  }
}

export type QuestionnaireAnswers = Record<string, string | string[]>

interface QuestionnaireContextValue {
  items?: readonly QuestionnaireItemDef[]
  activeItemIndex: number
  activeItemName?: string
  answers: QuestionnaireAnswers
  errors: Record<string, string>
  setAnswer: (name: string, value: string | string[]) => void
  goToNext: () => void
  goToPrevious: () => void
  skipItem: () => void
  submit: () => void
  isFirst: boolean
  isLast: boolean
  isSubmitting?: boolean
  disabled?: boolean
  getItemStatus: (name: string) => "unanswered" | "answered" | "invalid" | "active"
}

const QuestionnaireContext = React.createContext<QuestionnaireContextValue | null>(null)

export function useQuestionnaire() {
  const context = React.useContext(QuestionnaireContext)
  if (!context) {
    throw new Error("useQuestionnaire must be used within a <Questionnaire>")
  }
  return context
}

// ─── Root: Questionnaire ───────────────────────────────────────────────────

export interface QuestionnaireProps extends React.FormHTMLAttributes<HTMLFormElement> {
  items?: readonly QuestionnaireItemDef[]
  defaultAnswers?: QuestionnaireAnswers
  answers?: QuestionnaireAnswers
  onAnswersChange?: (answers: QuestionnaireAnswers) => void
  activeItem?: string
  defaultActiveItem?: string
  onActiveItemChange?: (name: string) => void
  onSubmit?: (event: React.FormEvent<HTMLFormElement>) => void
  onComplete?: (answers: QuestionnaireAnswers) => void
  validateItem?: (name: string, value: string | string[] | undefined) => string | undefined
  disabled?: boolean
}

function Questionnaire({
  items,
  defaultAnswers = {},
  answers: controlledAnswers,
  onAnswersChange,
  activeItem: controlledActiveItem,
  defaultActiveItem,
  onActiveItemChange,
  onSubmit,
  onComplete,
  validateItem,
  disabled = false,
  className,
  children,
  ...props
}: QuestionnaireProps) {
  const [uncontrolledAnswers, setUncontrolledAnswers] = React.useState<QuestionnaireAnswers>(defaultAnswers)
  const answers = controlledAnswers ?? uncontrolledAnswers

  const itemNames = React.useMemo(() => {
    if (items && items.length > 0) return items.map((i) => i.name)
    return []
  }, [items])

  const [uncontrolledActiveIndex, setUncontrolledActiveIndex] = React.useState<number>(() => {
    if (defaultActiveItem && itemNames.length > 0) {
      const idx = itemNames.indexOf(defaultActiveItem)
      return idx >= 0 ? idx : 0
    }
    return 0
  })

  const activeIndex = React.useMemo(() => {
    if (controlledActiveItem && itemNames.length > 0) {
      const idx = itemNames.indexOf(controlledActiveItem)
      return idx >= 0 ? idx : 0
    }
    return uncontrolledActiveIndex
  }, [controlledActiveItem, itemNames, uncontrolledActiveIndex])

  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [isSubmitting, setIsSubmitting] = React.useState(false)

  const activeItemName = itemNames[activeIndex]

  const setActiveIndex = React.useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(index, Math.max(0, itemNames.length - 1)))
      setUncontrolledActiveIndex(clamped)
      const nextName = itemNames[clamped]
      if (nextName && onActiveItemChange) {
        onActiveItemChange(nextName)
      }
    },
    [itemNames, onActiveItemChange]
  )

  const setAnswer = React.useCallback(
    (name: string, value: string | string[]) => {
      const nextAnswers = { ...answers, [name]: value }
      if (!controlledAnswers) {
        setUncontrolledAnswers(nextAnswers)
      }
      onAnswersChange?.(nextAnswers)
      // Clear error on answer
      if (errors[name]) {
        setErrors((prev) => {
          const next = { ...prev }
          delete next[name]
          return next
        })
      }
    },
    [answers, controlledAnswers, onAnswersChange, errors]
  )

  const validateCurrent = React.useCallback((): boolean => {
    if (!activeItemName) return true
    const currentVal = answers[activeItemName]
    const itemDef = items?.find((i) => i.name === activeItemName)

    if (itemDef?.required) {
      const isEmpty =
        currentVal === undefined ||
        currentVal === "" ||
        (Array.isArray(currentVal) && currentVal.length === 0)
      if (isEmpty) {
        setErrors((prev) => ({ ...prev, [activeItemName]: "This question is required." }))
        return false
      }
    }

    if (validateItem) {
      const err = validateItem(activeItemName, currentVal)
      if (err) {
        setErrors((prev) => ({ ...prev, [activeItemName]: err }))
        return false
      }
    }

    return true
  }, [activeItemName, answers, items, validateItem])

  const goToNext = React.useCallback(() => {
    if (!validateCurrent()) return
    if (activeIndex < itemNames.length - 1) {
      setActiveIndex(activeIndex + 1)
    }
  }, [activeIndex, itemNames.length, setActiveIndex, validateCurrent])

  const goToPrevious = React.useCallback(() => {
    if (activeIndex > 0) {
      setActiveIndex(activeIndex - 1)
    }
  }, [activeIndex, setActiveIndex])

  const skipItem = React.useCallback(() => {
    if (activeItemName) {
      setErrors((prev) => {
        const next = { ...prev }
        delete next[activeItemName]
        return next
      })
    }
    if (activeIndex < itemNames.length - 1) {
      setActiveIndex(activeIndex + 1)
    }
  }, [activeItemName, activeIndex, itemNames.length, setActiveIndex])

  const formRef = React.useRef<HTMLFormElement>(null)

  const submit = React.useCallback(() => {
    if (!validateCurrent()) return
    setIsSubmitting(true)
    onComplete?.(answers)
    if (formRef.current) {
      const syntheticEvent = new Event("submit", { cancelable: true, bubbles: true })
      formRef.current.dispatchEvent(syntheticEvent)
    }
  }, [answers, onComplete, validateCurrent])

  const isFirst = activeIndex === 0
  const isLast = itemNames.length === 0 || activeIndex >= itemNames.length - 1

  const getItemStatus = React.useCallback(
    (name: string) => {
      if (errors[name]) return "invalid"
      if (name === activeItemName) return "active"
      const val = answers[name]
      if (val !== undefined && val !== "" && (!Array.isArray(val) || val.length > 0)) {
        return "answered"
      }
      return "unanswered"
    },
    [answers, errors, activeItemName]
  )

  const contextValue = React.useMemo<QuestionnaireContextValue>(
    () => ({
      items,
      activeItemIndex: activeIndex,
      activeItemName,
      answers,
      errors,
      setAnswer,
      goToNext,
      goToPrevious,
      skipItem,
      submit,
      isFirst,
      isLast,
      isSubmitting,
      disabled,
      getItemStatus,
    }),
    [
      items,
      activeIndex,
      activeItemName,
      answers,
      errors,
      setAnswer,
      goToNext,
      goToPrevious,
      skipItem,
      submit,
      isFirst,
      isLast,
      isSubmitting,
      disabled,
      getItemStatus,
    ]
  )

  return (
    <QuestionnaireContext.Provider value={contextValue}>
      <form
        ref={formRef}
        data-slot="questionnaire"
        className={cn("flex flex-col gap-4 w-full", className)}
        onSubmit={(e) => {
          if (onSubmit) {
            onSubmit(e)
          } else {
            e.preventDefault()
            onComplete?.(answers)
          }
        }}
        {...props}
      >
        {children}
      </form>
    </QuestionnaireContext.Provider>
  )
}

// ─── Progress ──────────────────────────────────────────────────────────────

export interface QuestionnaireProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  showLabel?: boolean
}

function QuestionnaireProgress({
  className,
  showLabel = false,
  ...props
}: QuestionnaireProgressProps) {
  const { items, activeItemIndex } = useQuestionnaire()
  const total = items?.length ?? 1
  const current = activeItemIndex + 1
  const percentage = Math.round((current / total) * 100)

  return (
    <div
      data-slot="questionnaire-progress"
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={total}
      aria-valuenow={current}
      aria-label={`Question ${current} of ${total}`}
      className={cn("flex flex-col gap-1.5 w-full", className)}
      {...props}
    >
      {showLabel && (
        <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
          <span>
            Question {current} of {total}
          </span>
          <span>{percentage}%</span>
        </div>
      )}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
        <div
          className="h-full bg-primary transition-all duration-300 ease-out rounded-full"
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  )
}

// ─── Item (Fieldset) ───────────────────────────────────────────────────────

interface ItemContextValue {
  name: string
  required?: boolean
  multiple?: boolean
  disabled?: boolean
  value: string | string[] | undefined
  error?: string
  titleId: string
  descriptionId: string
  errorId: string
  setValue: (value: string | string[]) => void
}

const ItemContext = React.createContext<ItemContextValue | null>(null)

function useItemContext() {
  const ctx = React.useContext(ItemContext)
  if (!ctx) throw new Error("Questionnaire parts must be within a QuestionnaireItem")
  return ctx
}

export interface QuestionnaireItemProps extends React.FieldsetHTMLAttributes<HTMLFieldSetElement> {
  name: string
  required?: boolean
  multiple?: boolean
  disabled?: boolean
}

function QuestionnaireItem({
  name,
  required = false,
  multiple = false,
  disabled: itemDisabled = false,
  className,
  children,
  ...props
}: QuestionnaireItemProps) {
  const { activeItemName, answers, errors, setAnswer, disabled: formDisabled, items } = useQuestionnaire()
  const isMultiItem = items && items.length > 1
  const isActive = !isMultiItem || activeItemName === name
  const rawId = React.useId()
  const titleId = `q-title-${rawId}`
  const descriptionId = `q-desc-${rawId}`
  const errorId = `q-err-${rawId}`

  const value = answers[name]
  const error = errors[name]
  const disabled = formDisabled || itemDisabled

  const itemContext = React.useMemo<ItemContextValue>(
    () => ({
      name,
      required,
      multiple,
      disabled,
      value,
      error,
      titleId,
      descriptionId,
      errorId,
      setValue: (val) => setAnswer(name, val),
    }),
    [name, required, multiple, disabled, value, error, titleId, descriptionId, errorId, setAnswer]
  )

  if (!isActive) {
    return null
  }

  return (
    <ItemContext.Provider value={itemContext}>
      <fieldset
        data-slot="questionnaire-item"
        data-name={name}
        data-invalid={error ? "true" : undefined}
        aria-invalid={error ? true : undefined}
        aria-labelledby={titleId}
        aria-describedby={error ? `${descriptionId} ${errorId}` : descriptionId}
        disabled={disabled}
        className={cn("flex flex-col gap-3 border-0 p-0 m-0 min-w-0 w-full", className)}
        {...props}
      >
        {children}
      </fieldset>
    </ItemContext.Provider>
  )
}

// ─── Title (Legend) ────────────────────────────────────────────────────────

function QuestionnaireTitle({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLLegendElement>) {
  const { titleId, required } = useItemContext()
  return (
    <legend
      id={titleId}
      data-slot="questionnaire-title"
      className={cn("text-sm font-semibold text-foreground leading-snug flex items-center gap-1", className)}
      {...props}
    >
      <span>{children}</span>
      {required && <span className="text-destructive font-bold text-xs" aria-hidden="true">*</span>}
    </legend>
  )
}

// ─── Description ───────────────────────────────────────────────────────────

function QuestionnaireDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  const { descriptionId } = useItemContext()
  return (
    <p
      id={descriptionId}
      data-slot="questionnaire-description"
      className={cn("text-xs text-muted-foreground leading-relaxed -mt-1", className)}
      {...props}
    />
  )
}

// ─── Choices Group ─────────────────────────────────────────────────────────

function QuestionnaireChoices({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="questionnaire-choices"
      className={cn("flex flex-col gap-2 w-full", className)}
      {...props}
    />
  )
}

// ─── Choice Item ───────────────────────────────────────────────────────────

export interface QuestionnaireChoiceProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  value: string
  shortcut?: string
}

function QuestionnaireChoice({
  value,
  shortcut,
  className,
  children,
  onClick,
  ...props
}: QuestionnaireChoiceProps) {
  const { value: currentVal, setValue, multiple, disabled } = useItemContext()

  const isSelected = React.useMemo(() => {
    if (multiple && Array.isArray(currentVal)) {
      return currentVal.includes(value)
    }
    return currentVal === value
  }, [multiple, currentVal, value])

  const handleSelect = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled) return
    onClick?.(e)
    if (multiple) {
      const arr = Array.isArray(currentVal) ? [...currentVal] : []
      const index = arr.indexOf(value)
      if (index >= 0) {
        arr.splice(index, 1)
      } else {
        arr.push(value)
      }
      setValue(arr)
    } else {
      setValue(value)
    }
  }

  // Keyboard shortcut listener
  React.useEffect(() => {
    if (!shortcut || disabled) return
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && typeof target.closest === "function" && target.closest("input, textarea, [contenteditable='true']")) return
      if (event.key.toLowerCase() === shortcut.toLowerCase() && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        if (multiple) {
          const arr = Array.isArray(currentVal) ? [...currentVal] : []
          const index = arr.indexOf(value)
          if (index >= 0) arr.splice(index, 1)
          else arr.push(value)
          setValue(arr)
        } else {
          setValue(value)
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [shortcut, disabled, multiple, currentVal, value, setValue])

  return (
    <button
      type="button"
      role={multiple ? "checkbox" : "radio"}
      aria-checked={isSelected}
      data-slot="questionnaire-choice"
      data-selected={isSelected ? "true" : "false"}
      disabled={disabled}
      onClick={handleSelect}
      className={cn(
        "group/choice relative flex items-start gap-3 w-full rounded-xl border p-3 text-left text-sm transition-all outline-none",
        "focus-visible:ring-2 focus-visible:ring-ring/50 cursor-pointer",
        isSelected
          ? "border-primary bg-primary/5 text-foreground shadow-xs dark:bg-primary/10"
          : "border-border bg-card text-card-foreground hover:bg-muted/50 hover:border-border/80",
        disabled && "opacity-50 pointer-events-none",
        className
      )}
      {...props}
    >
      {/* Indicator icon */}
      <div
        className={cn(
          "flex size-4.5 shrink-0 items-center justify-center border transition-all mt-0.5",
          multiple ? "rounded-md" : "rounded-full",
          isSelected
            ? "border-primary bg-primary text-primary-foreground"
            : "border-muted-foreground/40 group-hover/choice:border-muted-foreground"
        )}
        aria-hidden="true"
      >
        {isSelected && (
          <CheckIcon weight="bold" className={cn("size-3", multiple ? "size-2.5" : "size-2.5")} />
        )}
      </div>

      <div className="flex flex-1 flex-col gap-0.5 min-w-0">
        {children}
      </div>

      {shortcut && (
        <span
          className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-mono font-medium text-muted-foreground uppercase self-center"
          aria-hidden="true"
        >
          {shortcut}
        </span>
      )}
    </button>
  )
}

// ─── Freeform Input ────────────────────────────────────────────────────────

export interface QuestionnaireInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  onEnterSubmit?: boolean
}

const QuestionnaireInput = React.forwardRef<HTMLInputElement, QuestionnaireInputProps>(
  ({ className, placeholder = "Type another answer…", onEnterSubmit = true, onKeyDown, onChange, ...props }, ref) => {
    const { value, setValue, disabled } = useItemContext()
    const { goToNext, submit, isLast } = useQuestionnaire()

    const inputValue = typeof value === "string" ? value : ""

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      setValue(e.target.value)
      onChange?.(e)
    }

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      onKeyDown?.(e)
      if (e.key === "Enter" && !e.shiftKey && onEnterSubmit) {
        e.preventDefault()
        if (isLast) {
          submit()
        } else {
          goToNext()
        }
      }
    }

    return (
      <input
        ref={ref}
        type="text"
        data-slot="questionnaire-input"
        disabled={disabled}
        value={inputValue}
        placeholder={placeholder}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        className={cn(
          "flex h-9 w-full rounded-xl border border-input bg-background px-3 py-1.5 text-sm shadow-xs transition-colors",
          "placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          "disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        {...props}
      />
    )
  }
)
QuestionnaireInput.displayName = "QuestionnaireInput"

// ─── Error ─────────────────────────────────────────────────────────────────

function QuestionnaireError({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  const { error, errorId } = useItemContext()
  const displayError = children || error
  if (!displayError) return null

  return (
    <p
      id={errorId}
      role="alert"
      data-slot="questionnaire-error"
      className={cn("text-xs font-medium text-destructive animate-in fade-in-50 duration-150", className)}
      {...props}
    >
      {displayError}
    </p>
  )
}

// ─── Actions Layout ────────────────────────────────────────────────────────

function QuestionnaireActions({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="questionnaire-actions"
      className={cn("flex items-center justify-between gap-2 pt-2 w-full", className)}
      {...props}
    />
  )
}

// ─── Previous Button ───────────────────────────────────────────────────────

function QuestionnairePrevious({
  variant = "outline",
  size = "sm",
  children,
  className,
  disabled: btnDisabled,
  onClick,
  ...props
}: React.ComponentProps<typeof Button>) {
  const { goToPrevious, isFirst, disabled: formDisabled } = useQuestionnaire()
  const disabled = btnDisabled || formDisabled || isFirst

  if (isFirst) return null

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={disabled}
      data-slot="questionnaire-previous"
      onClick={(e) => {
        onClick?.(e)
        goToPrevious()
      }}
      className={cn("gap-1.5", className)}
      {...props}
    >
      {children ?? (
        <>
          <ArrowLeftIcon className="size-3.5" />
          <span>Back</span>
        </>
      )}
    </Button>
  )
}

// ─── Skip Button ───────────────────────────────────────────────────────────

function QuestionnaireSkip({
  variant = "ghost",
  size = "sm",
  children,
  className,
  disabled: btnDisabled,
  onClick,
  ...props
}: React.ComponentProps<typeof Button>) {
  const { skipItem, disabled: formDisabled } = useQuestionnaire()
  const disabled = btnDisabled || formDisabled

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={disabled}
      data-slot="questionnaire-skip"
      onClick={(e) => {
        onClick?.(e)
        skipItem()
      }}
      className={cn("text-muted-foreground hover:text-foreground", className)}
      {...props}
    >
      {children ?? "Skip"}
    </Button>
  )
}

// ─── Next Button ───────────────────────────────────────────────────────────

function QuestionnaireNext({
  variant = "default",
  size = "sm",
  children,
  className,
  disabled: btnDisabled,
  onClick,
  ...props
}: React.ComponentProps<typeof Button>) {
  const { goToNext, isLast, disabled: formDisabled } = useQuestionnaire()
  const disabled = btnDisabled || formDisabled

  if (isLast) return null

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={disabled}
      data-slot="questionnaire-next"
      onClick={(e) => {
        onClick?.(e)
        goToNext()
      }}
      className={cn("ml-auto gap-1.5", className)}
      {...props}
    >
      {children ?? (
        <>
          <span>Next</span>
          <ArrowRightIcon className="size-3.5" />
        </>
      )}
    </Button>
  )
}

// ─── Submit Button ─────────────────────────────────────────────────────────

function QuestionnaireSubmit({
  variant = "default",
  size = "sm",
  children,
  className,
  disabled: btnDisabled,
  onClick,
  ...props
}: React.ComponentProps<typeof Button>) {
  const { submit, isLast, isSubmitting, disabled: formDisabled } = useQuestionnaire()
  const disabled = btnDisabled || formDisabled || isSubmitting

  if (!isLast) return null

  return (
    <Button
      type="submit"
      variant={variant}
      size={size}
      disabled={disabled}
      data-slot="questionnaire-submit"
      onClick={(e) => {
        onClick?.(e)
        submit()
      }}
      className={cn("ml-auto gap-1.5", className)}
      {...props}
    >
      {children ?? (
        <>
          <span>Submit</span>
          <CheckIcon className="size-3.5" />
        </>
      )}
    </Button>
  )
}

// ─── Exports ───────────────────────────────────────────────────────────────

export {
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
}
