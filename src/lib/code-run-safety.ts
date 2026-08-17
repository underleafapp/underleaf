export interface RunConfirmation {
  confirm: boolean
  reasons: string[]
}

const RISKY_PATTERNS: Array<{ reason: string; pattern: RegExp }> = [
  { reason: "recursive deletion (rm -rf)", pattern: /\brm\s+-[a-zA-Z]*[rf][a-zA-Z]*\b/ },
  { reason: "elevated privileges (sudo)", pattern: /\bsudo\b/ },
  { reason: "piping a download into a shell", pattern: /\b(curl|wget)\b[\s\S]*?\|\s*(sudo\s+)?(ba|z|da|fi)?sh\b/ },
  { reason: "deleting files (os.remove)", pattern: /\bos\.remove\s*\(/ },
  { reason: "deleting directories (shutil.rmtree)", pattern: /\bshutil\.rmtree\s*\(/ },
]

/**
 * Decides whether running a code block should ask the user for confirmation
 * first. Shell scripts always confirm (they run with the user's full
 * privileges); other languages confirm when the code matches a known risky
 * pattern. This is a prompt-injection / foot-gun guard, not a sandbox.
 */
export function shouldConfirmRun(language: string, code: string): RunConfirmation {
  const reasons: string[] = []
  if (language === "bash" || language === "sh" || language === "shell") {
    reasons.push("it runs as a shell script with your account's permissions")
  }
  for (const { reason, pattern } of RISKY_PATTERNS) {
    if (pattern.test(code)) reasons.push(reason)
  }
  return { confirm: reasons.length > 0, reasons }
}
