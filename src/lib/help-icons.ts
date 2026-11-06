import { BookIcon, CloudIcon, FileTextIcon, KeyboardIcon, LightbulbIcon, QuestionIcon, TerminalWindowIcon } from "@phosphor-icons/react"

/** One icon per help guide slug, shared by the Help Center index and topic pages. */
export const guideIcons: Record<string, typeof BookIcon> = {
  "getting-started": BookIcon,
  "command-line": TerminalWindowIcon,
  "cloud-and-sharing": CloudIcon,
  "node-types": FileTextIcon,
  "keyboard-shortcuts": KeyboardIcon,
  tips: LightbulbIcon,
  about: QuestionIcon,
}
