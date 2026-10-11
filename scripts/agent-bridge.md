# Underleaf direct MCP bridge

The direct bridge exposes tools from open Underleaf pages over a local WebSocket relay. A separate MCP server speaks standard MCP over stdio, so an MCP host can use it while Underleaf is open in a browser. It works without WebMCP and does not require a browser permission prompt.

Add the server to your MCP host using its stdio configuration:

For Codex, run this once from your terminal (replace the checkout path if needed):

```sh
codex mcp add underleaf -- node /Users/ayush/Developer/talex/scripts/agent-bridge.mjs
```

For long PDF/Word operations, set `tool_timeout_sec = 150` under
`[mcp_servers.underleaf]` in the Codex configuration. Codex's default tool timeout
is 60 seconds; the app and relay allow longer conversions. See the official
[Codex MCP setup guide](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

```json
{
  "mcpServers": {
    "underleaf": {
      "command": "node",
      "args": ["/absolute/path/to/talex/scripts/agent-bridge.mjs"]
    }
  }
}
```

The server binds only to `127.0.0.1:17643`. In local development, the exact trusted app origins are `http://localhost:5173` and `http://127.0.0.1:5173`. The page connects automatically after the app mounts the direct connection adapter. App/editor tool definitions update as the current page changes.

While Underleaf is open, any process running as the same operating-system user can invoke the named tools through this loopback bridge. The trust boundary is the local user account and the MCP stdio host configured above.

One connected page is selected automatically. If multiple Underleaf pages are open, call `listUnderleafTabs` to inspect their titles and URLs, then call `selectUnderleafTab` with the intended `tabId`. App and editor tools stay unavailable until selection. Selection is pinned; if that page disconnects, choose another page explicitly instead of silently switching documents.

For a different app origin, add its exact origin to the bridge environment:

```json
{
  "env": {
    "UNDERLEAF_APP_ORIGIN": "https://underleaf.example"
  }
}
```

This value must contain only the scheme, host, and optional port. It does not accept wildcards, paths, queries, or fragments. The two local development origins remain allowed. The WebSocket handshake also requires a `localhost` or `127.0.0.1` Host header and the configured endpoint path.

Secure `https://` pages can require `wss://`; browsers can block an insecure `ws://` connection from a secure page. To run the local relay with TLS, configure a trusted certificate whose subject alternative name includes `127.0.0.1` (or `localhost`) and its matching key:

```json
{
  "env": {
    "UNDERLEAF_APP_ORIGIN": "https://underleaf.example",
    "UNDERLEAF_AGENT_TLS_CERT": "/absolute/path/to/localhost-cert.pem",
    "UNDERLEAF_AGENT_TLS_KEY": "/absolute/path/to/localhost-key.pem"
  }
}
```

Set the app build variable `VITE_UNDERLEAF_AGENT_BRIDGE_URL` to `wss://127.0.0.1:17643/` so the page uses TLS. The bridge does not create or install certificates, accept certificate warnings, or change browser settings. Both TLS variables are required together.

If the URL needs a different path, set the same path in `UNDERLEAF_AGENT_BRIDGE_PATH` and `VITE_UNDERLEAF_AGENT_BRIDGE_URL`; for example, `UNDERLEAF_AGENT_BRIDGE_PATH=/underleaf-agent` and `wss://127.0.0.1:17643/underleaf-agent`. The host remains loopback and the port remains `17643`.

The relay accepts JSON messages up to 12 MiB, supports up to 32 in-flight requests, and gives browser tool calls 125 seconds to respond. Export tools can return up to 8 MiB of file data. The stdio MCP server writes each successful artifact to a generated file in a private temporary directory and returns `artifactPath`, `filename`, `mimeType`, `byteLength`, and `sha256`, avoiding a large base64 result in the agent conversation. Files remain available after the MCP process exits; the process accepts up to 50 artifacts and 64 MiB total before requiring a restart. The relay invokes only named tools from the page runtime and does not evaluate code or accept arbitrary browser commands.

Only one companion process can bind port `17643` at a time. Close the existing
companion before starting it in another MCP host. This is a local development
connection; hosted TLS and Electron connectivity are not covered by the real
browser smoke test.

## Available workflows

App tools list, create, open, duplicate, save, and export native documents.
`getUnderleafCapabilities` describes the native schema and supported node examples.
On an open document, read its context/revision before `applyDocumentChanges` or an
export. PDF, native Underleaf JSON, Markdown, HTML, Typst, and Word use the existing
export pipeline; Word keeps its normal account quota.

`previewDocumentImport` accepts PDF/Word bytes up to 8 MiB and returns a temporary
review. Use `readImportReview`, then `commitDocumentImport` with the selected item
indexes. Reviews expire after ten minutes and at most three are retained. Local OCR
can run; cloud OCR is never started automatically. Other import formats remain in
the normal import UI. Image upload accepts PNG/JPEG/GIF/WebP and returns a native
image node for a separate atomic edit.

Use the existing command palette's **Stop external agent work** command to cancel
pending work. Cancellation cannot erase a write already acknowledged by storage;
results distinguish saved documents from failed navigation or cancelled work.
