/** Small D1 helpers shared by domain repositories. This deliberately leaves
 * query text and binding decisions with each repository instead of becoming
 * an ORM or query builder. */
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
  const result = await statement.all<unknown>()
  return mapD1Rows(result.results, parse)
}
