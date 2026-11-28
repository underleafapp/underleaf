import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { setTelemetryEnabled, telemetryStatus } from "./settings"

let directory: string
beforeEach(async () => { directory = await mkdtemp(path.join(tmpdir(), "underleaf-telemetry-")) })
afterEach(async () => { await rm(directory, { recursive: true, force: true }) })

describe("telemetry settings", () => {
  it("is on by default with one stable install id, and shows the notice once", async () => {
    const first = await telemetryStatus(directory, {})
    expect(first).toMatchObject({ enabled: true, source: "default", showNotice: true })
    const second = await telemetryStatus(directory, {})
    expect(second).toMatchObject({ enabled: true, source: "settings", showNotice: false, installId: first.installId })
  })

  it("keeps the choice and the install id when turned off", async () => {
    const before = await telemetryStatus(directory, {})
    const off = await setTelemetryEnabled(directory, false, {})
    expect(off).toMatchObject({ enabled: false, installId: before.installId })
    expect(JSON.parse(await readFile(off.file, "utf8")).enabled).toBe(false)
  })

  it("lets DO_NOT_TRACK, UNDERLEAF_TELEMETRY and CI override the saved choice", async () => {
    expect(await telemetryStatus(directory, { DO_NOT_TRACK: "1" })).toMatchObject({ enabled: false, source: "environment", showNotice: false })
    expect((await telemetryStatus(directory, { UNDERLEAF_TELEMETRY: "0" })).enabled).toBe(false)
    expect((await telemetryStatus(directory, { CI: "true" })).enabled).toBe(false)
    await setTelemetryEnabled(directory, false, {})
    expect((await telemetryStatus(directory, { UNDERLEAF_TELEMETRY: "1" })).enabled).toBe(true)
    expect((await telemetryStatus(directory, { DO_NOT_TRACK: "0" })).enabled).toBe(false)
  })
})
