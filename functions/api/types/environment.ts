/**
 * Cloudflare bindings shared by Pages Functions.
 *
 * Keep these interfaces deliberately composable. An endpoint should describe
 * only the bindings it actually needs by intersecting the small capability
 * interfaces below instead of redeclaring a structurally identical Env type.
 */
export interface CoreEnv {
  APP_ENV?: string
  AXIOM_DATASET?: string
  AXIOM_API_TOKEN?: string
  AXIOM_API_URL?: string
  FRONTEND_URL?: string
}

export interface DatabaseEnv {
  DB: D1Database
}

export interface SessionStoreEnv {
  AGENT_SESSIONS: KVNamespace
}

export interface OptionalObjectStorageEnv {
  DATA_BUCKET?: R2Bucket
}

export interface ObjectStorageEnv {
  DATA_BUCKET: R2Bucket
}

export interface DraftRateLimitEnv {
  RATE_LIMITER_DRAFTS?: import("../utils/rate-limit").CloudflareRateLimiter
}

export interface AiEnv {
  GROQ_API_KEY?: string
  GEMINI_API_KEY?: string
  GEMINI_API_KEYS?: string
  OPENAI_API_KEY?: string
  OPENAI_API_KEYS?: string
  DEEPSEEK_API_KEY?: string
  DEEPSEEK_API_KEYS?: string
  OPENAI_MODEL_CHEAP?: string
  OPENAI_MODEL_DEFAULT?: string
  GEMINI_MODEL_DEFAULT?: string
  DEEPSEEK_MODEL_DEFAULT?: string
  OPENAI_MODELS?: string
  GEMINI_MODELS?: string
  DEEPSEEK_MODELS?: string
}

export interface GoogleAuthEnv {
  GOOGLE_CLIENT_ID: string
  GOOGLE_REDIRECT_URI: string
}

export interface GoogleOAuthSecretEnv extends GoogleAuthEnv {
  GOOGLE_CLIENT_SECRET: string
}

export interface AdminEnv {
  ADMIN_EMAILS?: string
  ADMIN_USER_IDS?: string
}

export interface PaymentsEnv {
  DODO_API_KEY: string
  DODO_ENVIRONMENT?: string
}

export interface CheckoutPaymentsEnv extends PaymentsEnv {
  DODO_USD_MONTHLY_PRODUCT_ID: string
}

export interface OptionalPaymentsEnv {
  DODO_API_KEY?: string
  DODO_ENVIRONMENT?: string
}

export interface WebhookEnv {
  DODO_WEBHOOK_SECRET: string
}

/** Common environment for a database-backed, authenticated API endpoint. */
export type ApiEnv = CoreEnv & DatabaseEnv

/** Environment used by the V2 sessions and agent persistence routes. */
export type SessionApiEnv = ApiEnv & SessionStoreEnv & OptionalObjectStorageEnv

/** Environment used by routes that persist canonical objects in R2. */
export type DraftApiEnv = ApiEnv & SessionStoreEnv & ObjectStorageEnv & DraftRateLimitEnv
