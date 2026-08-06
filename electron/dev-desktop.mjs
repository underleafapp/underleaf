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
    const hosts = ["127.0.0.1", "::1"]
    const tryConnect = () => {
      let pending = hosts.length
      let done = false
      const succeed = () => {
        if (!done) {
          done = true
          resolve()
        }
      }
      const fail = () => {
        pending -= 1
        if (pending === 0 && !done) {
          if (Date.now() > deadline) reject(new Error(`port ${port} did not open in time`))
          else setTimeout(tryConnect, 250)
        }
      }
      for (const host of hosts) {
        const socket = net.connect({ port, host })
        socket.once("connect", () => {
          socket.destroy()
          succeed()
        })
        socket.once("error", () => {
          socket.destroy()
          fail()
        })
      }
    }
    tryConnect()
  })
}

async function main() {
  await killPort(VITE_PORT)
  await killPort(API_PORT)

  await new Promise((resolve, reject) => {
    const build = spawn("bun", ["run", "build:electron"], { stdio: "inherit", env: process.env })
    build.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`build:electron exited with code ${code}`))))
  })

  const vite = spawn(`${BIN_DIR}vite`, [], { stdio: "inherit", env: process.env })
  const wrangler = spawn(`${BIN_DIR}wrangler`, ["pages", "dev"], { stdio: "inherit", env: process.env })

  let electron
  const stop = (code = 0) => {
    electron?.kill()
    wrangler.kill()
    vite.kill()
    process.exit(code)
  }

  process.on("SIGINT", () => stop(0))
  process.on("SIGTERM", () => stop(0))

  try {
    await waitForPort(VITE_PORT)
    await waitForPort(API_PORT)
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
