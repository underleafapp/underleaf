/**
 * @tailwindcss/typography (the website's prose pages), minus its `hr + *` and `h2 + *` rules.
 * A rule whose last part is `*` after a sibling combinator is tried on every element, which marks
 * every parent as sibling-sensitive: in the editor each Enter then restyled the whole document.
 * Prose spacing after a heading comes from the heading's own margin instead.
 */
const typography = require("@tailwindcss/typography")

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value)

function strip(value) {
  if (Array.isArray(value)) return value.map(strip)
  if (!isObject(value)) return value
  return Object.fromEntries(Object.entries(value).filter(([key]) => !/\+\s*\*\s*$/.test(key)).map(([key, inner]) => [key, strip(inner)]))
}

const base = typography({ target: "legacy" })

module.exports = {
  handler: base.handler,
  config: { ...base.config, theme: { ...base.config.theme, typography: strip(base.config.theme.typography) } },
}
