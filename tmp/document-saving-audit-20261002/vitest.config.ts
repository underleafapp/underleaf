import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
export default defineConfig({
  root,
  resolve: { alias: { '@': path.join(root, 'src') } },
  plugins: [react()],
  test: {
    include: ['tmp/document-saving-audit-20261002/*.test.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    maxWorkers: 1,
    globals: true,
    server: { deps: { inline: [/@platejs\/docx-io/, /@platejs\/math/, /virtual-dom/, /html-to-vdom/] } },
  },
})
