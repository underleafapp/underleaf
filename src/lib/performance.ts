/** Marks on the Performance Timeline. Tolerates browsers without the API and never throws from a user interaction. */

export function markPerformance(name: string, detail?: Record<string, string | number | boolean | null | undefined>): void {
  if (typeof performance === "undefined" || typeof performance.mark !== "function") return
  try {
    performance.mark(name, detail ? { detail } : undefined)
  } catch {
    // Instrumentation must never affect the product path.
  }
}
