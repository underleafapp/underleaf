/**
 * Give every element in an imported Plate-shaped tree a unique identity.
 *
 * This lives in document-core because identity is a document invariant, not a
 * Markdown implementation detail. The generic return type keeps adapters
 * independent of Plate while preserving the input's useful static shape.
 */
export function ensureContentIds<T>(
  value: T,
  createId: () => string = () => globalThis.crypto.randomUUID(),
): T {
  const seen = new Set<string>()

  const generateUniqueId = (): string => {
    const base = createId()
    if (!seen.has(base)) return base
    let collision = 1
    while (true) {
      const candidate = `${base}-${collision++}`
      if (!seen.has(candidate)) return candidate
    }
  }

  const visitChild = (node: unknown): unknown => {
    if (!node || typeof node !== "object") return node
    if (Array.isArray(node)) return node.map(visitChild)
    const record = node as Record<string, unknown>
    const isElement = typeof record.type === "string" && Array.isArray(record.children)
    if (!isElement) return record

    let id = typeof record.id === "string" && record.id.trim() ? record.id : generateUniqueId()
    if (seen.has(id)) id = generateUniqueId()
    seen.add(id)

    const childNodes = Array.isArray(record.children) ? record.children : []
    const children = childNodes.length > 0
      ? childNodes.map(visitChild)
      : [{ text: "" }]
    return { ...record, id, children }
  }

  if (!Array.isArray(value) || value.length === 0) {
    return [{ id: generateUniqueId(), type: "p", children: [{ text: "" }] }] as T
  }

  return value.map((node) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) {
      const id = generateUniqueId()
      seen.add(id)
      return { id, type: "p", children: [{ text: "" }] }
    }
    const record = node as Record<string, unknown>
    let id = typeof record.id === "string" && record.id.trim() ? record.id : generateUniqueId()
    if (seen.has(id)) id = generateUniqueId()
    seen.add(id)
    const type = typeof record.type === "string" && record.type.length > 0 ? record.type : "p"
    const children = Array.isArray(record.children) && record.children.length > 0
      ? record.children.map(visitChild)
      : [{ text: "" }]
    return { ...record, id, type, children }
  }) as T
}
