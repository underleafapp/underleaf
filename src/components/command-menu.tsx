"use client"

import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import {
  ArticleNyTimes,
  FilePlus,
  FileText,
  House,
  Keyboard,
  MagnifyingGlass,
  Palette,
  Question,
} from "@phosphor-icons/react"
import { modDisplay } from "@/lib/platform"

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { useTheme } from "@/lib/theme-provider"
import { isDesktop } from "@/lib/desktop-env"
import type { DraftMeta } from "@/editor/document/repository"
import { useDraftMetas } from "@/hooks/use-draft-metas"
import { useFolders } from "@/hooks/use-folders"
import { useRelativeTime } from "@/lib/use-relative-time"
import { COMMAND_MENU_OPEN_EVENT, CommandMenuContext, type Command } from "./command-menu-context"

const RECENT_COMMANDS_KEY = "underleaf-command-menu-recent:v1"
const MAX_RECENT_COMMANDS = 8

type CommandGroupDefinition = { group: string; commands: Command[] }

function loadRecentCommandIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_COMMANDS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id): id is string => typeof id === "string").slice(0, MAX_RECENT_COMMANDS)
  } catch {
    return []
  }
}

function saveRecentCommandIds(ids: string[]) {
  try {
    localStorage.setItem(RECENT_COMMANDS_KEY, JSON.stringify(ids.slice(0, MAX_RECENT_COMMANDS)))
  } catch {
    // Private browsing and storage quotas should not break command execution.
  }
}

function rememberCommand(ids: string[], id: string): string[] {
  const next = [id, ...ids.filter((existingId) => existingId !== id)]
  saveRecentCommandIds(next)
  return next.slice(0, MAX_RECENT_COMMANDS)
}

function CommandMenuProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  const [extraGroups, setExtraGroups] = React.useState<Map<string, Command[]>>(new Map())
  const inputRef = React.useRef<HTMLInputElement>(null)

  const registerCommands = React.useCallback((group: string, commands: Command[]) => {
    setExtraGroups((prev) => {
      const next = new Map(prev)
      next.set(group, commands)
      return next
    })
    return () => {
      setExtraGroups((prev) => {
        const next = new Map(prev)
        next.delete(group)
        return next
      })
    }
  }, [])

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && e.shiftKey) {
        e.preventDefault()
        setOpen((currentOpen) => !currentOpen)
      }
    }
    document.addEventListener("keydown", down)
    return () => document.removeEventListener("keydown", down)
  }, [])

  React.useEffect(() => {
    const open = () => setOpen(true)
    window.addEventListener(COMMAND_MENU_OPEN_EVENT, open)
    return () => window.removeEventListener(COMMAND_MENU_OPEN_EVENT, open)
  }, [])

  React.useEffect(() => {
    if (open && inputRef.current) {
      const id = setTimeout(() => inputRef.current?.focus(), 0)
      return () => clearTimeout(id)
    }
  }, [open])

  return (
    <CommandMenuContext value={{ open, setOpen, registerCommands }}>
      {children}
      <CommandMenu inputRef={inputRef} extraGroups={extraGroups} open={open} setOpen={setOpen} />
    </CommandMenuContext>
  )
}

function RecentDocumentsItem({
  draft,
  folderName,
  onSelect,
}: {
  draft: DraftMeta
  folderName?: string
  onSelect: () => void
}) {
  const relative = useRelativeTime(draft.updatedAt)
  return (
    <CommandItem
      value={draft.title}
      keywords={[draft.title, "draft", "document", "open", folderName ?? ""]}
      onSelect={onSelect}
    >
      <FileText className="size-4 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 truncate">
          <span className="truncate">{draft.title || "Untitled"}</span>
          {folderName && (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shrink-0">
              {folderName}
            </span>
          )}
        </div>
        <div className="truncate text-xs text-muted-foreground">Updated {relative}</div>
      </div>
      <span className="shrink-0 text-xs text-muted-foreground">Open</span>
    </CommandItem>
  )
}

function CommandRow({
  command,
  onSelect,
}: {
  command: Command
  onSelect: (command: Command) => void
}) {
  const Icon = command.icon
  return (
    <CommandItem
      value={command.label}
      keywords={[...(command.keywords ?? []), command.description ?? ""]}
      disabled={command.disabled}
      onSelect={() => onSelect(command)}
      className="group min-h-12 gap-3 px-3 py-2"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground transition-colors group-data-[highlighted]:bg-background/80 group-data-[highlighted]:text-foreground">
        {Icon ? <Icon className="size-4" /> : <MagnifyingGlass className="size-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{command.label}</span>
        {command.description && (
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{command.description}</span>
        )}
      </span>
      {command.shortcut && (
        <kbd className="shrink-0 rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
          {command.shortcut}
        </kbd>
      )}
    </CommandItem>
  )
}

function CommandMenu({
  open,
  setOpen,
  extraGroups,
  inputRef,
}: {
  open: boolean
  setOpen: (open: boolean) => void
  extraGroups: Map<string, Command[]>
  inputRef: React.RefObject<HTMLInputElement | null>
}) {
  const navigate = useNavigate()
  const { data: recentDrafts = [] } = useDraftMetas({ enabled: open })
  const { data: folders = [] } = useFolders({ enabled: open })
  const { theme, setTheme, resolvedTheme } = useTheme()
  const [query, setQuery] = React.useState("")
  const [recentCommandIds, setRecentCommandIds] = React.useState<string[]>(loadRecentCommandIds)

  const folderNameById = React.useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders])

  React.useEffect(() => {
    if (open) {
      setQuery("")
      setRecentCommandIds(loadRecentCommandIds())
    }
  }, [open])

  const desktop = isDesktop()
  const themeLabel =
    theme === "system"
      ? resolvedTheme === "dark" ? "System (Dark)" : "System (Light)"
      : theme === "dark" ? "Dark" : "Light"

  const globalGroups = React.useMemo<CommandGroupDefinition[]>(() => [
    {
      group: "File",
      commands: [
        { id: "new-draft", label: "New Draft", description: "Start with a blank document", icon: FilePlus, shortcut: modDisplay("Cmd+Alt+N"), keywords: ["document", "create"], onSelect: () => navigate({ to: "/new" }) },
        { id: "dashboard", label: "Dashboard", description: "Browse all of your documents", icon: House, keywords: ["home", "documents"], onSelect: () => navigate({ to: "/home" }) },
      ].filter((command) => !desktop || command.id !== "dashboard"),
    },
    {
      group: "Help & navigation",
      commands: [
        { id: "help", label: "Help", description: "Find guides and answers in the Help Center", icon: Question, keywords: ["support", "guide", "help center"], onSelect: () => navigate({ to: "/help" }) },
        { id: "keyboard-shortcuts", label: "Keyboard Shortcuts", description: "See every editor shortcut", icon: Keyboard, keywords: ["keys", "hotkeys"], onSelect: () => window.open("/help/keyboard-shortcuts", "_self") },
        { id: "privacy", label: "Privacy Policy", description: "Read how Underleaf handles your data", icon: ArticleNyTimes, keywords: ["legal"], onSelect: () => navigate({ to: "/privacy" }) },
        { id: "terms", label: "Terms of Service", description: "Read the service terms", icon: ArticleNyTimes, keywords: ["legal"], onSelect: () => navigate({ to: "/terms" }) },
      ],
    },
    {
      group: "Appearance",
      commands: [
        {
          id: "toggle-theme",
          label: `Theme: ${themeLabel}`,
          description: "Cycle between light, dark, and system themes",
          icon: Palette,
          keywords: ["theme", "dark", "light", "mode", "appearance", "color"],
          onSelect: () => {
            const themes: Array<"light" | "dark" | "system"> = ["light", "dark", "system"]
            const index = themes.indexOf(theme)
            setTheme(themes[(index + 1) % themes.length])
          },
        },
      ],
    },
  ], [desktop, navigate, resolvedTheme, setTheme, theme, themeLabel])

  const extraCommandGroups = React.useMemo<CommandGroupDefinition[]>(
    () => Array.from(extraGroups.entries()).map(([group, commands]) => ({ group, commands })),
    [extraGroups],
  )

  const allCommands = React.useMemo(
    () => [...globalGroups, ...extraCommandGroups].flatMap((group) => group.commands),
    [extraCommandGroups, globalGroups],
  )
  const commandById = React.useMemo(() => new Map(allCommands.map((command) => [command.id, command])), [allCommands])
  const suggestedCommands = recentCommandIds
    .map((id) => commandById.get(id))
    .filter((command): command is Command => Boolean(command))
    .slice(0, 5)
  const suggestedIds = new Set(suggestedCommands.map((command) => command.id))

  const selectCommand = React.useCallback((command: Command) => {
    setRecentCommandIds((ids) => rememberCommand(ids, command.id))
    setOpen(false)
    command.onSelect()
  }, [setOpen])

  const renderGroup = (group: CommandGroupDefinition) => {
    const commands = query ? group.commands : group.commands.filter((command) => !suggestedIds.has(command.id))
    if (commands.length === 0) return null
    return (
      <CommandGroup key={group.group} heading={group.group}>
        {commands.map((command) => <CommandRow key={command.id} command={command} onSelect={selectCommand} />)}
      </CommandGroup>
    )
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      className="max-w-2xl overflow-hidden border border-border/80 shadow-2xl shadow-black/20"
    >
      <div className="border-b border-border/70 bg-muted/20 px-1">
        <CommandInput ref={inputRef} onValueChange={setQuery} placeholder="Search actions, content, documents…" />
      </div>
      <CommandList className="max-h-[min(540px,calc(100vh-12rem))] p-3">
        <CommandEmpty className="py-12">No results found.</CommandEmpty>
        {!query && suggestedCommands.length > 0 && (
          <CommandGroup heading="Suggested">
            {suggestedCommands.map((command) => <CommandRow key={command.id} command={command} onSelect={selectCommand} />)}
          </CommandGroup>
        )}
        {!query && recentDrafts.length > 0 && (
          <CommandGroup heading="Recent Documents">
            {recentDrafts.slice(0, 5).map((draft) => (
              <RecentDocumentsItem
                key={draft.id}
                draft={draft}
                folderName={draft.folderId ? folderNameById.get(draft.folderId) : undefined}
                onSelect={() => {
                  setOpen(false)
                  navigate({ to: "/new", search: { draft: draft.id } })
                }}
              />
            ))}
          </CommandGroup>
        )}
        {globalGroups.map(renderGroup)}
        {extraCommandGroups.map(renderGroup)}
      </CommandList>
      <div className="flex items-center justify-between border-t border-border/70 bg-muted/20 px-4 py-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        <span className="flex items-center gap-1.5"><kbd className="rounded border border-border bg-background px-1">↑↓</kbd> Navigate</span>
        <span className="flex items-center gap-1.5"><kbd className="rounded border border-border bg-background px-1">↵</kbd> Run</span>
        <span className="flex items-center gap-1.5"><kbd className="rounded border border-border bg-background px-1">esc</kbd> Close</span>
      </div>
    </CommandDialog>
  )
}

export { CommandMenuProvider }
export { useCommandMenu, useOptionalCommandMenu, useRegisterCommands, type Command } from "./command-menu-context"
