import { format } from "date-fns"
import type { VariableDefinition } from "@underleaf/document-core/schema"

type CoverBlockData = {
  title?: string
  author?: string
  subject?: string
  date?: string
  college?: string
  registrationNumber?: string
}

const COVER_FIELDS = ["title", "author", "subject", "date", "college", "registrationNumber"] as const

export interface VariableContext {
  cover: Record<string, string> | null
  builtIn: {
    currentDate: string
    currentYear: string
    currentMonth: string
    currentDay: string
  }
  userVariables: Map<string, string>
}

export function buildUserVariableMap(variables: VariableDefinition[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const v of variables) {
    if (v.key.trim()) {
      map.set(v.key.trim(), v.value)
    }
  }
  return map
}

const DATE_FNS_MAP: Record<string, string> = {
  YYYY: "yyyy",
  YY: "yy",
  MMMM: "MMMM",
  MMM: "MMM",
  MM: "MM",
  M: "M",
  DD: "dd",
  D: "d",
}

function applyDateFormat(formatStr: string, date: Date): string {
  // Keep malformed user-authored formats from aborting the entire export.
  // date-fns intentionally throws for protected/unknown tokens.
  if (formatStr.length > 64) throw new RangeError("Date format is too long")
  let converted = formatStr
  for (const [our, dfns] of Object.entries(DATE_FNS_MAP)) {
    converted = converted.replaceAll(our, dfns)
  }
  return format(date, converted)
}

export function buildVariableContext(
  coverPage: Partial<CoverBlockData> | null | undefined,
  userVariables: VariableDefinition[],
): VariableContext {
  const cover: Record<string, string> | null = coverPage
    ? Object.fromEntries(
        COVER_FIELDS.map((f) => [f, String(coverPage[f] ?? "")]),
      )
    : null

  const now = new Date()

  return {
    cover,
    builtIn: {
      currentDate: format(now, "MMM d, yyyy"),
      currentYear: String(now.getFullYear()),
      currentMonth: format(now, "MMMM"),
      currentDay: String(now.getDate()),
    },
    userVariables: buildUserVariableMap(userVariables),
  }
}

const VARIABLE_RE = /\{\{([a-zA-Z0-9_.-]+)(?::([^}]+))?\}\}/g

function resolveSingleVariable(name: string, formatArg: string | undefined, context: VariableContext): string | null {
  if (name === "currentDate" && formatArg) {
    try {
      return applyDateFormat(formatArg, new Date())
    } catch {
      return null
    }
  }
  if (name === "currentDate") return context.builtIn.currentDate
  if (name === "currentYear") return context.builtIn.currentYear
  if (name === "currentMonth") return context.builtIn.currentMonth
  if (name === "currentDay") return context.builtIn.currentDay

  if (context.cover && Object.hasOwn(context.cover, name) && context.cover[name]) {
    return context.cover[name]!
  }

  if (context.userVariables.has(name)) {
    return context.userVariables.get(name)!
  }

  if (context.cover && Object.hasOwn(context.cover, name)) {
    return context.cover[name] ?? ""
  }

  return null
}

export function resolveVariables(text: string, context: VariableContext): string {
  return text.replace(VARIABLE_RE, (_match, name: string, formatArg?: string) => {
    const resolved = resolveSingleVariable(name, formatArg, context)
    return resolved !== null ? resolved : _match
  })
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val)
}

export function resolveBlockData<T extends Record<string, unknown>>(
  data: T,
  context: VariableContext,
): T {
  return resolveValue(data, context) as T
}

function resolveValue(value: unknown, context: VariableContext): unknown {
  if (typeof value === "string") {
    return resolveVariables(value, context)
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveValue(item, context))
  }
  if (isPlainObject(value)) {
    const resolved: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      resolved[k] = resolveValue(v, context)
    }
    return resolved
  }
  return value
}

export function applyVariablesToValue<T>(value: T, variables?: Array<{ key: string; value: string }>): T {
  if (!variables || variables.length === 0) return value
  const variablesMap = new Map(variables.map((v) => [v.key, v.value]))

  const visit = (node: unknown): unknown => {
    if (typeof node === "string") {
      if (!node.includes("{{")) return node
      return node.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (match, k) => {
        return variablesMap.get(k) ?? match
      })
    }
    if (node === null || typeof node !== "object") return node
    if (Array.isArray(node)) return node.map(visit)
    if (
      (typeof Blob !== "undefined" && node instanceof Blob) ||
      (typeof File !== "undefined" && node instanceof File) ||
      node instanceof Date ||
      node instanceof RegExp
    ) {
      return node
    }
    const copy: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(node)) {
      copy[k] = visit(v)
    }
    return copy
  }

  return visit(value) as T
}
