/**
 * The few Cloudflare bindings the accounts and sharing API uses, typed by hand so the package needs no Workers types.
 * The site's Worker passes the real D1 database and R2 bucket; the tests pass SQLite and a map.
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

export interface R2ObjectBody {
  text(): Promise<string>
}

export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>
  put(key: string, value: string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>
  delete(key: string): Promise<void>
}

export interface Env {
  DB: D1Database
  SHARES: R2Bucket
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  /** Where Google sends people back: https://underleaf.xyz/api/auth/callback. */
  GOOGLE_REDIRECT_URI?: string
  /** The site's own address for links (defaults to the request's). */
  PUBLIC_URL?: string
}

/** Calls to Google, replaced in tests. */
export interface Network {
  fetch(input: string, init?: RequestInit): Promise<Response>
}
