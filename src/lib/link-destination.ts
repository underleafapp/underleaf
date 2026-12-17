/** What a link's address really is, shown before it opens: look-alike names and hidden user names are said plainly. */
export interface LinkDestination {
  /** The address as the browser will read it (international names in their xn-- form). */
  shown: string
  /** Why the address needs a second look before opening, if it does. */
  warning?: string
}

export function linkDestination(href: string | undefined): LinkDestination | null {
  if (!href) return null
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return { shown: href }
  }
  if (url.protocol === "mailto:") return { shown: href }
  const credentials = url.username !== "" || url.password !== ""
  const lookAlike = url.hostname.split(".").some((label) => label.startsWith("xn--"))
  const shown = `${url.protocol}//${url.host}${url.pathname === "/" ? "" : url.pathname}${url.search}${url.hash}`
  const warning = credentials
    ? `This link hides a user name in its address and goes to ${url.host}.`
    : lookAlike
      ? `This address uses international letters that can look like other ones: it goes to ${url.host}.`
      : undefined
  return warning ? { shown, warning } : { shown }
}
