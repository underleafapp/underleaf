/**
 * Decodes a base64 pty output payload (as encoded by the Electron main process
 * with Buffer.from(data, "utf8").toString("base64")) into the raw bytes xterm.js
 * expects. Chunks may split multi-byte UTF-8 sequences at arbitrary boundaries;
 * delivering bytes (instead of re-decoding each chunk to a string) lets xterm
 * reassemble them across chunks.
 */
export function decodePtyOutput(base64: string): Uint8Array {
  const binaryStr = atob(base64)
  const bytes = new Uint8Array(binaryStr.length)
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i)
  }
  return bytes
}
