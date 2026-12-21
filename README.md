# KILN Studio MCP

Own, self-contained MCP server for **KILN Studio** — no FORMA/Supabase backend required.

- **79 MCP tools** (core, modeling, Blender-style operators, mesh engine)
- **Stores scene/run_code/screenshot queues in Deno KV** (in-memory fallback locally)
- One HTTP endpoint serves both:
  - the KILN Studio app relay (`POST {type:"scene"}`, `GET ?since=`, `code=1`, `POST {type:"code"}`, `POST {type:"shot"}`)
  - MCP JSON-RPC 2.0 (`initialize`, `tools/list`, `tools/call`, `ping`)
- Server name: `kiln-studio-mcp`
- `run_code` executes inside the open KILN Studio app

## Live hosting

**Live MCP endpoint (Cloudflare Workers):** `https://kiln-studio-mcp.projectxz.workers.dev/?key=<your key>`
**Health check:** https://kiln-studio-mcp.projectxz.workers.dev/health

The Worker uses Cloudflare D1 for scene/code/screenshot state and includes all 79 tools.
GitHub Pages (`site/`) only serves this documentation page; it cannot run an MCP server.

### Cloudflare Workers

- Source: `worker/index.ts` (same tools, D1 storage, no Deno APIs)
- Schema: `worker/schema.sql`
- Config: `worker/wrangler.toml`
- Bundle: `worker.js`

Deploy with Wrangler (on a desktop/CI, not on Android):
```bash
npx wrangler d1 create kiln-studio-mcp
npx wrangler d1 execute kiln-studio-mcp --remote --file worker/schema.sql
npx wrangler deploy
```
The live Worker was deployed through the Cloudflare API with D1 binding `DB`.

### Deno Deploy (optional alternative)

The original Deno + KV entrypoint is `server/index.ts`. GitHub Pages is static and cannot run it.
Deploy it on Deno Deploy if you prefer that runtime; no environment variables are needed there.

### Local run

```bash
deno task start
# then use http://127.0.0.1:8000/?key=<your key>
```

Deno is not required for the GitHub Pages docs site.

## Connect

The app's My endpoint connector already polls `?since=N` and posts scenes; this server keeps that
same protocol so no MCP bridge is required. Use the own-server URL field in the app's Connectors
dialog to point the app at your deployed endpoint.

## Tools (79)

### Core (19)
`add_extrude`, `add_joint`, `add_lathe`, `add_mesh`, `add_mesh_shape`, `add_part`, `clear`,
`delete_part`, `get_mesh`, `get_scene`, `paint_mesh`, `run_code`, `set_light`, `set_scene`,
`set_texture`, `set_view`, `union_parts`, `update_mesh`, `update_part`

### Modeling / rig / animation (23)
`add_animation_preset`, `add_bone`, `add_loft`, `add_shape`, `add_sweep`, `create_animation`,
`create_rig`, `delete_animation`, `delete_bone`, `delete_keyframes`, `duplicate_part`,
`get_animation`, `list_animations`, `list_bones`, `list_shapes`, `play_animation`,
`set_keyframes`, `set_material`, `set_pose`, `set_render`, `take_screenshot`,
`update_animation`, `update_bone`

### Blender-style operators (9)
`add_sculpt`, `bake_transform`, `batch`, `blender_help`, `join_meshes`, `mesh_info`,
`mirror_part`, `modify_mesh`, `to_mesh`

### Mesh engine (10)
`apply_material`, `attach_parts`, `auto_fix`, `auto_rig`, `build_model`, `engine_guide`,
`ground_model`, `repair_mesh`, `unwrap_uv`, `validate_scene`

### Studio / selection / safety / export (18)
`get_scene_summary`, `get_part`, `find_parts`, `select_parts`, `get_selection`,
`clear_selection`, `delete_selected`, `duplicate_selected`, `list_materials`,
`list_animation_presets`, `list_export_formats`, `export_model`, `export_rbxm`, `snapshot_scene`, `restore_snapshot`,
`clear_snapshot`, `undo`, `redo`

## Security

- The `key` is a capability URL secret; anyone with it can edit the scene while the app has Live on.
- Keep it private. Do not commit keys.
- `run_code` executes JavaScript supplied by your AI client inside KILN Studio; use only trusted clients.
