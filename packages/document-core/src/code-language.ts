/**
 * Guess a code block's language when the author did not pick one, so the
 * editor can label it and the PDF can highlight it. This is a small set of
 * signals for common languages rather than a full grammar detector: it runs
 * on every export and in the server bundle, and a wrong guess only changes
 * colors. Returns undefined when nothing is clear.
 */
const SIGNALS: ReadonlyArray<readonly [language: string, patterns: readonly RegExp[]]> = [
  ["json", [/^\s*[[{][\s\S]*[\]}]\s*$/, /^\s*"[^"]+"\s*:/m]],
  ["html", [/^\s*<!doctype html/i, /<\/(?:div|span|p|body|html|head|a|ul|li)>/i]],
  ["xml", [/^\s*<\?xml/, /<\/[\w:-]+>\s*$/m]],
  ["css", [/^[ \t]*[.#]?[\w-][^{}\n;()=]*\{[ \t]*$/m, /^[ \t]*[\w-]+[ \t]*:(?!:)[^;\n()]+;[ \t]*$/m]],
  ["bash", [/^#!.*\b(?:ba)?sh\b/, /^\s*(?:\$ )?(?:sudo |npm |bun |npx |pip |cd |echo |export |git |brew |apt(?:-get)? |curl |ls |mkdir )/m]],
  ["python", [/^[ \t]*def \w+\([^\n]*\)[^\n:]*:[ \t]*$/m, /^\s*(?:from [\w.]+ )?import [\w., ]+$/m, /^[ \t]*class \w+(?:\([^\n]*\))?:[ \t]*$/m, /\bprint\(/, /^[ \t]*(?:if|elif|for|while) [^\n]+:[ \t]*$/m, /\bself\.\w+/]],
  ["typescript", [/^\s*(?:export )?(?:interface|type) \w+/m, /:\s*(?:string|number|boolean|unknown|void)\b/, /\bas const\b/, /<\w+(?:\[\])?>\(/]],
  ["javascript", [/\b(?:const|let|var) \w+\s*=/, /=>\s*[{(]?/, /\bconsole\.log\(/, /\bfunction\s*\w*\s*\(/, /\brequire\(["']/, /^\s*import .+ from ["'].+["'];?$/m]],
  ["rust", [/\bfn \w+\s*[(<]/, /\blet mut\b/, /\bimpl\b.*\{/, /\bprintln!\(/, /->[ \t]*\w+[^\n]*\{[ \t]*$/m]],
  ["go", [/^package \w+$/m, /\bfunc (?:\(\w+ \*?\w+\) )?\w+\(/, /:=/, /\bfmt\.\w+\(/]],
  ["java", [/\bpublic (?:static )?(?:class|void|final)\b/, /\bSystem\.out\.print/, /\bprivate \w+ \w+;/]],
  ["c", [/^#include\s*[<"]/m, /\bint main\s*\(/, /\bprintf\(/]],
  ["cpp", [/\bstd::/, /^#include\s*<(?:iostream|vector|string|memory)>/m, /\btemplate\s*</]],
  ["sql", [/^\s*(?:SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE|WITH)\b/im, /\bFROM \w+/i, /\bWHERE\b/i]],
  ["yaml", [/^[\w-]+:\s*(?:\S.*)?$/m, /^\s*- [\w-]+:/m]],
  ["latex", [/\\(?:begin|end)\{\w+\}/, /\\(?:section|documentclass|usepackage|frac)\b/]],
  ["markdown", [/^#{1,6} \S/m, /^\s*[-*] \[[ x]\] /m, /\[[^\]]+\]\([^)]+\)/]],
]

/** Languages whose signals are weak enough that one match alone is not a guess. */
const NEEDS_TWO = new Set(["yaml", "markdown", "css", "javascript", "sql"])

export function detectCodeLanguage(code: string): string | undefined {
  const text = code.length > 4000 ? code.slice(0, 4000) : code
  if (!text.trim()) return undefined
  if (SIGNALS[0]![1][0]!.test(text)) {
    try { JSON.parse(text); return "json" } catch { /* not JSON; keep looking */ }
  }
  const scores = new Map<string, number>()
  let best: { language: string; score: number } | undefined
  for (const [language, patterns] of SIGNALS) {
    if (language === "json") continue
    const score = patterns.reduce((total, pattern) => total + (pattern.test(text) ? 1 : 0), 0)
    scores.set(language, score)
    if (score === 0 || (score < 2 && NEEDS_TWO.has(language))) continue
    if (!best || score > best.score) best = { language, score }
  }
  // TypeScript is JavaScript with types: one type signal turns a JavaScript guess into TypeScript.
  if (best?.language === "javascript" && (scores.get("typescript") ?? 0) > 0) return "typescript"
  if (best?.language === "c" && (scores.get("cpp") ?? 0) > 0) return "cpp"
  return best?.language
}

/** The language to highlight a block with: its own, or a guess when it is unset or "auto". */
export function effectiveCodeLanguage(lang: unknown, code: string): string | undefined {
  const own = typeof lang === "string" ? lang.trim().toLowerCase() : ""
  if (own && own !== "auto") return own
  return detectCodeLanguage(code)
}
