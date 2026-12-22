import * as React from "react"

export const COMMAND_MENU_OPEN_EVENT = "underleaf:command-menu-open"

export type Command = {
  id: string
  label: string
  description?: string
  keywords?: string[]
  icon?: React.ComponentType<{ className?: string }>
  shortcut?: string
  disabled?: boolean
  /** Shown once something is typed: the list opens on the few actions people reach for, not on every block. */
  searchOnly?: boolean
  onSelect: () => void
}

/** Results that depend on what is typed, such as places in the open document. */
export type CommandSearch = (query: string) => Command[]

type CommandMenuContextValue = {
  open: boolean
  setOpen: (open: boolean) => void
  registerCommands: (group: string, commands: Command[]) => () => void
  registerSearch?: (group: string, search: CommandSearch) => () => void
}

const fallbackContext: CommandMenuContextValue = {
  open: false,
  setOpen: (open) => {
    if (open && typeof window !== "undefined") {
      window.dispatchEvent(new Event(COMMAND_MENU_OPEN_EVENT))
    }
  },
  registerCommands: () => () => {},
}

export const CommandMenuContext = React.createContext<CommandMenuContextValue>(fallbackContext)

export function useCommandMenu() {
  return React.useContext(CommandMenuContext)
}

export function useOptionalCommandMenu() {
  return React.useContext(CommandMenuContext)
}

export function useRegisterCommands(group: string, commands: Command[]) {
  const { registerCommands } = useCommandMenu()
  React.useEffect(() => registerCommands(group, commands), [commands, group, registerCommands])
}

export function useRegisterSearch(group: string, search: CommandSearch) {
  const { registerSearch } = useCommandMenu()
  React.useEffect(() => registerSearch?.(group, search), [search, group, registerSearch])
}
