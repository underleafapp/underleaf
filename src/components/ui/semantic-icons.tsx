import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  CheckIcon,
  ListIcon,
} from "@phosphor-icons/react"

/**
 * Product-level icon names keep meaning at call sites and leave the icon
 * library choice in one place. Keep aliases as direct exports so their SVG
 * output and inherited IconContext behavior remain unchanged.
 */
export {
  ArrowClockwiseIcon as RedoIcon,
  ArrowCounterClockwiseIcon as UndoIcon,
  CheckIcon as CheckmarkIcon,
  ListIcon as ToggleIcon,
}

