import type { CoreEnv } from "./types/environment"
import { readWorkerConfig } from "./runtime-config"

type Env = CoreEnv

export const onRequest: PagesFunction<Env> = async (context) => {
  const config = readWorkerConfig({
    APP_ENV: context.env.APP_ENV,
    FRONTEND_URL: context.env.FRONTEND_URL,
  })

  const body = {
    status: "ok",
    name: "underleaf",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
    environment: config.environment,
    uptime: performance.now(),
  }

  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  })
}
