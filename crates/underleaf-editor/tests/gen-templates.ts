// Records the Open screen's starter templates from the TypeScript source:
//   bun crates/underleaf-editor/tests/gen-templates.ts
import { writeFileSync } from "node:fs"
import { LOCAL_TEMPLATES } from "../../../packages/runtime-node/src/local-editor/templates"

writeFileSync(new URL("../assets/local-templates.json", import.meta.url), `${JSON.stringify(LOCAL_TEMPLATES, null, 2)}\n`)
console.log(`${LOCAL_TEMPLATES.length} templates`)
