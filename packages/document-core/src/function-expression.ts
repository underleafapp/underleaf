/**
 * A small, safe math-expression compiler for the graph block: `sin(x)`,
 * `x^2 - 3x + 2`, `2e^(-x/4)cos(3x)`, `|x|`, `y = ln(x)`. It never calls
 * eval or new Function; an expression compiles to a tree of closures over
 * Math, so a document cannot run code through it.
 *
 * Grammar (tightest last): sum of terms; terms joined by * / or implied
 * multiplication (`2x`, `3sin(x)`, `(x+1)(x-1)`); unary minus; right-associative
 * `^` (or `**`); postfix `!` is not supported. Names are matched longest first,
 * so `xsin(x)` reads as `x * sin(x)` and `exp` wins over `e`.
 */

export type CompiledExpression = (x: number) => number

export type CompileResult =
  | { ok: true; evaluate: CompiledExpression }
  | { ok: false; error: string }

const MAX_SOURCE_LENGTH = 500
const MAX_DEPTH = 64

const CONSTANTS: Readonly<Record<string, number>> = {
  pi: Math.PI,
  "π": Math.PI,
  tau: 2 * Math.PI,
  e: Math.E,
}

type Fn = (...args: number[]) => number

const sec = (v: number) => 1 / Math.cos(v)
const csc = (v: number) => 1 / Math.sin(v)
const cot = (v: number) => 1 / Math.tan(v)

/** Functions by name, with how many arguments each takes ([min, max]). */
const FUNCTIONS: Readonly<Record<string, readonly [Fn, number, number]>> = {
  sin: [Math.sin, 1, 1], cos: [Math.cos, 1, 1], tan: [Math.tan, 1, 1],
  sec: [sec, 1, 1], csc: [csc, 1, 1], cot: [cot, 1, 1],
  asin: [Math.asin, 1, 1], acos: [Math.acos, 1, 1], atan: [Math.atan, 1, 1],
  arcsin: [Math.asin, 1, 1], arccos: [Math.acos, 1, 1], arctan: [Math.atan, 1, 1],
  sinh: [Math.sinh, 1, 1], cosh: [Math.cosh, 1, 1], tanh: [Math.tanh, 1, 1],
  exp: [Math.exp, 1, 1], ln: [Math.log, 1, 1], log: [Math.log10, 1, 1],
  log10: [Math.log10, 1, 1], log2: [Math.log2, 1, 1],
  sqrt: [Math.sqrt, 1, 1], cbrt: [Math.cbrt, 1, 1], abs: [Math.abs, 1, 1],
  floor: [Math.floor, 1, 1], ceil: [Math.ceil, 1, 1], round: [Math.round, 1, 1], sign: [Math.sign, 1, 1],
  min: [Math.min, 1, 8], max: [Math.max, 1, 8], pow: [Math.pow, 2, 2],
  mod: [(a: number, b: number) => ((a % b) + b) % b, 2, 2],
}

const NAMES = [...Object.keys(FUNCTIONS), ...Object.keys(CONSTANTS), "x"].sort((a, b) => b.length - a.length)

type Token =
  | { kind: "number"; value: number; at: number }
  | { kind: "name"; value: string; at: number }
  | { kind: "op"; value: string; at: number }

class ExpressionError extends Error {}

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < source.length) {
    const char = source[i]!
    if (/\s/.test(char)) { i++; continue }
    const number = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i))
    // `2e` followed by no exponent digits is 2·e, which the regex leaves alone.
    if (number) { tokens.push({ kind: "number", value: Number(number[0]), at: i }); i += number[0].length; continue }
    if (source.startsWith("**", i)) { tokens.push({ kind: "op", value: "^", at: i }); i += 2; continue }
    if ("+-*/^(),|".includes(char)) { tokens.push({ kind: "op", value: char, at: i }); i++; continue }
    if (char === "·" || char === "×") { tokens.push({ kind: "op", value: "*", at: i }); i++; continue }
    if (char === "−") { tokens.push({ kind: "op", value: "-", at: i }); i++; continue }
    if (char === "÷") { tokens.push({ kind: "op", value: "/", at: i }); i++; continue }
    if (/[A-Za-zπ]/.test(char)) {
      const rest = source.slice(i).toLowerCase()
      const name = NAMES.find((candidate) => rest.startsWith(candidate))
      if (!name) {
        const word = /^[A-Za-z]+/.exec(source.slice(i))?.[0] ?? char
        throw new ExpressionError(`Unknown name “${word}”. Use x as the variable.`)
      }
      tokens.push({ kind: "name", value: name, at: i })
      i += name.length
      continue
    }
    throw new ExpressionError(`Unexpected “${char}”.`)
  }
  return tokens
}

type Node = CompiledExpression

class Parser {
  private index = 0
  private depth = 0
  private absDepth = 0
  constructor(private readonly tokens: Token[]) {}

  parse(): Node {
    if (!this.tokens.length) throw new ExpressionError("Enter a function of x, such as sin(x).")
    const node = this.sum()
    const extra = this.peek()
    if (extra) throw new ExpressionError(extra.value === ")" ? "Unmatched “)”." : `Unexpected “${extra.value}”.`)
    return node
  }

  private peek(): Token | undefined { return this.tokens[this.index] }
  private isOp(value: string): boolean { const token = this.peek(); return token?.kind === "op" && token.value === value }
  private expect(value: string): void {
    if (!this.isOp(value)) throw new ExpressionError(value === ")" ? "Missing “)”." : `Expected “${value}”.`)
    this.index++
  }

  private nested<T>(read: () => T): T {
    if (++this.depth > MAX_DEPTH) throw new ExpressionError("The expression is nested too deeply.")
    try { return read() } finally { this.depth-- }
  }

  private sum(): Node {
    let left = this.term()
    while (this.isOp("+") || this.isOp("-")) {
      const op = this.tokens[this.index++]!.value
      const right = this.term()
      const a = left
      left = op === "+" ? (x) => a(x) + right(x) : (x) => a(x) - right(x)
    }
    return left
  }

  /** Whether the next token can start a factor that multiplies the previous one with no sign. */
  private startsImplicitFactor(): boolean {
    const token = this.peek()
    if (!token) return false
    if (token.kind !== "op") return true
    // Inside |…| a bar closes the group, so it cannot open an implied factor there.
    return token.value === "(" || (token.value === "|" && this.absDepth === 0)
  }

  private term(): Node {
    let left = this.unary()
    for (;;) {
      if (this.isOp("*") || this.isOp("/")) {
        const op = this.tokens[this.index++]!.value
        const right = this.unary()
        const a = left
        left = op === "*" ? (x) => a(x) * right(x) : (x) => a(x) / right(x)
      } else if (this.startsImplicitFactor()) {
        const right = this.power()
        const a = left
        left = (x) => a(x) * right(x)
      } else {
        return left
      }
    }
  }

  private unary(): Node {
    if (this.isOp("-")) { this.index++; const inner = this.nested(() => this.unary()); return (x) => -inner(x) }
    if (this.isOp("+")) { this.index++; return this.nested(() => this.unary()) }
    return this.power()
  }

  private power(): Node {
    const base = this.primary()
    if (!this.isOp("^")) return base
    this.index++
    const exponent = this.nested(() => this.unary())
    return (x) => Math.pow(base(x), exponent(x))
  }

  private primary(): Node {
    const token = this.peek()
    if (!token) throw new ExpressionError("The expression ends too early.")
    if (token.kind === "number") { this.index++; const value = token.value; return () => value }
    if (token.kind === "name") {
      this.index++
      if (token.value === "x") return (x) => x
      const constant = CONSTANTS[token.value]
      if (constant !== undefined) return () => constant
      return this.call(token.value)
    }
    if (token.value === "(") {
      this.index++
      const inner = this.nested(() => this.sum())
      this.expect(")")
      return inner
    }
    if (token.value === "|") {
      this.index++
      this.absDepth++
      const inner = this.nested(() => this.sum())
      this.absDepth--
      this.expect("|")
      return (x) => Math.abs(inner(x))
    }
    const previous = this.tokens[this.index - 1]
    if (token.value === ")" && previous?.kind === "op" && previous.value === "(") throw new ExpressionError("Empty parentheses.")
    throw new ExpressionError(token.value === ")" ? "Unmatched “)”." : `Unexpected “${token.value}”.`)
  }

  private call(name: string): Node {
    const [fn, minArgs, maxArgs] = FUNCTIONS[name]!
    // `sin x` and `sin 2x` without parentheses take the next power as the argument.
    if (!this.isOp("(")) {
      if (minArgs > 1) throw new ExpressionError(`${name} needs parentheses: ${name}(a, b).`)
      const arg = this.nested(() => this.power())
      return (x) => fn(arg(x))
    }
    this.index++
    const args: Node[] = [this.nested(() => this.sum())]
    while (this.isOp(",")) { this.index++; args.push(this.nested(() => this.sum())) }
    this.expect(")")
    if (args.length < minArgs || args.length > maxArgs) {
      throw new ExpressionError(minArgs === maxArgs ? `${name} takes ${minArgs} argument${minArgs === 1 ? "" : "s"}.` : `${name} takes ${minArgs} to ${maxArgs} arguments.`)
    }
    if (args.length === 1) { const a = args[0]!; return (x) => fn(a(x)) }
    if (args.length === 2) { const [a, b] = args as [Node, Node]; return (x) => fn(a(x), b(x)) }
    return (x) => fn(...args.map((arg) => arg(x)))
  }
}

/** Drop a leading `y =`, `f(x) =` or `g(x)=` so people can type the whole equation. */
export function stripFunctionPrefix(source: string): string {
  return source.replace(/^\s*(?:y|[a-z]\s*\(\s*x\s*\))\s*=/i, "").trim()
}

/** Compile an expression in x. Errors are short, human sentences. */
export function compileExpression(source: string): CompileResult {
  if (typeof source !== "string") return { ok: false, error: "Enter a function of x, such as sin(x)." }
  if (source.length > MAX_SOURCE_LENGTH) return { ok: false, error: `Keep the function under ${MAX_SOURCE_LENGTH} characters.` }
  try {
    const evaluate = new Parser(tokenize(stripFunctionPrefix(source))).parse()
    return { ok: true, evaluate }
  } catch (error) {
    if (error instanceof ExpressionError) return { ok: false, error: error.message }
    throw error
  }
}
