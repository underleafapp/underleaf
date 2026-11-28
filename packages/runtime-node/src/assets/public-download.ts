import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import { request } from "node:https"
import { RuntimeError, checkAbort } from "../errors"

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 6) {
    const groups = ipv6Groups(address)
    if (!groups) return true
    const [first, second] = groups
    // Only global-unicast allocations (2000::/3) are eligible for external
    // downloads. This excludes loopback, link-local, ULA, site-local,
    // multicast, IPv4-mapped, and other non-global address classes.
    if (first < 0x2000 || first > 0x3fff) return true
    // These globally prefixed ranges are special-purpose rather than public
    // destinations: protocol assignments, 6to4, and documentation space.
    if (first === 0x2001 && second <= 0x01ff) return true // 2001::/23
    if (first === 0x2001 && second === 0x0db8) return true // 2001:db8::/32
    if (first === 0x2002) return true // 2002::/16 (deprecated 6to4)
    if (first === 0x3fff && second <= 0x0fff) return true // 3fff::/20
    return false
  }
  if (family !== 4) return true
  const [a, b, c] = address.split(".").map(Number)
  return a === 0 || a === 10 || a === 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 168 || b === 0 || b === 2) || a === 100 && b >= 64 && b <= 127 || a === 198 && (b === 18 || b === 19 || b === 51 && c === 100) || a === 203 && b === 0 && c === 113 || a >= 224
}

function ipv6Groups(address: string): number[] | null {
  let value = address.toLowerCase()
  const lastColon = value.lastIndexOf(":")
  const dotted = value.slice(lastColon + 1)
  if (dotted.includes(".")) {
    if (isIP(dotted) !== 4) return null
    const octets = dotted.split(".").map(Number)
    const high = ((octets[0] ?? 0) << 8) | (octets[1] ?? 0)
    const low = ((octets[2] ?? 0) << 8) | (octets[3] ?? 0)
    value = `${value.slice(0, lastColon + 1)}${high.toString(16)}:${low.toString(16)}`
  }

  const halves = value.split("::")
  if (halves.length > 2) return null
  const parseHalf = (half: string): number[] | null => {
    if (!half) return []
    const groups = half.split(":")
    if (groups.some(group => !/^[0-9a-f]{1,4}$/.test(group))) return null
    return groups.map(group => Number.parseInt(group, 16))
  }
  const left = parseHalf(halves[0] ?? "")
  const right = parseHalf(halves[1] ?? "")
  if (!left || !right) return null
  if (halves.length === 1) return left.length === 8 ? left : null
  const zeroCount = 8 - left.length - right.length
  if (zeroCount < 1) return null
  return [...left, ...Array.from({ length: zeroCount }, () => 0), ...right]
}

/** DNS is checked once and pinned into the TLS request to prevent a second private-network lookup. */
export async function downloadPublicImage(url: URL, signal?: AbortSignal): Promise<Response> {
  checkAbort(signal)
  if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") throw new RuntimeError("FORBIDDEN", "External images require a public HTTPS URL.")
  const hostname = url.hostname.replace(/^\[|\]$/g, "")
  const addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await lookup(hostname, { all: true })
  if (!addresses.length || addresses.some(value => isPrivateAddress(value.address))) throw new RuntimeError("FORBIDDEN", "Image URLs cannot address a private network.")
  const address = addresses[0]
  const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000)
  return new Promise<Response>((resolve, reject) => {
    const outgoing = request(url, {
      signal: requestSignal,
      lookup: (_host, options, callback) => options.all ? callback(null, [{ address: address.address, family: address.family }]) : callback(null, address.address, address.family),
    }, incoming => {
      const status = incoming.statusCode ?? 502
      const headers = new Headers()
      for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value)
      if ([301, 302, 303, 307, 308].includes(status)) { incoming.destroy(); resolve(new Response(null, { status, headers })); return }
      const chunks: Uint8Array[] = []
      let size = 0
      incoming.on("data", (chunk: Buffer) => {
        size += chunk.byteLength
        if (size > 25 * 1024 * 1024) incoming.destroy(new RuntimeError("ASSET_MISSING", "An image exceeds the 25 MiB limit."))
        else chunks.push(chunk)
      })
      incoming.once("error", reject)
      incoming.once("end", () => resolve(new Response(Buffer.concat(chunks, size), { status, headers })))
    })
    outgoing.once("error", cause => reject(cause instanceof RuntimeError ? cause : new RuntimeError(requestSignal.aborted ? signal?.aborted ? "CANCELLED" : "TIMEOUT" : "ASSET_MISSING", requestSignal.aborted ? "Image download was interrupted." : "The external image could not be downloaded.", { cause })))
    outgoing.end()
  })
}
