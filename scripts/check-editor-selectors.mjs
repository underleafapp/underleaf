import { createRequire } from "node:module"

// Use the same parsers as the utilities that generated these rules.
const require = createRequire(import.meta.url)
const parseSelector = createRequire(require.resolve("@tailwindcss/typography"))("postcss-selector-parser")
const postcss = createRequire(require.resolve("vite"))("postcss")

export function riskySelectors(css) {
  const failures = new Set()
  postcss.parse(css).walkRules(rule => {
    if (!/[+~]/.test(rule.selector)) return
    parseSelector(root => {
      root.walkCombinators(combinator => {
        if (!["+", "~"].includes(combinator.value)) return
        const selector = combinator.parent
        const tail = selector.nodes.slice(selector.index(combinator) + 1)
        const risky = node =>
          (node.type === "pseudo" && node.value === ":has") ||
          (node.type === "attribute" && node.attribute === "class" && node.operator === "*=") ||
          node.nodes?.some(risky)
        if (tail.at(-1)?.type === "universal" || tail.some(risky)) failures.add(selector.toString())
      })
    }).processSync(rule.selector)
  })
  return [...failures]
}
