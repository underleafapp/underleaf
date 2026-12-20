// Run with node after bun run build and cargo build -p underleaf-mcp.
// Set UNDERLEAF_APP to also exercise the headless desktop printer.
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from '@playwright/test'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'underleaf-canvas-')))
const server = spawn(resolve('target/debug/underleaf-mcp'), ['--root', root], {
  env: { ...process.env, UNDERLEAF_CONFIG_DIR: join(root, '.config'), UNDERLEAF_PAGES: resolve('dist') },
  stdio: ['pipe', 'pipe', 'inherit'],
})
const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
let id = 0
async function rpc(method, params) {
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n')
  const response = JSON.parse((await lines.next()).value)
  assert.equal(response.id, id)
  assert(!response.error, JSON.stringify(response.error))
  assert(!response.result.isError, response.result.content?.[0]?.text)
  return response.result
}
const tool = (name, args) => rpc('tools/call', { name, arguments: args })
const sites = []
async function serve(html, headers = {}) {
  const site = createServer((_, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html', ...headers })
    response.end(html)
  })
  sites.push(site)
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))
  return 'http://127.0.0.1:' + site.address().port
}
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  const mime = 'text/html;profile=mcp-app'
  await rpc('initialize', {
    protocolVersion: '2025-11-25',
    clientInfo: { name: 'smoke', version: '1' },
    capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [mime] } } },
  })
  server.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  const { tools } = await rpc('tools/list', {})
  const apply = tools.find((t) => t.name === 'underleaf_apply')
  assert.deepEqual(apply.inputSchema.required, ['action', 'target'])
  const canvas = tools.find((t) => t.name === 'underleaf_canvas')
  assert(canvas, 'Missing canvas tool')
  assert.deepEqual(canvas.inputSchema.properties.action.enum, ['create', 'open'])
  assert(!canvas.inputSchema.properties.confirmPermanent)
  const uri = canvas._meta.ui.resourceUri
  const [resource] = (await rpc('resources/read', { uri })).contents
  assert.equal(resource.mimeType, mime)
  const draft = await tool(canvas.name, {
    action: 'create', open: true,
    scope: { kind: 'local', rootPath: root },
    title: 'Launch',
    markdown: '# Schedule\n\nShip Friday.',
  })
  const { target, expectedRevision, editorUrl } = draft.structuredContent
  assert.deepEqual(resource._meta.ui.csp.frameDomains, [new URL(editorUrl).origin])
  const recent = (await tool('underleaf_read', { action: 'document_list', sort: 'recent' })).structuredContent
  assert.equal(recent.documents[0].title, 'Launch')
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.error(e.message))
  const host = await serve(
    '<iframe width="900" height="670" sandbox="allow-scripts allow-same-origin"></iframe>',
  )
  const restricted = !!process.env.NO_FRAMES
  await page.exposeFunction('invokeTool', tool)
  const origin = await serve(resource.text, {
    'Content-Security-Policy': restricted ? "frame-src 'none'" : 'frame-src ' + new URL(editorUrl).origin,
  })
  await page.goto(host)
  await page.evaluate(
    ({ result, origin }) => {
      const frame = document.querySelector('iframe')
      const send = (payload) => frame.contentWindow.postMessage({ jsonrpc: '2.0', ...payload }, origin)
      let answered = false
      window.addEventListener('message', ({ data, source, origin: sender }) => {
        if (sender !== origin || source !== frame.contentWindow) return
        if (data.method?.startsWith('ui/notifications/') && ('id' in data || !answered)) {
          window.badHandshake = true
          return
        }
        if (data.method === 'tools/call')
          window
            .invokeTool(data.params.name, data.params.arguments)
            .then((result) => send({ id: data.id, result }))
        if (data.method === 'ui/initialize')
          setTimeout(() => {
            answered = true
            send({
              id: data.id,
              result: {
                protocolVersion: '2026-01-26',
                hostCapabilities: {
                  downloadFile: {},
                  message: { text: {} },
                  updateModelContext: { text: {} },
                },
                hostContext: { theme: 'dark', availableDisplayModes: ['inline', 'fullscreen'] },
              },
            })
          }, 75)
        if (data.method === 'ui/notifications/initialized') {
          window.initialized = true
          send({ method: 'ui/notifications/tool-input', params: { arguments: { action: 'create' } } })
          send({ method: 'ui/notifications/tool-result', params: result })
        }
        if (data.method === 'ui/request-display-mode') send({ id: data.id, result: data.params })
        if (data.method === 'ui/download-file') {
          window.download = data.params.contents[0].resource
          send({ id: data.id, result: {} })
        }
        if (data.method === 'ui/message') {
          window.chat = data.params.content[0].text
          send({ id: data.id, result: {} })
        }
        if (data.method === 'ui/update-model-context')
          window.passage = data.params.structuredContent.underleafSelection
      })
      frame.src = origin
    },
    { result: draft, origin },
  )
  await page.waitForFunction(() => window.initialized || window.badHandshake, undefined, { timeout: 3000 })
  assert.equal(await page.evaluate(() => window.badHandshake), undefined)
  const app = page.frameLocator('iframe')
  if (restricted) {
    await app.locator('main [contenteditable]').last().fill('Ship Wednesday.', { timeout: 10000 })
    await app.getByText('Launch · Saved').waitFor({ timeout: 5000 })
    const saved = await tool('underleaf_read', { action: 'document_read', target, format: 'json' })
    assert(JSON.stringify(saved.structuredContent.content).includes('Ship Wednesday.'))
    await app.locator('main [contenteditable]').last().fill('Ship Thursday.')
    await page.waitForTimeout(1100)
    const second = await tool('underleaf_read', { action: 'document_read', target, format: 'json' })
    assert(JSON.stringify(second.structuredContent.content).includes('Ship Thursday.'))
    await app.locator('main [contenteditable]').last().dblclick()
    await app.getByLabel('Ask about the selection').fill('Check this date')
    await app.getByText('Send to chat').click()
    await page.waitForFunction(() => window.chat?.includes('Check this date'), undefined, { timeout: 5000 })
    console.log('Restricted host editing and chat passed')
  } else {
    const editor = app.frameLocator('iframe')
    await editor.getByText('Ship Friday.').first().waitFor({ timeout: 15000 })
    await editor.getByLabel('Fullscreen', { exact: true }).click({ timeout: 5000 })
    await editor.getByLabel('Exit fullscreen').waitFor({ timeout: 5000 })
    assert(await editor.locator('html.dark').count())
    await editor.getByText('Ship Friday.').first().dblclick()
    await page.waitForFunction(() => window.passage?.text, undefined, { timeout: 5000 })
    await page.waitForTimeout(800)
    const context = (await tool('underleaf_read', { action: 'editor_context', target })).structuredContent
      .documents[0]
    assert.equal(context.currentSection.title, 'Schedule')
    assert(context.selection.text)
    assert.equal(context.passage.verified, true)
    // Writes abbreviate file digests. Live context identifies the full saved revision.
    assert(context.expectedRevision.fileDigest.startsWith(expectedRevision.fileDigest))
    await editor.getByText('Ask AI', { exact: true }).first().click({ timeout: 5000 })
    await editor.getByText('Improve writing', { exact: true }).first().click({ timeout: 5000 })
    await page.waitForFunction((text) => window.chat?.includes(text), context.selection.text, {
      timeout: 5000,
    })
    await editor.getByText('Ship Friday.').first().dblclick()
    await editor.getByRole('button', { name: 'More options', exact: true }).click({ timeout: 5000 })
    await editor.getByRole('button', { name: 'Comment', exact: true }).first().click({ timeout: 5000 })
    await editor
      .getByRole('textbox', { name: 'Comment', exact: true })
      .fill('Confirm with editor', { timeout: 5000 })
    await editor.getByText('Comment', { exact: true }).click({ timeout: 5000 })
    await editor.getByText('Confirm with editor').first().waitFor({ timeout: 5000 })
    await page.keyboard.press('Escape')
    await editor.getByLabel('Read comment').first().waitFor({ timeout: 5000 })
    await tool('underleaf_apply', {
      action: 'suggest_change',
      target,
      blockId: context.selection.blockIds[0],
      quote: 'Friday',
      replacement: 'Tuesday',
      text: 'Check the deadline',
    })
    const change = await tool('underleaf_apply', {
      action: 'operations',
      target,
      expectedRevision: context.expectedRevision,
      reason: 'Update launch date',
      operations: [{ name: 'replaceText', args: { find: 'Friday', replace: 'Monday' } }],
    })
    assert(change.structuredContent.reviewId)
    await editor.getByText('Ship Monday.').first().waitFor({ timeout: 7000 })
    await editor.getByRole('button', { name: /Comments and changes/ }).click()
    await editor.getByText('Undo edit', { exact: true }).click()
    await editor.getByText('Ship Friday.').first().waitFor({ timeout: 7000 })
    await editor.getByText('Check the deadline').first().waitFor({ timeout: 5000 })
    await editor.getByRole('button', { name: 'Accept', exact: true }).last().click({ timeout: 5000 })
    await editor.getByText('Ship Tuesday.').first().waitFor({ timeout: 7000 })
    await page.keyboard.press('Escape')
    await tool('underleaf_document', {
      action: 'create', open: true,
      scope: { kind: 'local', rootPath: root },
      title: 'Notes',
      markdown: 'Another file.',
    })
    await editor.getByLabel('Document options', { exact: true }).click({ timeout: 8000 })
    await editor.getByText('Open recent in tab').click({ timeout: 8000 })
    await app.getByLabel('Open recent document').selectOption({ label: 'Notes' }, { timeout: 8000 })
    await app.frameLocator('iframe:visible').getByText('Another file.').first().waitFor({ timeout: 15000 })
    await app.locator('#tabs button').first().click()
    await app.frameLocator('iframe:visible').getByText('Ship Tuesday.').first().waitFor({ timeout: 5000 })
    const active = app.frameLocator('iframe:visible')
    await active.getByRole('button', { name: 'Export', exact: true }).click({ timeout: 5000 })
    await active.getByLabel('Plain text', { exact: true }).check({ timeout: 5000 })
    await active.getByRole('button', { name: 'Export text' }).click({ timeout: 5000 })
    await page.waitForFunction(() => window.download?.blob, undefined, { timeout: 5000 })
    const download = await page.evaluate(() => window.download)
    assert(Buffer.from(download.blob, 'base64').toString().includes('Ship Tuesday.'))
    console.log('Live draft, host chat, selection, editor context, external edit, undo and tabs passed')
    if (process.env.UNDERLEAF_APP) {
      const revision = (await tool('underleaf_read', { action: 'document_read', mode: 'outline', target }))
        .structuredContent.expectedRevision
      await tool('underleaf_apply', {
        action: 'operations',
        target,
        expectedRevision: revision,
        operations: [
          { name: 'insertMarkdown', args: { markdown: '{pagebreak}\n\n# Appendix\n\nSecond page.' } },
        ],
      })
      const layout = (await tool('underleaf_read', { action: 'document_layout', target })).structuredContent
      assert.equal(layout.pageCount, 2)
      assert(layout.layout.positions.some((b) => b.blockId === context.currentSection.headingId))
      const image = (await tool('underleaf_read', { action: 'document_preview', page: 2, target })).content[1]
      assert.equal(image.mimeType, 'image/png')
      assert(image.data.startsWith('iVBOR'))
      const pdf = (await tool('underleaf_document', { action: 'export_pdf', target })).structuredContent
      assert.equal(pdf.pageCount, 2)
      assert(pdf.byteLength > 0)
      console.log('Layout, second page PNG and standard PDF export passed')
    }
  }
} finally {
  await browser?.close()
  for (const site of sites) site.close()
  server.kill('SIGKILL')
  rmSync(root, { recursive: true, force: true })
}
