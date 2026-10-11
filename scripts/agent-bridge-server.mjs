import { readFileSync } from "node:fs"
import { createServer as createHttpServer } from "node:http"
import { createServer as createHttpsServer } from "node:https"

export function createBridgeHttpServer({ tlsCert, tlsKey }) {
  const handleHttpRequest = (_request, response) => {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" })
    response.end("Underleaf agent bridge accepts WebSocket connections only.\n")
  }
  if (tlsCert && tlsKey) {
    return createHttpsServer({ cert: readFileSync(tlsCert), key: readFileSync(tlsKey) }, handleHttpRequest)
  }
  return createHttpServer(handleHttpRequest)
}
