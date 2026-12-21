// @ts-nocheck
// KILN Studio MCP v1.2 tools: shapes, loft/sweep, vehicles, PBR materials, render mode, rig + animation, screenshots.
import * as G from "./shapes.js";
import * as R from "./rig.js";

const HEX = /^#[0-9a-f]{6}$/i;
const num3 = (a: any, d: number[]) => Array.isArray(a) && a.length === 3 && a.every((x) => typeof x === "number" && isFinite(x)) ? a : d;
const V3 = { type: "array", items: { type: "number" } };
export const ROBLOX_MATS = ["Plastic", "SmoothPlastic", "Neon", "Wood", "Marble", "Concrete", "Brick", "Metal", "Grass", "Fabric", "Ice", "Glass"];
const MAXV = 12000, MAXF = 24000;

function cleanPbr(a: any) {
  const o: any = {}, n = (k: string, src: string, lo: number, hi: number) => { const v = a[src] ?? a[k]; if (typeof v === "number" && isFinite(v)) o[k] = Math.max(lo, Math.min(hi, v)); };
  n("metalness", "metalness", 0, 1); n("roughness", "roughness", 0, 1); n("clearcoat", "clearcoat", 0, 1); n("clearcoatRoughness", "clearcoat_roughness", 0, 1);
  n("opacity", "opacity", 0, 1); n("emissiveIntensity", "emissive_intensity", 0, 10); n("envMapIntensity", "env_intensity", 0, 5);
  if (HEX.test(a.emissive || "")) o.emissive = a.emissive;
  return o;
}
function matFor(p: any) {
  if (!p) return undefined;
  if (p.emissive && (p.emissiveIntensity || 1) > 0.5) return "Neon";
  if (p.opacity != null && p.opacity < 0.7) return "Glass";
  if ((p.metalness || 0) > 0.6) return "Metal";
  if (p.roughness != null && p.roughness < 0.35) return "SmoothPlastic";
  return undefined;
}
function applyPbr(p: any, a: any) {
  let pb = p.pbr ? { ...p.pbr } : {};
  if (a.material && G.PBR[a.material]) pb = { ...G.PBR[a.material] };
  const src = a.pbr && typeof a.pbr === "object" ? { ...a, ...a.pbr } : a;
  pb = { ...pb, ...cleanPbr(src) };
  if (Object.keys(pb).length) {
    p.pbr = pb;
    const mt = ROBLOX_MATS.includes(a.roblox_material) ? a.roblox_material : matFor(pb);
    if (mt) p.mat = mt;
    if (pb.opacity != null && pb.opacity < 1) p.tr = Math.round((1 - pb.opacity) * 100) / 100;
  } else if (ROBLOX_MATS.includes(a.roblox_material)) p.mat = a.roblox_material;
}
export const triTotal = (S: any) => S.parts.reduce((s: number, p: any) => s + (p.shape === "mesh" && p.mesh ? G.triCount(p.mesh) : 0), 0);

export function addMeshPart(S: any, a: any, m: any, label: string, over?: any) {
  if (S.parts.length >= 2000) throw new Error("part limit reached");
  if (!m || !m.v || !m.f || m.v.length < 3 || m.f.length < 1) throw new Error("shape produced no geometry");
  if (m.v.length > MAXV || m.f.length > MAXF) throw new Error(`mesh too large (${m.v.length} vertices, ${m.f.length} faces; max ${MAXV}/${MAXF}). Lower the detail.`);
  let minY = Infinity; for (const v of m.v) if (v[1] < minY) minY = v[1];
  const o = over || {};
  const p: any = {
    id: S.nid++, name: String(o.name || a.name || label + " " + (S.parts.length + 1)).slice(0, 60), shape: "mesh",
    color: HEX.test(o.color || a.color) ? (o.color || a.color) : "#a3a2a5",
    pos: num3(o.pos || a.pos, [0, Math.round(-minY * 100) / 100, 0]), rot: num3(o.rot || a.rot, [0, 0, 0]), size: num3(o.size || a.size, [1, 1, 1]), u: 0,
    mesh: { v: m.v, f: m.f, s: typeof a.smooth === "boolean" ? a.smooth : !!m.s },
  };
  applyPbr(p, o.pbrArgs || a);
  S.parts.push(p);
  return { id: p.id, name: p.name, vertices: p.mesh.v.length, faces: p.mesh.f.length, triangles: G.triCount(p.mesh) };
}

export const MESH_COMMON = {
  name: { type: "string" }, color: { type: "string", description: "#rrggbb" }, pos: { ...V3, description: "[x,y,z] studs. Default: sits on the ground at the origin" },
  rot: { ...V3, description: "[x,y,z] degrees" }, size: { ...V3, description: "scale multiplier, default [1,1,1]" }, smooth: { type: "boolean", description: "smooth shading override" },
  material: { type: "string", enum: Object.keys(G.PBR), description: "PBR preset: car_paint, chrome, glass, rubber, plastic, matte, steel, aluminum, gold, mirror, emissive_white, emissive_red, ceramic, wood, leather, concrete..." },
  pbr: { type: "object", description: "PBR override: {metalness,roughness,clearcoat,clearcoat_roughness,opacity,emissive:'#rrggbb',emissive_intensity,env_intensity}" },
  roblox_material: { type: "string", enum: ROBLOX_MATS, description: "Roblox Material used when exporting (auto-picked from the PBR values when omitted)" },
};
const ANIM = { animation: { description: "animation id or name (default: the last one)" } };
const BONE = { bone: { description: "bone id, bone name (e.g. 'Right Shoulder') or the child part's name" } };
const KEY = { type: "object", properties: { time: { type: "number", description: "seconds" }, rot: { ...V3, description: "[x,y,z] degrees, world axes at the rest pose. R6: +X swings a hanging arm/leg forward (-Z), +Z lifts the Right Arm outward" }, pos: { ...V3, description: "optional slide [x,y,z] studs" }, ease: { type: "string", enum: ["linear", "smooth", "step"] } }, required: ["time", "rot"] };

export const EXT_TOOLS = [
  { name: "list_shapes", description: "List every ready-made shape kind (with its parameters), PBR material presets and R6 animation presets. Call this first when building something new.", inputSchema: { type: "object", properties: {} } },
  { name: "add_shape", description: `Create a mesh from one of ${G.KINDS.length} ready-made shapes: ${G.KINDS.join(", ")}. Pass the shape's numeric parameters either at top level or inside 'params' (see list_shapes). Everything is centered on the origin, Y up, sits on the ground by default, and can be given PBR via 'material' or 'pbr'. Use 'smooth' to override shading.`,
    inputSchema: { type: "object", properties: { ...MESH_COMMON, kind: { type: "string", enum: G.KINDS }, params: { type: "object", description: "shape parameters, e.g. {teeth:16, outer_radius:3, height:1}" } }, required: ["kind"], additionalProperties: true } },
  { name: "add_loft", description: "Build a smooth solid by lofting ring cross-sections: rings = [[[x,y,z],...], ...], every ring has the same number of points (3-64) in the same winding order, 2-128 rings. Ends are capped. This is the tool for car bodies, hulls, fuselages, bottles and organic shapes: place one ring per station along the length. closed_path joins the last ring back to the first (torus-like).",
    inputSchema: { type: "object", properties: { ...MESH_COMMON, rings: { type: "array", items: { type: "array", items: V3 } }, closed_path: { type: "boolean" } }, required: ["rings"] } },
  { name: "add_sweep", description: "Sweep a closed 2D profile along a 3D path (pipes, rails, cables, roads, springs, tentacles, handles). path = [[x,y,z],...] (2-200 points), profile = [[x,y],...] closed outline (3-32 points) in the plane perpendicular to the path, scales = optional per-point scale (e.g. taper).",
    inputSchema: { type: "object", properties: { ...MESH_COMMON, path: { type: "array", items: V3 }, profile: { type: "array", items: { type: "array", items: { type: "number" } } }, scales: { type: "array", items: { type: "number" } }, closed_path: { type: "boolean" } }, required: ["path", "profile"] } },
  { name: "set_material", description: "Set PBR / material on one or more parts (id or ids). preset = a PBR preset name, or set metalness / roughness / clearcoat (0-1), opacity (0-1, glass), emissive '#rrggbb' + emissive_intensity (glow). Optional color and roblox_material. PBR is shown in the app's Render mode and mapped to Roblox Material/Transparency on export.",
    inputSchema: { type: "object", properties: { id: { type: "number" }, ids: { type: "array", items: { type: "number" } }, preset: { type: "string", enum: Object.keys(G.PBR) }, color: { type: "string" }, metalness: { type: "number" }, roughness: { type: "number" }, clearcoat: { type: "number" }, clearcoat_roughness: { type: "number" }, opacity: { type: "number" }, emissive: { type: "string" }, emissive_intensity: { type: "number" }, env_intensity: { type: "number" }, roblox_material: { type: "string", enum: ROBLOX_MATS } } } },
  { name: "set_render", description: "Switch the app viewport between 'solid' (fast) and 'rendered' (PBR: reflections from an environment, soft shadows). environment: studio | day | sunset | night | overcast. Persisted in the scene.",
    inputSchema: { type: "object", properties: { mode: { type: "string", enum: ["solid", "rendered"] }, environment: { type: "string", enum: ["studio", "day", "sunset", "night", "overcast"] }, shadows: { type: "boolean" } } } },
  { name: "duplicate_part", description: "Copy a part or mesh count times, each copy moved by offset [x,y,z] more than the previous (rows of windows, fences, columns). Returns the new ids.",
    inputSchema: { type: "object", properties: { id: { type: "number" }, count: { type: "integer" }, offset: V3, name: { type: "string" } }, required: ["id"] } },
  { name: "take_screenshot", description: "Take a screenshot of the user's KILN Studio viewport so you can SEE what you built and fix it. The KILN Studio app must be open with MCP Live on (it answers within ~3 seconds). Returns a JPEG image. view: front|back|left|right|top|iso or {yaw,pitch,distance} (degrees); fit:true frames the whole scene; target [x,y,z] aims the camera. hide_ui (default true) hides selection outlines, bone/joint markers and every helper so you get a clean render (the app panels are never in the picture). Pass animation + time to capture a pose of an animation. Turn on set_render 'rendered' first for realistic lighting.",
    inputSchema: { type: "object", properties: { view: { description: "preset name or {yaw,pitch,distance}" }, target: V3, fit: { type: "boolean" }, width: { type: "integer", description: "64-1920, default 960" }, height: { type: "integer", description: "64-1920, default 540" }, hide_ui: { type: "boolean" }, animation: { description: "animation id or name" }, time: { type: "number", description: "seconds into the animation" } } } },

  { name: "create_rig", description: "Add the Roblox R6 default rig (HumanoidRootPart, Torso, Head, Left/Right Arm, Left/Right Leg) with the six standard Motor6D bones (RootJoint, Neck, Right Shoulder, Left Shoulder, Right Hip, Left Hip) and the standard R6 joint frames, so it exports to Roblox as a working R6 character and animations play on it. Returns the part and bone ids. One default rig per scene.",
    inputSchema: { type: "object", properties: { pos: V3, torso_color: { type: "string" }, head_color: { type: "string" }, skin_color: { type: "string" }, legs_color: { type: "string" } } } },
  { name: "add_bone", description: "Create a bone (joint) so 'child' rotates around a pivot relative to 'parent' (any two parts: custom creatures, robots, vehicles, doors). Bones form a tree: a part can be the child of only one bone. pos = pivot point (default: the point of the child closest to the parent). Name bones clearly; keyframes refer to them by name.",
    inputSchema: { type: "object", properties: { parent: { type: "number", description: "parent part id" }, child: { type: "number", description: "child part id" }, pos: V3, name: { type: "string" } }, required: ["parent", "child"] } },
  { name: "update_bone", description: "Rename a bone or move its pivot.", inputSchema: { type: "object", properties: { ...BONE, name: { type: "string" }, pos: V3 }, required: ["bone"] } },
  { name: "delete_bone", description: "Remove a bone and its keyframes.", inputSchema: { type: "object", properties: { ...BONE }, required: ["bone"] } },
  { name: "list_bones", description: "List all bones with ids, names, parent/child parts and pivots.", inputSchema: { type: "object", properties: {} } },
  { name: "create_animation", description: "Create an empty animation. Then add keyframes with set_keyframes or set_pose. Returns its id.", inputSchema: { type: "object", properties: { name: { type: "string" }, length: { type: "number", description: "seconds, default 1" }, loop: { type: "boolean" } } } },
  { name: "set_keyframes", description: "Add or replace keyframes for ONE bone. keys = [{time, rot:[x,y,z] degrees, pos?, ease?}]. Rotation is around the bone pivot in world axes at the rest pose; unspecified bones stay at rest. Interpolation uses smooth slerp between keys (ease: linear|smooth|step, default smooth).",
    inputSchema: { type: "object", properties: { ...ANIM, ...BONE, keys: { type: "array", items: KEY } }, required: ["bone", "keys"] } },
  { name: "set_pose", description: "Set a whole pose at one time for many bones at once: poses = {\"Right Shoulder\": [0,0,90], \"Neck\": {rot:[10,0,0]}, ...}. Call it for several times to build an animation quickly.",
    inputSchema: { type: "object", properties: { ...ANIM, time: { type: "number" }, poses: { type: "object" }, ease: { type: "string", enum: ["linear", "smooth", "step"] } }, required: ["time", "poses"] } },
  { name: "delete_keyframes", description: "Delete keyframes of an animation: for one bone and/or at one time (both omitted = all keys).", inputSchema: { type: "object", properties: { ...ANIM, bone: BONE.bone, time: { type: "number" } } } },
  { name: "update_animation", description: "Rename an animation or change its length / loop.", inputSchema: { type: "object", properties: { ...ANIM, name: { type: "string" }, length: { type: "number" }, loop: { type: "boolean" } } } },
  { name: "list_animations", description: "List animations (id, name, length, loop, bone count).", inputSchema: { type: "object", properties: {} } },
  { name: "get_animation", description: "Return one animation with all keyframes.", inputSchema: { type: "object", properties: { ...ANIM } } },
  { name: "delete_animation", description: "Delete an animation.", inputSchema: { type: "object", properties: { ...ANIM }, required: ["animation"] } },
  { name: "add_animation_preset", description: `Add a ready-made animation for the R6 default rig: ${R.PRESET_NAMES.join(" | ")}.`, inputSchema: { type: "object", properties: { preset: { type: "string", enum: R.PRESET_NAMES }, name: { type: "string" } }, required: ["preset"] } },
  { name: "play_animation", description: "Make the app open the Rig Editor and play an animation in the viewport (the user sees it). Combine with take_screenshot (animation + time) to inspect poses.", inputSchema: { type: "object", properties: { ...ANIM, loop: { type: "boolean" }, speed: { type: "number" } } } },
];
export const EXT_NAMES = new Set(EXT_TOOLS.map((t: any) => t.name));
export const ASYNC_TOOLS = new Set(["take_screenshot"]);

function needAnim(S: any, ref: any) { const a = R.findAnim(S, ref); if (!a) throw new Error("no such animation (use create_animation or list_animations)"); return a; }
function needBone(S: any, ref: any) { const j = R.findBone(S, ref); if (!j) throw new Error("no such bone: " + JSON.stringify(ref) + " (use list_bones)"); return j; }
const bonesOut = (S: any) => (S.joints || []).map((j: any) => ({ id: j.id, name: j.n || (S.parts.find((p: any) => p.id === j.b) || {}).name, parent_part: j.a, child_part: j.b, pivot: j.p }));

export function runExt(name: string, a: any, S: any): any {
  S.anims = S.anims || [];
  if (name === "list_shapes") return { scene: { shapes: G.KIND_PARAMS, materials: Object.keys(G.PBR), roblox_materials: ROBLOX_MATS, animation_presets: R.PRESET_NAMES, notes: "Also available: sphere, cylinder, cone, pyramid, torus, grid via add_mesh_shape; add_lathe, add_extrude, add_loft, add_sweep, add_mesh for anything else." }, dirty: false };
  if (name === "add_shape") {
    const m = G.make(String(a.kind), a);
    const r = addMeshPart(S, a, m, String(a.kind).replace(/_/g, " ")); return { scene: { added: r, scene_triangles: triTotal(S) }, dirty: true };
  }
  if (name === "add_loft") {
    const rings = a.rings; if (!Array.isArray(rings) || rings.length < 2 || rings.length > 128) throw new Error("rings must be 2-128 rings");
    const n = Array.isArray(rings[0]) ? rings[0].length : 0; if (n < 3 || n > 64) throw new Error("each ring needs 3-64 points");
    for (const r of rings) { if (!Array.isArray(r) || r.length !== n || !r.every((p: any) => Array.isArray(p) && p.length === 3 && p.every((x: any) => typeof x === "number" && isFinite(x) && Math.abs(x) < 10000))) throw new Error("all rings must have the same number of [x,y,z] points"); }
    const m = G.loft(rings, a.smooth !== false, !!a.closed_path, true);
    return { scene: { added: addMeshPart(S, a, m, "Loft"), scene_triangles: triTotal(S) }, dirty: true };
  }
  if (name === "add_sweep") {
    const path = a.path, prof = a.profile;
    if (!Array.isArray(path) || path.length < 2 || path.length > 200 || !path.every((p: any) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) throw new Error("path needs 2-200 [x,y,z] points");
    if (!Array.isArray(prof) || prof.length < 3 || prof.length > 32 || !prof.every((p: any) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) throw new Error("profile needs 3-32 [x,y] points");
    const sc = Array.isArray(a.scales) && a.scales.length === path.length && a.scales.every((x: any) => typeof x === "number" && x > 0) ? a.scales : null;
    const m = G.sweep(path, prof, sc, !!a.closed_path, a.smooth !== false);
    return { scene: { added: addMeshPart(S, a, m, "Sweep"), scene_triangles: triTotal(S) }, dirty: true };
  }
  if (name === "set_material") {
    const ids = Array.isArray(a.ids) ? a.ids : a.id != null ? [a.id] : []; if (!ids.length) throw new Error("give id or ids");
    const done: number[] = [];
    for (const id of ids) {
      const p = S.parts.find((x: any) => x.id === id); if (!p) continue;
      if (HEX.test(a.color || "")) p.color = a.color;
      applyPbr(p, { ...a, material: a.preset, pbr: undefined }); done.push(id);
    }
    return { scene: { updated: done }, dirty: true };
  }
  if (name === "set_render") {
    S.render = { mode: "solid", env: "studio", shadows: true, ...(S.render || {}) };
    if (a.mode === "solid" || a.mode === "rendered") S.render.mode = a.mode;
    if (["studio", "day", "sunset", "night", "overcast"].includes(a.environment)) S.render.env = a.environment;
    if (typeof a.shadows === "boolean") S.render.shadows = a.shadows;
    return { scene: { render: S.render }, dirty: true };
  }
  if (name === "duplicate_part") {
    const p = S.parts.find((x: any) => x.id === a.id); if (!p) throw new Error("no part with that id");
    const cnt = Math.max(1, Math.min(50, Math.floor(a.count || 1))), off = num3(a.offset, [0, 0, 0]), ids: number[] = [];
    if (S.parts.length + cnt > 2000) throw new Error("part limit reached");
    for (let i = 1; i <= cnt; i++) { const c = JSON.parse(JSON.stringify(p)); c.id = S.nid++; c.u = 0; c.rig = undefined; c.name = String(a.name || p.name).slice(0, 52) + " " + (i + 1); c.pos = p.pos.map((v: number, k: number) => Math.round((v + off[k] * i) * 1000) / 1000); S.parts.push(c); ids.push(c.id); }
    return { scene: { ids }, dirty: true };
  }

  /* ---- rig + animation ---- */
  if (name === "create_rig") {
    if (S.parts.some((p: any) => p.rig)) throw new Error("this scene already has a default rig");
    const r = R.makeR6(S, { pos: num3(a.pos, [0, 0, 0]), torso_color: HEX.test(a.torso_color) ? a.torso_color : undefined, head_color: HEX.test(a.head_color) ? a.head_color : undefined, skin_color: HEX.test(a.skin_color) ? a.skin_color : undefined, legs_color: HEX.test(a.legs_color) ? a.legs_color : undefined });
    return { scene: { parts: r.parts, bones: r.joints, tip: "Use add_animation_preset, set_keyframes or set_pose, then play_animation." }, dirty: true };
  }
  if (name === "add_bone") {
    const A = S.parts.find((p: any) => p.id === a.parent), B = S.parts.find((p: any) => p.id === a.child);
    if (!A || !B || A === B) throw new Error("parent and child must be two different existing parts");
    if ((S.joints || []).some((j: any) => j.b === B.id)) throw new Error("the child part already has a bone");
    let x = A.id, n = 0; const by: any = {}; (S.joints || []).forEach((j: any) => { by[j.b] = j; }); while (by[x] && n++ < 500) { x = by[x].a; if (x === B.id) throw new Error("that would create a loop in the bone tree"); }
    const h = B.size.map((v: number) => v / 2), pv = num3(a.pos, [0, 1, 2].map((k) => Math.round(Math.max(B.pos[k] - h[k], Math.min(B.pos[k] + h[k], A.pos[k])) * 100) / 100));
    S.joints = S.joints || []; const j: any = { id: (S.joints.reduce((m: number, q: any) => Math.max(m, q.id || 0), 0) || 0) + 1, a: A.id, b: B.id, p: pv, n: String(a.name || B.name).slice(0, 40) };
    S.joints.push(j); return { scene: { bone: j.id, name: j.n, pivot: j.p }, dirty: true };
  }
  if (name === "update_bone") { const j = needBone(S, a.bone); if (typeof a.name === "string") j.n = a.name.slice(0, 40); j.p = num3(a.pos, j.p); return { scene: { bone: j.id, name: j.n, pivot: j.p }, dirty: true }; }
  if (name === "delete_bone") { const j = needBone(S, a.bone); S.joints = S.joints.filter((x: any) => x !== j); S.anims.forEach((an: any) => { delete an.keys[j.id]; }); return { scene: { deleted: j.id }, dirty: true }; }
  if (name === "list_bones") return { scene: { bones: bonesOut(S) }, dirty: false };
  if (name === "create_animation") {
    const an = { id: R.nextAnimId(S), name: String(a.name || "Animation " + (S.anims.length + 1)).slice(0, 40), len: Math.max(0.1, Math.min(120, +a.length || 1)), loop: a.loop !== false, keys: {} };
    if (S.anims.length >= 40) throw new Error("animation limit reached (40)"); S.anims.push(an); return { scene: { animation: an.id, name: an.name }, dirty: true };
  }
  if (name === "set_keyframes") {
    const an = needAnim(S, a.animation), j = needBone(S, a.bone); if (!Array.isArray(a.keys) || !a.keys.length || a.keys.length > 300) throw new Error("keys needs 1-300 entries");
    R.setKeys(an, j.id, a.keys.map((k: any) => ({ t: k.time ?? k.t, r: k.rot ?? k.r, p: k.pos ?? k.p, ease: k.ease, e: k.e })));
    return { scene: { animation: an.id, bone: j.n || j.id, keys: an.keys[j.id].length, length: an.len }, dirty: true };
  }
  if (name === "set_pose") {
    const an = needAnim(S, a.animation); if (!a.poses || typeof a.poses !== "object") throw new Error("poses must be an object {boneName: [x,y,z]}"); const set: string[] = [], missing: string[] = [];
    for (const [bn, v] of Object.entries(a.poses)) {
      const j = R.findBone(S, bn); if (!j) { missing.push(bn); continue; }
      const k: any = Array.isArray(v) ? { t: a.time, r: v } : { t: a.time, r: (v as any).rot ?? (v as any).r ?? [0, 0, 0], p: (v as any).pos ?? (v as any).p, ease: (v as any).ease || a.ease };
      if (!k.ease) k.ease = a.ease; R.setKeys(an, j.id, [k]); set.push(bn);
    }
    return { scene: { animation: an.id, time: a.time, set, missing_bones: missing, length: an.len }, dirty: true };
  }
  if (name === "delete_keyframes") {
    const an = needAnim(S, a.animation); const j = a.bone != null ? needBone(S, a.bone) : null; let n = 0;
    for (const k of Object.keys(an.keys)) { if (j && +k !== j.id) continue; const before = an.keys[k].length; an.keys[k] = a.time != null ? an.keys[k].filter((x: any) => Math.abs(x.t - a.time) > 0.01) : []; n += before - an.keys[k].length; if (!an.keys[k].length) delete an.keys[k]; }
    return { scene: { removed: n }, dirty: true };
  }
  if (name === "update_animation") { const an = needAnim(S, a.animation); if (typeof a.name === "string") an.name = a.name.slice(0, 40); if (typeof a.length === "number" && a.length > 0) an.len = Math.min(120, a.length); if (typeof a.loop === "boolean") an.loop = a.loop; return { scene: { animation: an.id, name: an.name, length: an.len, loop: an.loop }, dirty: true }; }
  if (name === "list_animations") return { scene: { animations: S.anims.map((x: any) => ({ id: x.id, name: x.name, length: x.len, loop: x.loop, bones: Object.keys(x.keys).length })) }, dirty: false };
  if (name === "get_animation") { const an = needAnim(S, a.animation); const names: any = {}; (S.joints || []).forEach((j: any) => { names[j.id] = j.n || j.id; }); return { scene: { id: an.id, name: an.name, length: an.len, loop: an.loop, bones: Object.fromEntries(Object.entries(an.keys).map(([k, v]) => [names[k] ?? k, v])) }, dirty: false }; }
  if (name === "delete_animation") { const an = needAnim(S, a.animation); S.anims = S.anims.filter((x: any) => x !== an); return { scene: { deleted: an.id }, dirty: true }; }
  if (name === "add_animation_preset") {
    if (!(S.joints || []).some((j: any) => j.n === "Right Shoulder")) throw new Error("presets need the default rig: call create_rig first");
    const an = R.addPreset(S, String(a.preset), a.name ? String(a.name).slice(0, 40) : undefined); return { scene: { animation: an.id, name: an.name, length: an.len, loop: an.loop }, dirty: true };
  }
  if (name === "play_animation") {
    const an = needAnim(S, a.animation); S.play = { anim: an.id, loop: typeof a.loop === "boolean" ? a.loop : an.loop, speed: Math.max(0.1, Math.min(4, +a.speed || 1)), n: Date.now() };
    return { scene: { playing: an.name, note: "The app starts playing within ~3 seconds (MCP Live must be on)." }, dirty: true };
  }
  throw new Error("unknown tool: " + name);
}
