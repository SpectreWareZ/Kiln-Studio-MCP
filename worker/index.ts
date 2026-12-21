// @ts-nocheck
import { loadManifold } from "./manifold.js";
import { cleanMesh, primitive, lathe, extrude } from "./mesh.ts";
import { EXT_TOOLS, EXT_NAMES, ASYNC_TOOLS, runExt } from "./tools2.ts";
import { BL_TOOLS, BL_NAMES, runBlender } from "./tools3.ts";
import { FE_TOOLS, FE_NAMES, runEngine } from "./tools4.ts";
import { STUDIO_TOOLS, runStudioTool } from "./studio_tools.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info, mcp-session-id, mcp-protocol-version, accept",
};
const out = (b: unknown, s = 200) => new Response(b === null ? null : JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

// Cloudflare Workers storage: D1 SQLite. Falls back to memory when no binding exists.
let DB: any = null;
const mem = new Map<string, any>();

async function getRow(key: string) {
  if (DB) {
    const r = await DB.prepare("SELECT scene, v, by FROM scenes WHERE key = ?").bind(key).first();
    if (r) return { scene: JSON.parse(r.scene), v: r.v, by: r.by };
    return null;
  }
  return mem.get(key) ?? null;
}
async function saveRow(key: string, scene: any, by: string) {
  const old = await getRow(key);
  const v = (old?.v ?? 0) + 1;
  const row = { scene, v, by, updated_at: new Date().toISOString() };
  if (DB) {
    await DB.prepare("INSERT INTO scenes (key, scene, v, by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET scene = excluded.scene, v = excluded.v, by = excluded.by, updated_at = excluded.updated_at")
      .bind(key, JSON.stringify(scene), v, by, row.updated_at).run();
  }
  mem.set(key, row);
  return v;
}
async function deleteRow(key: string) {
  if (DB) await DB.prepare("DELETE FROM scenes WHERE key = ?").bind(key).run();
  mem.delete(key);
}
const blank = () => ({ name: "Untitled", nid: 1, uid: 1, parts: [], joints: [] });
const num3 = (a: any, d: number[]) => Array.isArray(a) && a.length === 3 && a.every((x) => typeof x === "number" && isFinite(x)) ? a : d;
const SH = ["block", "ball", "cyl", "wedge"];

const V3 = { type: "array", items: { type: "number" } };
const MESH_COMMON = {
  name: { type: "string" },
  color: { type: "string", description: "#rrggbb" },
  pos: { ...V3, description: "[x,y,z] studs, where the mesh origin sits" },
  rot: { ...V3, description: "[x,y,z] degrees" },
  size: { ...V3, description: "scale multiplier [x,y,z], default [1,1,1]" },
  smooth: { type: "boolean", description: "smooth shading (shared vertex normals). Default false = flat/faceted" },
};

const RUN_CODE_TOOL = { name: "run_code", description: "WRITE YOUR OWN CODE AND RUN IT. Executes your JavaScript inside the user's KILN Studio app (it must be open with MCP Live on). The code is the body of an async function with a `forma` object: forma.addMesh({name,vertices,faces,color,pos,smooth}), forma.addShape(kind,params,opts), forma.addPart({shape,pos,size,color}), forma.update(id,fields), forma.remove(id), forma.clear(), forma.unwrap(id,{mode}), forma.exportModel(format), forma.scene (parts, joints), forma.BL (Blender-style mesh library: primMesh, runStack, boolean, join...), forma.FE (Mesh Engine 1.5: unwrap, analyze, meshStats, separateLoose, autoRig...), forma.FG (shapes: make, KINDS), forma.IO (import/export formats). Use `return` to send back a value and console.log for output. Returns {ok, result, logs, error}. Errors tell you the message so you can fix the code and run again.", inputSchema: { type: "object", properties: { code: { type: "string" }, timeout_ms: { type: "integer", description: "default 15000, max 60000" } }, required: ["code"] } };
const TOOLS = [
  ...STUDIO_TOOLS,
  { name: "get_scene", description: "Return the whole KILN Studio scene (parts, meshes and joints).", inputSchema: { type: "object", properties: {} } },
  { name: "add_part", description: "Add a part. shape: block|ball|cyl|wedge. pos/rot(deg)/size are [x,y,z] in studs. color is a #rrggbb hex.", inputSchema: { type: "object", properties: { name: { type: "string" }, shape: { type: "string", enum: SH }, color: { type: "string" }, pos: { type: "array", items: { type: "number" } }, rot: { type: "array", items: { type: "number" } }, size: { type: "array", items: { type: "number" } } } } },
  { name: "update_part", description: "Change fields of the part (or mesh) with the given id.", inputSchema: { type: "object", properties: { id: { type: "number" }, name: { type: "string" }, shape: { type: "string" }, color: { type: "string" }, pos: { type: "array", items: { type: "number" } }, rot: { type: "array", items: { type: "number" } }, size: { type: "array", items: { type: "number" } } }, required: ["id"] } },
  { name: "paint_mesh", description: "Multi-colour one part. gradient {axis:'x'|'y'|'z', from:'#rrggbb', to:'#rrggbb'} and/or rules [{color, normal?:'+y'|'-x'..., min?:[x,y,z], max?:[x,y,z]}], min/max are 0..1 of the part's bounding box, later rules win. Call with neither to remove. Exports to Roblox as per-triangle colours.", inputSchema: { type: "object", properties: { id: { type: "number" }, gradient: { type: "object" }, rules: { type: "array", items: { type: "object" } } }, required: ["id"] } },
  { name: "set_texture", description: "Put an image on a part: url is an https image that allows cross-origin loading, or a data:image URL under 200k characters. repeat tiles it. Empty url removes. Exported to Roblox as approximate per-triangle colours.", inputSchema: { type: "object", properties: { id: { type: "number" }, url: { type: "string" }, repeat: { type: "number" } }, required: ["id", "url"] } },
  { name: "set_light", description: "Make a part glow and cast light (exports to Roblox as PointLight). police=true flashes red/blue. brightness 0 removes.", inputSchema: { type: "object", properties: { id: { type: "number" }, color: { type: "string" }, range: { type: "number" }, brightness: { type: "number" }, police: { type: "boolean" } }, required: ["id"] } },
  { name: "set_view", description: "Control the user's KILN Studio view: orbit camera (azimuth, elevation in degrees, distance, target [x,y,z]), open a panel tab (out=parts list, pro=edit), plate normal|blender.", inputSchema: { type: "object", properties: { azimuth: { type: "number" }, elevation: { type: "number" }, distance: { type: "number" }, target: { type: "array", items: { type: "number" } }, tab: { type: "string", enum: ["out", "pro"] }, plate: { type: "string", enum: ["normal", "blender"] } } } },
  { name: "delete_part", description: "Delete a part or mesh (and joints on it).", inputSchema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] } },
  { name: "add_joint", description: "Add a Motor6D joint between parts a and b at pos (defaults to their midpoint). Joints on meshes are not exported to Roblox. (For animation rigs prefer add_bone.)", inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" }, pos: { type: "array", items: { type: "number" } } }, required: ["a", "b"] } },
  { name: "union_parts", description: "Group the listed part ids into one union (meshes are skipped).", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } } }, required: ["ids"] } },
  { name: "clear", description: "Remove everything from the scene (parts, joints, animations).", inputSchema: { type: "object", properties: {} } },
  { name: "set_scene", description: "Replace the whole scene with {parts, joints, name}.", inputSchema: { type: "object", properties: { scene: { type: "object" } }, required: ["scene"] } },

  {
    name: "add_mesh",
    description: "Create a custom triangle/polygon MESH from raw geometry. vertices = [[x,y,z],...] in studs (local to the mesh). faces = [[i,j,k],...] 0-based vertex indices, counter-clockwise seen from outside; a face may have 3 to 16 indices and concave outlines are supported if the face is roughly flat. Limits: 5000 vertices, 10000 faces. In Roblox export every triangle becomes two thin WedgeParts, so keep meshes reasonably low-poly (the whole export is capped at 10000 triangles). Returns the new id.",
    inputSchema: { type: "object", properties: { ...MESH_COMMON, vertices: { type: "array", items: V3 }, faces: { type: "array", items: { type: "array", items: { type: "integer" } } } }, required: ["vertices", "faces"] },
  },
  {
    name: "add_mesh_shape",
    description: "Create a ready-made mesh. kind: sphere(radius,segments,rings) | cylinder(radius,radius_top,radius_bottom,height,segments) | cone(radius,height,segments) | pyramid(base,height) | torus(radius,tube,segments,tube_segments) | grid(heights=2D array up to 64x64, width, depth) for terrain/heightmaps. All centered on the origin, Y up. For 49 more shapes use add_shape; for anything else add_mesh.",
    inputSchema: { type: "object", properties: { ...MESH_COMMON, kind: { type: "string", enum: ["sphere", "cylinder", "cone", "pyramid", "torus", "grid"] }, radius: { type: "number" }, radius_top: { type: "number" }, radius_bottom: { type: "number" }, height: { type: "number" }, base: { type: "number" }, tube: { type: "number" }, segments: { type: "integer" }, rings: { type: "integer" }, tube_segments: { type: "integer" }, heights: { type: "array", items: { type: "array", items: { type: "number" } } }, width: { type: "number" }, depth: { type: "number" } }, required: ["kind"] },
  },
  {
    name: "add_lathe",
    description: "Create a mesh by spinning a 2D profile around the Y axis (vases, bottles, columns, wheels, bowls, hats). profile = [[radius, y], ...] from bottom to top (2 to 64 points, radius >= 0; radius 0 closes the end at a point). segments = sides around the axis (3-64, default 16).",
    inputSchema: { type: "object", properties: { ...MESH_COMMON, profile: { type: "array", items: { type: "array", items: { type: "number" } } }, segments: { type: "integer" } }, required: ["profile"] },
  },
  {
    name: "add_extrude",
    description: "Create a mesh by extruding a flat outline up and down along Y (walls, logos, letters, floor plans). polygon = [[x,z],...] simple outline (3-64 points, concave is fine), height = total thickness in studs. Centered on the origin.",
    inputSchema: { type: "object", properties: { ...MESH_COMMON, polygon: { type: "array", items: { type: "array", items: { type: "number" } } }, height: { type: "number" } }, required: ["polygon"] },
  },
  {
    name: "update_mesh",
    description: "Replace the geometry of an existing mesh (send vertices and/or faces; the missing one is kept) and/or change name, color, pos, rot, size, smooth.",
    inputSchema: { type: "object", properties: { ...MESH_COMMON, id: { type: "number" }, vertices: { type: "array", items: V3 }, faces: { type: "array", items: { type: "array", items: { type: "integer" } } } }, required: ["id"] },
  },
  { name: "get_mesh", description: "Return the full vertices and faces of one mesh (get_scene also contains them, but this is smaller).", inputSchema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] } },
  ...EXT_TOOLS,
  ...BL_TOOLS,
  ...FE_TOOLS,
];

function pushMesh(S: any, a: any, m: any, label: string) {
  if (S.parts.length >= 2000) throw new Error("part limit reached");
  const p = {
    id: S.nid++,
    name: String(a.name || label + " " + (S.parts.length + 1)).slice(0, 60),
    shape: "mesh",
    color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : "#a3a2a5",
    pos: num3(a.pos, [0, 2, 0]), rot: num3(a.rot, [0, 0, 0]), size: num3(a.size, [1, 1, 1]), u: 0,
    mesh: typeof a.smooth === "boolean" ? { ...m, s: a.smooth } : m,
  };
  S.parts.push(p);
  return { added: { id: p.id, name: p.name, vertices: p.mesh.v.length, faces: p.mesh.f.length } };
}

function runTool(name: string, a: any, S: any) {
  const P = (id: number) => S.parts.find((p: any) => p.id === id);
  if (name === "get_scene") return { scene: S, dirty: false };
  if (name === "add_part") {
    if (S.parts.length >= 2000) throw new Error("part limit reached");
    const shape = SH.includes(a.shape) ? a.shape : "block";
    const p = { id: S.nid++, name: String(a.name || "Part " + (S.parts.length + 1)).slice(0, 60), shape, color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : "#a3a2a5", pos: num3(a.pos, [0, 2, 0]), rot: num3(a.rot, [0, 0, 0]), size: num3(a.size, shape === "ball" ? [4, 4, 4] : [4, 2, 4]), u: 0 };
    S.parts.push(p);
    return { scene: { added: p }, dirty: true };
  }
  if (name === "update_part") {
    const p = P(a.id); if (!p) throw new Error("no part with that id");
    if (typeof a.name === "string") p.name = a.name.slice(0, 60);
    if (SH.includes(a.shape) && p.shape !== "mesh") p.shape = a.shape;
    if (/^#[0-9a-f]{6}$/i.test(a.color)) p.color = a.color;
    p.pos = num3(a.pos, p.pos); p.rot = num3(a.rot, p.rot); p.size = num3(a.size, p.size);
    return { scene: { updated: { id: p.id, name: p.name, shape: p.shape, color: p.color, pos: p.pos, rot: p.rot, size: p.size } }, dirty: true };
  }
  if (name === "paint_mesh" || name === "set_texture") {
    const p = S.parts.find((q: any) => q.id === a.id); if (!p) throw new Error("no part with that id");
    if (name === "paint_mesh") {
      const hex = (c: any) => /^#[0-9a-f]{6}$/i.test(c), g = a.gradient, rules = (Array.isArray(a.rules) ? a.rules : []).slice(0, 40).filter((r: any) => r && hex(r.color));
      const grad = g && hex(g.from) && hex(g.to) ? g : undefined;
      p.paint = grad || rules.length ? { gradient: grad, rules } : undefined;
    } else {
      const u = String(a.url || "");
      if (u && !/^(https:\/\/|data:image\/)/.test(u)) throw new Error("url must be https or data:image");
      if (u.length > 200000) throw new Error("image too large");
      p.tex = u ? { url: u, repeat: Math.max(0.1, Math.min(64, +a.repeat || 1)) } : undefined;
      if (u) p.color = "#ffffff";
    }
    return { scene: { updated: p.id }, dirty: true };
  }
  if (name === "set_view") {
    S.view = { ...a, seq: Date.now() };
    return { scene: { view: S.view }, dirty: true };
  }
  if (name === "set_light") {
    const p = S.parts.find((q: any) => q.id === a.id); if (!p) throw new Error("no part with that id");
    const b = a.brightness ?? 2;
    p.light = b > 0 ? { color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : "#ffffff", range: Math.max(1, Math.min(60, +a.range || 16)), brightness: Math.min(10, +b), police: !!a.police } : undefined;
    return { scene: { updated: p.id }, dirty: true };
  }
  if (name === "delete_part") {
    S.parts = S.parts.filter((p: any) => p.id !== a.id);
    S.joints = S.joints.filter((j: any) => j.a !== a.id && j.b !== a.id);
    return { scene: { deleted: a.id }, dirty: true };
  }
  if (name === "add_joint") {
    const x = P(a.a), y = P(a.b); if (!x || !y) throw new Error("parts a and b must exist");
    const j = { id: S.nid++, a: a.a, b: a.b, p: num3(a.pos, x.pos.map((v: number, i: number) => (v + y.pos[i]) / 2)) };
    S.joints.push(j);
    return { scene: { added: j }, dirty: true };
  }
  if (name === "union_parts") {
    const u = S.uid++; (a.ids || []).forEach((id: number) => { const p = P(id); if (p && p.shape !== "mesh") p.u = u; });
    return { scene: { union: u }, dirty: true };
  }
  if (name === "clear") { S.parts = []; S.joints = []; S.anims = []; S.rig = null; delete S.play; return { scene: { cleared: true }, dirty: true }; }
  if (name === "set_scene") {
    const n = a.scene || {};
    if (!Array.isArray(n.parts) || n.parts.length > 2000) throw new Error("scene.parts must be an array (max 2000)");
    n.parts.forEach((p: any) => { if (p && p.shape === "mesh") p.mesh = cleanMesh(p.mesh?.v, p.mesh?.f, p.mesh?.s); });
    S.parts = n.parts; S.joints = Array.isArray(n.joints) ? n.joints : []; S.name = n.name || S.name;
    if (Array.isArray(n.anims)) S.anims = n.anims;
    S.nid = n.nid || Math.max(100, ...S.parts.map((p: any) => p.id || 0)) + 1; S.uid = n.uid || 100;
    return { scene: { ok: true }, dirty: true };
  }

  // ---- meshes ----
  if (name === "add_mesh") return { scene: pushMesh(S, a, cleanMesh(a.vertices, a.faces, a.smooth), "Mesh"), dirty: true };
  if (name === "add_mesh_shape") return { scene: pushMesh(S, a, primitive(String(a.kind), a), String(a.kind)), dirty: true };
  if (name === "add_lathe") return { scene: pushMesh(S, a, lathe(a.profile, a), "Lathe"), dirty: true };
  if (name === "add_extrude") return { scene: pushMesh(S, a, extrude(a.polygon, a.height), "Extrude"), dirty: true };
  if (name === "update_mesh") {
    const p = P(a.id); if (!p || p.shape !== "mesh") throw new Error("no mesh with that id");
    if (a.vertices || a.faces) p.mesh = cleanMesh(a.vertices ?? p.mesh.v, a.faces ?? p.mesh.f, typeof a.smooth === "boolean" ? a.smooth : p.mesh.s);
    else if (typeof a.smooth === "boolean") p.mesh = { ...p.mesh, s: a.smooth };
    if (typeof a.name === "string") p.name = a.name.slice(0, 60);
    if (/^#[0-9a-f]{6}$/i.test(a.color)) p.color = a.color;
    p.pos = num3(a.pos, p.pos); p.rot = num3(a.rot, p.rot); p.size = num3(a.size, p.size);
    return { scene: { updated: { id: p.id, name: p.name, vertices: p.mesh.v.length, faces: p.mesh.f.length } }, dirty: true };
  }
  if (name === "get_mesh") {
    const p = P(a.id); if (!p || p.shape !== "mesh") throw new Error("no mesh with that id");
    return { scene: { id: p.id, name: p.name, color: p.color, pos: p.pos, rot: p.rot, size: p.size, vertices: p.mesh.v, faces: p.mesh.f, smooth: p.mesh.s }, dirty: false };
  }
  if (FE_NAMES.has(name)) return runEngine(name, a, S);
  if (BL_NAMES.has(name)) return runBlender(name, a, S, runTool);
  if (EXT_NAMES.has(name)) return runExt(name, a, S);
  throw new Error("unknown tool: " + name);
}

/** Ask the KILN Studio app (polling this endpoint) for a screenshot and wait for the picture. */
async function takeShot(key: string, a: any) {
  const id = crypto.randomUUID(), sk = key + "_shot";
  const dim = (x: any, d: number) => Math.max(64, Math.min(1920, Math.round(+x || d)));
  const hasTarget = Array.isArray(a.target) && a.target.length === 3 && a.target.every((x: any) => typeof x === "number" && isFinite(x));
  const req = {
    view: a.view ?? (hasTarget ? undefined : "iso"), target: hasTarget ? a.target : undefined, fit: typeof a.fit === "boolean" ? a.fit : !hasTarget,
    width: dim(a.width, 960), height: dim(a.height, 540), hide_ui: a.hide_ui !== false, anim: a.animation, time: typeof a.time === "number" ? a.time : undefined,
  };
  await saveRow(sk, { id, req, status: "pending", t: Date.now() }, "mcp");
  for (let i = 0; i < 38; i++) {
    await new Promise((r) => setTimeout(r, 800));
    const row = await getRow(sk);
    const s = row?.scene;
    if (s && s.id === id && s.status === "done") {
      if (!s.image) throw new Error("The app could not render the screenshot" + (s.error ? ": " + s.error : ""));
      return { data: String(s.image).split(",")[1] || "", mime: String(s.image).startsWith("data:image/png") ? "image/png" : "image/jpeg", w: req.width, h: req.height };
    }
  }
  throw new Error("No answer from the KILN Studio app. Open KILN Studio with Connect AI > Live turned on (MCP Live) and try again.");
}

async function runCodeViaApp(key: string, a: any) {
  const id = crypto.randomUUID(), ck = key + "_code", src = String(a.code || "").slice(0, 100000), timeout = Math.max(1000, Math.min(60000, Math.round(+a.timeout_ms || 15000)));
  if (!src.trim()) throw new Error("code is empty");
  await saveRow(ck, { id, src, timeout, status: "pending", t: Date.now() }, "mcp");
  for (let i = 0; i < 80; i++) {
    await new Promise((r) => setTimeout(r, 800)); const s = (await getRow(ck))?.scene;
    if (s && s.id === id && s.status === "done") return s.result;
  }
  throw new Error("No answer from the KILN Studio app. Open KILN Studio with Connect AI > Live turned on and try again.");
}

async function handle(req: Request) {
  // body of the existing Deno.serve handler follows

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  if (req.method === "GET" && !url.searchParams.get("key") && (url.pathname === "/" || url.pathname === "/health")) {
    return out({ ok: true, name: "kiln-studio-mcp", version: "1.0.0", tools: [...TOOLS, RUN_CODE_TOOL].length, transport: "http-jsonrpc", storage: DB ? "d1" : "memory" });
  }
  const key = url.searchParams.get("key") || "";
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(key) || key.endsWith("_shot") || key.endsWith("_code")) return out({ error: "Missing or invalid ?key= in the endpoint URL." }, 401);

  if (req.method === "GET") {
    if (url.searchParams.get("code")) { const cr = (await getRow(key + "_code"))?.scene; return out({ code: cr && cr.status === "pending" && Date.now() - (cr.t || 0) < 60000 ? { id: cr.id, src: cr.src, timeout: cr.timeout } : undefined }); }
    const [row, sh] = await Promise.all([getRow(key), getRow(key + "_shot")]);
    const since = Number(url.searchParams.get("since") || -1);
    const ss = sh?.scene, shot = ss && ss.status === "pending" && Date.now() - (ss.t || 0) < 45000 ? { id: ss.id, req: ss.req } : undefined;
    if (!row) return out({ v: 0, unchanged: true, shot });
    if (row.v <= since) return out({ v: row.v, unchanged: true, shot });
    return out({ v: row.v, by: row.by, scene: row.scene, shot });
  }
  if (req.method !== "POST") return out({ error: "Use GET or POST" }, 405);

  let b: any;
  try { b = await req.json(); } catch { return out({ error: "Body must be JSON" }, 400); }

  // Plain scene push from the app (or any custom client)
  if (b && b.type === "scene") {
    if (!b.scene || !Array.isArray(b.scene.parts) || b.scene.parts.length > 2000) return out({ error: "scene.parts must be an array (max 2000)" }, 400);
    const v = await saveRow(key, b.scene, b.by === "mcp" ? "mcp" : "app");
    return out({ ok: true, v });
  }

  if (b && b.type === "code") {
    const ck = key + "_code", row = await getRow(ck);
    if (!row?.scene || row.scene.id !== b.id || row.scene.status !== "pending") return out({ ok: false, error: "no pending code" }, 409);
    await saveRow(ck, { ...row.scene, status: "done", result: JSON.parse(JSON.stringify(b.result || {}).slice(0, 200000)) }, "app"); return out({ ok: true });
  }

  // Screenshot answer from the app
  if (b && b.type === "shot") {
    const sk = key + "_shot", row = await getRow(sk);
    if (!row?.scene || row.scene.id !== b.id || row.scene.status !== "pending") return out({ ok: false, error: "no pending screenshot" }, 409);
    const img = typeof b.image === "string" ? b.image : "";
    if (img && (!/^data:image\/(jpeg|png);base64,/.test(img) || img.length > 6_000_000)) return out({ error: "bad image" }, 400);
    await saveRow(sk, { ...row.scene, status: "done", image: img, error: String(b.error || "").slice(0, 300) }, "app");
    return out({ ok: true });
  }

  // MCP (JSON-RPC 2.0 over HTTP)
  if (b && b.jsonrpc === "2.0") {
    const id = b.id ?? null, m = b.method;
    const ok = (result: unknown) => out({ jsonrpc: "2.0", id, result });
    const bad = (code: number, message: string) => out({ jsonrpc: "2.0", id, error: { code, message } });
    if (m === "initialize") return ok({ protocolVersion: b.params?.protocolVersion || "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "kiln-studio-mcp", version: "1.0.0" }, instructions: "KILN Studio is a Blender-style 3D builder with a universal modeling engine. For ANY object: call engine_guide once, then build_model (components placed relative to each other, never by guessed coordinates; the engine validates and auto-fixes floating parts, ground contact and symmetry), read the health report, fix what remains, then apply_material, unwrap_uv, auto_rig, take_screenshot. Do NOT place parts one by one. Call blender_help once, then build whole models with batch (many calls in one request), add_sculpt (organic shapes), add_shape/add_loft/add_sweep and modify_mesh (extrude, inset, bevel, subdivide, catmull_clark, loop_cut {edge:[a,b],t}, bridge {faces:[i,j]}, circle {loop}, mirror, array, boolean, deform, decimate). Keep the whole scene under 10000 triangles. Quality: invent your own shapes. Use add_sculpt for creatures and organic forms (blend many shapes into one body), add_loft/add_lathe/add_sweep for custom profiles, bevel hard edges, set smooth for organic meshes, make parts overlap with no gaps, mirror symmetric parts, colour with paint_mesh, then take_screenshot and fix what looks wrong before finishing." });
    if (typeof m === "string" && m.startsWith("notifications/")) return new Response(null, { status: 202, headers: CORS });
    if (m === "ping") return ok({});
    if (m === "tools/list") return ok({ tools: [...TOOLS, RUN_CODE_TOOL] });
    if (m === "tools/call") {
      try {
        const tn = b.params?.name, args = b.params?.arguments || {};
        if (tn === "run_code") { const r = await runCodeViaApp(key, args); return ok({ isError: r && r.ok === false, content: [{ type: "text", text: JSON.stringify(r) }] }); }
        if (ASYNC_TOOLS.has(tn)) {
          const s = await takeShot(key, args);
          return ok({ content: [{ type: "image", data: s.data, mimeType: s.mime }, { type: "text", text: JSON.stringify({ screenshot: { width: s.w, height: s.h } }) }] });
        }
        if (/boolean/.test(JSON.stringify(args))) await loadManifold();
        const row = await getRow(key);
        const S = { ...blank(), ...(row?.scene || {}) };
        const studioResult = await runStudioTool(tn, args, S, { key, getRow, saveRow, deleteRow, runCodeViaApp });
        if (studioResult) {
          if (studioResult.dirty) await saveRow(key, S, "mcp");
          return ok({ content: [{ type: "text", text: JSON.stringify(studioResult.scene) }] });
        }
        const r = runTool(tn, args, S);
        if (r.dirty) await saveRow(key, S, "mcp");
        return ok({ content: [{ type: "text", text: JSON.stringify(r.scene) }] });
      } catch (e) {
        return ok({ isError: true, content: [{ type: "text", text: String((e as Error).message) }] });
      }
    }
    return bad(-32601, "Method not found");
  }
  return out({ error: "Unrecognised request" }, 400);
}
export default {
  async fetch(req: Request, env: any) {
    DB = env && env.DB ? env.DB : null;
    return handle(req);
  }
};
