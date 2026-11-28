import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))

// The promo's stageshow scenes. They import the kit vendored in the app
// (src/vendor/stageshow) so the video and the landing share one kit; its bare
// imports resolve from this folder's node_modules.
export default defineConfig({
  root: here("."),
  plugins: [react()],
  resolve: {
    alias: {
      "@/vendor/stageshow": here("../../src/vendor/stageshow"),
      react: here("../node_modules/react"),
      "react-dom": here("../node_modules/react-dom"),
      "@phosphor-icons/react": here("../node_modules/@phosphor-icons/react"),
    },
  },
  server: { fs: { allow: [here("../..")] } },
})
