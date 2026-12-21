// @ts-nocheck
// KILN Studio 1.0: library, selection, snapshot and app-history tools.
// Works on the scene object owned by the MCP server; selection is synced back
// to the app through scene.sel (the app's sync data carries selection).
import { PBR } from "./shapes.js";
import { PRESET_NAMES } from "./rig.js";
import { EXPORT_FORMATS, IMPORT_FORMATS } from "./meshio.js";
import { ROBLOX_MATS } from "./tools2.ts";

const V3 = { type: "array", items: { type: "number" } };

export const STUDIO_TOOLS = [
  { name: "get_scene_summary", description: "Compact scene overview: name, part/joint counts, triangles, selected ids and per-shape counts. Faster than get_scene.", inputSchema: { type: "object", properties: {} } },
  { name: "get_part", description: "Return one part by id (or name). Mesh vertices/faces are omitted unless include_mesh=true.", inputSchema: { type: "object", properties: { id: { type: "number" }, name: { type: "string" }, include_mesh: { type: "boolean" } } } },
  { name: "find_parts", description: "Find parts by name substring, shape, color or ids. Returns concise part summaries (max 200).", inputSchema: { type: "object", properties: { name: { type: "string" }, shape: { type: "string" }, color: { type: "string" }, ids: { type: "array", items: { type: "number" } }, limit: { type: "integer", description: "default 50, max 200" } } } },
  { name: "select_parts", description: "Set the app selection by ids or names, or all:true. Selection is saved back to the app (max 50 parts).", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, names: { type: "array", items: { type: "string" } }, all: { type: "boolean" } } } },
  { name: "get_selection", description: "Return the currently selected parts (the app's selection).", inputSchema: { type: "object", properties: {} } },
  { name: "clear_selection", description: "Clear the current selection.", inputSchema: { type: "object", properties: {} } },
  { name: "delete_selected", description: "Delete all currently selected parts and joints that reference them.", inputSchema: { type: "object", properties: {} } },
  { name: "duplicate_selected", description: "Duplicate the selected parts next to the originals (new ids, names ending in ' copy').", inputSchema: { type: "object", properties: {} } },
  { name: "list_materials", description: "List available PBR material presets and Roblox material names.", inputSchema: { type: "object", properties: {} } },
  { name: "list_animation_presets", description: "List built-in R6 animation presets for add_animation_preset.", inputSchema: { type: "object", properties: {} } },
  { name: "list_export_formats", description: "List MCP/app export and import format ids (OBJ, STL, GLB, glTF, FBX, 3MF, X3D, JSON, ZIP, ...).", inputSchema: { type: "object", properties: {} } },
  { name: "snapshot_scene", description: "Save the current scene as a named safety snapshot in the MCP server storage (one slot per key).", inputSchema: { type: "object", properties: { name: { type: "string" } } } },
  { name: "restore_snapshot", description: "Restore the last snapshot_scene snapshot into the app scene (overwrites current scene).", inputSchema: { type: "object", properties: {} } },
  { name: "clear_snapshot", description: "Delete the saved snapshot for this MCP key.", inputSchema: { type: "object", properties: {} } },
  { name: "export_model", description: "Export the current/selected scene to a mesh file in the app's Downloads using the app exporter (OBJ, STL, GLB, glTF, FBX, DAE, 3MF, X3D, JSON, ...). Requires the app open with MCP Live on.", inputSchema: { type: "object", properties: { format: { type: "string", enum: EXPORT_FORMATS.map((f) => f.id) }, selected_only: { type: "boolean" } }, required: ["format"] } },
  { name: "export_rbxm", description: "Export the current scene as a Roblox .rbxm (parts, meshes, rig, animations) into the app's Downloads. Requires the app open with MCP Live on.", inputSchema: { type: "object", properties: {} } },
  { name: "undo", description: "Undo the last app edit using KILN Studio's own editor history. Requires the app open with MCP Live on.", inputSchema: { type: "object", properties: {} } },
  { name: "redo", description: "Redo the last undone edit using KILN Studio's own editor history. Requires the app open with MCP Live on.", inputSchema: { type: "object", properties: {} } },
];

function triCount(p) {
  if (!p) return 0;
  if (p.shape === "mesh" && p.mesh && Array.isArray(p.mesh.f)) return p.mesh.f.reduce((s, f) => s + Math.max(0, (f && f.length || 0) - 2), 0);
  return p.shape === "ball" ? 480 : 12;
}
function partSummary(p) {
  return { id: p.id, name: p.name, shape: p.shape, pos: p.pos, rot: p.rot, size: p.size, color: p.color, mat: p.mat, tr: p.tr, lk: p.lk, hid: p.hid, triangles: triCount(p), mesh: p.shape === "mesh" && p.mesh ? { vertices: p.mesh.v ? p.mesh.v.length : 0, faces: p.mesh.f ? p.mesh.f.length : 0 } : undefined };
}
function findPart(S, a) {
  if (a.id != null) return S.parts.find((p) => p.id === a.id);
  if (typeof a.name === "string") return S.parts.find((p) => p.name === a.name);
  return null;
}
function fullPart(p, includeMesh) {
  const o = { ...p };
  if (!includeMesh && o.mesh && o.shape === "mesh") { o.mesh = { vertices: o.mesh.v ? o.mesh.v.length : 0, faces: o.mesh.f ? o.mesh.f.length : 0, smooth: !!o.mesh.s }; }
  return o;
}
function selectedIds(S) { return Array.isArray(S.sel) ? S.sel.filter((id) => S.parts.some((p) => p.id === id)) : []; }

export async function runStudioTool(tn, a, S, ctx) {
  a = a || {};
  S.sel = selectedIds(S);
  if (tn === "get_scene_summary") {
    const by = {};
    for (const p of S.parts) { const k = p.shape || "unknown"; by[k] = (by[k] || 0) + 1; }
    return { scene: { name: S.name, parts: S.parts.length, joints: (S.joints || []).length, triangles: S.parts.reduce((s, p) => s + triCount(p), 0), selected: S.sel, selected_count: S.sel.length, by_shape: by, nid: S.nid, uid: S.uid }, dirty: false };
  }
  if (tn === "get_part") {
    const p = findPart(S, a);
    if (!p) throw new Error("no part found" + (a.id != null ? " with id " + a.id : a.name ? " with name " + JSON.stringify(a.name) : ""));
    return { scene: fullPart(p, !!a.include_mesh), dirty: false };
  }
  if (tn === "find_parts") {
    const limit = Math.max(1, Math.min(200, Math.round(+a.limit || 50)));
    const q = typeof a.name === "string" ? a.name.toLowerCase() : null;
    const hits = S.parts.filter((p) => {
      if (a.ids && !a.ids.includes(p.id)) return false;
      if (q && String(p.name || "").toLowerCase().indexOf(q) < 0) return false;
      if (a.shape && p.shape !== a.shape) return false;
      if (a.color && String(p.color || "").toLowerCase() !== String(a.color).toLowerCase()) return false;
      return true;
    });
    return { scene: { count: hits.length, parts: hits.slice(0, limit).map(partSummary) }, dirty: false };
  }
  if (tn === "select_parts") {
    const ids = [];
    if (a.all) { for (const p of S.parts) ids.push(p.id); }
    if (Array.isArray(a.ids)) { for (const id of a.ids) if (S.parts.some((p) => p.id === id)) ids.push(id); }
    if (Array.isArray(a.names)) { for (const n of a.names) { for (const p of S.parts) if (p.name === n && !ids.includes(p.id)) ids.push(p.id); } }
    const uniq = [...new Set(ids)].slice(0, 50);
    if (!uniq.length) throw new Error("no matching parts to select");
    S.sel = uniq;
    return { scene: { selected: S.sel, count: S.sel.length }, dirty: true };
  }
  if (tn === "get_selection") {
    const ps = S.sel.map((id) => S.parts.find((p) => p.id === id)).filter(Boolean);
    return { scene: { selected: S.sel, count: ps.length, parts: ps.map(partSummary) }, dirty: false };
  }
  if (tn === "clear_selection") {
    S.sel = [];
    return { scene: { selected: [], count: 0 }, dirty: true };
  }
  if (tn === "delete_selected") {
    const ids = selectedIds(S);
    if (!ids.length) throw new Error("nothing is selected");
    S.parts = S.parts.filter((p) => !ids.includes(p.id));
    S.joints = (S.joints || []).filter((j) => !ids.includes(j.a) && !ids.includes(j.b));
    S.sel = [];
    return { scene: { deleted: ids, selected: [] }, dirty: true };
  }
  if (tn === "duplicate_selected") {
    const ids = selectedIds(S);
    if (!ids.length) throw new Error("nothing is selected");
    const made = [];
    for (const id of ids) {
      const p = S.parts.find((q) => q.id === id);
      if (!p) continue;
      const c = JSON.parse(JSON.stringify(p));
      c.id = S.nid++;
      c.name = String(p.name || "Part").slice(0, 50) + " copy";
      const pos = Array.isArray(p.pos) ? p.pos : [0, 0, 0];
      c.pos = [pos[0] + 2, pos[1], pos[2]];
      c.u = 0;
      S.parts.push(c); made.push(c.id);
    }
    S.sel = made.slice(0, 50);
    return { scene: { ids: made, selected: S.sel }, dirty: true };
  }
  if (tn === "list_materials") return { scene: { pbr_presets: Object.keys(PBR), roblox_materials: ROBLOX_MATS }, dirty: false };
  if (tn === "list_animation_presets") return { scene: { presets: PRESET_NAMES }, dirty: false };
  if (tn === "list_export_formats") return { scene: { export_formats: EXPORT_FORMATS.map((f) => ({ id: f.id, label: f.label })), import_formats: IMPORT_FORMATS }, dirty: false };
  if (tn === "snapshot_scene") {
    const snap = { ...JSON.parse(JSON.stringify(S)), _snapshot: { name: String(a.name || "snapshot").slice(0, 80), at: new Date().toISOString() } };
    await ctx.saveRow(ctx.key + "_snapshot", snap, "mcp");
    return { scene: { snapshot: true, name: snap._snapshot.name, at: snap._snapshot.at, parts: snap.parts.length, triangles: snap.parts.reduce((s, p) => s + triCount(p), 0) }, dirty: false };
  }
  if (tn === "restore_snapshot") {
    const row = await ctx.getRow(ctx.key + "_snapshot");
    const snap = row && row.scene;
    if (!snap || !Array.isArray(snap.parts)) throw new Error("no snapshot saved for this key");
    S.name = snap.name || "Untitled"; S.nid = snap.nid || S.nid; S.uid = snap.uid || S.uid;
    S.parts = JSON.parse(JSON.stringify(snap.parts)); S.joints = Array.isArray(snap.joints) ? JSON.parse(JSON.stringify(snap.joints)) : [];
    S.sel = Array.isArray(snap.sel) ? snap.sel.filter((id) => S.parts.some((p) => p.id === id)) : [];
    return { scene: { restored: true, parts: S.parts.length, triangles: S.parts.reduce((s, p) => s + triCount(p), 0), selected: S.sel, snapshot: snap._snapshot || null }, dirty: true };
  }
  if (tn === "clear_snapshot") {
    await ctx.deleteRow(ctx.key + "_snapshot");
    return { scene: { cleared: true }, dirty: false };
  }
  if (tn === "export_model") {
    const fmt = String(a.format || "");
    if (!EXPORT_FORMATS.some((f) => f.id === fmt)) throw new Error("unsupported export format; use list_export_formats");
    const r = await ctx.runCodeViaApp(ctx.key, { code: "forma.exportFile(" + JSON.stringify(fmt) + "," + (a.selected_only ? "true" : "false") + "); return true;", timeout_ms: 30000 });
    if (r && r.ok === false) throw new Error(r.error || "export failed");
    return { scene: { ok: true, format: fmt, selected_only: !!a.selected_only, note: "The app saved the export file to Downloads." }, dirty: false };
  }
  if (tn === "export_rbxm") {
    const r = await ctx.runCodeViaApp(ctx.key, { code: "forma.exportRbxm(); return true;", timeout_ms: 30000 });
    if (r && r.ok === false) throw new Error(r.error || "Roblox export failed");
    return { scene: { ok: true, format: "rbxm", note: "The app saved the .rbxm to Downloads." }, dirty: false };
  }
  if (tn === "undo" || tn === "redo") {
    if (!ctx.runCodeViaApp) throw new Error("editor history bridge unavailable");
    const r = await ctx.runCodeViaApp(ctx.key, { code: "forma." + tn + "(); return true;", timeout_ms: 5000 });
    if (r && r.ok === false) throw new Error(r.error || (tn + " failed"));
    return { scene: { ok: true, action: tn, result: r && r.result }, dirty: false };
  }
  return null;
}
