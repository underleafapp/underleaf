import { spawnSync } from "node:child_process"

const target = process.argv[2]
const validTargets = new Set(["--local", "--preview", "--remote"])

if (!validTargets.has(target) || process.argv.length !== 3) {
  console.error("Usage: bun run d1:verify:subscription-lifecycle -- <--local|--preview|--remote>")
  process.exit(2)
}

function runWrangler(args) {
  const result = spawnSync("wrangler", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  })

  if (result.error) throw result.error
  if (result.status !== 0) {
    process.stderr.write(result.stderr)
    process.stdout.write(result.stdout)
    process.exit(result.status ?? 1)
  }

  return result.stdout
}

// This verifier deliberately has no apply path. Requiring an explicit target
// prevents a production check from being accidentally run against the preview
// database (or vice versa).
const pendingMigrations = runWrangler(["d1", "migrations", "list", "DB", target])
if (pendingMigrations.includes("039_subscription_indexes.sql")) {
  console.error(`Migration 039 is unapplied for ${target}; apply it before deploying the subscription lifecycle changes.`)
  process.exit(1)
}

const indexQuery = `
  SELECT name, sql
  FROM sqlite_master
  WHERE type = 'index'
    AND name IN (
      'idx_subscriptions_user_lookup',
      'idx_subscriptions_status',
      'idx_users_dodo_customer_id',
      'idx_idempotency_keys_status_updated'
    )
  ORDER BY name
`

const rawResult = runWrangler([
  "d1",
  "execute",
  "DB",
  target,
  "--command",
  indexQuery,
  "--json",
])

let rows
try {
  rows = JSON.parse(rawResult).flatMap((result) => result.results ?? [])
} catch {
  console.error("Could not read the D1 index verification result.")
  process.exit(1)
}

const expectedIndexes = new Map([
  ["idx_subscriptions_user_lookup", /ON subscriptions\s*\(user_id,\s*deleted_at,\s*created_at DESC\)/i],
  ["idx_subscriptions_status", /ON subscriptions\s*\(status\)/i],
  ["idx_users_dodo_customer_id", /ON users\s*\(dodo_customer_id\)\s*WHERE dodo_customer_id IS NOT NULL/i],
  ["idx_idempotency_keys_status_updated", /ON idempotency_keys\s*\(status,\s*updated_at\)/i],
])

const missingOrMismatched = [...expectedIndexes].flatMap(([name, definition]) => {
  const row = rows.find((candidate) => candidate.name === name)
  return row?.sql && definition.test(row.sql) ? [] : [name]
})

if (missingOrMismatched.length > 0) {
  console.error(`Migration 039 verification failed for ${target}: ${missingOrMismatched.join(", ")}`)
  process.exit(1)
}

console.log(`Migration 039 and its subscription lifecycle indexes are verified for ${target}.`)
