/**
 * The pinned Paged.js browser bundle (the one the CLI paginates with), loaded
 * on first print. `pagedjs` exports no `dist/` subpath, so the file is reached
 * by its path; Vite serves it as a static asset rather than a script chunk.
 */
let bundle: Promise<string> | undefined

export function loadPagedBundle(): Promise<string> {
  if (!bundle) {
    bundle = (async () => {
      const { default: url } = await import("../../../../node_modules/pagedjs/dist/paged.min.js?url")
      const response = await fetch(url)
      if (!response.ok) throw new Error(`Paged.js failed to load (${response.status})`)
      return response.text()
    })().catch((error: unknown) => {
      bundle = undefined
      throw error
    })
  }
  return bundle
}
