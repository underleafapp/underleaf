// Moves underleaf.xyz from the old Pages project to this Worker, once: `node take-domain.mjs take` removes the
// site's hostnames from the Pages project and their CNAMEs to *.pages.dev (saving what it removed), so the next
// `cf deploy` can attach them as the Worker's custom domains (cloudflare.config.ts). `node take-domain.mjs give-back`
// restores what `take` saved, for when that deploy fails. With nothing on Pages any more, both do nothing.
// Everything goes through the Cloudflare CLI; the token needs Pages Edit, DNS Edit on the zone, and Workers Scripts Edit.
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"

const ZONE = "underleaf.xyz"
const HOSTS = ["underleaf.xyz", "www.underleaf.xyz"]
const PROJECT = "talex"
const SAVED = process.env.TAKE_DOMAIN_STATE ?? `${process.env.RUNNER_TEMP ?? "."}/taken-domains.json`

function cf(...args) {
  const out = execFileSync("npx", ["--no-install", "cf", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })
  const text = out.trim()
  if (!text) return null
  const value = JSON.parse(text.slice(text.search(/[[{]/)))
  return value && typeof value === "object" && "result" in value ? value.result : value
}

const list = (value) => (Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : [])

function take() {
  const onPages = list(cf("pages", "domains", "list", "--project-name", PROJECT)).map((d) => d.name).filter((name) => HOSTS.includes(name))
  if (onPages.length === 0) {
    console.log(`None of ${HOSTS.join(", ")} is on the Pages project ${PROJECT}: nothing to move.`)
    writeFileSync(SAVED, JSON.stringify({ hosts: [], records: [] }))
    return
  }
  const records = []
  for (const host of onPages) {
    for (const record of list(cf("dns", "records", "list", "-z", ZONE, "--name", host, "--type", "CNAME"))) {
      if (!String(record.content).endsWith(".pages.dev")) continue
      records.push({ type: record.type, name: record.name, content: record.content, proxied: record.proxied, ttl: record.ttl })
    }
  }
  // Saved before anything changes, so give-back can put it back.
  writeFileSync(SAVED, JSON.stringify({ hosts: onPages, records }, null, 2))
  console.log(`Moving ${onPages.join(", ")} from Pages to the Worker. Removed records, for rollback:\n${JSON.stringify(records, null, 2)}`)
  for (const host of onPages) {
    for (const record of list(cf("dns", "records", "list", "-z", ZONE, "--name", host, "--type", "CNAME"))) {
      if (String(record.content).endsWith(".pages.dev")) cf("dns", "records", "delete", record.id, "-z", ZONE, "--force")
    }
    cf("pages", "domains", "delete", host, "--project-name", PROJECT, "--force")
  }
}

function giveBack() {
  if (!existsSync(SAVED)) return console.log("Nothing was taken.")
  const { hosts, records } = JSON.parse(readFileSync(SAVED, "utf8"))
  for (const record of records) cf("dns", "records", "create", "-z", ZONE, "--body", JSON.stringify(record))
  for (const host of hosts) cf("pages", "domains", "create", "--project-name", PROJECT, "--name", host)
  console.log(hosts.length ? `Gave ${hosts.join(", ")} back to the Pages project ${PROJECT}.` : "Nothing was taken.")
}

if (process.argv[2] === "take") take()
else if (process.argv[2] === "give-back") giveBack()
else throw new Error("Use: node take-domain.mjs take | give-back")
