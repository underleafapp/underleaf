import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile, rename } from "node:fs/promises"
import path from "node:path"

/**
 * The default text fonts the browser Typst compiler loads (typst.ts
 * `defaultAssets = ["text"]`). The local editor serves them from the CLI so
 * its PDF preview works offline. Pinned to the typst-assets tag typst.ts uses.
 */
export const TYPST_ASSETS_VERSION = "v0.13.1"
export const TYPST_WEB_FONTS = {
  "DejaVuSansMono-Bold.ttf": "bce60f1b4421acd9ea51ba6623d7024ecbe6817a953e3654df62a5e6bdf8f769",
  "DejaVuSansMono-BoldOblique.ttf": "91713a71d550bba22c2a6b2bb2a9ad8f9a159e12e4e9f0a5b2677998ba21213e",
  "DejaVuSansMono-Oblique.ttf": "742097840c541870e8d6dc5c9b37bb1ceeea6c0dedd1d475faf903ef9df734b0",
  "DejaVuSansMono.ttf": "b4a6c3e4faab8773f4ff761d56451646409f29abedd68f05d38c2df667d3c582",
  "LibertinusSerif-Bold.otf": "0264914210ed51b3231ebc92ce529e9f2e166ba9eebf0cd4a579558690a27b64",
  "LibertinusSerif-BoldItalic.otf": "47a665259f09f554f5d133d7718cdad43ff462c6a6b2328f38023465e62d57ce",
  "LibertinusSerif-Italic.otf": "9a393d63d6e05f620d3dc0190dfd35a8ede58c0808cf0fc9de7fcb9c723e4c24",
  "LibertinusSerif-Regular.otf": "fcf06307a77367394fcb0ccb241e59eea70dba3d732be309647611224679c733",
  "LibertinusSerif-Semibold.otf": "a4b3f28e85881db34695c1f005e4c79233a6caf3a2bd286c9b418c025fb99308",
  "LibertinusSerif-SemiboldItalic.otf": "397f0d7aba35ae6a988948ae046c14c6b1e0d270fcc6e292b8bc29fd625c6101",
  "NewCM10-Bold.otf": "947931c42ca3a87c369b81d6de98533e0d5e4b2d713950781664644fb7d59724",
  "NewCM10-BoldItalic.otf": "0ddd9bab5b7d524602a27604f43e3be5f7c0968f7956b73733f7095f2036f1d2",
  "NewCM10-Italic.otf": "70c9c811bb0e4bcb36d1f18e364cd770cc5b781f36f127506e2bd46be19376d1",
  "NewCM10-Regular.otf": "2f751e3082cee78652f6f07f1614e653d2b395b33a0834b324990e354e31d077",
  "NewCMMath-Bold.otf": "8956f7ef6c212ea647fe689abb66a3f3359126abcbb673fb58f3ecf033c7d1a7",
  "NewCMMath-Book.otf": "b2e655d5cae5ab9569fa6f5d94e929156fe70bd3548d916b4b23d1a1c1a55693",
  "NewCMMath-Regular.otf": "bfd2f9b22caacd41b8b29cfe3f6d72f976f221a65362e07eda35cbae863721b7",
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")

/** Download (once, into `cacheDirectory`) and verify every font; returns the directory holding them. */
export async function ensureTypstWebFonts(cacheDirectory) {
  const directory = path.join(cacheDirectory, "typst-assets", TYPST_ASSETS_VERSION)
  await mkdir(directory, { recursive: true })
  for (const [name, expected] of Object.entries(TYPST_WEB_FONTS)) {
    const file = path.join(directory, name)
    const cached = await readFile(file).catch(() => undefined)
    if (cached && sha256(cached) === expected) continue
    const response = await fetch(`https://raw.githubusercontent.com/typst/typst-assets/${TYPST_ASSETS_VERSION}/files/fonts/${name}`)
    if (!response.ok) throw new Error(`Could not download Typst font ${name}: HTTP ${response.status}`)
    const bytes = Buffer.from(await response.arrayBuffer())
    if (sha256(bytes) !== expected) throw new Error(`Typst font ${name} did not match its pinned checksum`)
    await writeFile(`${file}.partial`, bytes)
    await rename(`${file}.partial`, file)
  }
  return directory
}
