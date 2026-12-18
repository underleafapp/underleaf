import { spawn } from "node:child_process"
import { createInterface } from "node:readline"
import { once } from "node:events"

export class McpSession {
  #child
  #pending = new Map()
  #id = 0
  #closed

  constructor(binary, args, env) {
    this.#child = spawn(binary, args, { env, stdio: ["pipe", "pipe", "inherit"] })
    const fail = (error) => {
      this.#closed = error
      for (const { reject } of this.#pending.values()) reject(error)
    }
    this.#child.once("error", fail)
    this.#child.stdin.on("error", fail)
    this.#child.once("exit", (code, signal) => fail(new Error(`Underleaf MCP exited (${code ?? signal}).`)))
    createInterface({ input: this.#child.stdout }).on("line", (line) => {
      try {
        const message = JSON.parse(line)
        const reply = this.#pending.get(message.id)
        if (message.error) reply?.reject(new Error(message.error.message))
        else reply?.resolve(message.result)
      } catch (error) {
        fail(error)
      }
    })
  }

  #send(message) {
    this.#child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)
  }

  async request(method, params) {
    if (this.#closed) throw this.#closed
    const id = ++this.#id
    let timeout
    try {
      return await new Promise((resolve, reject) => {
        this.#pending.set(id, { resolve, reject })
        timeout = setTimeout(() => reject(new Error(`MCP ${method} timed out.`)), 150_000)
        this.#send({ method, params, id })
      })
    } finally {
      clearTimeout(timeout)
      this.#pending.delete(id)
    }
  }

  async start() {
    const server = await this.request("initialize", {
      protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "underleaf-agent-quality", version: "1" },
    })
    this.#send({ method: "notifications/initialized" })
    return server
  }

  call(name, input) {
    return this.request("tools/call", { name, arguments: input })
  }

  async close() {
    if (this.#closed) return
    this.#child.kill()
    await once(this.#child, "exit")
  }
}
