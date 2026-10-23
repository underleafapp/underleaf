export const BRIDGE_HOST = "127.0.0.1"
export const BRIDGE_PORT = 17643
export const BRIDGE_PATH = "/"
export const PROTOCOL_VERSION = 1
export const MAX_MESSAGE_BYTES = 12 * 1024 * 1024
export const MAX_PENDING_REQUESTS = 32
export const MAX_TOOLS = 100
export const MAX_TOOL_DEFINITIONS_BYTES = 512 * 1024
export const MAX_ACTIVE_TABS = 20
export const DEFAULT_ALLOWED_ORIGINS = Object.freeze([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
])

export const MANAGEMENT_TOOLS = Object.freeze([
  {
    name: "listUnderleafTabs",
    description: "List Underleaf pages connected to this local bridge and show which page is selected for app tools.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: "selectUnderleafTab",
    description: "Select the Underleaf page that subsequent app and editor tools will target.",
    inputSchema: {
      type: "object",
      properties: { tabId: { type: "string", minLength: 8, maxLength: 128 } },
      required: ["tabId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
])

export const MANAGEMENT_TOOL_NAMES = new Set(MANAGEMENT_TOOLS.map((tool) => tool.name))

export class AgentBridgeError extends Error {
  constructor(code, message) {
    super(message)
    this.name = "AgentBridgeError"
    this.code = code
  }
}

export function parseAllowedOrigins(appOrigin = process.env.UNDERLEAF_APP_ORIGIN) {
  const origins = new Set(DEFAULT_ALLOWED_ORIGINS)
  if (!appOrigin) return origins

  let url
  try {
    url = new URL(appOrigin)
  } catch {
    throw new Error("UNDERLEAF_APP_ORIGIN must be one explicit http:// or https:// origin URL")
  }
  if (!["http:", "https:"].includes(url.protocol)
    || url.username
    || url.password
    || (url.pathname !== "/" && url.pathname !== "")
    || url.search
    || url.hash) {
    throw new Error("UNDERLEAF_APP_ORIGIN must be an explicit origin without credentials, path, query, or fragment")
  }
  origins.add(url.origin)
  return origins
}

export function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function serialize(value, maxBytes = MAX_MESSAGE_BYTES) {
  let text
  try {
    text = JSON.stringify(value)
  } catch {
    throw new AgentBridgeError("INVALID_MESSAGE", "The bridge message is not JSON serializable")
  }
  if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new AgentBridgeError("MESSAGE_TOO_LARGE", "The bridge message exceeds " + maxBytes + " bytes")
  }
  return text
}

export function validateToolDefinitions(value) {
  if (!Array.isArray(value) || value.length > MAX_TOOLS) {
    throw new AgentBridgeError("INVALID_TOOLS", "Tool definitions must be an array of at most " + MAX_TOOLS + " items")
  }
  const names = new Set()
  for (const [index, tool] of value.entries()) {
    if (!isRecord(tool)
      || typeof tool.name !== "string"
      || !/^[A-Za-z0-9_.-]{1,128}$/.test(tool.name)
      || typeof tool.description !== "string"
      || tool.description.length > 4_000
      || !isRecord(tool.inputSchema)
      || tool.inputSchema.type !== "object"
      || !isRecord(tool.annotations)
      || typeof tool.annotations.readOnlyHint !== "boolean"
      || ["destructiveHint", "idempotentHint", "openWorldHint"].some((key) =>
        tool.annotations[key] !== undefined && typeof tool.annotations[key] !== "boolean")) {
      throw new AgentBridgeError("INVALID_TOOLS", "Tool definition " + (index + 1) + " is malformed")
    }
    if (MANAGEMENT_TOOL_NAMES.has(tool.name)) {
      throw new AgentBridgeError("INVALID_TOOLS", "The tool name " + tool.name + " is reserved by the Underleaf bridge")
    }
    if (names.has(tool.name)) throw new AgentBridgeError("INVALID_TOOLS", "Duplicate tool name: " + tool.name)
    names.add(tool.name)
  }
  serialize(value, MAX_TOOL_DEFINITIONS_BYTES)
  return value
}

export function parseMessage(data, isBinary) {
  if (isBinary) throw new AgentBridgeError("INVALID_MESSAGE", "Only JSON text messages are supported")
  const text = Buffer.isBuffer(data) ? data.toString("utf8") : String(data)
  if (Buffer.byteLength(text, "utf8") > MAX_MESSAGE_BYTES) {
    throw new AgentBridgeError("MESSAGE_TOO_LARGE", "The bridge message exceeds " + MAX_MESSAGE_BYTES + " bytes")
  }
  let message
  try {
    message = JSON.parse(text)
  } catch {
    throw new AgentBridgeError("INVALID_MESSAGE", "The bridge received malformed JSON")
  }
  if (!isRecord(message) || typeof message.type !== "string") {
    throw new AgentBridgeError("INVALID_MESSAGE", "The bridge message must be a JSON object with a type")
  }
  return message
}

export function closeReason(error) {
  return Buffer.from(String(error?.message ?? "The bridge rejected this connection").slice(0, 120))
}

export function rejectUpgrade(socket, status, code, message) {
  const body = code + ": " + message
  socket.end("HTTP/1.1 " + status + "\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: " + Buffer.byteLength(body) + "\r\n\r\n" + body)
}

export function hostIsLocal(hostHeader, port) {
  if (typeof hostHeader !== "string" || hostHeader.length > 255) return false
  let url
  try {
    url = new URL("http://" + hostHeader)
  } catch {
    return false
  }
  return !url.username
    && !url.password
    && ["127.0.0.1", "localhost"].includes(url.hostname.toLowerCase())
    && url.port === String(port)
    && url.pathname === "/"
}

export function browserStatus(code, message) {
  return { type: "status", code, message }
}

export function validatePageInfo(value) {
  if (!isRecord(value)) return { url: "", title: "" }
  let pageUrl = ""
  if (typeof value.url === "string" && value.url.length <= 4_096) {
    try {
      const url = new URL(value.url)
      if (["http:", "https:"].includes(url.protocol)
        && !url.username
        && !url.password) {
        const draft = url.searchParams.get("draft")
        const draftQuery = draft && draft.length <= 512 ? "?draft=" + encodeURIComponent(draft) : ""
        pageUrl = url.origin + url.pathname + draftQuery
      }
    } catch {}
  }
  const title = typeof value.title === "string"
    ? value.title.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 200)
    : ""
  return { url: pageUrl, title }
}

export function applyBrowserToolUpdate(tab, message) {
  if (message.page !== undefined) tab.page = validatePageInfo(message.page)
  tab.tools = validateToolDefinitions(message.tools)
}

export function selectionError(state) {
  if (state.selectionRequired) {
    return new AgentBridgeError("AMBIGUOUS", "More than one Underleaf tab is connected. Call listUnderleafTabs, then selectUnderleafTab with the intended tabId.")
  }
  if (state.selectedTabId) {
    return new AgentBridgeError("SELECTED_TAB_DISCONNECTED", "The selected Underleaf tab is disconnected. Call listUnderleafTabs and select a connected tab explicitly.")
  }
  if (state.connectedTabCount > 0) {
    return new AgentBridgeError("AMBIGUOUS", "Choose an Underleaf tab with selectUnderleafTab before using app tools.")
  }
  return new AgentBridgeError("NO_BROWSER", "No Underleaf tab is connected to this local agent bridge")
}
