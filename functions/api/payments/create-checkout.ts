import { getSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/cors"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  DODO_API_KEY: string
  DODO_USD_MONTHLY_PRODUCT_ID: string
  DODO_ENVIRONMENT?: string
  FRONTEND_URL?: string
}

const DODO_LIVE_API = "https://live.dodopayments.com"
const DODO_TEST_API = "https://test.dodopayments.com"
const INR_MANDATE_FLOOR_PAISE = 99_900

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const cors = getCorsHeaders(context.request.headers.get("Origin"))
  try {
    const { env, request } = context

    const result = await getSessionUser(request, env)
    if (!result) {
      return new Response(JSON.stringify({ error: "Not authenticated" }), {
        status: 401,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const user = result.user

    let plan: string | undefined
    try {
      const body = await request.json() as { plan?: string }
      plan = body?.plan
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    if (plan !== "monthly") {
      return new Response(JSON.stringify({ error: "Invalid plan. Must be 'monthly'" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    if (!env.DODO_API_KEY) {
      logger.error("DODO_API_KEY not configured")
      return new Response(JSON.stringify({ error: "Payment service not configured" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const productId = env.DODO_USD_MONTHLY_PRODUCT_ID
    if (!productId) {
      return new Response(JSON.stringify({ error: `Product ID for ${plan} plan not configured` }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    // Check if user already has an active subscription or is premium
    const activeSub = await env.DB.prepare(
      "SELECT id FROM subscriptions WHERE user_id = ? AND status = 'active' AND deleted_at IS NULL LIMIT 1"
    ).bind(user.id).first<{ id: string }>().catch(() => null)

    if (activeSub || user.plan === "premium") {
      return new Response(JSON.stringify({ error: "User already has an active premium subscription" }), {
        status: 409,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    // Check if user previously had a subscription to prevent free trial abuse
    const priorSub = await env.DB.prepare(
      "SELECT id FROM subscriptions WHERE user_id = ? LIMIT 1"
    ).bind(user.id).first<{ id: string }>().catch(() => null)
    const hasHadTrial = !!priorSub

    // Preserve the deployed `test_mode` spelling while accepting the shorter
    // spelling used by newer configuration. A test key sent to the live API
    // otherwise fails checkout creation (and can obscure configuration bugs).
    const isTest = env.DODO_ENVIRONMENT === "test" || env.DODO_ENVIRONMENT === "test_mode"
    const baseUrl = isTest ? DODO_TEST_API : DODO_LIVE_API
    const frontendUrl = env.FRONTEND_URL || `${new URL(request.url).protocol}//${new URL(request.url).host}`

    const buildCheckoutBody = (customer: Record<string, string>) => ({
      product_cart: [{ product_id: productId, quantity: 1 }],
      customer,
      // The Dodo product is priced in USD. Adaptive Pricing localizes the
      // checkout currency and payment methods from the customer's location.
      adaptive_currency_fees_inclusive: true,
      mandate_min_amount_inr_paise: INR_MANDATE_FLOOR_PAISE,
      minimal_address: true,
      return_url: `${frontendUrl}/settings?checkout=success`,
      cancel_url: `${frontendUrl}/settings?checkout=cancelled`,
      ...(hasHadTrial ? {} : { subscription_data: { trial_period_days: 7 } }),
      metadata: { user_id: user.id },
    })

    const dodoFetch = (customer: Record<string, string>) =>
      fetch(`${baseUrl}/checkouts`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.DODO_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildCheckoutBody(customer)),
      })

    let customerParam: Record<string, string>
    if (user.dodo_customer_id) {
      customerParam = { customer_id: user.dodo_customer_id }
    } else {
      const cleanName = user.name?.trim() || user.email
      customerParam = { email: user.email, name: cleanName }
    }

    let dodoRes = await dodoFetch(customerParam)

    if (!dodoRes.ok && user.dodo_customer_id) {
      const errText = await dodoRes.text()
      let isStaleCustomer = false
      try {
        const err = JSON.parse(errText) as { code?: string; message?: string }
        isStaleCustomer = err.code === "NOT_FOUND" && (err.message?.toLowerCase().includes("customer") ?? false)
      } catch {
        isStaleCustomer = false
      }

      if (isStaleCustomer) {
        const now = Date.now()
        await env.DB.prepare("UPDATE users SET dodo_customer_id = NULL, updated_at = ? WHERE id = ?").bind(now, user.id).run()
        const cleanName = user.name?.trim() || user.email
        customerParam = { email: user.email, name: cleanName }
        dodoRes = await dodoFetch(customerParam)
      } else {
        logger.error("Dodo checkout creation failed", { status: dodoRes.status, error: errText })
        return new Response(JSON.stringify({ error: "Failed to create checkout session" }), {
          status: 502,
          headers: { "Content-Type": "application/json", ...cors },
        })
      }
    }

    if (!dodoRes.ok) {
      const errText = await dodoRes.text()
      logger.error("Dodo checkout creation failed", { status: dodoRes.status, error: errText })
      return new Response(JSON.stringify({ error: "Failed to create checkout session" }), {
        status: 502,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const data = await dodoRes.json() as { checkout_url?: string; session_id: string }

    if (!data.checkout_url) {
      logger.error("Dodo checkout response missing checkout_url", { data })
      return new Response(JSON.stringify({ error: "Failed to create checkout session" }), {
        status: 502,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    return new Response(JSON.stringify({
      checkout_url: data.checkout_url,
      session_id: data.session_id,
    }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err) {
    logger.error("payments/create-checkout failed", { error: err })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}
