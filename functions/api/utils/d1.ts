import { DataAccessError } from "@underleaf/contracts/errors"

/**
 * One typed D1 adapter for API repositories. SQL remains explicit (D1 has no
 * portable ORM), while statement construction, row mapping, batching, and
 * transport error vocabulary are owned here instead of leaking into routes.
 */
export type D1RowParser<T> = (row: unknown) => T | null

export function mapD1Rows<T>(rows: readonly unknown[] | null | undefined, parse: D1RowParser<T>): T[] {
  const mapped: T[] = []
  for (const row of rows ?? []) {
    const value = parse(row)
    if (value !== null) mapped.push(value)
  }
  return mapped
}

export async function allD1<T>(statement: D1PreparedStatement, parse: D1RowParser<T>): Promise<T[]> {
  try {
    const result = await statement.all<unknown>()
    return mapD1Rows(result.results, parse)
  } catch (error) {
    throw new DataAccessError("Database read failed", { cause: error, retryable: true })
  }
}

export interface D1Query {
  sql: string
  bindings?: readonly unknown[]
}

export class D1Repository {
  constructor(protected readonly db: D1Database) {}

  protected statement(query: D1Query): D1PreparedStatement {
    return query.bindings && query.bindings.length > 0
      ? this.db.prepare(query.sql).bind(...query.bindings)
      : this.db.prepare(query.sql)
  }

  protected async many<T>(query: D1Query, parse: D1RowParser<T>): Promise<T[]> {
    return allD1(this.statement(query), parse)
  }

  protected async first<T>(query: D1Query, parse: D1RowParser<T>): Promise<T | null> {
    try {
      const value = await this.statement(query).first<unknown>()
      return value === null ? null : parse(value)
    } catch (error) {
      throw new DataAccessError("Database read failed", { cause: error, retryable: true })
    }
  }

  protected async run(query: D1Query): Promise<D1Result> {
    try {
      return await this.statement(query).run()
    } catch (error) {
      throw new DataAccessError("Database write failed", { cause: error, retryable: true })
    }
  }

  protected async batch(queries: readonly D1Query[]): Promise<D1Result[]> {
    try {
      return await this.db.batch(queries.map((query) => this.statement(query)))
    } catch (error) {
      throw new DataAccessError("Database transaction failed", { cause: error, retryable: true })
    }
  }
}
