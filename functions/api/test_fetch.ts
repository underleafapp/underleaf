import { isRateLimited } from "./utils/rate-limit"

interface Env {
  AGENT_SESSIONS: KVNamespace
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context
  
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60) },
    })
  }

  console.log("--> ENTERED test_fetch endpoint");
  const startTime = Date.now();
  try {
    console.log("--> Fetching Google AI API...");
    const googleRes = await fetch("https://generativelanguage.googleapis.com/");
    const googleStatus = googleRes.status;
    
    console.log("--> Fetching Groq API...");
    const groqRes = await fetch("https://api.groq.com/");
    const groqStatus = groqRes.status;

    const duration = Date.now() - startTime;
    console.log("--> Fetch successful!", { googleStatus, groqStatus, duration });

    return new Response(JSON.stringify({
      googleStatus,
      groqStatus,
      duration,
      message: "Outbound fetch works!"
    }), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err: any) {
    console.error("--> Fetch failed:", err.stack || err.message || err);
    return new Response(JSON.stringify({
      error: err.message,
      stack: err.stack
    }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  }
}
