import type { CoreEnv } from "./types/environment"

type Env = CoreEnv

export const onRequest: PagesFunction<Env> = async (context) => {
  const env = context.env.APP_ENV || "development"

  const body = {
    status: "ok",
    name: "underleaf",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
    environment: env,
    uptime: performance.now(),
  }

  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  })
}
