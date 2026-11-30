export type LogLevel = "debug" | "info" | "warn" | "error"

/**
 * Console logging for development builds. There is no log server: the
 * website is static hosting and the local editor server has no log route,
 * so errors reach Sentry through `report-error.ts` instead.
 */
class ClientLogger {
  private write(level: LogLevel, message: string, context?: Record<string, unknown>) {
    if (!import.meta.env.DEV) return
    const prefix = `[${level.toUpperCase()}]`
    const suffix = context && Object.keys(context).length > 0 ? ` ${JSON.stringify(context)}` : ""
    switch (level) {
      case "error":
        console.error(`${prefix} ${message}${suffix}`)
        break
      case "warn":
        console.warn(`${prefix} ${message}${suffix}`)
        break
      default:
        console.log(`${prefix} ${message}${suffix}`)
    }
  }

  debug(message: string, context?: Record<string, unknown>) {
    this.write("debug", message, context)
  }

  info(message: string, context?: Record<string, unknown>) {
    this.write("info", message, context)
  }

  warn(message: string, context?: Record<string, unknown>) {
    this.write("warn", message, context)
  }

  error(message: string, context?: Record<string, unknown>) {
    this.write("error", message, context)
  }
}

export const logger = new ClientLogger()
