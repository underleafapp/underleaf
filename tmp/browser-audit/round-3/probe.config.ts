import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'node:path'
export default defineConfig({resolve:{alias:{'@':path.resolve(process.cwd(),'src')}},plugins:[react()],test:{include:['tmp/browser-audit/round-3/probe.test.ts'],environment:'jsdom',setupFiles:['src/test/setup.ts'],maxWorkers:1,testTimeout:90000,server:{deps:{inline:[/@platejs\/docx-io/,/@platejs\/math/,/virtual-dom/,/html-to-vdom/]}}}})
