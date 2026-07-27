"use client"

import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import {
  FilePlus,
  House,
  Question,
  Article,
  ArticleNyTimes,
  Palette,
  FileText,
} from "@phosphor-icons/react"

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { useTheme } from "@/lib/theme-provider"
import { loadDraftMetas, type DraftMeta } from "@/lib/draft-storage"

type Command = {
  id: string
  label: string
  description?: string
  keywords?: string[]
  icon?: React.ComponentType<{ className?: string }>
  shortcut?: string
  onSelect: () => void
}

type CommandMenuContextValue = {
  open: boolean
  setOpen: (open: boolean) => void
  registerCommands: (group: string, commands: Command[]) => () => void
}

const CommandMenuContext = React.createContext<CommandMenuContextValue | undefined>(undefined)

function useCommandMenu() {
  const context = React.useContext(CommandMenuContext)
  if (!context) throw new Error("useCommandMenu must be used within a CommandMenuProvider")
  return context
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
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((open) => !open)
      }
    }
    document.addEventListener("keydown", down)
    return () => document.removeEventListener("keydown", down)
  }, [])

  React.useEffect(() => {
    if (open && inputRef.current) {
      setTimeout(() => inputRef.current?.focus(), 0)
    }
  }, [open])

  return (
    <CommandMenuContext value={{ open, setOpen, registerCommands }}>
      {children}
      <CommandMenu inputRef={inputRef} extraGroups={extraGroups} open={open} setOpen={setOpen} />
    </CommandMenuContext>
  )
}

function ThemeToggleItem() {
  const { theme, setTheme, resolvedTheme } = useTheme()

  const current =
    theme === "system"
      ? resolvedTheme === "dark"
        ? "System (Dark)"
        : "System (Light)"
      : theme === "dark"
        ? "Dark"
        : "Light"

  const THEME_CYCLE: Array<"light" | "dark" | "system"> = ["light", "dark", "system"]

  return (
    <CommandItem
      value="Toggle theme"
      keywords={["theme", "dark", "light", "mode", "appearance", "color"]}
      onSelect={() => {
        const idx = THEME_CYCLE.indexOf(theme)
        setTheme(THEME_CYCLE[(idx + 1) % THEME_CYCLE.length])
      }}
    >
      <Palette className="size-4" />
      <span>Theme: {current}</span>
    </CommandItem>
  )
}

function formatDate(ts: number): string {
  const date = new Date(ts)
  const now = new Date()
  const diff = now.getTime() - date.getTime()
  const day = 86400000

  if (diff < day) return "Today"
  if (diff < 2 * day) return "Yesterday"
  if (diff < 7 * day) return `${Math.floor(diff / day)} days ago`

  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

function RecentDocumentsItem({
  draft,
  onSelect,
}: {
  draft: DraftMeta
  onSelect: () => void
}) {
  return (
    <CommandItem
      value={draft.title}
      keywords={[draft.title, "draft", "document"]}
      onSelect={onSelect}
    >
      <FileText className="size-4" />
      <div className="flex flex-1 items-center justify-between gap-2 min-w-0">
        <span className="truncate">{draft.title || "Untitled"}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{formatDate(draft.updatedAt)}</span>
      </div>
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
  const [recentDrafts, setRecentDrafts] = React.useState<DraftMeta[]>([])

  React.useEffect(() => {
    if (open) {
      loadDraftMetas().then(setRecentDrafts).catch(() => {})
    }
  }, [open])

  const globalCommands: Array<{ group: string; commands: Command[] }> = React.useMemo(
    () => [
      {
        group: "Navigation",
        commands: [
          {
            id: "new-draft",
            label: "New Draft",
            icon: FilePlus,
            onSelect: () => {
              setOpen(false)
              navigate({ to: "/new" })
            },
          },
          {
            id: "dashboard",
            label: "Dashboard",
            icon: House,
            onSelect: () => {
              setOpen(false)
              navigate({ to: "/home" })
            },
          },
          {
            id: "help",
            label: "Help",
            icon: Question,
            onSelect: () => {
              setOpen(false)
              navigate({ to: "/help" })
            },
          },
          {
            id: "blog",
            label: "Blog",
            icon: Article,
            onSelect: () => {
              setOpen(false)
              navigate({ to: "/blog" })
            },
          },
          {
            id: "privacy",
            label: "Privacy",
            icon: ArticleNyTimes,
            onSelect: () => {
              setOpen(false)
              navigate({ to: "/privacy" })
            },
          },
          {
            id: "terms",
            label: "Terms",
            icon: ArticleNyTimes,
            onSelect: () => {
              setOpen(false)
              navigate({ to: "/terms" })
            },
          },
        ],
      },
    ],
    [navigate, setOpen]
  )

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput ref={inputRef} placeholder="Type a command or search..." />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        {recentDrafts.length > 0 && (
          <CommandGroup heading="Recent Documents">
            {recentDrafts.slice(0, 5).map((draft) => (
              <RecentDocumentsItem
                key={draft.id}
                draft={draft}
                onSelect={() => {
                  setOpen(false)
                  navigate({ to: "/new", search: { draft: draft.id } })
                }}
              />
            ))}
          </CommandGroup>
        )}
        {globalCommands.map((group) => (
          <CommandGroup key={group.group} heading={group.group}>
            {group.commands.map((cmd) => (
              <CommandItem
                key={cmd.id}
                value={cmd.label}
                keywords={cmd.keywords}
                onSelect={() => {
                  setOpen(false)
                  cmd.onSelect()
                }}
              >
                {cmd.icon && <cmd.icon className="size-4" />}
                <span>{cmd.label}</span>
                {cmd.shortcut && (
                  <span className="ml-auto text-xs tracking-widest text-muted-foreground">
                    {cmd.shortcut}
                  </span>
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
        <CommandGroup heading="Appearance">
          <ThemeToggleItem />
        </CommandGroup>
        {Array.from(extraGroups.entries()).map(([group, commands]) => (
          <CommandGroup key={group} heading={group}>
            {commands.map((cmd) => (
              <CommandItem
                key={cmd.id}
                value={cmd.label}
                keywords={cmd.keywords}
                onSelect={() => {
                  setOpen(false)
                  cmd.onSelect()
                }}
              >
                {cmd.icon && <cmd.icon className="size-4" />}
                <span>{cmd.label}</span>
                {cmd.shortcut && (
                  <span className="ml-auto text-xs tracking-widest text-muted-foreground">
                    {cmd.shortcut}
                  </span>
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  )
}

function useRegisterCommands(group: string, commands: Command[]) {
  const { registerCommands } = useCommandMenu()

  React.useEffect(() => {
    const unregister = registerCommands(group, commands)
    return () => {
      unregister()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group, commands, registerCommands])
}

export { CommandMenuProvider, useCommandMenu, useRegisterCommands }
