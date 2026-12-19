// Read by the Cloudflare CLI's bundler for `cf deploy` (cloudflare.config.ts holds the Worker's settings).
import { defineWranglerConfig } from "wrangler/experimental-config"

export default defineWranglerConfig({
  assetsDirectory: "../dist",
})
