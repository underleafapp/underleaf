import { DatabaseSync } from "node:sqlite"
import type { SQLInputValue } from "node:sqlite"
import { readFileSync } from "node:fs"

interface BoundStatement {
  readonly sql: string
  values: SQLInputValue[]
  bind(...values: SQLInputValue[]): BoundStatement
}

interface SQLiteResult {
  results: unknown[]
  meta: { changes: number }
}

/** Small D1 adapter for integration tests that execute the real SQLite schema. */
export function createSqliteD1(schemaPaths: readonly (string | URL)[]): {
  sql: DatabaseSync
  db: D1Database
  close(): void
} {
  const sql = new DatabaseSync(":memory:")
  for (const path of schemaPaths) sql.exec(readFileSync(path, "utf8"))

  const prepare = (query: string): BoundStatement & {
    first<T = unknown>(): Promise<T | null>
    all<T = unknown>(): Promise<{ results: T[] }>
    run(): Promise<{ meta: { changes: number } }>
  } => {
    const statement: BoundStatement & {
      first<T = unknown>(): Promise<T | null>
      all<T = unknown>(): Promise<{ results: T[] }>
      run(): Promise<{ meta: { changes: number } }>
    } = {
      sql: query,
      values: [],
      bind(...values) {
        this.values = values
        return this
      },
      async first<T>() {
        return (sql.prepare(this.sql).get(...this.values) as T | undefined) ?? null
      },
      async all<T>() {
        return { results: sql.prepare(this.sql).all(...this.values) as T[] }
      },
      async run() {
        const result = sql.prepare(this.sql).run(...this.values)
        return { meta: { changes: Number(result.changes) } }
      },
    }
    return statement
  }

  const db = {
    prepare,
    async batch(statements: BoundStatement[]): Promise<SQLiteResult[]> {
      sql.exec("BEGIN IMMEDIATE")
      try {
        const results = statements.map((statement) => {
          const rows = sql.prepare(statement.sql).all(...statement.values)
          const changes = Number(sql.prepare("SELECT changes() AS count").get()?.count ?? 0)
          return { results: rows, meta: { changes } }
        })
        sql.exec("COMMIT")
        return results
      } catch (error) {
        sql.exec("ROLLBACK")
        throw error
      }
    },
  }

  return { sql, db: db as unknown as D1Database, close: () => sql.close() }
}
