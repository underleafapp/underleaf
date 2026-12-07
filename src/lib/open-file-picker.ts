/** Opens the system file dialog and resolves with the chosen files (none if cancelled). */
export function openFilePicker(options: { accept?: string[]; multiple?: boolean } = {}): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = (options.accept ?? []).join(",")
    input.multiple = options.multiple ?? false
    input.addEventListener("change", () => resolve(Array.from(input.files ?? [])), { once: true })
    input.addEventListener("cancel", () => resolve([]), { once: true })
    input.click()
  })
}

/** Binary (IEC) size, e.g. 1536 → "1.5 KiB". */
export function formatBytes(bytes: number): string {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"]
  let value = Math.max(0, bytes)
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const text = unit === 0 ? String(value) : String(Number(value.toPrecision(3)))
  return `${text} ${units[unit]}`
}
