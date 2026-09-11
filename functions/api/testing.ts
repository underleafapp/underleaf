import { app } from "./[[route]]"
import type { ApiBindings } from "./types/hono"
import type { User } from "./utils/auth"

export interface ApiTestApp {
  app: typeof app
  env: ApiBindings
  request(input: RequestInfo | URL, init?: RequestInit, env?: Partial<ApiBindings>): Promise<Response>
  authenticatedRequest(input: RequestInfo | URL, init?: RequestInit, env?: Partial<ApiBindings>): Promise<Response>
}

/**
 * Canonical user fixture for route tests. Keeping all required row fields here
 * prevents tests from weakening the auth boundary with partial `as any`
 * users. Overrides are intentionally shallow so a test has to name the field
 * it is changing.
 */
export function createTestUser(overrides: Partial<User> = {}): User {
  return {
    id: "user-test",
    email: "user@example.test",
    name: "Test User",
    avatar_url: null,
    plan: "free",
    dodo_customer_id: null,
    created_at: 1_700_000_000_000,
    updated_at: 1_700_000_000_000,
    whitelisted: 0,
    invited_by: null,
    onboarding_completed_at: null,
    ...overrides,
  }
}

/** A typed provider transport fixture for async-iterable SDK responses. */
export function createProviderStream<T>(chunks: readonly T[]): AsyncIterable<T> {
  return (async function* stream() {
    yield* chunks
  })()
}

/** A small deterministic D1 fake suitable for route-boundary tests. */
export function createFakeD1(): D1Database {
  const statement = {
    bind: () => statement,
    first: async () => null,
    run: async () => ({ success: true, results: [], meta: { changes: 1, duration: 0, last_row_id: 0, rows_read: 0, rows_written: 0, changed_db: true, size_after: 0 } }),
    all: async () => ({ success: true, results: [], meta: { changes: 0, duration: 0, last_row_id: 0, rows_read: 0, rows_written: 0, changed_db: false, size_after: 0 } }),
    raw: async () => [[], ...[]],
  }
  return {
    prepare: () => statement,
    batch: async () => [],
    exec: async () => ({ count: 0, duration: 0 }),
    withSession: () => ({ prepare: () => statement, batch: async () => [], getBookmark: () => null }),
    dump: async () => new ArrayBuffer(0),
  } as unknown as D1Database
}

/** A KV fake whose state is local to one test app. */
export function createFakeKV(): KVNamespace {
  const values = new Map<string, string>()
  const fake = {
    get: async (key: string) => values.get(key) ?? null,
    getWithMetadata: async (key: string) => ({ value: values.get(key) ?? null, metadata: null, cacheStatus: null }),
    put: async (key: string, value: string | ArrayBuffer | ArrayBufferView | ReadableStream) => {
      values.set(key, typeof value === "string" ? value : "")
    },
    delete: async (key: string) => { values.delete(key) },
    list: async () => ({ keys: [], list_complete: true, cacheStatus: null }),
  }
  return fake as unknown as KVNamespace
}

/** Minimal R2 fake for upload/draft route tests. */
export function createFakeR2(): R2Bucket {
  const objects = new Map<string, string>()
  const fake = {
    head: async (key: string) => objects.has(key) ? { key, size: objects.get(key)?.length ?? 0 } : null,
    get: async (key: string) => objects.has(key) ? { key, text: async () => objects.get(key) ?? "", body: null } : null,
    put: async (key: string, value: string) => {
      objects.set(key, value)
      return { key, size: value.length }
    },
    delete: async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key)
    },
    list: async () => ({ objects: [], truncated: false, delimitedPrefixes: [] }),
  }
  return fake as unknown as R2Bucket
}

/** Build the minimum complete edge environment used by API route tests. */
export function createTestEnv(overrides: Partial<ApiBindings> = {}): ApiBindings {
  return {
    DB: createFakeD1(),
    AGENT_SESSIONS: createFakeKV(),
    APP_ENV: "test",
    ...overrides,
  }
}

/**
 * Build a complete-enough Worker environment and request helper. Tests can
 * override only the binding they exercise instead of casting fake contexts.
 */
export function createApiTestApp(overrides: Partial<ApiBindings> = {}): ApiTestApp {
  const env = createTestEnv(overrides)
  return {
    app,
    env,
    request: async (input, init, requestEnv = {}) => await app.request(input, init, { ...env, ...requestEnv }),
    authenticatedRequest: async (input, init = {}, requestEnv = {}) => {
      const headers = new Headers(init.headers)
      if (!headers.has("Cookie")) headers.set("Cookie", "__session=test-session")
      return await app.request(input, { ...init, headers }, { ...env, ...requestEnv })
    },
  }
}
