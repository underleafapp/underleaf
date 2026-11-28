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
  onSelect: () => void
}

type CommandMenuContextValue = {
  open: boolean
  setOpen: (open: boolean) => void
  registerCommands: (group: string, commands: Command[]) => () => void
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
