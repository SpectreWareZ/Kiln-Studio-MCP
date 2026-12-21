// @ts-nocheck
// KILN Studio MCP v1.9.4 tools: the universal modeling engine (plan -> assemble -> validate -> refine), UVs, materials, auto rig.
// Everything runs inside this function / the app with engine.js. No external Blender server.
import * as FE from "./engine.js";

const V3 = { type: "array", items: { type: "number" } };

export const ENGINE_GUIDE = `WORKFLOW (works for ANY object: cars, creatures, buildings, furniture, weapons, plants, robots...)
1. PLAN: list the real components of the object, with real-world proportions (Roblox scale: character ~5 studs tall, door 4x7, car ~14 long 6 wide 5 tall).
2. BUILD with build_model: components are placed RELATIVE to each other with attach:{to, side, align, overlap}. NEVER guess absolute x/y/z for connected parts. The engine solves positions so parts touch, then validates and auto-fixes floating parts, grounds the model and checks symmetry.
3. READ the health report in the result. If issues remain, use attach_parts / auto_fix / update_part, then validate_scene again until the score is 100.
4. Finish: apply_material (presets or procedural textures), unwrap_uv for textured meshes, auto_rig if it should move, take_screenshot to check.

COMPONENT: { id, name, dims:[x,y,z] (LOCAL size before rot, studs), rot:[x,y,z] deg, color, material, role,
  shape: block|ball|cyl|wedge|corner  (fast primitives, exported as real parts)   OR   type: rounded_box|sphere|cylinder|cone|capsule|torus|prism|pyramid|plane (smooth meshes)   OR   gen:{...} custom topology:
    gen {type:"lathe", profile:[[radius,y],...], seg, closed?}   revolve: wheels, tyres, vases, bottles, columns, cups (closed:true joins last ring to first for tyres/pipes)
    gen {type:"loft", axis:"z", seg, steps, sections:[{at, w, h, cx, cy, n, roll, flatBottom, flatTop}]}   cross-sections along an axis, w/h are HALF sizes, n=2 ellipse, 4 rounded box, 8 boxy; point end = w:0,h:0. Car bodies, fuselages, hulls, torsos, wings, fish. Use flatBottom:0 on parts that must sit on something.
    gen {type:"sweep", path:[[x,y,z],...], radius:[r0,r1,...] | rx/ry, cap:"flat"|"round"|"none"}   tubes: limbs, tails, necks, pipes, cables, handles
    gen {type:"extrude", outline:[[x,y],...], depth}   any flat outline pulled into a solid (concave ok): gears, brackets, signs, wings
    gen {type:"sdf", parts:[...]}   organic blobs (same as add_sculpt)
    ops:[...]   any modify_mesh operators after generation (bevel, catmull_clark, subdivide, boolean {with:<component id>} ...). Mark cutter components tool:true so they are not emitted.
  PLACEMENT (pick one):
    pos:[x,y,z]                                   absolute (only for the FIRST/root component)
    attach:{ to:<component id | existing part id/name | "ground">, side:"top|bottom|left|right|front|back|center|inside",
             align:{x,y,z}  each = 0..1 | "min|center|max" | [fractionOnTarget, fractionOnMe],
             overlap:0.05 (how deep it sinks into the target so it is truly fused), gap:0, offset:[x,y,z] }
    Directions: top=+Y, right=+X, front=-Z (Roblox front), back=+Z.
    Example wheel: attach:{to:"body", side:"left", align:{y:[0,0.5], z:[0.2,0.5]}, overlap:0.2}, mirror:"x"   (centre of wheel on the body's underside line, 20% from the front)
  mirror:"x" creates the mirrored twin (named _R / Right) automatically.   repeat:{count, step:[x,y,z]} makes rows (windows, seats, fence posts).
PLAN: { name, ground:true, allow_air:false, symmetry_x:0, expect:[L,W,H]?, components:[...] }`;

export const FE_TOOLS = [
  { name: "engine_guide", description: "Read this FIRST for any modeling job. Explains the plan -> assemble -> validate -> refine workflow, the build_model component format, placement rules and materials.", inputSchema: { type: "object", properties: {} } },
  { name: "build_model", description: "Build a whole model from a plan. Components are generated (primitives, lathe, loft, sweep, extrude, sdf + modify_mesh ops), placed RELATIVE to each other (attach side/align/overlap), mirrored, repeated, boolean-cut, then the engine validates the result (floating parts, ground contact, symmetry, mesh health) and auto-fixes what it can. Returns ids, health score and remaining issues. Call engine_guide for the format. All-or-nothing: on error nothing is saved.", inputSchema: { type: "object", properties: { plan: { type: "object", description: "{name, ground, allow_air, symmetry_x, expect, components:[...]}" }, replace: { type: "boolean", description: "clear the scene first (default false: add to it)" }, autofix: { type: "boolean", description: "default true" } }, required: ["plan"] } },
  { name: "validate_scene", description: "Health check of the scene (or of ids): connected groups, floating parts and by how far, hovering/buried models, parts under the baseplate, zero/huge sizes, asymmetric left/right pairs, broken meshes (holes, inside-out, non-manifold), size vs expectation. Score 0-100.", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, allow_air: { type: "boolean", description: "true for flying things/space scenes: do not require ground contact" }, expect: { ...V3, description: "[length,width,height] expected overall size" }, tolerance: { type: "number", description: "contact tolerance in studs, default 0.12" } } } },
  { name: "auto_fix", description: "Repair the scene: fix broken meshes, glue floating groups onto the nearest part (moving the smaller group along as few axes as possible), restore left/right symmetry, and drop the model onto the baseplate. Returns what it changed and the new score.", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, allow_air: { type: "boolean" }, max_move: { type: "number", description: "largest move allowed to close a gap, studs" }, ground: { type: "boolean" }, repair_meshes: { type: "boolean" } } } },
  { name: "attach_parts", description: "Move an existing part so it attaches to another one (side/align/overlap like build_model). Use it to fix a single misplaced part.", inputSchema: { type: "object", properties: { id: {}, to: {}, side: { type: "string" }, align: { type: "object" }, overlap: { type: "number" }, gap: { type: "number" }, offset: V3 }, required: ["id", "to"] } },
  { name: "ground_model", description: "Lower/raise the given parts (default all) so the lowest point rests exactly on the baseplate (y=0).", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } } } } },
  { name: "repair_mesh", description: "Weld duplicate vertices, remove degenerate faces, unify face directions so all point outwards, close small holes. ids default = every mesh.", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, max_hole_edges: { type: "number" } } } },
  { name: "unwrap_uv", description: "UV WRAPPING (Mesh Engine 2.0). Generate UVs for meshes. mode: smart (angle-based islands packed into an atlas, least stretch), cube (6 box charts), cylinder, sphere, planar (axis x|y|z), lightmap (many small non-overlapping islands). Optional scale (number or [u,v]), rotate (deg), offset [u,v], flip 'u'|'v'|'uv', margin (island gap), angle (smart). The app keeps the wrap and uses it for textures, normal maps and every export format. Returns islands, atlas utilization and stretch.", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, mode: { type: "string", enum: ["smart", "auto", "cube", "box", "cylinder", "sphere", "planar", "lightmap"] }, angle: { type: "number", description: "max island angle in degrees (smart), default 52" }, axis: { type: "string", enum: ["x", "y", "z"] }, margin: { type: "number" }, scale: {}, rotate: { type: "number" }, offset: { type: "array", items: { type: "number" } }, flip: { type: "string" } }, required: ["ids"] } },
  { name: "apply_material", description: "Give parts a material. preset: " + FE.MATERIAL_NAMES.join(", ") + ". Optional color override and/or a procedural texture {kind: " + FE.TEXTURE_KINDS.join("|") + ", c1, c2, c3, scale, seed} (tileable, with bump). tr = transparency 0..1. Without preset/texture the material is guessed from each part's name (tire -> rubber, window -> glass, headlight -> emissive ...).", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, preset: { type: "string" }, color: { type: "string" }, texture: { type: "object" }, tr: { type: "number" }, pbr: { type: "object" } } } },
  { name: "auto_rig", description: "Create a skeleton from the model's real connections (parent/child from attachments or contact): joints at the contact centre, wheel/propeller spin axes from geometry, and ready animations (Drive for wheels, Walk for 2/4 legs, Idle, door Open). Works on any assembled model.", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, root: {}, kind: { type: "string", description: "auto|vehicle|biped|quadruped|generic" }, animations: { type: "boolean" } } } },
];
export const FE_NAMES = new Set(FE_TOOLS.map((t: any) => t.name));

const pickIds = (S: any, ids: any) => (Array.isArray(ids) && ids.length ? ids : undefined);
const summary = (rep: any) => ({ score: rep.score, ok: rep.ok, parts: rep.stats.parts, triangles: rep.stats.triangles, groups: rep.stats.components, bounds: rep.stats.bounds, issues: rep.issues.map((i: any) => ({ severity: i.severity, type: i.type, parts: i.parts, message: i.message, fix: i.fix })) });

export function runEngine(name: string, a: any, S: any) {
  S.parts = S.parts || []; S.joints = S.joints || [];
  if (name === "engine_guide") return { scene: { guide: ENGINE_GUIDE, engine: FE.FE_VERSION, materials: FE.MATERIAL_NAMES, textures: FE.TEXTURE_KINDS, primitives: FE.PRIMITIVES }, dirty: false };
  if (name === "build_model") {
    if (a.replace) { S.parts = []; S.joints = []; S.anims = []; S.rig = null; S.nid = 1; }
    const work = JSON.parse(JSON.stringify(S)); // all or nothing
    const r = FE.buildModel(a.plan, work, { autofix: a.autofix !== false });
    Object.assign(S, work);
    for (const p of S.parts) if (p.shape === "mesh" && p.mesh) p.mesh.v = p.mesh.v.map((q: number[]) => q.map((x) => Math.round(x * 1000) / 1000));
    return { scene: { built: r.names.length, ids: Object.fromEntries(r.names.map((n: string, i: number) => [n, r.ids[i]])), fixed: r.fixes.map((f: any) => f.detail), unresolved: r.unresolved, health: summary(r.report), next: r.report.ok ? "Model is connected and grounded. Apply materials, then take_screenshot to check proportions." : "Fix the remaining issues (attach_parts / update_part), then validate_scene again." }, dirty: true };
  }
  if (name === "validate_scene") {
    const rep = FE.analyze(S, { ids: pickIds(S, a.ids), allowAir: !!a.allow_air, expect: a.expect, tol: a.tolerance });
    return { scene: { ...summary(rep), text: FE.formatReport(rep) }, dirty: false };
  }
  if (name === "auto_fix") {
    const fx = FE.autoFix(S, { ids: pickIds(S, a.ids), allowAir: !!a.allow_air, maxMove: a.max_move, ground: a.ground, repair: a.repair_meshes });
    return { scene: { changed: fx.applied.map((x: any) => x.detail), unresolved: fx.unresolved, score_before: fx.before.score, score_after: fx.after.score, remaining: fx.after.issues.map((i: any) => i.message) }, dirty: fx.applied.length > 0 };
  }
  if (name === "attach_parts") { const pos = FE.attachParts(S, a.id, a.to, { side: a.side, align: a.align, overlap: a.overlap, gap: a.gap, offset: a.offset }); return { scene: { id: a.id, pos }, dirty: true }; }
  if (name === "ground_model") { const d = FE.groundParts(S, pickIds(S, a.ids)); return { scene: { moved_y: d }, dirty: d !== 0 }; }
  if (name === "repair_mesh") {
    const out: any[] = [];
    for (const p of S.parts) { if (p.shape !== "mesh" || (a.ids && a.ids.indexOf(p.id) < 0)) continue; const r = FE.repairMesh(p.mesh, { keepOpen: p.open, maxHoleEdges: a.max_hole_edges }); if (r.log[0] !== "mesh was already clean") { p.mesh = r.mesh; out.push({ id: p.id, name: p.name, log: r.log }); } }
    return { scene: { repaired: out }, dirty: out.length > 0 };
  }
  if (name === "unwrap_uv") {
    const out: any[] = [];
    for (const id of a.ids || []) {
      const p = S.parts.find((x: any) => x.id === id); if (!p || p.shape !== "mesh") throw new Error("part " + id + " is not a mesh (use to_mesh first)");
      const spec: any = { mode: a.mode || "smart", angle: a.angle || 52, axis: a.axis, margin: a.margin, scale: a.scale, rotate: a.rotate, offset: a.offset, flip: a.flip };
      Object.keys(spec).forEach((k) => spec[k] === undefined && delete spec[k]);
      const u = FE.unwrap(p.mesh, spec); p.uvmap = spec; out.push({ id, name: p.name, ...u.uvInfo });
    }
    return { scene: { unwrapped: out, note: "UVs are computed by the app from the mesh whenever it is drawn, so they stay valid after edits." }, dirty: true };
  }
  if (name === "apply_material") {
    const ids = a.ids && a.ids.length ? a.ids : S.parts.map((p: any) => p.id), n: string[] = [];
    for (const id of ids) {
      const p = S.parts.find((x: any) => x.id === id); if (!p) continue;
      FE.applyMaterialSpec(p, a.preset || a.pbr || a.texture || a.tr !== undefined || a.color ? { preset: a.preset, color: a.color, pbr: a.pbr, tr: a.tr, tex: a.texture ? { proc: a.texture, repeat: a.texture.repeat || 1 } : undefined } : undefined, a.color, {});
      if (a.color && /^#[0-9a-f]{6}$/i.test(a.color)) p.color = a.color; n.push(p.name);
    }
    return { scene: { materials_applied: n.length, parts: n.slice(0, 40) }, dirty: n.length > 0 };
  }
  if (name === "auto_rig") { const r = FE.autoRig(S, { ids: pickIds(S, a.ids), root: a.root, kind: a.kind, anims: a.animations !== false }); return { scene: { ...r, next: "Use play_animation to preview (e.g. Drive / Walk)." }, dirty: true }; }
  throw new Error("unknown tool: " + name);
}
