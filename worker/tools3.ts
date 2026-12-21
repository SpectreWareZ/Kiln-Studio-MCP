// @ts-nocheck
// KILN Studio MCP v1.3 tools: Blender-style modeling (operator stack, SDF sculpt, booleans, mirror, join) and batch building.
import * as B from "./blender.js";
import { addMeshPart, MESH_COMMON, triTotal } from "./tools2.ts";

const V3 = { type: "array", items: { type: "number" } };
const TAU = Math.PI * 2;

const primMesh = B.primMesh;
const meshOf = (p: any) => (p.shape === "mesh" ? p.mesh : primMesh(p.shape));
const worldOf = (p: any) => B.worldVerts({ mesh: meshOf(p), size: p.size, rot: p.rot, pos: p.pos });
function ensureMesh(p: any) {
  if (p.shape === "mesh") return p;
  const m = primMesh(p.shape), s = p.size || [1, 1, 1];
  p.mesh = { v: m.v.map((a: number[]) => [a[0] * s[0], a[1] * s[1], a[2] * s[2]]), f: m.f, s: m.s };
  p.shape = "mesh"; p.size = [1, 1, 1]; p.u = 0;
  return p;
}
const HEX = /^#[0-9a-f]{6}$/i;
const sizeInfo = (m: any) => { const i = B.info(m); return { vertices: i.vertices, faces: i.faces, triangles: i.triangles, size: i.bounds.size, closed: i.closed }; };

const OPS_DOC = `Operators (each is {op:"...", ...params}). Face selection 'faces' = "all" | "top"|"bottom"|"left"|"right"|"front"|"back" | [ids] | {dir:"+y"|[x,y,z], min_dot:0.6, box:[[x0,y0,z0],[x1,y1,z1]], axis:"y", min:0, max:2, invert:true}. 'top' = +Y, 'front' = -Z (Roblox front), 'right' = +X. Selection tests face centres/normals in the mesh's own space.
- transform {faces?, translate:[x,y,z], rotate:[x,y,z]deg, scale:n|[x,y,z], pivot?, radius?}: move/rotate/scale the selected faces' vertices (default: whole mesh). radius>0 = proportional editing (soft selection: nearby vertices follow with falloff).
- extrude {faces, distance, direction?, scale?, rotate?, individual?}: pull faces out along their normals (negative = push in). scale<1 tapers the end (limbs, horns, towers). Chain several extrudes + scale/transform to grow arms, legs, tails from a box or sphere.
- inset {faces, amount:0.25 (fraction) | thickness:studs, depth?}: make a smaller face inside each selected face (windows, panels, then extrude it inward).
- bevel {amount:0.1, angle:30}: chamfer every edge sharper than angle (closed meshes). Follow with catmull_clark levels 1 for rounded hard-surface edges.
- subdivide {cuts:1-4}: flat split of every face into quads (more geometry to deform).
- catmull_clark {levels:1-3}: Subdivision Surface. Turns a coarse box cage into a smooth organic form. Shading becomes smooth.
- smooth {iterations:2, factor:0.5, faces?, keep_volume:true}: relax vertices.
- mirror {axis:"x", center:0, half:"+"|"-"?, merge:0.001}: mirror modifier. Model ONE half with its centre on the plane x=0, mirror it, get a perfectly symmetric welded body.
- array {count, offset:[x,y,z], rotate:[x,y,z], scale, pivot, radial:{axis:"y",count:8}}: repeat the mesh (fence posts, teeth, spikes, petals, columns).
- solidify {thickness, offset:-1..1}: give an open surface thickness (cloth, wings, shells, bowls).
- boolean {mode:"union"|"difference"|"intersect", with:<other mesh/part id>, delete_other:true}: real CSG with another part. Both should be closed meshes (<=4000 triangles each). Use difference to cut windows, doors, holes, bites.
- deform {type:"twist"|"bend"|"taper"|"noise"|"inflate"|"clamp"|"wave", axis, angle, direction, start, end, strength, scale, seed, amount, min, max, faces?}: twist/bend about an axis, taper (scale ends), noise (rocky/organic bumps), inflate (push out along normals), clamp (flatten a bottom: {type:"clamp",axis:"y",min:0}).
- cut {axis:"y", value, keep:"both"|"above"|"below", fill:true}: slice with a plane (bisect); fill caps the cut.
- decimate {target_triangles | ratio}: reduce triangle count (needed for the 10000 triangle Roblox export).
- merge_by_distance {distance:0.0001}, fix_normals {}, flip_normals {faces?}, triangulate {}, delete_faces {faces}, keep_faces {faces}, shade {smooth:true|false}.`;

export const BL_TOOLS = [
  {
    name: "blender_help",
    description: "READ THIS FIRST for any non-trivial model. Returns the Blender-style workflow, every operator and recipes (creatures, buildings, hard-surface props). One call replaces dozens of add_part calls.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "batch",
    description: "Run MANY tool calls in ONE request (up to 100). This is how you build a whole model without placing parts one by one. calls = [{tool:'add_shape', args:{...}, as:'body'}, {tool:'modify_mesh', args:{id:'$body', ops:[...]}}]. 'as' names the id of the part that call created; later args may use the string '$name' wherever an id is expected (id, ids, with, a, b, parent, child). Calls run in order. If any call fails, NOTHING is saved and the error says which call failed, so fix it and resend. Not for take_screenshot or get_scene.",
    inputSchema: { type: "object", properties: { calls: { type: "array", items: { type: "object", properties: { tool: { type: "string" }, args: { type: "object" }, as: { type: "string" } }, required: ["tool"] } } }, required: ["calls"] },
  },
  {
    name: "modify_mesh",
    description: "Also loop_cut {edge:[vertexA,vertexB], t} and bridge {faces:[i,j]}, circle {loop:[vertex ids in order], radius?}. Blender-style modifier/operator STACK applied in order to an existing mesh (primitives are converted to meshes automatically). Use it to extrude, inset, bevel, subdivide, smooth, mirror, array, boolean, solidify, deform, cut and decimate. Returns the new counts and size. " + OPS_DOC,
    inputSchema: { type: "object", properties: { id: { description: "part id (or '$name' inside batch)" }, ops: { type: "array", items: { type: "object", properties: { op: { type: "string", enum: B.OP_NAMES } }, required: ["op"], additionalProperties: true } }, name: { type: "string" }, color: { type: "string" }, smooth: { type: "boolean" } }, required: ["id", "ops"] },
  },
  {
    name: "add_sculpt",
    description: "ORGANIC SCULPTING from signed-distance shapes (like metaballs / Blender skin + remesh). Blend spheres, ellipsoids, capsules/bones, cones, boxes, tori and cylinders with smooth unions into ONE seamless watertight mesh: bodies, creatures, characters, birds, dragons, hands, rocks, trees, clouds, food. parts = [{type:'ellipsoid', center:[0,3,0], radius:[1.2,1.8,0.9]}, {type:'capsule', a:[0,2,0], b:[2,4,1], r1:0.5, r2:0.25, k:0.6}, ...]. type: sphere{center,radius} | ellipsoid{center,radius:[rx,ry,rz],rot?} | box{center,size,round?,rot?} | capsule or bone{a,b,r1,r2} (tapered limb) | cone{a,b,r1} | cylinder{a,b,radius} | torus{center,radius,tube,axis} | plane{normal,d} (only for cutting). op:'add'(default)|'sub'(carve away)|'intersect'. k = blend smoothness in studs (0 = hard union, 0.3-1 = organic joins; use ~half the thinner limb radius). Later shapes blend with the earlier ones, so list the big body first, then limbs, then details, then 'sub' for eye sockets/mouths. mirror:'x' makes the left/right side symmetric for free (give only the +X half). noise:{strength,scale,seed} adds rocky/skin bumps. target_triangles (default 4000) automatically picks the resolution to fit the Roblox export budget; raise it for hero pieces. Result is smooth-shaded; follow with modify_mesh for booleans/bevel. Single colour per sculpt: make separate sculpts for differently coloured parts (beak, feathers, eyes).",
    inputSchema: { type: "object", properties: { ...MESH_COMMON, parts: { type: "array", items: { type: "object", additionalProperties: true } }, mirror: { type: "string", enum: ["x", "y", "z"] }, mirror_at: { type: "number" }, resolution: { type: "integer", description: "grid cells along the longest side, 10-110 (default 40, auto-lowered to fit target_triangles)" }, target_triangles: { type: "integer" }, noise: { type: "object", properties: { strength: { type: "number" }, scale: { type: "number" }, seed: { type: "integer" } } }, smooth_iterations: { type: "integer" } }, required: ["parts"] },
  },
  { name: "mesh_info", description: "Inspect a mesh like Blender's statistics: vertex/face/triangle counts, bounds, whether it is closed (watertight), volume, area and how many faces point +x/-x/+y/-y/+z/-z. Use it to verify size and to choose face selections.", inputSchema: { type: "object", properties: { id: {} }, required: ["id"] } },
  { name: "to_mesh", description: "Convert a block/ball/cyl/wedge part into an editable mesh (Blender 'Convert to Mesh'), keeping its look. Not needed before modify_mesh (it converts automatically).", inputSchema: { type: "object", properties: { id: {} }, required: ["id"] } },
  { name: "bake_transform", description: "Apply rotation and size into the mesh vertices (Blender 'Apply Scale/Rotation') so size becomes [1,1,1] and rot [0,0,0]. origin: 'keep' (default) | 'center' (origin at the bounding-box centre) | 'bottom' (origin at the bottom centre, handy for placing on the ground).", inputSchema: { type: "object", properties: { id: {}, origin: { type: "string", enum: ["keep", "center", "bottom"] } }, required: ["id"] } },
  { name: "mirror_part", description: "Create a mirrored copy of a part across a WORLD plane (Blender Mirror for placed objects): build the left wing/arm/leg/headlight once and get the right one. axis 'x' (default), 'y' or 'z'; center = plane position (default 0). The copy is a mesh with flipped winding, same colour/material, name + ' (mirror)'.", inputSchema: { type: "object", properties: { id: {}, axis: { type: "string", enum: ["x", "y", "z"] }, center: { type: "number" }, name: { type: "string" } }, required: ["id"] } },
  { name: "join_meshes", description: "Join several parts into ONE mesh part (Blender Ctrl+J). Cuts part count, makes one selectable object for the whole model. Colours merge into the first part's colour. delete_sources defaults to true.", inputSchema: { type: "object", properties: { ids: { type: "array", items: {} }, name: { type: "string" }, delete_sources: { type: "boolean" }, smooth: { type: "boolean" } }, required: ["ids"] } },
];
export const BL_NAMES = new Set(BL_TOOLS.map((t: any) => t.name));

const HELP = `KILN Studio / Blender-style workflow (read once)

1. Think in the same order as Blender: blockout -> shape -> detail -> assemble.
2. NEVER place dozens of parts one by one. Use batch to send a whole model in one request, and mesh tools to make real geometry:
   - add_sculpt: organic things (animals, birds, people, monsters, plants, rocks, food). Spheres/ellipsoids/capsules blended with k>0 give seamless skin. mirror:'x' for symmetry.
   - add_shape / add_loft / add_sweep / add_lathe / add_extrude: ready-made and profile-based forms.
   - modify_mesh: the Blender operator stack (extrude, inset, bevel, subdivide, catmull_clark, mirror, array, solidify, boolean, deform, cut, decimate...).
   - add_mesh: raw vertices+faces for anything else.
3. Units are studs, Y up, ground y=0. A character is ~5 studs tall. New meshes sit on the ground by default.
4. Budget: Roblox export is capped at 10000 triangles for the whole scene. Check mesh_info / the 'scene_triangles' value. Use decimate or target_triangles.
5. Colour per part. Split by material: feathers, beak, eyes, armour trim are separate sculpts/meshes with their own colour and PBR (material:'gold','chrome','emissive_white', ...).
6. After a pass, take_screenshot (MCP Live must be on) and correct what looks wrong.

Recipes
- Bird / eagle (like a fantasy phoenix): add_sculpt body: ellipsoid torso, sphere head, cone beak (separate gold sculpt), capsules for legs, mirror:'x'. Wings: add_loft or add_sweep for each feather (blade-shaped ellipsoid or cone, rotated) via add_sculpt parts of thin ellipsoids {radius:[0.15,0.04,1.6]} fanned with rot, then mirror_part. Armour/trim: add_shape gear/crescent/gem + gold material. Glow lines: thin capsules with material 'emissive_white' or pbr emissive cyan.
- Creature limb: start with a sphere/box, modify_mesh [{op:'extrude',faces:'bottom',distance:2,scale:0.7},{op:'extrude',faces:'bottom',distance:2,scale:0.6},{op:'catmull_clark',levels:2}] -> smooth tapering limb.
- Hard-surface prop (crate, robot, gun, car panel): block -> inset faces -> extrude inward -> bevel {amount:0.08} -> optionally catmull_clark levels:1.
- Symmetric body: model half at x>=0, then {op:'mirror',axis:'x'}; or build one side then mirror_part.
- Windows / doors / holes: boolean difference with a box or cylinder (delete_other:true).
- Building floors/columns/fences: model one, then {op:'array',count:8,offset:[0,12,0]} or radial array.
- Terrain / rocks: add_mesh_shape grid or add_sculpt with noise.
- Smooth surfaces are cheap in triangles only when low-poly: use catmull_clark on cages of 50-200 faces, not on dense meshes.

batch example (one request):
{"calls":[
 {"tool":"add_sculpt","as":"body","args":{"name":"Body","color":"#3b3fd1","mirror":"x","parts":[{"type":"ellipsoid","center":[0,4,0],"radius":[1.4,2.2,1.1]},{"type":"sphere","center":[0,6.6,0.2],"radius":0.9,"k":0.5},{"type":"capsule","a":[0.8,2.2,0],"b":[1.0,0.2,0.3],"r1":0.6,"r2":0.35,"k":0.5}]}},
 {"tool":"modify_mesh","args":{"id":"$body","ops":[{"op":"deform","type":"noise","strength":0.05,"scale":3}]}}
]}`;

function deepResolve(x: any, names: any): any {
  if (typeof x === "string" && x.startsWith("$") && Object.prototype.hasOwnProperty.call(names, x.slice(1))) return names[x.slice(1)];
  if (Array.isArray(x)) return x.map((y) => deepResolve(y, names));
  if (x && typeof x === "object") { const o: any = {}; for (const k of Object.keys(x)) o[k] = deepResolve(x[k], names); return o; }
  return x;
}
const idOf = (r: any) => (r && (r.added?.id ?? r.id ?? r.updated?.id ?? (typeof r.added === "number" ? r.added : undefined)));

export function runBlender(name: string, a: any, S: any, run: any): any {
  const P = (id: any) => { const p = S.parts.find((x: any) => x.id === id); if (!p) throw new Error("no part with id " + JSON.stringify(id)); return p; };
  const del = (ids: number[]) => { S.parts = S.parts.filter((p: any) => !ids.includes(p.id)); S.joints = (S.joints || []).filter((j: any) => !ids.includes(j.a) && !ids.includes(j.b)); };

  if (name === "blender_help") return { scene: { guide: HELP, operators: OPS_DOC }, dirty: false };

  if (name === "batch") {
    const calls = a.calls; if (!Array.isArray(calls) || !calls.length || calls.length > 100) throw new Error("calls must be 1-100 entries");
    const names: any = {}, results: any[] = []; let dirty = false;
    calls.forEach((c: any, i: number) => {
      const tn = c && (c.tool || c.name); if (typeof tn !== "string") throw new Error(`call ${i + 1}: missing 'tool' — nothing was saved`);
      if (tn === "batch" || tn === "take_screenshot") throw new Error(`call ${i + 1}: '${tn}' cannot run inside batch — nothing was saved`);
      let r: any;
      try { r = run(tn, deepResolve(c.args || c.arguments || {}, names), S); } catch (e) { throw new Error(`call ${i + 1} (${tn}) failed: ${(e as Error).message} — nothing was saved, fix it and resend the batch`); }
      if (r.dirty) dirty = true;
      const id = idOf(r.scene); if (c.as && id != null) names[String(c.as)] = id;
      let txt = JSON.stringify(r.scene); if (txt.length > 600) txt = txt.slice(0, 600) + "…";
      results.push({ n: i + 1, tool: tn, as: c.as, id, result: txt.length < 600 ? r.scene : txt });
    });
    return { scene: { ok: true, calls: results.length, results, scene_triangles: triTotal(S) }, dirty };
  }

  if (name === "mesh_info") {
    const p = P(a.id), m = p.shape === "mesh" ? p.mesh : primMesh(p.shape);
    return { scene: { id: p.id, name: p.name, shape: p.shape, pos: p.pos, rot: p.rot, size: p.size, ...B.info(m) }, dirty: false };
  }
  if (name === "to_mesh") { const p = ensureMesh(P(a.id)); return { scene: { id: p.id, ...sizeInfo(p.mesh) }, dirty: true }; }

  if (name === "modify_mesh") {
    const p = ensureMesh(P(a.id)), kill: number[] = [];
    const ctx = {
      other: (id: any) => {
        const o = P(id); if (o === p) throw new Error("boolean needs a different part");
        const m = meshOf(o); return { v: B.toLocal(p, worldOf(o)), f: m.f.map((q: number[]) => q.slice()), s: m.s };
      },
    };
    (a.ops || []).forEach((o: any) => { if (o && o.op === "boolean" && o.delete_other) kill.push(o.with); });
    let R = B.runStack({ v: p.mesh.v, f: p.mesh.f, s: p.mesh.s }, a.ops, ctx);
    if (typeof a.smooth === "boolean") R.s = a.smooth;
    p.mesh = { v: R.v.map((q: number[]) => q.map((x) => Math.round(x * 1000) / 1000)), f: R.f, s: !!R.s };
    if (typeof a.name === "string") p.name = a.name.slice(0, 60);
    if (HEX.test(a.color || "")) p.color = a.color;
    if (kill.length) del(kill.filter((id) => id !== p.id));
    return { scene: { id: p.id, name: p.name, ...sizeInfo(p.mesh), scene_triangles: triTotal(S) }, dirty: true };
  }

  if (name === "add_sculpt") {
    const m = B.sdfMesh(a);
    const r = addMeshPart(S, a, m, "Sculpt");
    return { scene: { added: r, scene_triangles: triTotal(S), tip: "Use modify_mesh for booleans/bevel, mirror_part for symmetric pieces." }, dirty: true };
  }

  if (name === "bake_transform") {
    const p = ensureMesh(P(a.id)), W = B.worldVerts({ mesh: p.mesh, size: p.size, rot: p.rot, pos: [0, 0, 0] });
    let off = [0, 0, 0];
    if (a.origin === "center" || a.origin === "bottom") { const b = B.bounds({ v: W }); off = a.origin === "center" ? b.center : [b.center[0], b.min[1], b.center[2]]; }
    p.mesh = { v: W.map((q: number[]) => [q[0] - off[0], q[1] - off[1], q[2] - off[2]].map((x) => Math.round(x * 1000) / 1000)), f: p.mesh.f, s: p.mesh.s };
    p.pos = p.pos.map((x: number, i: number) => Math.round((x + off[i]) * 1000) / 1000); p.rot = [0, 0, 0]; p.size = [1, 1, 1];
    return { scene: { id: p.id, pos: p.pos, ...sizeInfo(p.mesh) }, dirty: true };
  }

  if (name === "mirror_part") {
    const p = P(a.id), ax = { x: 0, y: 1, z: 2 }[String(a.axis || "x")], c = typeof a.center === "number" ? a.center : 0;
    if (ax === undefined) throw new Error("axis must be x, y or z");
    const m = meshOf(p), W = worldOf(p).map((q: number[]) => { const r = q.slice(); r[ax] = 2 * c - r[ax]; return r; });
    const b = B.bounds({ v: W }), cen = b.center.map((x: number) => Math.round(x * 1000) / 1000);
    const mm = { v: W.map((q: number[]) => q.map((x, i) => x - cen[i])), f: m.f.map((q: number[]) => q.slice().reverse()), s: m.s };
    const r = addMeshPart(S, {}, mm, p.name, { name: a.name || String(p.name).slice(0, 48) + " (mirror)", color: p.color, pos: cen, rot: [0, 0, 0], size: [1, 1, 1], pbrArgs: { pbr: p.pbr || {} } });
    const np = P(r.id); if (p.mat) np.mat = p.mat; if (p.tr) np.tr = p.tr; if (p.pbr) np.pbr = { ...p.pbr };
    return { scene: { added: r, scene_triangles: triTotal(S) }, dirty: true };
  }

  if (name === "join_meshes") {
    const ids = (a.ids || []).filter((x: any, i: number, l: any[]) => l.indexOf(x) === i); if (ids.length < 2) throw new Error("give at least 2 ids");
    const ps = ids.map(P), list = ps.map((p: any) => ({ v: worldOf(p), f: meshOf(p).f.map((q: number[]) => q.slice()), s: meshOf(p).s }));
    const J = B.join(list), b = B.bounds(J), cen = b.center.map((x: number) => Math.round(x * 1000) / 1000);
    J.v = J.v.map((q: number[]) => q.map((x, i) => x - cen[i])); if (typeof a.smooth === "boolean") J.s = a.smooth;
    const first = ps[0];
    const r = addMeshPart(S, {}, J, "Joined", { name: a.name || first.name + " (joined)", color: first.color, pos: cen, rot: [0, 0, 0], size: [1, 1, 1], pbrArgs: { pbr: first.pbr || {} } });
    const np = P(r.id); if (first.mat) np.mat = first.mat; if (first.pbr) np.pbr = { ...first.pbr };
    if (a.delete_sources !== false) del(ids);
    return { scene: { added: r, joined: ids.length, scene_triangles: triTotal(S) }, dirty: true };
  }
  throw new Error("unknown tool: " + name);
}
