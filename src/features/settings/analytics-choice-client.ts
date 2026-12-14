import { desktopApp } from "@/lib/desktop-app"

export interface AnalyticsChoice { enabled: boolean; locked: boolean }

const unavailable = () => Promise.reject(new Error("Usage analytics are chosen in the desktop app."))

/** The usage-analytics choice the app keeps in its settings file (the engine's `telemetry_status`). */
export const readAnalyticsChoice = (): Promise<AnalyticsChoice> => desktopApp()?.analytics?.get() ?? unavailable()

export const saveAnalyticsChoice = (enabled: boolean): Promise<AnalyticsChoice> => desktopApp()?.analytics?.set(enabled) ?? unavailable()
