# Cloudflare Workers build

This is the same 61-tool KILN Studio MCP server adapted to Cloudflare Workers.

- `worker/index.ts` — D1-backed HTTP/MCP handler (no Deno APIs)
- `worker/manifold.js` — optional WASM booleans disabled; `blender.js` automatically uses
  the built-in BSP boolean fallback instead
- `worker/schema.sql` — D1 table

From the repo root, create a D1 database and deploy with Wrangler:

```bash
npx wrangler d1 create kiln-studio-mcp
npx wrangler d1 execute kiln-studio-mcp --remote --file worker/schema.sql
npx wrangler deploy
```

The app URL is `https://<worker>.<account-subdomain>.workers.dev/health`.
