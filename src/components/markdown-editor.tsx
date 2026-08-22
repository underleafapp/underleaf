import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react"
import { CodeIcon, TextAaIcon } from "@phosphor-icons/react"
import { RichTextEditor } from "@/components/rich-text-editor"
import { SlashCommandMenu, SLASH_COMMAND_LIST_ID, type SlashMenuPosition } from "@/components/slash-command-menu"
import { SlashCommandProvider, useSlashCommandActions, type SlashCommandActions } from "@/components/slash-command-context"
import { TextareaBorderless } from "@/components/ui/textarea-borderless"
import { filterSlashCommands } from "@/lib/slash-commands"
import { cn } from "@/lib/utils"
import type { BlockType } from "@/types/block"

interface MarkdownEditorProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  /** Optional font stack mirroring the block's PDF font in the editor. */
  style?: CSSProperties
  enableSlashCommands?: boolean
  /** Enter pressed with the caret at the end (source mode). Return true if handled. */
  onSubmitAtEnd?: () => boolean
  /** Backspace pressed on an empty value. Return true if handled. */
  onDeleteEmpty?: () => boolean
  /** Inline renders no resting chrome: the mode toggle is hover-revealed and the surface hugs the document flow. */
  variant?: "default" | "inline"
  minHeight?: string
}

function handleFocusSubmitKeys(
  event: { key: string; nativeEvent: { isComposing: boolean }; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; preventDefault: () => void },
  getCaretState: () => { atEnd: boolean; empty: boolean },
  onSubmitAtEnd?: () => boolean,
  onDeleteEmpty?: () => boolean,
): boolean {
  if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return false
  if (event.key === "Enter" && !event.shiftKey && onSubmitAtEnd && getCaretState().atEnd) {
    if (onSubmitAtEnd()) {
      event.preventDefault()
      return true
    }
  }
  if (event.key === "Backspace" && onDeleteEmpty && getCaretState().empty) {
    if (onDeleteEmpty()) {
      event.preventDefault()
      return true
    }
  }
  return false
}

function handleTabKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key === "Tab") {
    e.preventDefault()
    const ta = e.currentTarget
    const start = ta.selectionStart
    const end = ta.selectionEnd
    const val = ta.value
    const newVal = val.substring(0, start) + "  " + val.substring(end)
    ta.value = newVal
    ta.selectionStart = ta.selectionEnd = start + 2
    ta.dispatchEvent(new Event("input", { bubbles: true }))
  }
}

function SourceMarkdownEditor({ value, onChange, placeholder, style, actions, onSubmitAtEnd, onDeleteEmpty }: Omit<MarkdownEditorProps, "enableSlashCommands"> & {
  actions: SlashCommandActions
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const valueRef = useRef(value)
  valueRef.current = value
  const [menu, setMenu] = useState<{ from: number; to: number; query: string; position: SlashMenuPosition } | null>(null)
  const menuRef = useRef(menu)
  menuRef.current = menu
  const actionsRef = useRef(actions)
  actionsRef.current = actions
  const [activeType, setActiveType] = useState<BlockType | null>(null)
  const activeTypeRef = useRef(activeType)
  activeTypeRef.current = activeType
  const enabled = useMemo(
    () => menu ? filterSlashCommands(menu.query).filter((item) => actions.canInsertBlock(item.type)) : [],
    [actions, menu],
  )

  const activate = (type: BlockType | null) => {
    activeTypeRef.current = type
    setActiveType(type)
  }
  const close = () => {
    if (menuRef.current) actionsRef.current.cancelTransaction?.()
    menuRef.current = null
    setMenu(null)
    activate(null)
  }

  const openMenu = (textarea: HTMLTextAreaElement, from: number) => {
    actions.beginTransaction?.()
    const rect = textarea.getBoundingClientRect()
    const nextMenu = {
      from,
      to: from + 1,
      query: "",
      position: { left: rect.left + 12, top: rect.top + 12, bottom: Math.min(rect.bottom, rect.top + 40) },
    }
    menuRef.current = nextMenu
    setMenu(nextMenu)
    activate(filterSlashCommands("").find((item) => actions.canInsertBlock(item.type))?.type ?? null)
  }

  useEffect(() => {
    if (!menu) return
    if (activeType && enabled.some((item) => item.type === activeType)) return
    activate(enabled[0]?.type ?? null)
  }, [activeType, enabled, menu])

  useEffect(() => {
    if (!menu) return
    const typed = value.slice(menu.from, Math.min(menu.to, value.length))
    if (!typed.startsWith("/") || !/^\/[^\s/]{0,64}$/u.test(typed)) close()
  }, [menu, value])

  useEffect(() => () => {
    if (menuRef.current) actionsRef.current.cancelTransaction?.()
  }, [])

  const syncQuery = (nextValue: string, caret: number) => {
    const current = menuRef.current
    if (!current) return
    const typed = nextValue.slice(current.from, caret)
    if (caret < current.from + 1 || !typed.startsWith("/") || !/^\/[^\s/]{0,64}$/u.test(typed)) {
      close()
      return
    }
    const nextMenu = { ...current, to: caret, query: typed.slice(1) }
    menuRef.current = nextMenu
    setMenu(nextMenu)
  }

  const select = (type: BlockType) => {
    const current = menuRef.current
    if (!current || !actions.canInsertBlock(type)) return
    const currentValue = valueRef.current
    const withoutQuery = currentValue.slice(0, current.from) + currentValue.slice(current.to)
    valueRef.current = withoutQuery
    onChange(withoutQuery)
    if (!actions.insertBlock(type)) {
      valueRef.current = currentValue
      onChange(currentValue)
      return
    }
    close()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const current = menuRef.current
    if (current) {
      const keyboardEnabled = filterSlashCommands(current.query).filter((item) => actions.canInsertBlock(item.type))
      const index = keyboardEnabled.findIndex((item) => item.type === activeTypeRef.current)
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault()
        if (keyboardEnabled.length === 0) return
        let nextIndex = index >= 0 ? index : 0
        if (event.key === "ArrowDown") nextIndex = (nextIndex + 1) % keyboardEnabled.length
        if (event.key === "ArrowUp") nextIndex = (nextIndex - 1 + keyboardEnabled.length) % keyboardEnabled.length
        if (event.key === "Home") nextIndex = 0
        if (event.key === "End") nextIndex = keyboardEnabled.length - 1
        activate(keyboardEnabled[nextIndex].type)
        return
      }
      if (event.key === "Enter") {
        event.preventDefault()
        const type = keyboardEnabled.find((item) => item.type === activeTypeRef.current)?.type
        if (type) select(type)
        return
      }
      if (event.key === "Escape") {
        event.preventDefault()
        close()
        return
      }
      return
    }

    if (event.key === "Tab") {
      handleTabKey(event)
      return
    }
    if (handleFocusSubmitKeys(
      event,
      () => {
        const textarea = event.currentTarget
        return {
          atEnd: textarea.selectionStart === textarea.selectionEnd && textarea.selectionEnd === textarea.value.length,
          empty: textarea.value.length === 0 && textarea.selectionStart === 0 && textarea.selectionEnd === 0,
        }
      },
      onSubmitAtEnd,
      onDeleteEmpty,
    )) return
    if (event.key !== "/" || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
    const textarea = event.currentTarget
    const from = textarea.selectionStart
    const to = textarea.selectionEnd
    if (from !== to) return
    const currentValue = valueRef.current
    const lineStart = currentValue.lastIndexOf("\n", from - 1) + 1
    const nextBreak = currentValue.indexOf("\n", from)
    const lineEnd = nextBreak === -1 ? currentValue.length : nextBreak
    if (currentValue.slice(lineStart, lineEnd).trim()) return

    event.preventDefault()
    openMenu(textarea, from)
    const nextValue = currentValue.slice(0, from) + "/" + currentValue.slice(to)
    valueRef.current = nextValue
    onChange(nextValue)
    requestAnimationFrame(() => textareaRef.current?.setSelectionRange(from + 1, from + 1))
  }

  return (
    <>
      <TextareaBorderless
        ref={textareaRef}
        data-editor-primary
        value={value}
        onChange={(event) => {
          const nextValue = event.target.value
          const caret = event.target.selectionStart
          const nativeEvent = event.nativeEvent as InputEvent
          const from = caret - 1
          const previousValue = valueRef.current
          const insertedSlash = !menuRef.current
            && !nativeEvent.isComposing
            && nativeEvent.data === "/"
            && nativeEvent.inputType.startsWith("insert")
            && from >= 0
            && nextValue === previousValue.slice(0, from) + "/" + previousValue.slice(from)
          if (insertedSlash) {
            const lineStart = previousValue.lastIndexOf("\n", from - 1) + 1
            const nextBreak = previousValue.indexOf("\n", from)
            const lineEnd = nextBreak === -1 ? previousValue.length : nextBreak
            if (!previousValue.slice(lineStart, lineEnd).trim()) openMenu(event.target, from)
          }
          valueRef.current = nextValue
          onChange(nextValue)
          syncQuery(nextValue, caret)
        }}
        onSelect={(event) => { if (menu) syncQuery(event.currentTarget.value, event.currentTarget.selectionStart) }}
        onKeyDown={onKeyDown}
        onBlur={() => { if (menu) close() }}
        placeholder={placeholder}
        className="min-h-[100px]"
        style={style}
        aria-controls={menu ? SLASH_COMMAND_LIST_ID : undefined}
        aria-expanded={menu ? true : undefined}
        aria-activedescendant={menu && activeType ? `slash-command-${activeType}` : undefined}
      />
      {menu && (
        <SlashCommandMenu
          query={menu.query}
          position={menu.position}
          activeType={activeType}
          canInsert={actions.canInsertBlock}
          onActiveTypeChange={activate}
          onSelect={select}
        />
      )}
    </>
  )
}

export function MarkdownEditor({ value, onChange, placeholder, style, enableSlashCommands = false, onSubmitAtEnd, onDeleteEmpty, variant = "default", minHeight }: MarkdownEditorProps) {
  const [mode, setMode] = useState<"rich" | "source">("rich")
  const inheritedSlashActions = useSlashCommandActions()
  const slashActions = enableSlashCommands ? inheritedSlashActions : null
  const inline = variant === "inline"

  return (
    <div className={cn("relative", inline && "group/md")}>
      {!inline && (
        <div className="flex items-center gap-1 mb-2">
          <button
            type="button"
            onClick={() => setMode("rich")}
            className={cn(
              "px-2.5 py-1 text-xs font-medium rounded-md transition-colors",
              mode === "rich"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground hover:bg-muted"
            )}
          >
            Rich Text
          </button>
          <button
            type="button"
            onClick={() => setMode("source")}
            className={cn(
              "px-2.5 py-1 text-xs font-medium rounded-md transition-colors",
              mode === "source"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground hover:bg-muted"
            )}
          >
            Source
          </button>
        </div>
      )}
      {inline && (
        <div className="absolute right-1.5 top-1.5 z-10 flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/md:opacity-100">
          <button
            type="button"
            onClick={() => setMode("rich")}
            aria-label="Rich text mode"
            aria-pressed={mode === "rich"}
            title="Rich text"
            className={cn(
              "flex size-6 items-center justify-center rounded-md bg-background/80 backdrop-blur transition-colors",
              mode === "rich" ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <TextAaIcon className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMode("source")}
            aria-label="Markdown source mode"
            aria-pressed={mode === "source"}
            title="Markdown source"
            className={cn(
              "flex size-6 items-center justify-center rounded-md bg-background/80 backdrop-blur transition-colors",
              mode === "source" ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <CodeIcon className="size-3.5" />
          </button>
        </div>
      )}
      <SlashCommandProvider actions={slashActions}>
        {mode === "rich" ? (
          <RichTextEditor
            value={value}
            onChange={onChange}
            placeholder={placeholder}
            style={style}
            minHeight={inline ? (minHeight ?? "72px") : minHeight}
            onSubmitAtEnd={onSubmitAtEnd}
            onDeleteEmpty={onDeleteEmpty}
          />
        ) : slashActions ? (
          <SourceMarkdownEditor value={value} onChange={onChange} placeholder={placeholder} style={style} actions={slashActions} onSubmitAtEnd={onSubmitAtEnd} onDeleteEmpty={onDeleteEmpty} />
        ) : (
          <TextareaBorderless
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="min-h-[100px]"
            onKeyDown={(event) => {
              handleTabKey(event)
              if (event.defaultPrevented) return
              handleFocusSubmitKeys(
                event,
                () => {
                  const textarea = event.currentTarget
                  return {
                    atEnd: textarea.selectionStart === textarea.selectionEnd && textarea.selectionEnd === textarea.value.length,
                    empty: textarea.value.length === 0 && textarea.selectionStart === 0 && textarea.selectionEnd === 0,
                  }
                },
                onSubmitAtEnd,
                onDeleteEmpty,
              )
            }}
            style={style}
          />
        )}
      </SlashCommandProvider>
    </div>
  )
}
