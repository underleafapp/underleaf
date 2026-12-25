/** Deterministic, runtime-neutral JSON: sorted keys, JSON omission rules. */
export function canonicalJson(value: unknown): string {
  const ancestors = new Set<object>()

  const serialize = (current: unknown, inArray = false): string => {
    if (current === null) return "null"
    if (typeof current === "string" || typeof current === "boolean") return JSON.stringify(current)
    if (typeof current === "number") {
      if (!Number.isFinite(current)) throw new TypeError("Canonical JSON requires finite numbers")
      return JSON.stringify(current)
    }
    if (current === undefined || typeof current === "function" || typeof current === "symbol") {
      if (inArray) return "null"
      throw new TypeError("Canonical JSON cannot serialize an undefined top-level value")
    }
    if (typeof current === "bigint") throw new TypeError("Canonical JSON cannot serialize bigint values")
    if (typeof current !== "object") throw new TypeError("Canonical JSON contains an unsupported value")
    if (ancestors.has(current)) throw new TypeError("Canonical JSON cannot serialize cyclic data")
    ancestors.add(current)
    try {
      if (Array.isArray(current)) {
        const entries: string[] = []
        for (let index = 0; index < current.length; index += 1) {
          entries.push(index in current ? serialize(current[index], true) : "null")
        }
        return `[${entries.join(",")}]`
      }
      const prototype = Object.getPrototypeOf(current)
      if (prototype !== Object.prototype && prototype !== null) throw new TypeError("Canonical JSON accepts only plain objects")
      const record = current as Record<string, unknown>
      const entries = Object.keys(record).sort().flatMap((key) => {
        const entry = record[key]
        if (entry === undefined || typeof entry === "function" || typeof entry === "symbol") return []
        return [`${JSON.stringify(key)}:${serialize(entry)}`]
      })
      return `{${entries.join(",")}}`
    } finally {
      ancestors.delete(current)
    }
  }

  return serialize(value)
}
