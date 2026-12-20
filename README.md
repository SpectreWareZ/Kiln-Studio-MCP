# KILN Studio MCP

Own, self-contained MCP server for **KILN Studio** — no FORMA/Supabase backend required.

- **61 MCP tools** (core, modeling, Blender-style operators, mesh engine)
- **Stores scene/run_code/screenshot queues in Deno KV** (in-memory fallback locally)
- One HTTP endpoint serves both:
  - the KILN Studio app relay (`POST {type:"scene"}`, `GET ?since=`, `code=1`, `POST {type:"code"}`, `POST {type:"shot"}`)
  - MCP JSON-RPC 2.0 (`initialize`, `tools/list`, `tools/call`, `ping`)
- Server name: `kiln-studio-mcp`
- `run_code` executes inside the open KILN Studio app

## Live hosting

GitHub Pages is static and **cannot run this MCP server** (it cannot answer the app's long-polling or
MCP JSON-RPC POSTs). This repo contains:

1. `site/` → GitHub Pages project home/docs (deployed by `.github/workflows/pages.yml`)
2. `server/` → Deno server, ready for **Deno Deploy** (recommended; uses Deno KV automatically)

### Deploy on Deno Deploy

1. Create a Deno Deploy project connected to this GitHub repository.
2. Entrypoint: `server/index.ts`.
3. No environment variables are needed. Deno KV is used for scene/code/screenshot state.
4. Open `https://<project>.deno.dev/health` — expect
   `{"ok":true,"name":"kiln-studio-mcp","version":"1.0.0","tools":61,"storage":"deno-kv"}`.
5. In KILN Studio: **Connectors → My endpoint → own server URL**, paste
   `https://<project>.deno.dev/?key=<your app key>` (your key is the `key=` parameter shown in
   Connectors). The same URL works as the MCP endpoint in your AI client.

A GitHub Actions workflow (`.github/workflows/deploy-deno.yml`) is included for token-based
deployments. Add repository secrets `DENO_DEPLOY_TOKEN` and variable `DENO_PROJECT` to use it.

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

## Tools (61)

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

## Security

- The `key` is a capability URL secret; anyone with it can edit the scene while the app has Live on.
- Keep it private. Do not commit keys.
- `run_code` executes JavaScript supplied by your AI client inside KILN Studio; use only trusted clients.
