import { WebSocketServer, WebSocket } from "ws"
import { createBridgeHttpServer } from "./agent-bridge-server.mjs"
import {
  AgentBridgeError, applyBrowserToolUpdate,
  BRIDGE_HOST,
  BRIDGE_PORT,
  BRIDGE_PATH,
  PROTOCOL_VERSION,
  MAX_MESSAGE_BYTES,
  MAX_PENDING_REQUESTS,
  MAX_TOOL_DEFINITIONS_BYTES,
  MAX_ACTIVE_TABS,
  MANAGEMENT_TOOLS,
  MANAGEMENT_TOOL_NAMES,
  parseAllowedOrigins,
  serialize,
  validateToolDefinitions,
  parseMessage,
  closeReason,
  rejectUpgrade,
  hostIsLocal,
  browserStatus,
  validatePageInfo,
  selectionError,
  isRecord,
} from "./agent-bridge-protocol.mjs"

export * from "./agent-bridge-protocol.mjs"
const HANDSHAKE_TIMEOUT_MS = 5_000
const DEFAULT_LIST_TIMEOUT_MS = 5_000
const DEFAULT_CALL_TIMEOUT_MS = 125_000
const DISCONNECTED_TAB_GRACE_MS = 30_000
/** A loopback relay for one stdio MCP server, with explicit routing when multiple pages are open. */
export function createAgentBridgeRelay({
  port = BRIDGE_PORT,
  allowedOrigins = parseAllowedOrigins(),
  maxMessageBytes = MAX_MESSAGE_BYTES,
  maxPendingRequests = MAX_PENDING_REQUESTS,
  listTimeoutMs = DEFAULT_LIST_TIMEOUT_MS,
  callTimeoutMs = DEFAULT_CALL_TIMEOUT_MS,
  disconnectedTabGraceMs = DISCONNECTED_TAB_GRACE_MS,
  path = process.env.UNDERLEAF_AGENT_BRIDGE_PATH ?? BRIDGE_PATH,
  tlsCert = process.env.UNDERLEAF_AGENT_TLS_CERT,
  tlsKey = process.env.UNDERLEAF_AGENT_TLS_KEY,
  onToolsChanged = () => {},
  onStatusChanged = () => {},
} = {}) {
  if (typeof path !== "string" || !path.startsWith("/") || path.includes("?") || path.includes("#")) {
    throw new Error("UNDERLEAF_AGENT_BRIDGE_PATH must be one exact URL path starting with /")
  }
  if (Boolean(tlsCert) !== Boolean(tlsKey)) {
    throw new Error("UNDERLEAF_AGENT_TLS_CERT and UNDERLEAF_AGENT_TLS_KEY must be configured together")
  }
  const originSet = new Set(allowedOrigins)
  const httpServer = createBridgeHttpServer({ tlsCert, tlsKey })
  const wss = new WebSocketServer({ noServer: true, maxPayload: maxMessageBytes })
  const candidates = new Set()
  const tabs = new Map()
  const pending = new Map()
  let selectedTabId = null
  let explicitSelection = false
  let selectionRequired = false
  let started = false
  let actualPort = port
  let requestSequence = 0
  let publishedTools = [...MANAGEMENT_TOOLS]

  const emitStatus = (status) => {
    try { onStatusChanged(status) } catch {}
  }

  const publishTools = () => {
    let next = [...MANAGEMENT_TOOLS]
    const selected = getSelectedRecord()
    if (selected) next = next.concat(selected.tools)
    try { serialize(next, MAX_TOOL_DEFINITIONS_BYTES) } catch {
      next = [...MANAGEMENT_TOOLS]
    }
    if (JSON.stringify(next) === JSON.stringify(publishedTools)) return
    publishedTools = next
    try { onToolsChanged([...publishedTools]) } catch {}
  }

  const isConnected = (record) => record?.socket?.readyState === WebSocket.OPEN && record.socket.underleafReady
  const connectedRecords = () => [...tabs.values()].filter(isConnected)
  const getSelectedRecord = () => {
    const record = selectedTabId ? tabs.get(selectedTabId) : null
    return isConnected(record) ? record : null
  }

  function getStatusSnapshot() {
    const active = connectedRecords()
    const selected = getSelectedRecord()
    let code = "WAITING_FOR_BROWSER"
    let message = "Waiting for an Underleaf tab"
    if (selectionRequired || active.length > 1 && !selected) {
      code = "AMBIGUOUS"
      message = "Multiple Underleaf tabs are connected; choose the intended tab with selectUnderleafTab"
    } else if (selected) {
      code = "CONNECTED"
      message = "Underleaf tab selected"
    } else if (selectedTabId && explicitSelection) {
      code = "SELECTED_TAB_DISCONNECTED"
      message = "The selected Underleaf tab is unavailable"
    } else if (active.length > 0) {
      code = "AMBIGUOUS"
      message = "Choose an Underleaf tab with selectUnderleafTab"
    }
    return {
      connected: Boolean(selected),
      code,
      message,
      selectedTabId,
      selectionRequired,
      connectedTabCount: active.length,
    }
  }

  function updateAutomaticSelection() {
    const active = connectedRecords()
    if (explicitSelection || selectionRequired) return
    if (active.length === 1) selectedTabId = active[0].tabId
    else if (active.length === 0) {
      selectedTabId = null
      selectionRequired = false
    }
    else {
      selectedTabId = null
      selectionRequired = true
    }
  }

  function cancelPendingForTab(tabId, code, message) {
    for (const [id, request] of [...pending.entries()]) {
      if (tabId !== undefined && request.tabId !== tabId) continue
      if (request.socket.readyState === WebSocket.OPEN) sendJson(request.socket, { type: "cancel", id })
      clearTimeout(request.timer)
      request.signal?.removeEventListener("abort", request.onAbort)
      pending.delete(id)
      request.reject(new AgentBridgeError(code, message))
    }
  }

  function sendJson(socket, value) {
    if (socket?.readyState !== WebSocket.OPEN) return false
    try {
      socket.send(serialize(value, maxMessageBytes))
      return true
    } catch {
      return false
    }
  }

  function finishSocket(socket, code, message) {
    sendJson(socket, browserStatus(code, message))
    socket.close(code === "TAB_ID_IN_USE" ? 4004 : code === "MULTIPLE_TABS" ? 4002 : 4003, closeReason({ message }))
  }

  function listTabs() {
    const active = connectedRecords()
    return {
      selectedTabId,
      selectionRequired,
      tabs: [...tabs.values()]
        .filter((record) => isConnected(record) || record.disconnectedAt !== null)
        .map((record) => ({
          tabId: record.tabId,
          title: record.page.title,
          url: record.page.url,
          connected: isConnected(record),
          selected: record.tabId === selectedTabId,
          toolCount: record.tools.length,
        }))
        .sort((a, b) => a.title.localeCompare(b.title) || a.tabId.localeCompare(b.tabId)),
      connectedTabCount: active.length,
    }
  }

  function selectTab(tabId) {
    if (typeof tabId !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(tabId)) {
      throw new AgentBridgeError("INVALID_ARGUMENTS", "selectUnderleafTab needs a valid tabId from listUnderleafTabs")
    }
    const record = tabs.get(tabId)
    if (!isConnected(record)) {
      throw new AgentBridgeError("TAB_NOT_CONNECTED", "That Underleaf tab is not currently connected. Call listUnderleafTabs to see connected tabs.")
    }
    cancelPendingForTab(undefined, "TAB_SELECTION_CHANGED", "The selected Underleaf tab changed; retry the tool call if needed")
    selectedTabId = tabId
    explicitSelection = true
    selectionRequired = false
    publishTools()
    emitStatus(getStatusSnapshot())
    return { selectedTabId: tabId, title: record.page.title, url: record.page.url }
  }

  function rejectAllPending(code, message) {
    cancelPendingForTab(undefined, code, message)
  }

  function handleResponse(message, socket) {
    if (typeof message.id !== "string" || message.id.length > 100) {
      throw new AgentBridgeError("INVALID_MESSAGE", "A browser response needs a valid request id")
    }
    const request = pending.get(message.id)
    if (!request || request.socket !== socket) return
    pending.delete(message.id)
    clearTimeout(request.timer)
    request.signal?.removeEventListener("abort", request.onAbort)
    if (message.error !== undefined) {
      const error = isRecord(message.error) ? message.error : {}
      request.reject(new AgentBridgeError(
        typeof error.code === "string" ? error.code.slice(0, 100) : "BROWSER_TOOL_FAILED",
        typeof error.message === "string" ? error.message.slice(0, 1_000) : "The browser tool failed",
      ))
      return
    }
    if (!Object.hasOwn(message, "result")) {
      request.reject(new AgentBridgeError("INVALID_RESPONSE", "The browser response is missing its result"))
      return
    }
    request.resolve(message.result)
  }

  function handleBrowserMessage(socket, raw, isBinary) {
    let message
    try {
      message = parseMessage(raw, isBinary)
      if (!socket.underleafReady) {
        if (message.type !== "hello"
          || message.protocolVersion !== PROTOCOL_VERSION
          || typeof message.tabId !== "string"
          || !/^[A-Za-z0-9_-]{8,128}$/.test(message.tabId)) {
          throw new AgentBridgeError("INVALID_HELLO", "The browser sent an invalid agent bridge hello")
        }
        const incomingTools = validateToolDefinitions(message.tools)
        const tab = tabs.get(message.tabId)
        if (tab && isConnected(tab)) {
          finishSocket(socket, "TAB_ID_IN_USE", "This Underleaf page already has an active bridge connection")
          return
        }
        if (connectedRecords().length >= MAX_ACTIVE_TABS) {
          finishSocket(socket, "TOO_MANY_TABS", "The bridge already has " + MAX_ACTIVE_TABS + " active Underleaf tabs")
          return
        }
        if (tab?.timer) clearTimeout(tab.timer)
        const page = validatePageInfo(message.page)
        const record = tab ?? {
          tabId: message.tabId,
          socket: null,
          page,
          tools: [],
          disconnectedAt: null,
          timer: null,
        }
        record.socket = socket
        record.page = page
        record.tools = incomingTools
        record.disconnectedAt = null
        record.timer = null
        tabs.set(record.tabId, record)
        socket.underleafTabId = record.tabId
        socket.underleafReady = true
        updateAutomaticSelection()
        publishTools()
        const status = getStatusSnapshot()
        sendJson(socket, {
          type: "ready",
          protocolVersion: PROTOCOL_VERSION,
          selected: selectedTabId === record.tabId,
          selectionRequired,
        })
        emitStatus(status)
        return
      }

      const tab = tabs.get(socket.underleafTabId)
      if (!tab || tab.socket !== socket || !isConnected(tab)) {
        throw new AgentBridgeError("NOT_CONNECTED", "This browser socket is no longer an active Underleaf page")
      }
      if (message.type === "goodbye") {
        socket.close(1000, "Underleaf page disconnected")
        return
      }
      if (message.type === "tools_changed") {
        applyBrowserToolUpdate(tab, message)
        publishTools()
        return
      }
      if (message.type === "response") {
        handleResponse(message, socket)
        return
      }
      throw new AgentBridgeError("INVALID_MESSAGE", "Unsupported browser message type: " + message.type)
    } catch (error) {
      if (error instanceof AgentBridgeError && error.code === "MESSAGE_TOO_LARGE") {
        socket.close(1009, "Bridge message too large")
        return
      }
      sendJson(socket, browserStatus("PROTOCOL_ERROR", error instanceof Error ? error.message : "Invalid bridge message"))
      socket.close(1002, "Invalid bridge message")
    }
  }

  function onUpgrade(request, socket, head) {
    let requestUrl
    try {
      requestUrl = new URL(request.url ?? "/", "http://" + BRIDGE_HOST)
    } catch {
      rejectUpgrade(socket, "400 Bad Request", "INVALID_URL", "The bridge URL is malformed")
      return
    }
    if (!hostIsLocal(request.headers.host, actualPort)) {
      rejectUpgrade(socket, "403 Forbidden", "HOST_REJECTED", "The bridge accepts localhost Host headers only")
      return
    }
    const origin = request.headers.origin
    if (typeof origin !== "string" || !originSet.has(origin)) {
      rejectUpgrade(socket, "403 Forbidden", "ORIGIN_REJECTED", "The browser Origin is not in the Underleaf bridge allowlist")
      return
    }
    if (requestUrl.pathname !== path || requestUrl.search || requestUrl.hash) {
      rejectUpgrade(socket, "404 Not Found", "PATH_REJECTED", "The bridge endpoint path is invalid")
      return
    }

    wss.handleUpgrade(request, socket, head, (webSocket) => {
      candidates.add(webSocket)
      const handshakeTimer = setTimeout(() => {
        if (!webSocket.underleafReady && webSocket.readyState === WebSocket.OPEN) {
          finishSocket(webSocket, "HANDSHAKE_TIMEOUT", "The Underleaf browser did not complete its bridge handshake")
        }
      }, HANDSHAKE_TIMEOUT_MS)
      webSocket.on("message", (data, isBinary) => handleBrowserMessage(webSocket, data, isBinary))
      webSocket.once("close", () => {
        clearTimeout(handshakeTimer)
        candidates.delete(webSocket)
        const tabId = webSocket.underleafTabId
        const tab = tabId ? tabs.get(tabId) : null
        if (tab?.socket === webSocket) {
          tab.socket = null
          tab.disconnectedAt = Date.now()
          cancelPendingForTab(tabId, "BROWSER_DISCONNECTED", "The selected Underleaf tab closed or lost its connection")
          if (tab.timer) clearTimeout(tab.timer)
          tab.timer = setTimeout(() => {
            if (tabs.get(tabId) === tab && !isConnected(tab)) {
              tabs.delete(tabId)
              if (selectedTabId === tabId && !explicitSelection) selectedTabId = null
              if (explicitSelection && selectedTabId === tabId) {
                selectedTabId = null
                explicitSelection = false
                selectionRequired = connectedRecords().length > 0
              }
              updateAutomaticSelection()
              publishTools()
              emitStatus(getStatusSnapshot())
            }
          }, disconnectedTabGraceMs)
          if (!explicitSelection && selectedTabId === tabId) selectedTabId = null
          updateAutomaticSelection()
          publishTools()
          emitStatus(getStatusSnapshot())
        }
      })
      webSocket.on("error", () => {})
    })
  }

  httpServer.on("upgrade", onUpgrade)
  wss.on("error", () => {})

  async function start() {
    if (started) return { host: BRIDGE_HOST, port: actualPort }
    started = true
    await new Promise((resolve, reject) => {
      const onError = (error) => {
        httpServer.off("listening", onListening)
        reject(error)
      }
      const onListening = () => {
        httpServer.off("error", onError)
        actualPort = httpServer.address().port
        resolve()
      }
      httpServer.once("error", onError)
      httpServer.once("listening", onListening)
      httpServer.listen(port, BRIDGE_HOST)
    })
    return { host: BRIDGE_HOST, port: actualPort }
  }

  function getSelectionTarget() {
    const status = getStatusSnapshot()
    const selected = getSelectedRecord()
    if (!selected) throw selectionError(status)
    return selected
  }

  function requestBrowser(tabId, method, data = {}, { signal, timeoutMs } = {}) {
    const targetRecord = tabs.get(tabId)
    if (!isConnected(targetRecord)) {
      return Promise.reject(new AgentBridgeError("SELECTED_TAB_DISCONNECTED", "The selected Underleaf tab is unavailable"))
    }
    if (pending.size >= maxPendingRequests) {
      return Promise.reject(new AgentBridgeError("TOO_MANY_REQUESTS", "The bridge already has " + maxPendingRequests + " pending requests"))
    }
    if (signal?.aborted) return Promise.reject(new AgentBridgeError("CANCELLED", "The tool request was cancelled"))

    const targetSocket = targetRecord.socket
    const id = "ab-" + (++requestSequence)
    return new Promise((resolve, reject) => {
      const request = { resolve, reject, signal, timer: null, onAbort: null, tabId, socket: targetSocket }
      const finish = (error) => {
        if (!pending.has(id)) return
        pending.delete(id)
        clearTimeout(request.timer)
        signal?.removeEventListener("abort", request.onAbort)
        if (error) reject(error)
      }
      request.onAbort = () => {
        if (targetSocket.readyState === WebSocket.OPEN) sendJson(targetSocket, { type: "cancel", id })
        finish(new AgentBridgeError("CANCELLED", "The tool request was cancelled"))
      }
      request.timer = setTimeout(() => {
        sendJson(targetSocket, { type: "cancel", id })
        finish(new AgentBridgeError("TIMEOUT", "The browser did not answer " + method + " within " + timeoutMs + " ms"))
      }, timeoutMs)
      signal?.addEventListener("abort", request.onAbort, { once: true })
      pending.set(id, request)
      if (!sendJson(targetSocket, { type: "request", id, method, ...data })) {
        finish(new AgentBridgeError("BROWSER_DISCONNECTED", "The selected Underleaf tab is unavailable"))
      }
    })
  }

  async function getTools({ signal } = {}) {
    if (!getSelectedRecord()) return [...MANAGEMENT_TOOLS]
    const selected = getSelectionTarget()
    const tabId = selected.tabId
    const latest = await requestBrowser(tabId, "getTools", {}, { signal, timeoutMs: listTimeoutMs })
    if (selectedTabId !== tabId || !isConnected(tabs.get(tabId))) {
      throw new AgentBridgeError("TAB_SELECTION_CHANGED", "The selected Underleaf tab changed while loading its tools; try again")
    }
    const definitions = validateToolDefinitions(latest)
    selected.tools = definitions
    publishTools()
    return [...MANAGEMENT_TOOLS, ...definitions]
  }

  async function listUnderleafTabs() {
    return listTabs()
  }

  async function selectUnderleafTab(args = {}) {
    if (!isRecord(args)) throw new AgentBridgeError("INVALID_ARGUMENTS", "selectUnderleafTab expects an object with tabId")
    return selectTab(args.tabId)
  }

  async function execute(name, args, { signal } = {}) {
    if (name === "listUnderleafTabs") return listUnderleafTabs()
    if (name === "selectUnderleafTab") return selectUnderleafTab(args)
    if (typeof name !== "string" || MANAGEMENT_TOOL_NAMES.has(name)) {
      throw new AgentBridgeError("TOOL_UNAVAILABLE", "That Underleaf management tool is unavailable")
    }
    const selected = getSelectionTarget()
    const tabId = selected.tabId
    const available = await getTools({ signal })
    if (selectedTabId !== tabId) throw new AgentBridgeError("TAB_SELECTION_CHANGED", "The selected Underleaf tab changed; retry the tool call")
    if (!available.some((tool) => tool.name === name)) {
      throw new AgentBridgeError("TOOL_UNAVAILABLE", "The tool " + name + " is not available in the selected Underleaf tab")
    }
    return requestBrowser(tabId, "execute", { name, args }, { signal, timeoutMs: callTimeoutMs })
  }

  function getStatus() {
    return getStatusSnapshot()
  }

  function getEndpoint() {
    const protocol = tlsCert && tlsKey ? "wss" : "ws"
    return protocol + "://127.0.0.1:" + actualPort + path
  }

  async function close() {
    rejectAllPending("BRIDGE_CLOSED", "The local agent bridge was closed")
    for (const record of tabs.values()) if (record.timer) clearTimeout(record.timer)
    for (const socket of candidates) socket.terminate()
    candidates.clear()
    tabs.clear()
    selectedTabId = null
    explicitSelection = false
    selectionRequired = false
    await new Promise((resolve) => {
      if (!httpServer.listening) return resolve()
      httpServer.close(() => resolve())
    })
    started = false
  }

  return { start, close, getTools, execute, getStatus, getEndpoint, listUnderleafTabs, selectUnderleafTab }
}
