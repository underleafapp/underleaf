import { readFileSync } from "node:fs"
import path from "node:path"
import { BaseSequencer } from "vitest/node"

// Vitest's own sharding splits files by a hash of their path, so one shard can
// collect every slow integration file. This one packs files by their recorded
// run time (scripts/test-durations.json, refreshed by
// `bun scripts/update-test-durations.mjs`) so the CI shards finish together.

const DURATIONS_PATH = path.resolve(import.meta.dirname, "test-durations.json")
// Each file also pays to import its modules and start its environment.
const PER_FILE_OVERHEAD_MS = 1000

function readDurations() {
  try {
    return JSON.parse(readFileSync(DURATIONS_PATH, "utf8")).files ?? {}
  } catch {
    return {}
  }
}

export function packShards(entries, count) {
  const known = entries.map((entry) => entry.ms).filter((ms) => ms !== undefined).sort((a, b) => a - b)
  const fallback = known.length > 0 ? known[Math.floor(known.length / 2)] : 0
  const weighted = entries
    .map((entry) => ({ ...entry, weight: (entry.ms ?? fallback) + PER_FILE_OVERHEAD_MS }))
    .sort((a, b) => b.weight - a.weight || a.key.localeCompare(b.key))
  const shards = Array.from({ length: count }, () => ({ load: 0, keys: [] }))
  for (const entry of weighted) {
    const lightest = shards.reduce((best, shard) => (shard.load < best.load ? shard : best))
    lightest.load += entry.weight
    lightest.keys.push(entry.key)
  }
  return shards
}

export default class DurationShardSequencer extends BaseSequencer {
  async shard(files) {
    const { index, count } = this.ctx.config.shard
    const durations = readDurations()
    const root = this.ctx.config.root
    // A file belongs to one tier, so its path is enough.
    const keyOf = (spec) => path.relative(root, spec.moduleId).split(path.sep).join("/")
    const entries = files.map((spec) => {
      const key = keyOf(spec)
      return { key, ms: durations[key] }
    })
    const mine = new Set(packShards(entries, count)[index - 1].keys)
    return files.filter((spec) => mine.has(keyOf(spec)))
  }

  // Start the slowest files first so none of them is left running alone at the
  // end. CI has no Vitest cache, so the default order would fall back to size.
  async sort(files) {
    const durations = readDurations()
    const root = this.ctx.config.root
    const msOf = (spec) => durations[path.relative(root, spec.moduleId).split(path.sep).join("/")] ?? 0
    const sorted = await super.sort(files)
    return [...sorted].sort((a, b) => msOf(b) - msOf(a))
  }
}
