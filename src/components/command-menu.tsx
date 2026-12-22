"use client"

import * as React from "react"
import { modDisplay } from "@/lib/platform"
import { isLocalMode } from "@/lib/product-mode"
import {
  Keyboard,
  MagnifyingGlass,
  Palette,
  Question,
  Scales,
  ShieldCheck,
} from "@underleaf/document-export/product-icons"

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { useTheme } from "@/lib/theme-provider"
import { FOUND_PREFIX, matchCommand } from "./command-match"
import { COMMAND_MENU_OPEN_EVENT, CommandMenuContext, type Command, type CommandSearch } from "./command-menu-context"

const RECENT_COMMANDS_KEY = "underleaf-command-menu-recent:v1"
const MAX_RECENT_COMMANDS = 8

/** Editing comes first and the website's pages last; a group not named here goes between. */
const GROUP_ORDER = ["Editor", "Format", "Insert", "View"]
const groupRank = (group: string) => { const at = GROUP_ORDER.indexOf(group); return at < 0 ? GROUP_ORDER.length : at }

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

function CommandMenuProvider({ children, initialOpen = false }: { children: React.ReactNode; initialOpen?: boolean }) {
  const [open, setOpen] = React.useState(initialOpen)
  const [extraGroups, setExtraGroups] = React.useState<Map<string, Command[]>>(new Map())
  const [searches, setSearches] = React.useState<Map<string, CommandSearch>>(new Map())
  const inputRef = React.useRef<HTMLInputElement>(null)

  const registerSearch = React.useCallback((group: string, search: CommandSearch) => {
    setSearches((prev) => new Map(prev).set(group, search))
    return () => setSearches((prev) => { const next = new Map(prev); next.delete(group); return next })
  }, [])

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
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey) {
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
    <CommandMenuContext value={{ open, setOpen, registerCommands, registerSearch }}>
      {children}
      <CommandMenu inputRef={inputRef} extraGroups={extraGroups} searches={searches} open={open} setOpen={setOpen} />
    </CommandMenuContext>
  )
}

function CommandRow({
  command,
  found,
  onSelect,
}: {
  command: Command
  /** A result of a search of its own, which the palette does not match again. */
  found?: boolean
  onSelect: (command: Command) => void
}) {
  const Icon = command.icon
  return (
    <CommandItem
      value={found ? `${FOUND_PREFIX}${command.id}` : command.label}
      keywords={command.keywords ?? []}
      disabled={command.disabled}
      onSelect={() => onSelect(command)}
      className="group min-h-12 gap-3 px-3 py-2"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground group-data-[selected=true]:bg-background group-data-[selected=true]:text-foreground">
        {Icon ? <Icon className="size-4" /> : <MagnifyingGlass className="size-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{command.label}</span>
        {command.description && (
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{command.description}</span>
        )}
      </span>
      {command.shortcut && (
        <kbd className="shrink-0 rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground group-data-[selected=true]:bg-background/80">
          {modDisplay(command.shortcut)}
        </kbd>
      )}
    </CommandItem>
  )
}

function CommandMenu({
  open,
  setOpen,
  extraGroups,
  searches,
  inputRef,
}: {
  open: boolean
  setOpen: (open: boolean) => void
  extraGroups: Map<string, Command[]>
  searches: Map<string, CommandSearch>
  inputRef: React.RefObject<HTMLInputElement | null>
}) {
  const { theme, setTheme, resolvedTheme } = useTheme()
  const [query, setQuery] = React.useState("")
  const [recentCommandIds, setRecentCommandIds] = React.useState<string[]>(loadRecentCommandIds)

  React.useEffect(() => {
    if (open) {
      setQuery("")
      setRecentCommandIds(loadRecentCommandIds())
    }
  }, [open])

  const themeLabel =
    theme === "system"
      ? resolvedTheme === "dark" ? "System (Dark)" : "System (Light)"
      : theme === "dark" ? "Dark" : "Light"

  // In the app, the website's pages open in the browser so the document window keeps its document.
  const openSitePage = React.useCallback((path: "/help" | "/help/keyboard-shortcuts" | "/privacy" | "/terms") => {
    if (isLocalMode()) window.open(`https://underleaf.xyz${path}`, "_blank", "noopener")
    else window.location.assign(path)
  }, [])

  const globalGroups = React.useMemo<CommandGroupDefinition[]>(() => [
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
    {
      group: "Help & navigation",
      commands: [
        { id: "help", label: "Help", description: "Find guides and answers in the Help Center", icon: Question, keywords: ["support", "guide", "help center"], onSelect: () => openSitePage("/help") },
        { id: "keyboard-shortcuts", label: "Keyboard Shortcuts", description: "See every editor shortcut", icon: Keyboard, keywords: ["keys", "hotkeys"], onSelect: () => openSitePage("/help/keyboard-shortcuts") },
        { id: "privacy", label: "Privacy Policy", description: "Read how Underleaf handles your data", icon: ShieldCheck, keywords: ["legal"], onSelect: () => openSitePage("/privacy") },
        { id: "terms", label: "Terms of Service", description: "Read the service terms", icon: Scales, keywords: ["legal"], onSelect: () => openSitePage("/terms") },
      ],
    },
  ], [openSitePage, resolvedTheme, setTheme, theme, themeLabel])

  const extraCommandGroups = React.useMemo<CommandGroupDefinition[]>(
    () => Array.from(extraGroups.entries()).map(([group, commands]) => ({ group, commands })).sort((a, b) => groupRank(a.group) - groupRank(b.group)),
    [extraGroups],
  )

  const allCommands = React.useMemo(
    () => [...extraCommandGroups, ...globalGroups].flatMap((group) => group.commands),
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

  const searched = React.useDeferredValue(query)
  const found = React.useMemo<CommandGroupDefinition[]>(
    () => open && searched.trim().length > 1 ? Array.from(searches, ([group, search]) => ({ group, commands: search(searched.trim()) })).filter(({ commands }) => commands.length > 0) : [],
    [open, searched, searches],
  )

  const renderGroup = (group: CommandGroupDefinition) => {
    const commands = query ? group.commands : group.commands.filter((command) => !command.searchOnly && !suggestedIds.has(command.id))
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
      className="max-w-2xl overflow-hidden"
      filter={matchCommand}
    >
      <div className="border-b border-border/70 bg-muted/20 px-1">
        <CommandInput ref={inputRef} value={query} onValueChange={setQuery} placeholder={searches.size > 0 ? "Search actions and this document…" : "Search actions…"} />
      </div>
      <CommandList className="max-h-[min(540px,calc(100vh-12rem))] p-3">
        <CommandEmpty className="py-12">No results found.</CommandEmpty>
        {!query && suggestedCommands.length > 0 && (
          <CommandGroup heading="Suggested">
            {suggestedCommands.map((command) => <CommandRow key={command.id} command={command} onSelect={selectCommand} />)}
          </CommandGroup>
        )}
        {extraCommandGroups.map(renderGroup)}
        {globalGroups.map(renderGroup)}
        {found.map(({ group, commands }) => (
          <CommandGroup key={group} heading={group}>
            {commands.map((command) => <CommandRow key={command.id} command={command} found onSelect={(chosen) => { setOpen(false); chosen.onSelect() }} />)}
          </CommandGroup>
        ))}
      </CommandList>
      <div className="flex items-center justify-between border-t border-border/70 bg-muted/20 px-4 py-2 text-2xs font-medium text-muted-foreground">
        <span className="flex items-center gap-1.5"><kbd className="rounded border border-border bg-background px-1">↑↓</kbd> Navigate</span>
        <span className="flex items-center gap-1.5"><kbd className="rounded border border-border bg-background px-1">↵</kbd> Run</span>
        <span className="flex items-center gap-1.5"><kbd className="rounded border border-border bg-background px-1">esc</kbd> Close</span>
      </div>
    </CommandDialog>
  )
}

export { CommandMenuProvider }
export { useCommandMenu, useRegisterSearch, useOptionalCommandMenu, useRegisterCommands, type Command } from "./command-menu-context"
