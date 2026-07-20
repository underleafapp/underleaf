import { isRateLimited } from "./utils/rate-limit"
import type { Logger } from "./utils/logger"

interface Env {
  AGENT_SESSIONS: KVNamespace
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { request, env } = context
  
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60) },
    })
  }

  const startTime = Date.now();
  try {
    logger.info("Fetching Google AI API...");
    const googleRes = await fetch("https://generativelanguage.googleapis.com/");
    const googleStatus = googleRes.status;
    
    logger.info("Fetching Groq API...");
    const groqRes = await fetch("https://api.groq.com/");
    const groqStatus = groqRes.status;

    const duration = Date.now() - startTime;
    logger.info("Fetch successful", { googleStatus, groqStatus, duration });

    return new Response(JSON.stringify({
      googleStatus,
      groqStatus,
      duration,
      message: "Outbound fetch works!"
    }), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err: any) {
    logger.error("Fetch failed", { error: err instanceof Error ? err.stack || err.message : String(err) });
    return new Response(JSON.stringify({
      error: "Fetch test failed"
    }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  }
}
