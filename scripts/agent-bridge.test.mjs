import assert from "node:assert/strict"
import { access, readFile } from "node:fs/promises"
import { PassThrough } from "node:stream"
import test from "node:test"
import WebSocket from "ws"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { resultForTool, startAgentBridgeMcpServer } from "./agent-bridge.mjs"
import {
  createAgentBridgeRelay,
  DEFAULT_ALLOWED_ORIGINS,
  MAX_MESSAGE_BYTES,
  parseAllowedOrigins,
  validateToolDefinitions,
} from "./agent-bridge-core.mjs"

const origin = DEFAULT_ALLOWED_ORIGINS[0]
const definition = {
  name: "readDocument",
  description: "Read the current document.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false },
}

async function createRelay(options = {}) {
  const relay = createAgentBridgeRelay({ port: 0, allowedOrigins: [origin], ...options })
  const address = await relay.start()
  return { relay, address }
}

function browserSocket(address, { requestOrigin = origin, host } = {}) {
  const endpoint = typeof address === "string" ? address : `ws://127.0.0.1:${address.port}/`
  const ws = new WebSocket(endpoint, {
    headers: {
      Origin: requestOrigin,
      ...(host ? { Host: host } : {}),
    },
  })
  const queue = []
  const waiters = []
  ws.on("message", (data) => {
    let message
    try { message = JSON.parse(data.toString()) } catch { return }
    const index = waiters.findIndex((waiter) => waiter.predicate(message))
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1)
      clearTimeout(waiter.timer)
      waiter.resolve(message)
    } else {
      queue.push(message)
    }
  })
  ws.nextMessage = (predicate = () => true, timeoutMs = 1_000) => {
    const queuedIndex = queue.findIndex(predicate)
    if (queuedIndex >= 0) return Promise.resolve(queue.splice(queuedIndex, 1)[0])
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        timer: setTimeout(() => {
          const index = waiters.indexOf(waiter)
          if (index >= 0) waiters.splice(index, 1)
          reject(new Error("Timed out waiting for bridge message"))
        }, timeoutMs),
      }
      waiters.push(waiter)
    })
  }
  return ws
}

async function connectBrowser(address, tabId = "tab-owner-00000001", tools = [definition], page = { url: "http://localhost:5173/document", title: "Draft" }) {
  const ws = browserSocket(address)
  await new Promise((resolve, reject) => {
    ws.once("open", resolve)
    ws.once("error", reject)
  })
  ws.send(JSON.stringify({ type: "hello", protocolVersion: 1, tabId, page, tools }))
  const ready = await ws.nextMessage((message) => message.type === "ready" || message.type === "status")
  assert.equal(ready.type, "ready")
  return ws
}

async function closeRelay(relay, sockets = []) {
  for (const socket of sockets) {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.terminate()
  }
  await relay.close()
}

function rejectedUpgrade(address, options) {
  return new Promise((resolve, reject) => {
    const ws = browserSocket(address, options)
    const timer = setTimeout(() => reject(new Error("Expected WebSocket handshake rejection")), 1_000)
    ws.once("unexpected-response", (_request, response) => {
      clearTimeout(timer)
      response.resume()
      resolve(response.statusCode)
    })
    ws.once("open", () => {
      clearTimeout(timer)
      ws.terminate()
      reject(new Error("The WebSocket handshake unexpectedly succeeded"))
    })
    ws.once("error", () => {})
  })
}

test("origin allowlist is exact and accepts one configured app origin", () => {
  const allowed = parseAllowedOrigins("https://docs.example.test")
  assert.deepEqual([...allowed], [...DEFAULT_ALLOWED_ORIGINS, "https://docs.example.test"])
  assert.throws(() => parseAllowedOrigins("https://docs.example.test/path"), /explicit origin/)
  assert.throws(() => parseAllowedOrigins("*"), /explicit http/)
})

test("tool definitions reject duplicates, malformed schemas, and oversize inventory", () => {
  assert.deepEqual(validateToolDefinitions([definition]), [definition])
  assert.throws(() => validateToolDefinitions([definition, definition]), /Duplicate tool name/)
  assert.throws(() => validateToolDefinitions([{ ...definition, inputSchema: [] }]), /malformed/)
  assert.throws(() => validateToolDefinitions([{
    ...definition,
    annotations: { readOnlyHint: true, destructiveHint: "false" },
  }]), /malformed/)
})

test("result adapter marks domain failures and serialization failures as MCP errors", () => {
  const rootContractFailure = resultForTool({ ok: false, error: { code: "STALE_REVISION" } })
  assert.equal(rootContractFailure.isError, true)
  const nestedContractFailure = resultForTool({ turn: { status: "completed" }, operation: { ok: false, error: { code: "STALE_REVISION" } } })
  assert.equal(nestedContractFailure.isError, true)

  const cyclic = {}
  cyclic.self = cyclic
  const unserializable = resultForTool(cyclic)
  assert.equal(unserializable.isError, true)
  assert.deepEqual(JSON.parse(unserializable.content[0].text), {
    success: false,
    error: { code: "INVALID_RESULT", message: "The Underleaf tool returned a value that could not be serialized." },
  })
})

test("relay rejects an untrusted Origin and a non-loopback Host", async (t) => {
  const { relay, address } = await createRelay()
  t.after(() => relay.close())
  assert.equal(await rejectedUpgrade(address, { requestOrigin: "https://attacker.example" }), 403)
  assert.equal(await rejectedUpgrade(address, { host: `attacker.example:${address.port}` }), 403)
})

test("MCP calls use only the active browser runtime and preserve results", async (t) => {
  const { relay, address } = await createRelay()
  const browser = await connectBrowser(address)
  t.after(() => closeRelay(relay, [browser]))

  const call = relay.execute("readDocument", { offset: 2 })
  const listRequest = await browser.nextMessage((message) => message.type === "request" && message.method === "getTools")
  browser.send(JSON.stringify({ type: "response", id: listRequest.id, result: [definition] }))
  const callRequest = await browser.nextMessage((message) => message.type === "request" && message.method === "execute")
  assert.equal(callRequest.name, "readDocument")
  assert.deepEqual(callRequest.args, { offset: 2 })
  browser.send(JSON.stringify({ type: "response", id: callRequest.id, result: { success: true, nodes: [{ id: "n1" }] } }))
  assert.deepEqual(await call, { success: true, nodes: [{ id: "n1" }] })
})

test("legacy MCP result serialization marks native and contract failures as tool errors", async (t) => {
  const serverInput = new PassThrough()
  const serverOutput = new PassThrough()
  const clientInput = new PassThrough()
  const clientOutput = new PassThrough()
  serverOutput.pipe(clientInput)
  clientOutput.pipe(serverInput)
  const server = await startAgentBridgeMcpServer({
    relayOptions: { port: 0, allowedOrigins: [origin] },
    stdin: serverInput,
    stdout: serverOutput,
  })
  const client = new Client({ name: "underleaf-failure-result-test", version: "1.0.0" })
  let browser
  t.after(async () => {
    browser?.terminate()
    try { await client.close() } catch {}
    try { await server.close() } catch {}
  })
  await client.connect(new StdioServerTransport(clientInput, clientOutput))
  browser = await connectBrowser(server.endpoint, "tab-owner-00000001", [definition])

  // The live document service returns this ToolServiceResult shape for stale reads,
  // invalid arguments, missing editors, and failed operations.
  const pendingCall = client.callTool({ name: "readDocument", arguments: {} })
  const listRequest = await browser.nextMessage((message) => message.type === "request" && message.method === "getTools")
  browser.send(JSON.stringify({ type: "response", id: listRequest.id, result: [definition] }))
  const callRequest = await browser.nextMessage((message) => message.type === "request" && message.method === "execute")
  browser.send(JSON.stringify({
    type: "response",
    id: callRequest.id,
    result: { success: false, toolName: "readDocument", error: { code: "STALE_REVISION", message: "Read the latest document revision." } },
  }))
  const nativeFailure = await pendingCall
  assert.equal(nativeFailure.isError, true)
  assert.match(nativeFailure.content[0].text, /STALE_REVISION/)
})

test("management tools remain available without a browser", async (t) => {
  const { relay } = await createRelay()
  t.after(() => relay.close())
  assert.deepEqual((await relay.getTools()).map((tool) => tool.name), ["listUnderleafTabs", "selectUnderleafTab"])
  assert.deepEqual(await relay.execute("listUnderleafTabs", {}), { selectedTabId: null, selectionRequired: false, tabs: [], connectedTabCount: 0 })
  await assert.rejects(relay.execute("readDocument", {}), { code: "NO_BROWSER" })
})

test("tool calls propagate cancellation to the browser and enforce pending limits", async (t) => {
  const { relay, address } = await createRelay({ maxPendingRequests: 1 })
  const browser = await connectBrowser(address)
  t.after(() => closeRelay(relay, [browser]))

  const controller = new AbortController()
  const call = relay.execute("readDocument", {}, { signal: controller.signal })
  const listRequest = await browser.nextMessage((message) => message.type === "request" && message.method === "getTools")
  await assert.rejects(relay.getTools(), { code: "TOO_MANY_REQUESTS" })
  browser.send(JSON.stringify({ type: "response", id: listRequest.id, result: [definition] }))
  const callRequest = await browser.nextMessage((message) => message.type === "request" && message.method === "execute")
  controller.abort()
  await assert.rejects(call, { code: "CANCELLED" })
  const cancel = await browser.nextMessage((message) => message.type === "cancel" && message.id === callRequest.id)
  assert.equal(cancel.id, callRequest.id)
})

test("browser disconnect fails pending requests and removes tools", async (t) => {
  const { relay, address } = await createRelay()
  const browser = await connectBrowser(address)
  t.after(() => closeRelay(relay, [browser]))

  const list = relay.getTools()
  await browser.nextMessage((message) => message.type === "request" && message.method === "getTools")
  browser.close()
  await assert.rejects(list, { code: "BROWSER_DISCONNECTED" })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual((await relay.getTools()).map((tool) => tool.name), ["listUnderleafTabs", "selectUnderleafTab"])
  assert.equal(relay.getStatus().connected, false)
})

test("two tabs require explicit selection and app calls route only to the selected tab", async (t) => {
  const { relay, address } = await createRelay()
  const first = await connectBrowser(address, "tab-first-00000001", [definition], { url: "http://localhost:5173/first?draft=doc-one", title: "First draft" })
  const second = await connectBrowser(address, "tab-second-0000002", [definition], { url: "http://localhost:5173/second?draft=doc-two&token=secret#private", title: "Second draft" })
  t.after(() => closeRelay(relay, [first, second]))

  assert.equal(relay.getStatus().code, "AMBIGUOUS")
  assert.deepEqual((await relay.getTools()).map((tool) => tool.name), ["listUnderleafTabs", "selectUnderleafTab"])
  await assert.rejects(relay.execute("readDocument", {}), { code: "AMBIGUOUS" })
  const tabs = await relay.execute("listUnderleafTabs", {})
  assert.deepEqual(tabs.tabs.map(({ title, url, connected }) => ({ title, url, connected })), [
    { title: "First draft", url: "http://localhost:5173/first?draft=doc-one", connected: true },
    { title: "Second draft", url: "http://localhost:5173/second?draft=doc-two", connected: true },
  ])
  assert.equal(JSON.stringify(tabs).includes("secret"), false)

  first.send(JSON.stringify({ type: "tools_changed", tools: [definition] }))
  second.send(JSON.stringify({
    type: "tools_changed",
    tools: [definition],
    page: { url: "http://localhost:5173/renamed?draft=doc-two-next&session=private#fragment", title: "Second draft after navigation" },
  }))
  await new Promise((resolve) => setTimeout(resolve, 10))
  const refreshedTabs = await relay.execute("listUnderleafTabs", {})
  assert.equal(refreshedTabs.tabs.find((tab) => tab.title === "First draft")?.url, "http://localhost:5173/first?draft=doc-one")
  assert.deepEqual(refreshedTabs.tabs.find((tab) => tab.title === "Second draft after navigation"), {
    tabId: "tab-second-0000002",
    title: "Second draft after navigation",
    url: "http://localhost:5173/renamed?draft=doc-two-next",
    connected: true,
    selected: false,
    toolCount: 1,
  })
  assert.equal(JSON.stringify(refreshedTabs).includes("private"), false)

  const selected = await relay.execute("selectUnderleafTab", { tabId: "tab-second-0000002" })
  assert.equal(selected.title, "Second draft after navigation")
  const call = relay.execute("readDocument", {})
  const listRequest = await second.nextMessage((message) => message.type === "request" && message.method === "getTools")
  second.send(JSON.stringify({ type: "response", id: listRequest.id, result: [definition] }))
  const callRequest = await second.nextMessage((message) => message.type === "request" && message.method === "execute")
  assert.equal(callRequest.name, "readDocument")
  await assert.rejects(first.nextMessage((message) => message.type === "request" && message.method === "execute", 40), /Timed out/)
  second.send(JSON.stringify({ type: "response", id: callRequest.id, result: { success: true, sourceTab: "second" } }))
  assert.deepEqual(await call, { success: true, sourceTab: "second" })
})

test("a disconnected pinned tab never falls through to another connected page", async (t) => {
  const { relay, address } = await createRelay()
  const first = await connectBrowser(address, "tab-first-00000001")
  const second = await connectBrowser(address, "tab-second-0000002")
  t.after(() => closeRelay(relay, [first, second]))
  await relay.selectUnderleafTab({ tabId: "tab-second-0000002" })
  second.close()
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(relay.getStatus().code, "SELECTED_TAB_DISCONNECTED")
  await assert.rejects(relay.execute("readDocument", {}), { code: "SELECTED_TAB_DISCONNECTED" })
  const tabs = await relay.execute("listUnderleafTabs", {})
  assert.equal(tabs.tabs.find((tab) => tab.tabId === "tab-first-00000001")?.selected, false)
  await relay.selectUnderleafTab({ tabId: "tab-first-00000001" })
  assert.equal(relay.getStatus().selectedTabId, "tab-first-00000001")
})

test("changing selection cancels pending requests instead of routing a stale call", async (t) => {
  const { relay, address } = await createRelay()
  const first = await connectBrowser(address, "tab-first-00000001")
  const second = await connectBrowser(address, "tab-second-0000002")
  t.after(() => closeRelay(relay, [first, second]))
  await relay.selectUnderleafTab({ tabId: "tab-first-00000001" })
  const call = relay.execute("readDocument", {})
  const listRequest = await first.nextMessage((message) => message.type === "request" && message.method === "getTools")
  first.send(JSON.stringify({ type: "response", id: listRequest.id, result: [definition] }))
  const callRequest = await first.nextMessage((message) => message.type === "request" && message.method === "execute")
  await relay.selectUnderleafTab({ tabId: "tab-second-0000002" })
  await assert.rejects(call, { code: "TAB_SELECTION_CHANGED" })
  assert.equal((await first.nextMessage((message) => message.type === "cancel" && message.id === callRequest.id)).id, callRequest.id)
})

test("oversized websocket messages are rejected before being routed", async (t) => {
  const { relay, address } = await createRelay({ maxMessageBytes: 1_024 })
  const browser = await connectBrowser(address, "tab-owner-00000001", [])
  t.after(() => closeRelay(relay, [browser]))

  browser.send("x".repeat(2_000))
  const closed = await new Promise((resolve) => browser.once("close", (code) => resolve(code)))
  assert.equal(closed, 1009)
  assert.equal(MAX_MESSAGE_BYTES, 12 * 1024 * 1024)
})

test("stdio MCP export replaces base64 with a private artifact path containing exact bytes", async (t) => {
  const serverInput = new PassThrough()
  const serverOutput = new PassThrough()
  const clientInput = new PassThrough()
  const clientOutput = new PassThrough()
  serverOutput.pipe(clientInput)
  clientOutput.pipe(serverInput)
  const initialSigintListeners = process.listenerCount("SIGINT")
  const initialSigtermListeners = process.listenerCount("SIGTERM")
  const server = await startAgentBridgeMcpServer({
    relayOptions: { port: 0, allowedOrigins: [origin] },
    stdin: serverInput,
    stdout: serverOutput,
  })
  const originalRelayClose = server.relay.close.bind(server.relay)
  const client = new Client({ name: "underleaf-bridge-test", version: "1.0.0" })
  let artifactPath
  let browser
  t.after(async () => {
    browser?.terminate()
    try { await client.close() } catch {}
    try { await server.close() } catch {}
    server.relay.close = originalRelayClose
    await originalRelayClose().catch(() => {})
  })

  await client.connect(new StdioServerTransport(clientInput, clientOutput))
  const exportTool = {
    ...definition,
    name: "exportDocumentPdf",
    description: "Export the current document as a PDF.",
  }
  browser = await connectBrowser(server.endpoint, "tab-owner-00000001", [exportTool])
  assert.equal(process.listenerCount("SIGINT"), initialSigintListeners + 1)
  assert.equal(process.listenerCount("SIGTERM"), initialSigtermListeners + 1)

  const listPromise = client.listTools()
  const listRequest = await browser.nextMessage((message) => message.type === "request" && message.method === "getTools")
  browser.send(JSON.stringify({ type: "response", id: listRequest.id, result: [exportTool] }))
  const listed = await listPromise
  assert.ok(listed.tools.some((tool) => tool.name === "exportDocumentPdf"))

  const resultPromise = client.callTool({ name: "exportDocumentPdf", arguments: {} })
  const callListRequest = await browser.nextMessage((message) => message.type === "request" && message.method === "getTools")
  browser.send(JSON.stringify({ type: "response", id: callListRequest.id, result: [exportTool] }))
  const callRequest = await browser.nextMessage((message) => message.type === "request" && message.method === "execute")
  browser.send(JSON.stringify({
    type: "response",
    id: callRequest.id,
    result: { success: true, filename: "Draft.pdf", mimeType: "application/pdf", byteLength: 4, bytesBase64: "JVBERg==", downloadInitiated: false },
  }))
  const result = await resultPromise
  const parsed = JSON.parse(result.content[0].text)
  artifactPath = parsed.artifactPath
  assert.equal(parsed.filename, "Draft.pdf")
  assert.equal(parsed.byteLength, 4)
  assert.equal(parsed.mimeType, "application/pdf")
  assert.equal(parsed.bytesBase64, undefined)
  assert.equal(await readFile(artifactPath, "utf8"), "%PDF")

  const errors = []
  const originalConsoleError = console.error
  console.error = (...args) => errors.push(args.join(" "))
  server.relay.close = async () => { throw new Error("intentional relay close failure") }
  try {
    // Exercise the event-driven shutdown path. It must observe the rejected stop
    // promise, remove its signal hooks, and dispose artifacts even if relay.close fails.
    server.transport.onclose()
    await assert.rejects(server.close(), /One or more agent bridge resources could not be closed/)
  } finally {
    console.error = originalConsoleError
  }
  assert.ok(errors.some((message) => message.includes("Shutdown failed")))
  await assert.rejects(access(artifactPath), { code: "ENOENT" })
  assert.equal(process.listenerCount("SIGINT"), initialSigintListeners)
  assert.equal(process.listenerCount("SIGTERM"), initialSigtermListeners)
})
