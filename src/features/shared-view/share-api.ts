/** The website's share-link API as the shared page reads it (packages/accounts serves it). */

export interface SharedDocument {
  id: string
  url: string
  title: string
  ownerName: string | null
  updatedAt: string
  isOwner: boolean
  /** Untrusted: checked against the document schema before it is shown. */
  document: unknown
}

/** The shared document, or null when the link is off or never existed. */
export async function fetchShare(id: string, fetcher: typeof fetch = fetch): Promise<SharedDocument | null> {
  if (!/^[A-Za-z0-9]{16}$/.test(id)) return null
  const response = await fetcher(`/api/shares/${id}`, { headers: { Accept: "application/json" }, credentials: "same-origin" })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`share ${response.status}`)
  const body = await response.json() as { share?: SharedDocument }
  if (!body.share || typeof body.share !== "object") throw new Error("share: no body")
  return body.share
}
