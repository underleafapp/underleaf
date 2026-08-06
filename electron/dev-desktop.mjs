import { spawn, exec } from "node:child_process"
import net from "node:net"

const VITE_PORT = 5173
const API_PORT = 8788
const RENDERER_URL = `http://localhost:${VITE_PORT}`
const BIN_DIR = new URL("../node_modules/.bin/", import.meta.url).pathname

function killPort(port) {
  return new Promise((resolve) => {
    exec(`lsof -ti :${port}`, (err, stdout) => {
      if (err || !stdout.trim()) return resolve()
      const pids = stdout.trim().split(/\s+/)
      exec(`kill -9 ${pids.join(" ")}`, () => resolve())
    })
  })
}

function waitForPort(port, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs
    const tryConnect = () => {
      const socket = net.connect({ port, host: "127.0.0.1" })
      socket.once("connect", () => {
        socket.destroy()
        resolve()
      })
      socket.once("error", () => {
        socket.destroy()
        if (Date.now() > deadline) reject(new Error(`port ${port} did not open in time`))
        else setTimeout(tryConnect, 250)
      })
    }
    tryConnect()
  })
}

async function main() {
  await killPort(VITE_PORT)
  await killPort(API_PORT)

  const vite = spawn(`${BIN_DIR}vite`, [], { stdio: "inherit", env: process.env })

  let electron
  const stop = (code = 0) => {
    electron?.kill()
    vite.kill()
    process.exit(code)
  }

  process.on("SIGINT", () => stop(0))
  process.on("SIGTERM", () => stop(0))

  try {
    await waitForPort(VITE_PORT)
    electron = spawn(
      `${BIN_DIR}electron`,
      ["."],
      { stdio: "inherit", env: { ...process.env, ELECTRON_RENDERER_URL: RENDERER_URL } },
    )
    electron.on("exit", (code) => stop(code ?? 0))
  } catch (err) {
    console.error(`[dev:desktop] ${err.message}`)
    stop(1)
  }
}

main()
