import { getSessionUser } from "../utils/auth"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  DODO_API_KEY: string
  DODO_ENVIRONMENT?: string
  FRONTEND_URL?: string
}

const DODO_LIVE_API = "https://live.dodopayments.com"
const DODO_TEST_API = "https://test.dodopayments.com"

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  try {
    const { env, request } = context

    const result = await getSessionUser(request, env)
    if (!result) {
      return new Response(JSON.stringify({ error: "Not authenticated" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    }

    const user = result.user
    let dodoCustomerId: string | null = user.dodo_customer_id || null

    if (!dodoCustomerId) {
      const sub = await env.DB.prepare(
        "SELECT dodo_customer_id FROM subscriptions WHERE user_id = ? AND dodo_customer_id IS NOT NULL AND dodo_customer_id != '' LIMIT 1"
      ).bind(user.id).first<{ dodo_customer_id: string }>()
      dodoCustomerId = sub?.dodo_customer_id || null
    }

    if (!dodoCustomerId) {
      // Look up the customer from Dodo API by email
      const isTest = env.DODO_ENVIRONMENT === "test"
      const baseUrl = isTest ? DODO_TEST_API : DODO_LIVE_API

      const listRes = await fetch(
        `${baseUrl}/customers?email=${encodeURIComponent(user.email)}&limit=1`,
        {
          headers: { "Authorization": `Bearer ${env.DODO_API_KEY}` },
        },
      )

      if (listRes.ok) {
        const list = await listRes.json() as { items?: { customer_id: string }[] }
        if (list.items?.length) {
          dodoCustomerId = list.items[0].customer_id

          // Save for next time
          await env.DB.prepare(
            "UPDATE users SET dodo_customer_id = ?, updated_at = ? WHERE id = ?"
          ).bind(dodoCustomerId, Date.now(), user.id).run().catch((err) => {
            logger.warn("Failed to save dodo_customer_id", { error: err instanceof Error ? err.message : String(err) })
          })
        }
      }
    }

    if (!dodoCustomerId) {
      return new Response(JSON.stringify({ error: "No Dodo customer ID found" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    const isTest = env.DODO_ENVIRONMENT === "test"
    const baseUrl = isTest ? DODO_TEST_API : DODO_LIVE_API
    const frontendUrl = env.FRONTEND_URL || `${new URL(request.url).protocol}//${new URL(request.url).host}`

    const dodoRes = await fetch(
      `${baseUrl}/customers/${dodoCustomerId}/customer-portal/session?return_url=${encodeURIComponent(frontendUrl)}`,
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.DODO_API_KEY}`,
        },
      },
    )

    if (!dodoRes.ok) {
      const errText = await dodoRes.text()
      logger.error("Dodo portal session failed", { status: dodoRes.status, error: errText })
      return new Response(JSON.stringify({ error: "Failed to create portal session" }), {
        status: 502,
        headers: { "Content-Type": "application/json" },
      })
    }

    const data = await dodoRes.json() as { link: string }

    return new Response(JSON.stringify({ portal_url: data.link }), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    logger.error("payments/portal failed", { error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    })
  }
}
