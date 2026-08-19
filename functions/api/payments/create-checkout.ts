import { getSessionUser } from "../utils/auth"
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

    const body = await request.json() as { plan?: string }
    const plan = body.plan

    if (plan !== "monthly") {
      return new Response(JSON.stringify({ error: "Invalid plan. Must be 'monthly'" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    const productId = env.DODO_USD_MONTHLY_PRODUCT_ID
    if (!productId) {
      return new Response(JSON.stringify({ error: `Product ID for ${plan} plan not configured` }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      })
    }

    const isTest = env.DODO_ENVIRONMENT === "test"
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
      subscription_data: {
        trial_period_days: 7,
      },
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
      customerParam = { email: user.email, name: user.name ?? user.email }
    }

    let dodoRes = await dodoFetch(customerParam)

    if (!dodoRes.ok && user.dodo_customer_id) {
      const errText = await dodoRes.text()
      let isStaleCustomer = false
      try {
        const err = JSON.parse(errText) as { code?: string; message?: string }
        isStaleCustomer = err.code === "NOT_FOUND" && err.message?.includes("Customer")
      } catch {
        isStaleCustomer = false
      }

      if (isStaleCustomer) {
        await env.DB.prepare("UPDATE users SET dodo_customer_id = NULL WHERE id = ?").bind(user.id).run()
        customerParam = { email: user.email, name: user.name ?? user.email }
        dodoRes = await dodoFetch(customerParam)
      }
    }

    if (!dodoRes.ok) {
      const errText = await dodoRes.text()
      logger.error("Dodo checkout creation failed", { status: dodoRes.status, error: errText })
      return new Response(JSON.stringify({ error: "Failed to create checkout session" }), {
        status: 502,
        headers: { "Content-Type": "application/json" },
      })
    }

    const data = await dodoRes.json() as { checkout_url?: string; session_id: string }

    return new Response(JSON.stringify({
      checkout_url: data.checkout_url,
      session_id: data.session_id,
    }), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    logger.error("payments/create-checkout failed", { error: err })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    })
  }
}
