import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"

/** Keep React's CommonJS server entry behind a lazy, typed ESM boundary. */
export function renderStaticHtml(element: ReactNode): string {
  return renderToStaticMarkup(element)
}
