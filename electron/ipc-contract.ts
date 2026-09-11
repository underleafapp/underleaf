/**
 * Electron-facing entry point for the shared renderer/main IPC contract.
 * The schemas live under src/lib so the renderer can consume the same runtime
 * definitions without importing an Electron-only module.
 */
export * from "../src/lib/desktop-contract.ts"
