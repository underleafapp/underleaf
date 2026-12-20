// Run with node after bun run build and cargo build -p underleaf-mcp.
// Set UNDERLEAF_APP to also exercise the headless desktop printer.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtempSync, readFileSync, writeFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, expect } from '@playwright/test'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'underleaf-editor-')))
// Use an isolated account and a loopback stub. No document leaves this machine.
const requests = []
const shares = createServer(async (req, res) => {
  for await (const chunk of req) void chunk
  requests.push([req.method, req.url])
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify({ share: { id: 'demo', url: shareUrl } }))
})
shares.listen(0, '127.0.0.1')
await once(shares, 'listening')
const origin = `http://127.0.0.1:${shares.address().port}`
const shareUrl = origin + '/s/demo'
const config = join(root, '.config')
let server, lines
function start() {
  server = spawn(resolve('target/debug/underleaf-mcp'), ['--root', root], {
    env: { ...process.env, UNDERLEAF_CONFIG_DIR: config, UNDERLEAF_PAGES: resolve('dist'), UNDERLEAF_SHARE_URL: origin },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
}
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
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  const mime = 'text/html;profile=mcp-app'
  async function connect() {
    start()
    await rpc('initialize', {
      protocolVersion: '2025-11-25',
      clientInfo: { name: 'smoke', version: '1' },
      capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [mime] } } },
    })
    server.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  }
  await connect()
  const { tools } = await rpc('tools/list', {})
  const apply = tools.find((t) => t.name === 'underleaf_apply')
  assert.deepEqual(apply.inputSchema.required, ['action', 'target'])
  assert.equal(tools.length, 5)
  assert(tools.every(t => !t._meta?.ui))
  const { resources } = await rpc('resources/list', {})
  assert(resources.every(r => !r.uri.startsWith('ui://') && r.mimeType !== mime))
  const draft = await tool('underleaf_document', {
    action: 'create',
    scope: { kind: 'local', rootPath: root },
    title: 'Launch',
    markdown: '# Schedule\n\nShip Friday.',
  })
  const { target, expectedRevision, editorUrl } = draft.structuredContent
  assert.equal(new URL(editorUrl).searchParams.get('view'), 'continuous')
  const page = await browser.newPage({ viewport: { width: 680, height: 860 }, colorScheme: 'dark' })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text } } })
  })
  await page.goto(editorUrl)
  await page.getByText('Ship Friday.').first().waitFor({ timeout: 15000 })
  assert(await page.locator('html.dark').count())
  // Let lazy editor chunks finish before interrupting the live connection.
  await page.getByText('Document editor is ready.').waitFor({ state: 'attached' })
  await page.getByText('Ship Friday.').first().click()
  await page.waitForTimeout(1000)
  const disconnected = page.waitForEvent('requestfailed', {
    predicate: request => new URL(request.url()).pathname === '/api/hello',
    timeout: 10000,
  })
  const recovered = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/hello' && response.ok(), { timeout: 15000 })
  const exited = once(server, 'exit')
  server.kill('SIGKILL')
  await exited
  await disconnected
  await connect()
  // The original private address must work before an agent calls open again.
  const hello = new URL('/api/hello', editorUrl)
  const key = new URL(editorUrl).searchParams.get('key')
  assert.equal((await fetch(hello)).status, 403)
  const info = await (await fetch(hello, { headers: { 'X-Underleaf-Key': key } })).json()
  assert(info.documents.some(path => path.endsWith('.underleaf')))
  await recovered
  const documentAction = async (action, args = {}) =>
    (await tool('underleaf_document', { action, target, ...args })).structuredContent
  assert.equal((await documentAction('share_status')).signedIn, false)
  writeFileSync(join(config, 'account.json'), JSON.stringify({
    server: origin, token: 'test', email: 'test@example.invalid',
  }))
  assert.equal((await documentAction('share', { enabled: true })).shareUrl, shareUrl)
  const status = await documentAction('share_status')
  assert.equal(status.shareUrl, shareUrl)
  assert.equal(status.signedIn, true)
  assert.equal((await documentAction('share', { enabled: true })).updated, true)
  await documentAction('share', { enabled: false })
  assert.equal((await documentAction('share_status')).shared, false)
  assert.deepEqual(requests, [['POST', '/api/shares'], ['PUT', '/api/shares/demo'], ['DELETE', '/api/shares/demo']])
  console.log('Hard restart, link lookup, publishing, updating and revocation passed')
  const reopened = (await tool('underleaf_document', { action: 'open', target })).structuredContent
  assert.equal(reopened.sessionId, (await documentAction('open')).sessionId)
  assert.equal(reopened.editorUrl, editorUrl)
  const recent = (await tool('underleaf_read', { action: 'document_list', sort: 'recent' })).structuredContent
  assert.equal(recent.documents[0].title, 'Launch')
  await page.getByText('Ship Friday.').first().dblclick()
  await page.waitForTimeout(800)
  const context = (await tool('underleaf_read', { action: 'editor_context', target })).structuredContent
    .documents[0]
  assert.equal(context.currentSection.title, 'Schedule')
  assert(context.selection.text)
  assert.equal(context.passage.verified, true)
  // Writes abbreviate file digests. Live context identifies the full saved revision.
  assert(context.expectedRevision.fileDigest.startsWith(expectedRevision.fileDigest))
  await page.getByText('Ask AI', { exact: true }).first().click({ timeout: 5000 })
  await page.getByText('Improve writing', { exact: true }).first().click({ timeout: 5000 })
  const prompt = await page.evaluate(() => window.copied)
  assert(prompt.includes(context.selection.text) && !prompt.includes('blockIds'))
  await page.getByText('Ship Friday.').first().dblclick()
  await page.getByRole('button', { name: 'More options', exact: true }).click({ timeout: 5000 })
  await page.getByRole('button', { name: 'Comment', exact: true }).first().click({ timeout: 5000 })
  await page
    .getByRole('textbox', { name: 'Comment', exact: true })
    .fill('Confirm with editor', { timeout: 5000 })
  await page.getByText('Comment', { exact: true }).click({ timeout: 5000 })
  await page.getByText('Confirm with editor').first().waitFor({ timeout: 5000 })
  await page.keyboard.press('Escape')
  await page.getByLabel('Read comment').first().waitFor({ timeout: 5000 })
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
  await page.getByText('Ship Monday.').first().waitFor({ timeout: 7000 })
  await page.getByRole('button', { name: /Comments and changes/ }).click()
  await page.getByText('Undo edit', { exact: true }).click()
  await page.getByText('Ship Friday.').first().waitFor({ timeout: 7000 })
  await page.getByText('Check the deadline').first().waitFor({ timeout: 5000 })
  await page.getByRole('button', { name: 'Accept', exact: true }).last().click({ timeout: 5000 })
  await page.getByText('Ship Tuesday.').first().waitFor({ timeout: 7000 })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Export', exact: true }).click({ timeout: 5000 })
  await page.getByLabel('Plain text', { exact: true }).check({ timeout: 5000 })
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 5000 }),
    page.getByRole('button', { name: 'Export text' }).click({ timeout: 5000 }),
  ])
  assert(readFileSync(await download.path(), 'utf8').includes('Ship Tuesday.'))
  const offline = await tool('underleaf_document', { action: 'create', title: 'Notes', open: false })
  assert(!offline.structuredContent.editorUrl)
  assert.equal(page.context().pages().length, 1)
  console.log('Single live editor, selection, comments, external edits, undo and suggestions passed')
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
  // A narrow side panel can still have a mouse and keyboard.
  const titled = await tool('underleaf_document', {
    action: 'create',
    title: 'Field guide',
    markdown: '---\ntitle: Field guide\n---\n\nBody text.',
  })
  await page.setViewportSize({ width: 540, height: 860 })
  await page.mouse.move(5, 5)
  await page.goto(titled.structuredContent.editorUrl)
  const title = page.locator('.ul-front-title [data-edit-field]')
  const toolbar = page.locator('[data-entry-kind="title-block"] .native-toolbar')
  await expect(toolbar).toHaveCSS('opacity', '0')
  await expect(toolbar).toHaveCSS('pointer-events', 'none')
  await title.hover()
  await expect(toolbar).toHaveCSS('opacity', '1')
  await title.focus()
  await page.mouse.move(5, 5)
  await expect(toolbar).toHaveCSS('pointer-events', 'auto')
  await page.getByText('Body text.').first().click()
  await expect(toolbar).toHaveCSS('opacity', '0')
  console.log('Narrow title toolbar idle, hover, focus and blur passed')
} finally {
  shares.close()
  await browser?.close()
  server?.kill('SIGKILL')
  rmSync(root, { recursive: true, force: true })
}
