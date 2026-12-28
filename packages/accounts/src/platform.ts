/**
 * The few Cloudflare bindings the accounts and sharing API uses, typed by hand so the package needs no Workers types.
 * The site's Worker passes D1 and Workers KV; the tests pass SQLite and a map.
 */

export interface D1Result<T = unknown> {
  results: T[]
  meta: { changes?: number }
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run(): Promise<D1Result>
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>
}

export interface KVNamespace {
  get(key: string): Promise<string | null>
  put(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
}

export interface Env {
  DB: D1Database
  SHARE_COPIES: KVNamespace
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  /** Where Google sends people back: https://underleaf.xyz/api/auth/callback. */
  GOOGLE_REDIRECT_URI?: string
}

/** Calls to Google, replaced in tests. */
export interface Network {
  fetch(input: string, init?: RequestInit): Promise<Response>
}
