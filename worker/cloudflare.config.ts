// underleaf.xyz: the public website (landing page, blog, help, the browser editor) as static assets on one Worker,
// plus a small API for accounts and share links (index.ts here, packages/accounts). Documents stay on people's
// computers; only a document someone shares is copied here. Deployed with the Cloudflare CLI: `cf deploy`.
// Reuse the existing D1 database and keep shared copies in Workers KV.
import { bindings, defineConfig, triggers } from "cf/config"

export default defineConfig({
  worker: {
    name: "underleaf",
    compatibilityDate: "2025-04-01",
    entrypoint: "index.ts",
    // Retry interrupted uploads and deletes, including after the daily KV quota resets.
    triggers: [triggers.scheduled({ schedule: "17 * * * *" })],
    // The site's addresses.
    domains: ["underleaf.xyz", "www.underleaf.xyz"],
    assets: {
      // Routes the site doesn't have (the editor's /live/…, /write) load the app's shell, as Pages did.
      notFoundHandling: "single-page-application",
      // Only the API and shared pages run the script; files are served without it (no Worker requests used).
      runWorkerFirst: ["/api", "/api/*", "/s/*"],
    },
    env: {
      // Accounts (the old hosted Underleaf's database, so earlier accounts carry over) and share links.
      DB: bindings.d1({ name: "underleaf", id: "3284dfd7-df9b-41a0-be86-575e869be69c" }),
      // cf provisions this namespace on first deploy and inherits the binding thereafter.
      SHARE_COPIES: bindings.kv(),
      ASSETS: bindings.assets(),
      // Google sign-in. The two secrets come from the deploy (GitHub secrets of the same names).
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      GOOGLE_REDIRECT_URI: bindings.text("https://underleaf.xyz/api/auth/callback"),
    },
  },
})
