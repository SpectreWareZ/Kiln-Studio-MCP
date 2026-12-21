/* ---------------- 10-core.js ---------------- */
import * as B from "./blender.js";
// KILN Studio Mesh Engine 1.5 (plain JS, no dependencies, no Blender server).
// Runs natively inside the app (window.FE) and in the MCP edge function. Y is up, units are studs.
// A scene is { parts:[{id,name,shape,pos,rot,size,mesh?,...}], joints:[], anims:[] } exactly like the app's project data.
// This file is generated: edit engine-src/*.js and run `node tools/build-engine.mjs`.
export const FE_VERSION = "1.5.0";
export const MESH_ENGINE = { name: "Mesh Engine 1.5", version: "1.5.0" };
const TAU = Math.PI * 2, D2R = Math.PI / 180;
const isNum = (x) => typeof x === "number" && isFinite(x);
const num = (x, d) => (isNum(x) ? x : d);
const r3 = (x) => Math.round(x * 1000) / 1000;
const fail = (m) => { throw new Error(m); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a) => { const l = len(a); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const AXN = ["x", "y", "z"];

/* =====================================================================
 *  Part geometry in world space
 * ===================================================================== */
export function meshOf(p) { return p.shape === "mesh" ? p.mesh : B.primMesh(p.shape); }
function okMesh(m) { return !!(m && Array.isArray(m.v) && Array.isArray(m.f) && m.v.length && m.f.length); }
/** World-space copy of a part's mesh: { v, f }. */
export function worldMesh(p) {
  const m = meshOf(p); if (!okMesh(m)) return { v: [], f: [] };
  return { v: B.worldVerts({ mesh: m, size: p.size || [1, 1, 1], rot: p.rot || [0, 0, 0], pos: p.pos || [0, 0, 0] }), f: m.f };
}
function boxOf(v) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of v) for (let k = 0; k < 3; k++) { if (p[k] < mn[k]) mn[k] = p[k]; if (p[k] > mx[k]) mx[k] = p[k]; }
  if (!v.length) return { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0], center: [0, 0, 0] };
  return { min: mn, max: mx, size: sub(mx, mn), center: mul(add(mn, mx), 0.5) };
}
export function partBox(p) { return boxOf(worldMesh(p).v); }
const boxVol = (b) => Math.max(1e-9, b.size[0]) * Math.max(1e-9, b.size[1]) * Math.max(1e-9, b.size[2]);
function boxGap(a, b) { // distance between two AABBs (0 when overlapping)
  let s = 0; for (let k = 0; k < 3; k++) { const d = Math.max(a.min[k] - b.max[k], b.min[k] - a.max[k], 0); s += d * d; } return Math.sqrt(s);
}

/** Even-ish surface samples (vertices + subdivided triangles) so contact tests see big flat faces too. */
export function surfacePoints(w, step, cap) {
  const V = w.v, pts = []; step = Math.max(0.02, step || 0.3); cap = cap || 2500;
  const tris = []; let est = 0;
  for (const q of w.f) for (let k = 1; k < q.length - 1; k++) {
    const a = V[q[0]], b = V[q[k]], c = V[q[k + 1]]; tris.push([a, b, c]);
    const e = Math.max(dist(a, b), dist(b, c), dist(c, a)), n = Math.max(1, Math.ceil(e / step)); est += n * n / 2;
  }
  const sc = est > cap ? Math.sqrt(est / cap) : 1, st = step * sc;
  for (const p of V) pts.push(p);
  for (const [a, b, c] of tris) {
    const e = Math.max(dist(a, b), dist(b, c), dist(c, a)), n = Math.max(1, Math.ceil(e / st));
    if (n < 2) { pts.push([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]); continue; }
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const u = i / n, v = j / n, w2 = 1 - u - v;
      pts.push([a[0] * w2 + b[0] * u + c[0] * v, a[1] * w2 + b[1] * u + c[1] * v, a[2] * w2 + b[2] * u + c[2] * v]);
    }
  }
  return pts;
}

/* spatial hash of points, cell = r */
function grid(pts, r) {
  const g = new Map(), inv = 1 / r;
  const key = (x, y, z) => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096);
  pts.forEach((p, i) => { const k = key(Math.floor(p[0] * inv), Math.floor(p[1] * inv), Math.floor(p[2] * inv)); let l = g.get(k); if (!l) g.set(k, (l = [])); l.push(i); });
  g.near = (p, off) => { // true as soon as some point is within r of p+off
    const x = p[0] + off[0], y = p[1] + off[1], z = p[2] + off[2], cx = Math.floor(x * inv), cy = Math.floor(y * inv), cz = Math.floor(z * inv);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const l = g.get(key(cx + a, cy + b, cz + c)); if (!l) continue;
      for (const i of l) { const q = pts[i]; if (Math.hypot(q[0] - x, q[1] - y, q[2] - z) <= r) return i; }
    } return -1;
  };
  return g;
}
/** Min distance between two point clouds, only reported when it is <= r (otherwise Infinity). */
function touching(A, gridB, off) { for (let i = 0; i < A.length; i++) if (gridB.near(A[i], off || [0, 0, 0]) >= 0) return true; return false; }
function subsample(pts, n) { if (pts.length <= n) return pts; const o = [], s = pts.length / n; for (let i = 0; i < n; i++) o.push(pts[Math.floor(i * s)]); return o; }
/** Brute-force nearest pair between two clouds (subsampled): { d, a, b } */
function nearestPair(A, Bp) {
  A = subsample(A, 320); Bp = subsample(Bp, 320);
  let best = Infinity, ia = 0, ib = 0;
  for (let i = 0; i < A.length; i++) { const p = A[i]; for (let j = 0; j < Bp.length; j++) { const q = Bp[j], d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (d < best) { best = d; ia = i; ib = j; } } }
  return { d: Math.sqrt(best), a: A[ia], b: Bp[ib] };
}

/* point inside closed mesh (ray parity, +X with a tiny skew) */
function insideMesh(w, p) {
  const V = w.v, o = p, d = [1, 1.3e-4, 0.7e-4]; let hits = 0;
  for (const q of w.f) for (let k = 1; k < q.length - 1; k++) {
    const a = V[q[0]], b = V[q[k]], c = V[q[k + 1]];
    if (Math.max(a[0], b[0], c[0]) < o[0]) continue;
    const e1 = sub(b, a), e2 = sub(c, a), h = cross(d, e2), det = dot(e1, h); if (Math.abs(det) < 1e-12) continue;
    const f = 1 / det, s = sub(o, a), u = f * dot(s, h); if (u < 0 || u > 1) continue;
    const qv = cross(s, e1), v = f * dot(d, qv); if (v < 0 || u + v > 1) continue;
    if (f * dot(e2, qv) > 1e-9) hits++;
  }
  return (hits & 1) === 1;
}

/* =====================================================================
 *  Mesh validation and repair
 * ===================================================================== */
const EK = 1048576, ek = (a, b) => (a < b ? a * EK + b : b * EK + a);
/** Deep health check of one mesh. Returns { ok, issues:[{type,severity,message,count}], stats }. */
export function validateMesh(m, o) {
  o = o || {}; const iss = [], push = (type, severity, message, count) => iss.push({ type, severity, message, count });
  if (!okMesh(m)) { push("empty", "error", "mesh has no vertices or faces", 0); return { ok: false, issues: iss, stats: null }; }
  let bad = 0;
  for (const p of m.v) if (!(p && p.length === 3 && p.every(isNum))) bad++;
  if (bad) { push("nan", "error", bad + " vertices have missing or non-finite coordinates", bad); return { ok: false, issues: iss, stats: null }; }
  let oob = 0, degenerate = 0, tiny = 0; const E = new Map(); let dupFaces = 0; const seen = new Set();
  m.f.forEach((q) => {
    if (q.length < 3 || q.some((i) => !(i >= 0 && i < m.v.length && i % 1 === 0))) { oob++; return; }
    const n = B.normalOf(m.v, q), L = len(n); if (L < 1e-10) degenerate++; else if (L < 1e-5) tiny++;
    const sk = q.slice().sort((a, b) => a - b).join(","); if (seen.has(sk)) dupFaces++; seen.add(sk);
    for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], k = ek(a, b); let l = E.get(k); if (!l) E.set(k, (l = [])); l.push(a < b ? 1 : -1); }
  });
  if (oob) push("bad_index", "error", oob + " faces reference missing vertices", oob);
  let open = 0, non = 0, flip = 0;
  for (const l of E.values()) { if (l.length === 1) open++; else if (l.length > 2) non++; else if (l[0] === l[1]) flip++; }
  const info = B.info(m);
  const used = new Uint8Array(m.v.length); m.f.forEach((q) => q.forEach((i) => { if (i >= 0 && i < used.length) used[i] = 1; }));
  const isolated = used.reduce((s, x) => s + (x ? 0 : 1), 0);
  // duplicate vertices
  const seenV = new Map(); let dupV = 0; m.v.forEach((p) => { const k = Math.round(p[0] * 1e4) + "," + Math.round(p[1] * 1e4) + "," + Math.round(p[2] * 1e4); if (seenV.has(k)) dupV++; else seenV.set(k, 1); });
  if (degenerate) push("degenerate_faces", "warn", degenerate + " zero-area faces", degenerate);
  if (dupFaces) push("duplicate_faces", "warn", dupFaces + " duplicated faces (z-fighting)", dupFaces);
  if (isolated) push("isolated_vertices", "info", isolated + " unused vertices", isolated);
  if (dupV) push("duplicate_vertices", "info", dupV + " vertices share a position (not welded)", dupV);
  if (flip) push("inconsistent_winding", "error", flip + " edges are shared by faces that disagree on direction (some faces point inwards)", flip);
  if (non) push("non_manifold", "warn", non + " edges are shared by 3+ faces", non);
  if (open && !o.open) push("open_edges", "warn", open + " open edges (holes in the surface)", open);
  if (!open && !non && !flip && info.volume < -1e-6) push("inverted", "error", "the whole mesh is inside-out (negative volume)", 1);
  const tri = info.triangles; if (tri > (o.maxTriangles || 12000)) push("heavy", "warn", tri + " triangles (budget " + (o.maxTriangles || 12000) + ")", tri);
  const sz = info.bounds.size; if (Math.max(...sz) < 1e-4) push("collapsed", "error", "mesh is collapsed to a point", 1);
  const ok = !iss.some((x) => x.severity === "error");
  return { ok, issues: iss, stats: { vertices: info.vertices, faces: info.faces, triangles: tri, open_edges: open, non_manifold: non, flipped_edges: flip, volume: info.volume, size: sz, closed: info.closed } };
}

function boundaryLoops(m) {
  const E = new Map();
  m.f.forEach((q) => { for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], k = ek(a, b); let l = E.get(k); if (!l) E.set(k, (l = [])); l.push([a, b]); } });
  const next = new Map(); let ok = true;
  for (const l of E.values()) if (l.length === 1) { const [a, b] = l[0]; if (next.has(b)) ok = false; next.set(b, a); } // reversed so the cap faces outward
  const loops = [], done = new Set();
  for (const s of next.keys()) {
    if (done.has(s)) continue; const loop = []; let c = s, guard = 0;
    while (!done.has(c) && guard++ < 100000) { done.add(c); loop.push(c); const n = next.get(c); if (n === undefined) { loop.length = 0; break; } c = n; }
    if (loop.length >= 3 && c === s) loops.push(loop);
  }
  return { loops, ok };
}
/** Weld, drop junk, unify winding, point outwards, close small holes. Returns { mesh, log:[...] }. */
export function repairMesh(m, o) {
  o = o || {}; const log = []; if (!okMesh(m)) return { mesh: m, log: ["nothing to repair"] };
  let R = { v: m.v.map((p) => p.map((x) => (isNum(x) ? x : 0))), f: m.f.filter((q) => q.length >= 3 && q.every((i) => i >= 0 && i < m.v.length && i % 1 === 0)).map((q) => q.slice()), s: !!m.s };
  const before = validateMesh(R, o);
  const bv = R.v.length, bf = R.f.length;
  R = B.weld(R, { distance: o.weld || 1e-4 }); if (R.v.length < bv) log.push("welded " + (bv - R.v.length) + " duplicate vertices");
  const seen = new Set(); R.f = R.f.filter((q) => { const k = q.slice().sort((a, b) => a - b).join(","); if (seen.has(k)) return false; seen.add(k); return true; });
  R = B.compact(R); if (R.f.length < bf) log.push("removed " + (bf - R.f.length) + " degenerate/duplicate faces");
  if (!R.f.length) return { mesh: m, log: ["repair would delete everything; kept original"] };
  R = B.fixNormals(R);
  if (before.issues.some((x) => x.type === "inverted" || x.type === "inconsistent_winding")) log.push("fixed face directions so every face points outwards");
  if (!o.keepOpen) {
    const { loops } = boundaryLoops(R); let capped = 0; const maxLoop = o.maxHoleEdges || 64;
    for (const lp of loops) {
      if (lp.length > maxLoop) continue;
      if (lp.length === 3) R.f.push(lp.slice());
      else { const c = [0, 0, 0]; lp.forEach((i) => { c[0] += R.v[i][0]; c[1] += R.v[i][1]; c[2] += R.v[i][2]; }); const ci = R.v.length; R.v.push(mul(c, 1 / lp.length)); for (let i = 0; i < lp.length; i++) R.f.push([lp[i], lp[(i + 1) % lp.length], ci]); }
      capped++;
    }
    if (capped) { log.push("closed " + capped + " hole" + (capped > 1 ? "s" : "")); R = B.fixNormals(R); }
  }
  const after = validateMesh(R, o);
  if (after.stats && after.stats.volume < 0 && after.stats.closed) { R.f = R.f.map((q) => q.slice().reverse()); log.push("flipped inside-out mesh"); }
  if (!log.length) log.push("mesh was already clean");
  return { mesh: R, log, before, after: validateMesh(R, o) };
}

/* =====================================================================
 *  Scene analysis: connectivity, floating parts, ground, symmetry, proportions
 * ===================================================================== */
const SYM = [[/_l$/i, "_r"], [/_r$/i, "_l"], [/ l$/i, " r"], [/ r$/i, " l"], [/^left[ _-]?/i, "right "], [/^right[ _-]?/i, "left "], [/left/i, "right"], [/right/i, "left"],
  [/_fl$/i, "_fr"], [/_fr$/i, "_fl"], [/_rl$/i, "_rr"], [/_rr$/i, "_rl"], [/_bl$/i, "_br"], [/_br$/i, "_bl"], [/-l$/i, "-r"], [/-r$/i, "-l"]];
function mirrorName(n) { for (const [re, to] of SYM) if (re.test(n)) { const m = n.replace(re, (s) => (s[0] === s[0].toUpperCase() && s.length > 1 && /[A-Z]/.test(s[0]) ? to[0].toUpperCase() + to.slice(1) : to)); return m.toLowerCase(); } return null; }

const PCACHE = new WeakMap(); let MESHID = 0; const MID = new WeakMap();
const meshId = (m) => { if (!m || typeof m !== "object") return 0; let i = MID.get(m); if (!i) MID.set(m, (i = ++MESHID)); return i; };
function prepare(scene, o) {
  const skip = new Set(o.ids ? [] : (o.ignore || [])), only = o.ids ? new Set(o.ids) : null, items = [];
  for (const p of scene.parts || []) {
    if (p.hid || p.nocheck || (o.ignore && o.ignore.indexOf(p.id) >= 0) || (only && !only.has(p.id))) continue;
    if (p.rig && p.lk && p.tr === 1) continue; // invisible HumanoidRootPart
    const sig = (p.shape === "mesh" ? meshId(p.mesh) + ":" + (p.mesh && p.mesh.v ? p.mesh.v.length : 0) : p.shape) + "|" + (p.pos || []).join(",") + "|" + (p.rot || []).join(",") + "|" + (p.size || []).join(",") + "|" + (o.step || 0);
    const c = PCACHE.get(p); if (c && c.sig === sig) { items.push(c.item); continue; }
    const w = worldMesh(p); if (!w.v.length) continue;
    const box = boxOf(w.v), step = Math.max(o.step || 0.28, Math.max(...box.size) / 60);
    const item = { id: p.id, part: p, w, box, pts: surfacePoints(w, step, 1500), vol: boxVol(box), air: !!p.air };
    PCACHE.set(p, { sig, item }); items.push(item);
  }
  return items;
}
const bigX = (items) => { let b = null; for (const it of items) if (!b || it.vol > b.vol) b = it; return b ? b.box.center[0] : 0; };
function uf(n) { const p = Array.from({ length: n }, (_, i) => i); const f = (x) => (p[x] === x ? x : (p[x] = f(p[x]))); return { f, u: (a, b) => { a = f(a); b = f(b); if (a !== b) p[a] = b; } }; }

/** Connectivity graph of the scene. Returns { items, edges:[[i,j,how]], comps:[{idx:[...], box, vol, grounded}] } */
export function connectivity(scene, o) {
  o = o || {}; const tol = num(o.tol, 0.12), items = prepare(scene, o), n = items.length, U = uf(n), edges = [];
  const gr = items.map((it) => null), G = (i) => gr[i] || (gr[i] = grid(items[i].pts, tol));
  const jointPairs = new Set(); for (const j of scene.joints || []) { jointPairs.add(j.a + ":" + j.b); jointPairs.add(j.b + ":" + j.a); }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const A = items[i], Bq = items[j]; let how = null;
    if (jointPairs.has(A.id + ":" + Bq.id)) how = "joint";
    else if (boxGap(A.box, Bq.box) <= tol) {
      const [S, T] = A.pts.length <= Bq.pts.length ? [i, j] : [j, i];
      if (touching(items[S].pts, G(T))) how = "contact";
      else if (boxGap(A.box, Bq.box) === 0) { // overlapping boxes but no surface contact: one may sit completely inside the other
        const probe = (it, other) => { const c = it.box.center; return insideMesh(other.w, c) || insideMesh(other.w, it.w.v[0]); };
        if (probe(A, Bq) || probe(Bq, A)) how = "embedded";
      }
    }
    if (how) { U.u(i, j); edges.push([i, j, how]); }
  }
  const map = new Map(); items.forEach((it, i) => { const r = U.f(i); if (!map.has(r)) map.set(r, []); map.get(r).push(i); });
  const gt = num(o.groundTol, 0.15);
  const comps = [...map.values()].map((idx) => {
    const pts = []; let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], vol = 0, air = false;
    for (const i of idx) { const b = items[i].box; for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], b.min[k]); mx[k] = Math.max(mx[k], b.max[k]); } vol += items[i].vol; if (items[i].air) air = true; }
    const box = { min: mn, max: mx, size: sub(mx, mn), center: mul(add(mn, mx), 0.5) };
    return { idx, box, vol, air, grounded: mn[1] <= gt && mx[1] >= -gt };
  });
  return { items, edges, comps, tol };
}

/** Full health report. o: { tol, groundTol, allowAir, expect:[L,W,H] (loose size check), checkMeshes:true, symmetry:true } */
export function analyze(scene, o) {
  o = o || {}; const C = connectivity(scene, o), issues = [], items = C.items, comps = C.comps;
  let uid = 0; const add2 = (type, severity, parts, message, fix, extra) => issues.push(Object.assign({ id: "i" + ++uid, type, severity, parts, message, fix }, extra || {}));
  const nm = (i) => items[i].part.name || ("part " + items[i].id);
  const total = items.length;
  if (!total) return { ok: true, score: 100, issues: [], stats: { parts: 0, triangles: 0, components: 0 }, components: [] };
  // main component = biggest by volume
  const order = comps.map((c, i) => i).sort((a, b) => comps[b].vol - comps[a].vol), main = order[0];
  const allowAir = !!o.allowAir;
  // floating islands
  comps.forEach((c, ci) => {
    if (c.air || allowAir && ci === main) return;
    const others = comps.filter((x, k) => k !== ci);
    if (comps.length === 1) { // single object
      if (!c.grounded) {
        const h = c.box.min[1]; if (h > 0) add2("hovering", "warn", c.idx.map((i) => items[i].id), "the whole model hovers " + r3(h) + " studs above the baseplate", "drop to the ground", { height: r3(h) });
        else add2("buried", "warn", c.idx.map((i) => items[i].id), "the whole model is " + r3(-c.box.max[1]) + " studs below the baseplate", "lift to the ground");
      }
      return;
    }
    const nearestOf = () => { // other islands by box distance; stop as soon as no closer one is possible
      const cp = c.idx.flatMap((i) => items[i].pts), order2 = others.map((x) => ({ x, g: boxGap(c.box, x.box) })).sort((p, q) => p.g - q.g); let near = null;
      for (const { x, g } of order2) { if (near && g >= near.d) break; const np = nearestPair(cp, x.idx.flatMap((i) => items[i].pts)); if (!near || np.d < near.d) near = Object.assign(np, { comp: x }); }
      return near;
    };
    if (c.grounded && ci !== main) {
      // a grounded island is a separate object unless it nearly touches a neighbour that is itself not resting on the ground
      const near = nearestOf();
      if (near && !near.comp.grounded) return; // reported from the other side as "floating"
      if (near && near.d > C.tol && near.d < Math.max(0.6, 0.12 * Math.max(...c.box.size))) add2("gap", "warn", c.idx.map((i) => items[i].id), "parts [" + c.idx.map(nm).join(", ") + "] stop " + r3(near.d) + " studs short of touching [" + near.comp.idx.map(nm).slice(0, 3).join(", ") + "]", "close the gap", { gap: r3(near.d) });
      return;
    }
    if (ci === main && c.grounded) return;
    const near = nearestOf();
    const names = c.idx.map(nm), ids = c.idx.map((i) => items[i].id);
    add2("floating", near && near.d < 0.5 ? "warn" : "error", ids, "[" + names.slice(0, 4).join(", ") + (names.length > 4 ? ", +" + (names.length - 4) : "") + "] float" + (names.length > 1 ? "" : "s") + " " + r3(near ? near.d : 0) + " studs away from the rest of the model", "move it onto the nearest part", { gap: r3(near ? near.d : 0), nearest: near ? near.comp.idx.map((i) => items[i].id) : [] });
  });
  // parts below ground / z-fighting with the plate
  items.forEach((it, i) => { if (it.box.max[1] < -0.05 && !it.air) add2("below_ground", "warn", [it.id], nm(i) + " is entirely under the baseplate", "lift it above y=0"); });
  // degenerate sizes
  items.forEach((it, i) => {
    const s = it.part.size || [1, 1, 1], d = it.box.size, mx = Math.max(...d), mn = Math.min(...d);
    if (s.some((x) => !isNum(x) || Math.abs(x) < 1e-3)) add2("zero_size", "error", [it.id], nm(i) + " has a zero or invalid size", "set a real size");
    else if (mx > 600) add2("huge", "warn", [it.id], nm(i) + " is " + r3(mx) + " studs long", "check the scale");
    else if (mx < 0.04) add2("tiny", "info", [it.id], nm(i) + " is smaller than 0.04 studs and will not be visible", "scale it up or delete it");
    else if (mx / Math.max(mn, 1e-4) > 400 && mn < 0.02) add2("paper_thin", "info", [it.id], nm(i) + " is paper-thin (" + r3(mn) + " studs): it will flicker", "give it thickness");
  });
  // mesh health
  if (o.checkMeshes !== false) items.forEach((it, i) => {
    if (it.part.shape !== "mesh") return; const v = validateMesh(it.part.mesh, { open: it.part.open });
    for (const x of v.issues) if (x.severity !== "info") add2("mesh_" + x.type, x.severity, [it.id], nm(i) + ": " + x.message, "repair mesh");
  });
  // symmetry
  if (o.symmetry !== false) {
    const byName = new Map(items.map((it, i) => [String(it.part.name || "").toLowerCase(), i])), seen = new Set();
    const cx = o.symmetryCenter !== undefined ? o.symmetryCenter : bigX(items);
    items.forEach((it, i) => {
      const mn = mirrorName(String(it.part.name || "")); if (!mn || !byName.has(mn)) return; const j = byName.get(mn); if (j === i) return; const k = Math.min(i, j) + ":" + Math.max(i, j); if (seen.has(k)) return; seen.add(k);
      const a = items[i], b = items[j], mp = [2 * cx - b.part.pos[0], b.part.pos[1], b.part.pos[2]];
      const d = dist(a.part.pos, mp), sizeDiff = Math.max(...a.box.size.map((x, q) => Math.abs(x - b.box.size[q])));
      if (d > 0.25 || sizeDiff > 0.25) add2("asymmetric", "warn", [a.id, b.id], nm(i) + " and " + nm(j) + " should mirror each other but are " + r3(d) + " studs off (size diff " + r3(sizeDiff) + ")", "mirror one onto the other", { offset: r3(d) });
    });
  }
  // size sanity
  const sceneBox = comps.length ? boxOf(comps.flatMap((c) => [c.box.min, c.box.max])) : null;
  if (o.expect && sceneBox) {
    const ex = o.expect, a = sceneBox.size.slice().sort((x, y) => y - x), b = ex.slice().sort((x, y) => y - x);
    const worst = Math.max(...a.map((x, i) => Math.abs(x - b[i]) / Math.max(b[i], 1e-3)));
    if (worst > 0.35) add2("proportions", "warn", [], "overall size " + sceneBox.size.map(r3).join(" x ") + " is far from the expected " + ex.join(" x "), "rescale the model");
  }
  let tris = 0; items.forEach((it) => { tris += it.w.f.reduce((s, q) => s + q.length - 2, 0); });
  const penalty = issues.reduce((s, x) => s + (x.severity === "error" ? 18 : x.severity === "warn" ? 7 : 1), 0);
  return {
    ok: !issues.some((x) => x.severity === "error" || x.severity === "warn"), score: Math.max(0, 100 - penalty), issues,
    stats: { parts: total, triangles: tris, components: comps.length, grounded: comps.filter((c) => c.grounded).length, bounds: sceneBox ? { min: sceneBox.min.map(r3), max: sceneBox.max.map(r3), size: sceneBox.size.map(r3) } : null },
    components: comps.map((c) => ({ parts: c.idx.map((i) => items[i].id), grounded: c.grounded, size: c.box.size.map(r3) })),
  };
}

/* =====================================================================
 *  Auto fix: repair meshes, glue floating islands together, drop onto the ground
 * ===================================================================== */
function translateParts(scene, ids, t) { const s = new Set(ids); for (const p of scene.parts) if (s.has(p.id)) { p.pos = [p.pos[0] + t[0], p.pos[1] + t[1], p.pos[2] + t[2]].map(r3); } }
/** o: { ids?, tol, maxMove, embed, ground:true, allowAir, repair:true, iterations } Mutates scene, returns { applied:[...], before, after, unresolved:[...] } */
export function autoFix(scene, o) {
  o = o || {}; const applied = [], unresolved = [], tol = num(o.tol, 0.12), embed = num(o.embed, 0.04);
  const before = analyze(scene, o);
  if (o.repair !== false) {
    for (const p of scene.parts) {
      if (p.shape !== "mesh" || !okMesh(p.mesh) || (o.ids && o.ids.indexOf(p.id) < 0)) continue;
      const v = validateMesh(p.mesh, { open: p.open }); if (!v.issues.some((x) => x.severity !== "info")) continue;
      const r = repairMesh(p.mesh, { keepOpen: p.open }); if (r.log[0] !== "mesh was already clean") { p.mesh = r.mesh; applied.push({ type: "repair", part: p.id, name: p.name, detail: r.log.join("; ") }); }
    }
  }
  // pass 1: planned parts that lost contact with their parent snap back to their recorded attachment (exact repair)
  { const byId = new Map(scene.parts.map((p) => [p.id, p])), depth = (p) => { let d = 0, q = p; while (q && q.par !== undefined && d < 60) { q = byId.get(q.par); d++; } return d + (p.mir ? 0.5 : 0); };
    const cand = scene.parts.filter((p) => (p.att || p.mir) && p.par !== undefined && byId.has(p.par) && (!o.ids || o.ids.indexOf(p.id) >= 0)).sort((a, b) => depth(a) - depth(b));
    for (const p of cand) {
      const par = byId.get(p.par); if (connectivity({ parts: [p, par], joints: [] }, { tol }).comps.length < 2) continue;
      let np = null;
      if (p.mir && byId.has(p.mir.of)) { const src = byId.get(p.mir.of), k = AXN.indexOf(p.mir.axis); np = src.pos.slice(); np[k] = 2 * p.mir.at - np[k]; }
      else if (p.att) np = solveAttach(boxOf(B.worldVerts({ mesh: meshOf(p), size: p.size || [1, 1, 1], rot: p.rot || [0, 0, 0], pos: [0, 0, 0] })), partBox(par), p.att);
      if (!np) continue; const d = dist(np, p.pos); if (d < 1e-4) continue;
      const old = p.pos.slice(); p.pos = np.map(r3); if (connectivity({ parts: [p, par], joints: [] }, { tol }).comps.length > 1 && !p.mir) { p.pos = old; continue; }
      applied.push({ type: "resnap", parts: [p.id], move: sub(p.pos, old).map(r3), detail: "put [" + p.name + "] back on [" + par.name + "] (" + r3(d) + " studs)" });
    }
  }
  const maxIt = o.iterations || 40;
  for (let it = 0; it < maxIt; it++) {
    const C = connectivity(scene, { tol, ids: o.ids, ignore: o.ignore }); if (C.comps.length < 2) break;
    const clusters = C.comps.map((c) => ({ ids: c.idx.map((i) => C.items[i].id), pts: c.idx.flatMap((i) => C.items[i].pts), box: c.box, vol: c.vol, grounded: c.grounded, air: c.air }));
    // find the closest pair of clusters; pairs linked by a known parent/child relation (part.par) are tried first
    const owner = new Map(); clusters.forEach((cl, ci) => cl.ids.forEach((id) => owner.set(id, ci)));
    const link = clusters.map(() => new Map()); // link[a].get(b) = a has a child part whose parent lives in b
    for (const p of scene.parts) { if (p.par === undefined || !owner.has(p.id) || !owner.has(p.par)) continue; const a = owner.get(p.id), b = owner.get(p.par); if (a !== b) link[a].set(b, true); }
    let best = null;
    for (let i = 0; i < clusters.length; i++) for (let j = i + 1; j < clusters.length; j++) {
      const hinted = link[i].has(j) || link[j].has(i), bg = boxGap(clusters[i].box, clusters[j].box);
      if (best && !hinted && bg >= best.score) continue;
      const np = nearestPair(clusters[i].pts, clusters[j].pts), score = hinted ? np.d * 0.25 : np.d;
      if (!best || score < best.score) best = { i, j, d: np.d, a: np.a, b: np.b, score, child: link[i].has(j) ? i : link[j].has(i) ? j : -1 };
    }
    if (!best) break;
    const A = clusters[best.i], Bc = clusters[best.j];
    const diag = Math.max(len(A.box.size), len(Bc.box.size)), maxMove = num(o.maxMove, Math.max(1.5, 0.3 * diag));
    if (best.d > maxMove) { unresolved.push({ type: "far", parts: [...A.ids, ...Bc.ids], gap: r3(best.d), detail: "closest parts are " + r3(best.d) + " studs apart (more than the allowed " + r3(maxMove) + ")" }); break; }
    // who moves? anchored (grounded) clusters stay; otherwise the smaller one moves
    let mover = A, anchor = Bc, mp = best.a, ap = best.b;
    const aw = (c) => c.vol; // the smaller cluster moves; vertical moves of grounded parts are discouraged by the move cost
    if (best.child >= 0 ? best.child === best.j : aw(A) > aw(Bc)) { mover = Bc; anchor = A; mp = best.b; ap = best.a; }
    if (mover.air && !anchor.air) { /* keep air parts where they are */ [mover, anchor, mp, ap] = [anchor, mover, ap, mp]; }
    const gA = grid(anchor.pts, tol), dv = sub(ap, mp), dirn = nrm(dv);
    const cands = [{ t: add(dv, mul(dirn, embed)), tag: "diag", axes: 3 }];
    for (let mask = 1; mask < 8; mask++) { // every combination of axes: moving along fewer axes keeps the design orthogonal
      const t = [0, 0, 0]; let n = 0; for (let k = 0; k < 3; k++) if (mask & (1 << k)) { t[k] = dv[k] + (Math.abs(dv[k]) < 1e-9 ? 0 : Math.sign(dv[k]) * embed); n++; }
      cands.push({ t, tag: AXN.filter((_, k) => mask & (1 << k)).join(""), axes: n });
    }
    let pick = null;
    for (const c of cands) {
      if (len(c.t) < 1e-9) continue;
      if (!touching(mover.pts, gA, c.t)) continue;
      const cost = len(c.t) * (1 + 0.12 * (c.axes - 1)) + (mover.grounded && Math.abs(c.t[1]) > 0.05 ? 5 : 0);
      if (!pick || cost < pick.cost) pick = { t: c.t, tag: c.tag, cost };
    }
    if (!pick) { unresolved.push({ type: "no_contact", parts: [...A.ids, ...Bc.ids], gap: r3(best.d), detail: "could not find a move that makes them touch" }); break; }
    translateParts(scene, mover.ids, pick.t);
    const names = mover.ids.map((id) => (scene.parts.find((p) => p.id === id) || {}).name).filter(Boolean);
    applied.push({ type: "attach", parts: mover.ids, move: pick.t.map(r3), gap: r3(best.d), detail: "moved [" + names.slice(0, 4).join(", ") + (names.length > 4 ? ", ..." : "") + "] by (" + pick.t.map(r3).join(", ") + ") so it touches its neighbour" });
  }
  // symmetry: a part that had to be moved is mirrored back onto its unmoved partner when that still keeps it attached
  if (o.symmetry !== false) {
    const moved = new Set(); applied.forEach((a) => { if (a.type === "attach") a.parts.forEach((id) => moved.add(id)); });
    if (moved.size) {
      const rep = analyze(scene, Object.assign({}, o, { checkMeshes: false }));
      for (const is of rep.issues) {
        if (is.type !== "asymmetric") continue; const [a, b] = is.parts; if (moved.has(a) === moved.has(b)) continue;
        const ref = scene.parts.find((p) => p.id === (moved.has(a) ? b : a)), mv = scene.parts.find((p) => p.id === (moved.has(a) ? a : b));
        const cx = o.symmetryCenter !== undefined ? o.symmetryCenter : bigX(prepare(scene, Object.assign({}, o, { ids: undefined }))), old = mv.pos.slice();
        mv.pos = [r3(2 * cx - ref.pos[0]), mv.pos[1], mv.pos[2]];
        if (connectivity(scene, { tol, ids: [mv.id, ...scene.parts.filter((p) => p.id !== mv.id).map((p) => p.id)] }).comps.length <= connectivity(Object.assign({}, scene, { parts: scene.parts.map((p) => (p.id === mv.id ? Object.assign({}, p, { pos: old }) : p)) }), { tol }).comps.length) applied.push({ type: "mirror", parts: [mv.id], detail: "mirrored [" + mv.name + "] onto [" + ref.name + "]" }); else mv.pos = old;
      }
    }
  }
  // ground
  if (o.ground !== false && !o.allowAir) {
    const C = connectivity(scene, { tol, ids: o.ids, ignore: o.ignore });
    for (const c of C.comps) {
      if (c.air) continue; const y = c.box.min[1];
      if (Math.abs(y) > 0.03 && (y > 0 || c.box.max[1] < 0.2 || y < -0.05)) {
        if (y < 0 && c.box.max[1] > 1.0 && y > -0.15) continue; // sunk-in feet/foundations: leave
        const ids = c.idx.map((i) => C.items[i].id); translateParts(scene, ids, [0, -y, 0]);
        applied.push({ type: "ground", parts: ids, move: [0, r3(-y), 0], detail: (y > 0 ? "lowered " : "raised ") + ids.length + " part" + (ids.length > 1 ? "s" : "") + " by " + r3(Math.abs(y)) + " studs to rest on the baseplate" });
      }
    }
  }
  const after = analyze(scene, o);
  return { applied, unresolved, before: { score: before.score, issues: before.issues.length }, after: { score: after.score, issues: after.issues }, ok: after.ok };
}

/* ---------------- 20-gen.js ---------------- */

/* =====================================================================
 *  Topology generators. Every generator returns a CLOSED, consistently wound mesh { v, f, s } (quads + triangles).
 * ===================================================================== */
const sgnp = (x, p) => Math.sign(x) * Math.pow(Math.abs(x), p);
const SEGS = (n, d, lo, hi) => Math.max(lo || 6, Math.min(hi || 96, isNum(n) ? Math.round(n) : d));
function cr(a, b, c, d, t) { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3); }
function crSeq(arr, i, t) { const n = arr.length, g = (k) => arr[Math.max(0, Math.min(n - 1, k))]; return cr(g(i - 1), g(i), g(i + 1), g(i + 2), t); }
function finish(v, f, smooth) { return B.fixNormals({ v, f, s: smooth !== false }); }

/** Revolve a profile [[radius, y], ...] (bottom to top) around the Y axis. Ends with radius 0 become single pole vertices. */
export function lathe(profile, o) {
  o = o || {}; const seg = SEGS(o.seg, 24, 4, 96); if (!Array.isArray(profile) || profile.length < 2) fail("lathe needs a profile with at least 2 points [[radius,y],...]");
  const v = [], f = [], rings = []; const sx = num(o.sx, 1), sz = num(o.sz, 1);
  for (const pt of profile) {
    const r = Math.max(0, num(pt[0], 0)), y = num(pt[1], 0);
    if (r < 1e-6) { rings.push({ pole: v.length }); v.push([0, y, 0]); continue; }
    const ring = []; for (let k = 0; k < seg; k++) { const t = TAU * k / seg; ring.push(v.length); v.push([r * sx * Math.cos(t), y, r * sz * Math.sin(t)]); } rings.push({ ring });
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i], C = rings[i + 1];
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      if (A.pole !== undefined && C.pole !== undefined) continue;
      if (A.pole !== undefined) f.push([A.pole, C.ring[k2], C.ring[k]]);
      else if (C.pole !== undefined) f.push([A.ring[k], A.ring[k2], C.pole]);
      else f.push([A.ring[k], A.ring[k2], C.ring[k2], C.ring[k]]);
    }
  }
  if (o.closed && rings.length > 2 && rings[0].ring && rings[rings.length - 1].ring) { const A = rings[rings.length - 1], C = rings[0]; for (let k = 0; k < seg; k++) { const k2 = (k + 1) % seg; f.push([A.ring[k], A.ring[k2], C.ring[k2], C.ring[k]]); } o = Object.assign({}, o, { caps: false }); }
  const cap = (R, y, flip) => { if (R.pole !== undefined) return; const c = v.length; v.push([0, y, 0]); for (let k = 0; k < seg; k++) { const k2 = (k + 1) % seg; f.push(flip ? [c, R.ring[k2], R.ring[k]] : [c, R.ring[k], R.ring[k2]]); } };
  if (o.caps !== false) { cap(rings[0], profile[0][1], false); cap(rings[rings.length - 1], profile[profile.length - 1][1], true); }
  return finish(v, f, o.smooth);
}

/** Loft cross-sections along an axis. Section: { at, w, h, cx?, cy?, n? (2 = ellipse, 4 = rounded box, 8+ = box), roll?, flatBottom? (studs of height kept under centre), flatTop? }. w/h are HALF extents. */
export function loft(sections, o) {
  o = o || {}; if (!Array.isArray(sections) || sections.length < 2) fail("loft needs at least 2 sections");
  const axis = o.axis || "z", seg = Math.max(8, Math.round(SEGS(o.seg, 24, 8, 96) / 4) * 4);
  const keys = ["at", "w", "h", "cx", "cy", "n", "roll", "fb", "ft"], S = sections.map((s) => ({ at: num(s.at, 0), w: Math.max(0, num(s.w, 1)), h: Math.max(0, num(s.h, 1)), cx: num(s.cx, 0), cy: num(s.cy, 0), n: Math.max(1, num(s.n, 2)), roll: num(s.roll, 0), fb: s.flatBottom === undefined ? 1e9 : s.flatBottom, ft: s.flatTop === undefined ? 1e9 : s.flatTop }));
  const steps = Math.max(0, Math.min(8, o.steps === undefined ? (o.smooth === false || S.length < 3 ? 0 : 2) : o.steps)), R = [];
  for (let i = 0; i < S.length; i++) {
    R.push(S[i]); if (i === S.length - 1) break;
    for (let q = 1; q <= steps; q++) {
      const t = q / (steps + 1), s = {};
      for (const k of keys) { if (k === "fb" || k === "ft") { const a = S[i][k], b = S[i + 1][k]; s[k] = a >= 1e8 && b >= 1e8 ? 1e9 : Math.min(a, 1e3) + (Math.min(b, 1e3) - Math.min(a, 1e3)) * t; } else s[k] = crSeq(S.map((x) => x[k]), i, t); }
      s.w = Math.max(0, s.w); s.h = Math.max(0, s.h); s.n = Math.max(1, s.n); R.push(s);
    }
  }
  const v = [], f = [], rings = [], put = (u, w, a) => (axis === "x" ? [a, w, u] : axis === "y" ? [u, a, w] : [u, w, a]);
  for (const s of R) {
    if (s.w < 1e-5 && s.h < 1e-5) { rings.push({ pole: v.length, at: s }); v.push(put(s.cx, s.cy, s.at)); continue; }
    const ring = [];
    for (let k = 0; k < seg; k++) {
      const t = TAU * k / seg + s.roll * D2R, c = Math.cos(t), sn = Math.sin(t), pw = 2 / s.n;
      let u = s.cx + s.w * sgnp(c, pw), w = s.cy + s.h * sgnp(sn, pw);
      if (s.fb < 1e8) w = Math.max(w, s.cy - s.fb); if (s.ft < 1e8) w = Math.min(w, s.cy + s.ft);
      ring.push(v.length); v.push(put(u, w, s.at));
    }
    rings.push({ ring, at: s });
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i], C = rings[i + 1];
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      if (A.pole !== undefined && C.pole !== undefined) continue;
      if (A.pole !== undefined) f.push([A.pole, C.ring[k2], C.ring[k]]); else if (C.pole !== undefined) f.push([A.ring[k], A.ring[k2], C.pole]); else f.push([A.ring[k], A.ring[k2], C.ring[k2], C.ring[k]]);
    }
  }
  const cap = (Rg, flip) => { if (Rg.pole !== undefined) return; const s = Rg.at, c = v.length; v.push(put(s.cx, s.cy, s.at)); for (let k = 0; k < seg; k++) { const k2 = (k + 1) % seg; f.push(flip ? [c, Rg.ring[k2], Rg.ring[k]] : [c, Rg.ring[k], Rg.ring[k2]]); } };
  if (o.capStart !== false) cap(rings[0], false); if (o.capEnd !== false) cap(rings[rings.length - 1], true);
  return finish(v, f, o.smooth);
}

/** Tube along a path with a radius that may change along it (limbs, tails, pipes, handles, tentacles, roads). */
export function sweep(path, o) {
  o = o || {}; if (!Array.isArray(path) || path.length < 2) fail("sweep needs a path with at least 2 points");
  const seg = SEGS(o.seg, 12, 3, 48), n = path.length, steps = Math.max(1, Math.min(24, o.steps || (o.smooth === false ? 1 : 6)));
  const rxArr = o.rx !== undefined ? o.rx : o.radius, ryArr = o.ry !== undefined ? o.ry : o.radius;
  const arrAt = (a, i, t, d) => { if (isNum(a)) return a; if (!Array.isArray(a)) return d; const m = a.length; if (m === 1) return a[0]; const f = (i + t) / (n - 1) * (m - 1), j = Math.min(m - 2, Math.floor(f)); return a[j] + (a[j + 1] - a[j]) * (f - j); };
  const P = [], RX = [], RY = [];
  for (let i = 0; i < n - 1; i++) for (let q = 0; q < steps; q++) {
    const t = q / steps, smooth = o.smooth !== false && n > 2;
    P.push(smooth ? [0, 1, 2].map((k) => crSeq(path.map((p) => p[k]), i, t)) : lerp(path[i], path[i + 1], t)); RX.push(Math.max(1e-4, arrAt(rxArr, i, t, 0.5))); RY.push(Math.max(1e-4, arrAt(ryArr, i, t, 0.5)));
  }
  P.push(path[n - 1].slice()); RX.push(Math.max(1e-4, arrAt(rxArr, n - 1, 0, 0.5))); RY.push(Math.max(1e-4, arrAt(ryArr, n - 1, 0, 0.5)));
  // rotation minimising frames
  const m = P.length, T = P.map((p, i) => nrm(sub(P[Math.min(m - 1, i + 1)], P[Math.max(0, i - 1)]))), N = [], Bn = [];
  let n0 = Math.abs(T[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; n0 = nrm(sub(n0, mul(T[0], dot(n0, T[0])))); if (o.up) { const u = sub(o.up, mul(T[0], dot(o.up, T[0]))); if (len(u) > 1e-6) n0 = nrm(u); }
  N.push(n0); Bn.push(cross(T[0], n0));
  for (let i = 1; i < m; i++) { // double reflection
    const v1 = sub(P[i], P[i - 1]), c1 = dot(v1, v1) || 1e-12, rL = sub(N[i - 1], mul(v1, 2 / c1 * dot(v1, N[i - 1]))), tL = sub(T[i - 1], mul(v1, 2 / c1 * dot(v1, T[i - 1])));
    const v2 = sub(T[i], tL), c2 = dot(v2, v2) || 1e-12, ni = sub(rL, mul(v2, 2 / c2 * dot(v2, rL))); N.push(nrm(ni)); Bn.push(cross(T[i], N[i]));
  }
  const v = [], f = [], rings = [], tw = (o.twist || 0) * D2R;
  const ringAt = (i, sc, shift) => { const r = []; for (let k = 0; k < seg; k++) { const a = TAU * k / seg + tw * i / Math.max(1, m - 1), c = Math.cos(a) * RX[i] * sc, s = Math.sin(a) * RY[i] * sc; r.push(v.length); v.push(add(add(P[i], mul(N[i], c)), add(mul(Bn[i], s), mul(T[i], shift || 0)))); } return r; };
  const cap = o.cap || "flat";
  if (cap === "round") { const e = Math.max(RX[0], RY[0]); rings.push(ringAt(0, 0.45, -e * 0.89), ringAt(0, 0.86, -e * 0.5)); }
  for (let i = 0; i < m; i++) rings.push(ringAt(i, 1, 0));
  if (cap === "round") { const e = Math.max(RX[m - 1], RY[m - 1]); rings.push(ringAt(m - 1, 0.86, e * 0.5), ringAt(m - 1, 0.45, e * 0.89)); }
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) { const k2 = (k + 1) % seg; f.push([rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]]); }
  const pole = (ring, pt, flip) => { const c = v.length; v.push(pt); for (let k = 0; k < seg; k++) { const k2 = (k + 1) % seg; f.push(flip ? [c, ring[k2], ring[k]] : [c, ring[k], ring[k2]]); } };
  if (cap === "round") { const e0 = Math.max(RX[0], RY[0]), e1 = Math.max(RX[m - 1], RY[m - 1]); pole(rings[0], add(P[0], mul(T[0], -e0)), false); pole(rings[rings.length - 1], add(P[m - 1], mul(T[m - 1], e1)), true); }
  else if (cap !== "none") { pole(rings[0], P[0].slice(), false); pole(rings[rings.length - 1], P[m - 1].slice(), true); }
  return finish(v, f, o.smooth);
}

function earClip2(poly) {
  const n = poly.length, idx = poly.map((_, i) => i); let area = 0; for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  if (area < 0) idx.reverse(); const out = [], cr2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let g = 0; while (idx.length > 3 && g++ < 5000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length]; if (cr2(poly[a], poly[b], poly[c]) <= 1e-12) continue;
      if (idx.some((p) => p !== a && p !== b && p !== c && cr2(poly[a], poly[b], poly[p]) >= 0 && cr2(poly[b], poly[c], poly[p]) >= 0 && cr2(poly[c], poly[a], poly[p]) >= 0)) continue;
      out.push([a, b, c]); idx.splice(i, 1); cut = true; break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]); return out;
}
/** Extrude a 2D outline [[x,y],...] along Z by `depth` (centred). Concave outlines are fine. Optional taper (end scale). */
export function extrudePoly(poly, o) {
  o = o || {}; if (!Array.isArray(poly) || poly.length < 3) fail("extrude needs an outline with at least 3 points [[x,y],...]");
  const d = num(o.depth, 1) / 2, n = poly.length, tp = num(o.taper, 1), v = [], f = [];
  poly.forEach((p) => v.push([p[0], p[1], -d])); poly.forEach((p) => v.push([p[0] * tp, p[1] * tp, d]));
  for (let i = 0; i < n; i++) f.push([i, (i + 1) % n, n + (i + 1) % n, n + i]);
  const tr = earClip2(poly); for (const t of tr) { f.push([n + t[0], n + t[1], n + t[2]]); f.push([t[2], t[1], t[0]]); }
  return finish(v, f, o.smooth === true);
}

/** Box with rounded edges (radius r, n segments per rounded edge), size = full dimensions. */
export function roundedBox(size, r, n) {
  const [sx, sy, sz] = size.map((x) => Math.max(1e-3, x)), hx = sx / 2, hy = sy / 2, hz = sz / 2; r = clamp(num(r, 0.1), 0, Math.min(hx, hy, hz) * 0.999); n = Math.max(1, Math.min(12, n || 3));
  const g = n * 2 + 2, v = [], f = [], at = (i) => -0.5 + i / (g - 1); // grid per face (denser near corners via projection)
  const face = (ax, sg) => {
    const base = v.length, u = (ax + 1) % 3, w = (ax + 2) % 3;
    for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
      const p = [0, 0, 0]; p[ax] = sg * 0.5; p[u] = at(i); p[w] = at(j);
      const h = [hx, hy, hz], inner = [0, 1, 2].map((k) => clamp(p[k] * 2 * h[k], -(h[k] - r), h[k] - r)), d = [p[0] * 2 * hx - inner[0], p[1] * 2 * hy - inner[1], p[2] * 2 * hz - inner[2]], L = len(d);
      v.push(L < 1e-9 || r < 1e-9 ? [p[0] * 2 * hx, p[1] * 2 * hy, p[2] * 2 * hz] : add(inner, mul(d, r / L)));
    }
    for (let i = 0; i < g - 1; i++) for (let j = 0; j < g - 1; j++) f.push([base + i * g + j, base + (i + 1) * g + j, base + (i + 1) * g + j + 1, base + i * g + j + 1]);
  };
  for (let ax = 0; ax < 3; ax++) { face(ax, 1); face(ax, -1); }
  return B.fixNormals(B.weld({ v, f, s: true }, { distance: 1e-5 }));
}

/** Named primitives with proper quad topology. type: box|rounded_box|sphere|ellipsoid|cylinder|cone|capsule|torus|prism|pyramid|plane|disc */
export function primitive(type, o) {
  o = o || {}; const d = o.dims || o.size || [1, 1, 1];
  switch (String(type)) {
    case "box": case "block": return B.primMesh("block");
    case "rounded_box": case "roundedbox": return roundedBox([1, 1, 1].map((x, i) => 1), clamp(num(o.radius, 0.12) / Math.max(1e-3, Math.min(...d.map((x) => x || 1))), 0.01, 0.49), o.segments || 3);
    case "sphere": case "ellipsoid": { const r = SEGS(o.rings, 14, 4, 64), pr = []; for (let i = 0; i <= r; i++) { const a = Math.PI * i / r; pr.push([0.5 * Math.sin(a), 0.5 * Math.cos(a)]); } return lathe(pr.map((p, i) => [i === 0 || i === r ? 0 : p[0], p[1]]), { seg: o.seg || 24 }); }
    case "cylinder": case "cone": case "tube": { const rt = type === "cone" ? 0 : num(o.rTop, 0.5), rb = num(o.rBottom, 0.5); const m = o.bevel ? Math.min(0.12, num(o.bevel, 0.05)) : 0; const pr = m ? [[0, -0.5], [rb - m, -0.5], [rb, -0.5 + m], [Math.max(rt, 0), 0.5 - m], [Math.max(rt - m, 0), 0.5], [0, 0.5]] : [[0, -0.5], [rb, -0.5], [rt, 0.5], [0, 0.5]]; return lathe(rt === 0 ? pr.slice(0, -2).concat([[0, 0.5]]) : pr, { seg: o.seg || 24, smooth: o.smooth }); }
    case "capsule": { const h = clamp(num(o.cap, 0.25), 0.05, 0.5), pr = [[0, -0.5]]; const k = 6; for (let i = 1; i <= k; i++) { const a = Math.PI / 2 * i / k; pr.push([0.5 * Math.sin(a), -0.5 + h - h * Math.cos(a)]); } for (let i = k; i >= 1; i--) { const a = Math.PI / 2 * i / k; pr.push([0.5 * Math.sin(a), 0.5 - h + h * Math.cos(a)]); } pr.push([0, 0.5]); return lathe(pr, { seg: o.seg || 20 }); }
    case "torus": { const R = 0.5 - clamp(num(o.tube, 0.12), 0.02, 0.4), r = clamp(num(o.tube, 0.12), 0.02, 0.4), a = SEGS(o.seg, 28, 6, 96), b = SEGS(o.tubeSeg, 12, 4, 40), v = [], f = []; for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) { const t = TAU * i / a, p = TAU * j / b; v.push([(R + r * Math.cos(p)) * Math.cos(t), r * Math.sin(p), (R + r * Math.cos(p)) * Math.sin(t)]); } for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) f.push([i * b + j, ((i + 1) % a) * b + j, ((i + 1) % a) * b + (j + 1) % b, i * b + (j + 1) % b]); return finish(v, f, true); }
    case "prism": { const n = SEGS(o.sides, 6, 3, 32), poly = []; for (let i = 0; i < n; i++) poly.push([0.5 * Math.cos(TAU * i / n), 0.5 * Math.sin(TAU * i / n)]); const m = extrudePoly(poly, { depth: 1 }); return B.transform(m, { rotate: [90, 0, 0] }); }
    case "pyramid": { const n = SEGS(o.sides, 4, 3, 32), v = [[0, 0.5, 0]], f = []; for (let i = 0; i < n; i++) v.push([0.5 * Math.cos(TAU * (i + 0.5) / n), -0.5, 0.5 * Math.sin(TAU * (i + 0.5) / n)]); const c = v.length; v.push([0, -0.5, 0]); for (let i = 0; i < n; i++) { f.push([0, 1 + (i + 1) % n, 1 + i]); f.push([c, 1 + i, 1 + (i + 1) % n]); } return finish(v, f, false); }
    case "wedge": return B.primMesh("wedge");
    case "corner": return B.primMesh("corner");
    case "plane": case "grid": { const nx = SEGS(o.nx, 8, 1, 64), nz = SEGS(o.nz, 8, 1, 64), v = [], f = []; for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) v.push([i / nx - 0.5, 0, j / nz - 0.5]); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) f.push([i * (nz + 1) + j, i * (nz + 1) + j + 1, (i + 1) * (nz + 1) + j + 1, (i + 1) * (nz + 1) + j]); return { v, f, s: true }; }
    default: fail("unknown primitive '" + type + "'");
  }
}
export const PRIMITIVES = ["box", "rounded_box", "sphere", "cylinder", "cone", "capsule", "torus", "prism", "pyramid", "wedge", "corner", "plane"];

/** Build a mesh from a generator spec: { type:'lathe'|'loft'|'sweep'|'extrude'|'primitive'|'sdf'|<primitive name>, ... , ops:[...] } */
export function generate(spec, ctx) {
  spec = spec || {}; const t = String(spec.type || "box"); let m;
  if (t === "lathe") m = lathe(spec.profile, spec);
  else if (t === "loft") m = loft(spec.sections, spec);
  else if (t === "sweep") m = sweep(spec.path, spec);
  else if (t === "extrude") m = extrudePoly(spec.outline || spec.polygon || spec.points, spec);
  else if (t === "sdf" || t === "sculpt") m = B.sdfMesh(spec);
  else if (t === "mesh") { if (!okMesh(spec.mesh)) fail("gen.mesh needs {v,f}"); m = { v: spec.mesh.v.map((p) => p.slice()), f: spec.mesh.f.map((q) => q.slice()), s: !!spec.mesh.s }; }
  else m = primitive(t === "primitive" ? spec.shape : t, spec);
  if (Array.isArray(spec.ops) && spec.ops.length) m = B.runStack(m, spec.ops, ctx);
  return m;
}

/** Scale a mesh so its bounding box matches dims ([x,y,z], null = keep proportion of the first given axis), then centre it on the origin. */
export function fitMesh(m, dims, o) {
  o = o || {}; const b = B.bounds(m); let sc = [1, 1, 1];
  if (Array.isArray(dims)) {
    let ref = null; for (let k = 0; k < 3; k++) if (isNum(dims[k]) && dims[k] > 0 && b.size[k] > 1e-9) { ref = dims[k] / b.size[k]; break; }
    for (let k = 0; k < 3; k++) sc[k] = isNum(dims[k]) && dims[k] > 0 && b.size[k] > 1e-9 ? dims[k] / b.size[k] : ref === null ? 1 : ref;
    if (o.uniform) { const u = Math.min(...sc.filter((x) => x > 0)); sc = [u, u, u]; }
  }
  const c = o.keepOrigin ? [0, 0, 0] : b.center;
  return { v: m.v.map((p) => [(p[0] - c[0]) * sc[0], (p[1] - c[1]) * sc[1], (p[2] - c[2]) * sc[2]]), f: m.f.map((q) => q.slice()), s: !!m.s };
}
/** Reflect a mesh across the plane normal to `axis` through 0 (flips winding). */
export function reflectMesh(m, axis) { const k = typeof axis === "number" ? axis : AXN.indexOf(String(axis).toLowerCase()); return { v: m.v.map((p) => { const q = p.slice(); q[k] = -q[k]; return q; }), f: m.f.map((q) => q.slice().reverse()), s: !!m.s, uv: m.uv ? m.uv.map((q) => q.slice().reverse()) : undefined }; }

/* ---------------- 30-build.js ---------------- */

/* =====================================================================
 *  Assembly planner: components are placed RELATIVE to each other (side, alignment, overlap), never by guessed absolute numbers.
 * ===================================================================== */
const SIDE = { top: [1, 1], up: [1, 1], above: [1, 1], bottom: [1, -1], down: [1, -1], below: [1, -1], right: [0, 1], left: [0, -1], back: [2, 1], rear: [2, 1], front: [2, -1], "+x": [0, 1], "-x": [0, -1], "+y": [1, 1], "-y": [1, -1], "+z": [2, 1], "-z": [2, -1] };
const PRIM_SHAPES = { block: 1, ball: 1, cyl: 1, wedge: 1, corner: 1 };
const ALIGN_WORDS = { min: 0, start: 0, low: 0, center: 0.5, middle: 0.5, mid: 0.5, max: 1, end: 1, high: 1 };
function alignPair(a, d) { // -> [fraction on target, fraction on me]
  if (a === undefined || a === null) return [d, d];
  if (typeof a === "string") { const w = ALIGN_WORDS[a.toLowerCase()]; return w === undefined ? [d, d] : [w, w]; }
  if (typeof a === "number") return [a, a];
  if (Array.isArray(a)) return [num(a[0], d), num(a[1], num(a[0], d))];
  if (typeof a === "object") return [num(a.at, d), num(a.my, num(a.at, d))];
  return [d, d];
}
const rotBox = (mesh, size, rot) => boxOf(B.worldVerts({ mesh, size, rot, pos: [0, 0, 0] }));

/** Where does a part with local box `own` (relative to its origin) go so that it attaches to `tgt` (world AABB)? */
export function solveAttach(own, tgt, at) {
  at = at || {}; const side = at.side === undefined ? "center" : String(at.side).toLowerCase(); const pos = [0, 0, 0], ov = num(at.overlap, 0.05), gap = num(at.gap, 0);
  const sd = SIDE[side], al = at.align || {}; const offs = at.offset || [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    if (sd && sd[0] === k) {
      const depth = ov - gap; // positive = embedded into the target
      pos[k] = sd[1] > 0 ? tgt.max[k] - depth - own.min[k] : tgt.min[k] + depth - own.max[k];
    } else {
      const [f, g] = alignPair(al[AXN[k]] !== undefined ? al[AXN[k]] : (at.align !== undefined && typeof at.align !== "object" ? at.align : undefined), 0.5);
      pos[k] = tgt.min[k] + f * (tgt.max[k] - tgt.min[k]) - own.min[k] - g * (own.max[k] - own.min[k]);
    }
    pos[k] += num(offs[k], 0);
  }
  return pos;
}

const mirrorRot = (rot, k) => rot.map((a, i) => (i === k ? a : -a));
function mirrorPart(p, axis, at, newId, name) {
  const k = AXN.indexOf(axis), q = JSON.parse(JSON.stringify(p));
  q.id = newId; q.name = name; q.pos[k] = 2 * at - q.pos[k]; q.rot = mirrorRot(q.rot || [0, 0, 0], k);
  if (q.shape === "mesh") { const m = q.mesh; q.mesh = { v: m.v.map((a) => { const b = a.slice(); b[k] = -b[k]; return b; }), f: m.f.map((f2) => f2.slice().reverse()), s: !!m.s }; if (m.uv) q.mesh.uv = m.uv.map((f2) => f2.slice().reverse()); }
  else if (q.shape === "wedge" || q.shape === "corner") { const m = B.primMesh(q.shape), s = q.size || [1, 1, 1]; q.mesh = { v: m.v.map((a) => { const b = [a[0] * s[0], a[1] * s[1], a[2] * s[2]]; b[k] = -b[k]; return b; }), f: m.f.map((f2) => f2.slice().reverse()), s: !!m.s }; q.shape = "mesh"; q.size = [1, 1, 1]; q.rot = (p.rot || [0, 0, 0]).slice(); q.rot = mirrorRot(q.rot, k); }
  return q;
}
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_");
function nextId(scene) { let m = scene.nid || 1; for (const p of scene.parts) if (typeof p.id === "number" && p.id >= m) m = p.id + 1; for (const j of scene.joints || []) if (typeof j.id === "number" && j.id >= m) m = j.id + 1; return m; }

/**
 * buildModel(plan, scene?, opts?) -> { scene, ids, names, report, fixes }
 * plan = { name, ground:true, allow_air:false, symmetry_x:0, expect:[L,W,H]?, auto_materials:true, components:[
 *   { id, name, type|shape|gen, dims:[x,y,z], rot:[x,y,z], pos:[x,y,z] | attach:{to, side, align, overlap, gap, offset},
 *     color, material, mirror:'x'|{axis,at,name}, repeat:{count, step:[x,y,z]}, tool:true (boolean cutter, not emitted), role, ops:[...] } ] }
 */
export function buildModel(plan, scene, opts) {
  opts = opts || {}; plan = plan || {}; scene = scene || { name: "Untitled", nid: 1, uid: 1, parts: [], joints: [] }; scene.parts = scene.parts || []; scene.joints = scene.joints || [];
  const comps = (plan.components || plan.parts || []).map((c, i) => Object.assign({}, c, { id: c.id !== undefined ? String(c.id) : "c" + (i + 1) }));
  if (!comps.length) fail("plan needs at least one component");
  if (comps.length > 300) fail("plan has " + comps.length + " components (max 300)");
  const byId = new Map(); for (const c of comps) { if (byId.has(c.id)) fail("duplicate component id '" + c.id + "'"); byId.set(c.id, c); }
  const existing = (ref) => scene.parts.find((p) => p.id === ref || String(p.id) === String(ref)) || scene.parts.find((p) => String(p.name).toLowerCase() === String(ref).toLowerCase());
  const dep = (c) => { const d = []; const a = c.attach; if (a && a.to !== undefined && a.to !== "ground") { const t = String(a.to); if (byId.has(t)) d.push(t); else if (!existing(a.to)) fail("component '" + c.id + "' attaches to '" + a.to + "' which does not exist (use a component id from this plan or an existing part id/name)"); } return d; };
  // topological order
  const order = [], state = new Map(); const visit = (c, trail) => { if (state.get(c.id) === 2) return; if (state.get(c.id) === 1) fail("attachment loop: " + trail.concat(c.id).join(" -> ")); state.set(c.id, 1); for (const d of dep(c)) visit(byId.get(d), trail.concat(c.id)); state.set(c.id, 2); order.push(c); };
  comps.forEach((c) => visit(c, []));
  const placed = new Map(), made = [], toolMeshes = new Map(), nameCount = new Map(); let nid = nextId(scene); const newIds = [];
  const unique = (n) => { const k = n.toLowerCase(); const c = nameCount.get(k) || 0; nameCount.set(k, c + 1); return c ? n + "_" + (c + 1) : n; };
  const phaseB = [];
  for (const c of order) {
    const dims = c.dims || c.size, rot = (c.rot || c.rotate || [0, 0, 0]).map((x) => num(x, 0)), col = c.color || "#a3a2a5", name = unique(String(c.name || c.id));
    const spec = c.gen || (c.type ? Object.assign({ type: c.type }, c.params || {}) : c.shape ? { type: c.shape } : { type: "box" });
    const simple = !c.gen && !c.ops && PRIM_SHAPES[c.shape || c.type] && !c.mirror_mesh;
    const shapeName = c.shape || c.type; let part;
    if (simple) {
      const s = (dims || [1, 1, 1]).map((x) => Math.max(0.05, num(x, 1))); part = { id: 0, name, shape: shapeName === "cylinder" ? "cyl" : shapeName, color: col, pos: [0, 0, 0], rot, size: s, u: 0 };
    } else {
      const aliases = { box: "box", cube: "box", block: "box", ball: "sphere", cyl: "cylinder" }; if (!spec.type && spec.shape) spec.type = spec.shape; spec.type = aliases[spec.type] || spec.type;
      const preOps = []; let m;
      const ops = spec.ops || c.ops || []; const split = ops.findIndex((o) => o && o.op === "boolean");
      const early = split < 0 ? ops : ops.slice(0, split), late = split < 0 ? [] : ops.slice(split);
      m = generate(Object.assign({}, spec, { ops: early }), {}); // may throw with a readable message
      const dd = Array.isArray(dims) ? dims : null; if (dd || !c.keepScale) m = fitMesh(m, dd, { uniform: c.uniform, keepOrigin: c.keepOrigin });
      part = { id: 0, name, shape: "mesh", color: col, pos: [0, 0, 0], rot, size: [1, 1, 1], u: 0, mesh: m };
      if (late.length) phaseB.push({ c, part, late });
    }
    if (c.smooth !== undefined && part.mesh) part.mesh.s = !!c.smooth;
    const own = simple ? rotBox(B.primMesh(part.shape), part.size, rot) : rotBox(part.mesh, [1, 1, 1], rot);
    let pos;
    if (c.attach && c.attach.to === "ground") pos = [num((c.pos || c.at || [])[0], 0) + num((c.attach.offset || [])[0], 0), -own.min[1], num((c.pos || c.at || [])[2], 0) + num((c.attach.offset || [])[2], 0)];
    else if (c.attach) {
      const t = String(c.attach.to), tp = byId.has(t) ? placed.get(t) : null; let tgt;
      if (tp) tgt = tp.box; else { const ex = existing(c.attach.to); tgt = partBox(ex); }
      pos = solveAttach(own, tgt, c.attach);
    } else pos = (c.pos || c.at || [0, 0, 0]).map((x) => num(x, 0));
    part.pos = pos.map(r3); part.id = nid++; if (c.attach && c.attach.to !== "ground") part.par = byId.has(String(c.attach.to)) ? placed.get(String(c.attach.to)).part.id : (existing(c.attach.to) || {}).id;
    if (c.attach && c.attach.to !== "ground" && part.par !== undefined) part.att = { side: c.attach.side, align: c.attach.align, overlap: c.attach.overlap, gap: c.attach.gap, offset: c.attach.offset };
    if (c.role) part.role = c.role; if (plan.name) part.grp = plan.name; if (c.air) part.air = true; if (c.open) part.open = true;
    applyMaterialSpec(part, c.material, c.color, c);
    placed.set(c.id, { part, box: partBox(part), comp: c });
    if (c.tool) { toolMeshes.set(c.id, part); continue; }
    made.push({ c, part });
    // repeat copies (e.g. windows, seats, posts, teeth)
    if (c.repeat && c.repeat.count > 1) {
      const n = Math.min(60, c.repeat.count | 0), st = c.repeat.step || [1, 0, 0];
      for (let i = 1; i < n; i++) { const q = JSON.parse(JSON.stringify(part)); q.id = nid++; q.name = unique(name.replace(/_\d+$/, "") + "_" + (i + 1)); q.pos = [part.pos[0] + st[0] * i, part.pos[1] + st[1] * i, part.pos[2] + st[2] * i].map(r3); made.push({ c: Object.assign({}, c, { mirror: undefined }), part: q }); }
    }
  }
  // boolean operators (need final world positions of both parts)
  for (const { c, part, late } of phaseB) {
    const ctx = { other: (ref) => { const tp = toolMeshes.get(String(ref)) || (placed.get(String(ref)) || {}).part || existing(ref); if (!tp) fail("boolean: unknown component '" + ref + "'"); const w = worldMesh(tp); return { v: B.toLocal(part, w.v), f: w.f.map((q) => q.slice()), s: false }; } };
    part.mesh = B.runStack(part.mesh, late, ctx);
  }
  // mirrored twins
  const twins = [];
  for (const { c, part } of made) {
    if (!c.mirror) continue; const mo = typeof c.mirror === "object" ? c.mirror : { axis: c.mirror }, ax = String(mo.axis || "x").toLowerCase(); if (AXN.indexOf(ax) < 0) fail("mirror axis must be x, y or z");
    const at = num(mo.at, num(plan.symmetry_x, 0)), nm = mo.name || (mirrorName(part.name) ? part.name.replace(/left/i, (s) => (s[0] === "L" ? "Right" : "right")).replace(/_l$/i, "_R").replace(/_fl$/i, "_FR") : part.name + "_mirror");
    const finalName = mirrorName(part.name) && !mo.name ? autoMirrorName(part.name) : (mo.name || part.name + "_mirror");
    const q = mirrorPart(part, ax, at, nid++, unique(finalName)); delete q.att; q.mir = { of: part.id, axis: ax, at }; twins.push({ c, part: q }); if (part.par) { const pc = scene.parts.find((x) => x.id === part.par) || made.find((x) => x.part.id === part.par); q.par = part.par; }
  }
  made.push(...twins);
  // emit
  for (const { part } of made) { scene.parts.push(part); newIds.push(part.id); }
  scene.nid = nid; if (plan.name && !scene.name) scene.name = plan.name;
  const result = { scene, ids: newIds, names: made.map((x) => x.part.name), report: null, fixes: [] };
  // validate + refine
  if (opts.validate !== false) {
    const ao = { ids: newIds, allowAir: !!plan.allow_air, expect: plan.expect, ground: plan.ground !== false, symmetryCenter: plan.symmetry_x };
    let rep = analyze(scene, ao);
    if (!rep.ok && opts.autofix !== false) { const fx = autoFix(scene, ao); result.fixes = fx.applied; rep = analyze(scene, ao); result.unresolved = fx.unresolved; }
    else if (plan.ground !== false && !plan.allow_air) { const fx = autoFix(scene, Object.assign({}, ao, { repair: false })); result.fixes = fx.applied; rep = analyze(scene, ao); }
    result.report = rep;
  }
  return result;
}
function autoMirrorName(n) {
  const R = [[/_l$/, "_R"], [/_L$/, "_R"], [/_r$/, "_L"], [/_R$/, "_L"], [/_fl$/i, "_FR"], [/_fr$/i, "_FL"], [/_rl$/i, "_RR"], [/_rr$/i, "_RL"], [/Left/, "Right"], [/Right/, "Left"], [/left/, "right"], [/right/, "left"], [/ L$/, " R"], [/ R$/, " L"]];
  for (const [re, to] of R) if (re.test(n)) return n.replace(re, to); return n + "_mirror";
}

/* ---------------- 40-uv-mat.js ---------------- */

/* =====================================================================
 *  UVs: mesh.uv = per face corner [[u,v],...] parallel to mesh.f, values in 0..1
 * ===================================================================== */
const basisFor = (n) => { const t = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; const u = nrm(cross(t, n)), v = cross(n, u); return [u, v]; };
/** unwrap(mesh, {mode:'auto'|'box'|'cylinder'|'sphere'|'planar', angle:70, margin:0.01, density?}) -> new mesh with .uv and .uvInfo */
function unwrapBase(m, o) {
  o = o || {}; if (!okMesh(m)) fail("unwrap needs a mesh"); const mode = o.mode || "auto", F = m.f.length, V = m.v, uv = new Array(F);
  const bb = B.bounds(m), sz = bb.size.map((x) => Math.max(x, 1e-6)), c = bb.center;
  if (mode === "planar" || mode === "cylinder" || mode === "sphere") {
    const ax = o.axis === "x" ? 0 : o.axis === "z" ? 2 : 1, a1 = (ax + 1) % 3, a2 = (ax + 2) % 3;
    m.f.forEach((q, fi) => { const raw = q.map((i) => { const p = V[i]; if (mode === "planar") return [(p[a1] - bb.min[a1]) / sz[a1], (p[a2] - bb.min[a2]) / sz[a2]]; const ang = Math.atan2(p[a2] - c[a2], p[a1] - c[a1]); return [ang / TAU + 0.5, mode === "cylinder" ? (p[ax] - bb.min[ax]) / sz[ax] : Math.atan2(p[ax] - c[ax], Math.hypot(p[a1] - c[a1], p[a2] - c[a2])) / Math.PI + 0.5]; });
      let lo = Infinity, hi = -Infinity; raw.forEach((r) => { lo = Math.min(lo, r[0]); hi = Math.max(hi, r[0]); }); if (mode !== "planar" && hi - lo > 0.5) raw.forEach((r) => { if (r[0] < 0.5) r[0] += 1; }); uv[fi] = raw; });
    let mn = [Infinity, Infinity], mx = [-Infinity, -Infinity]; uv.forEach((q) => q.forEach((r) => { for (let k = 0; k < 2; k++) { mn[k] = Math.min(mn[k], r[k]); mx[k] = Math.max(mx[k], r[k]); } }));
    const R = { v: m.v, f: m.f, s: m.s, uv: uv.map((q) => q.map((r) => [r4n((r[0] - mn[0]) / Math.max(1e-9, mx[0] - mn[0])), r4n((r[1] - mn[1]) / Math.max(1e-9, mx[1] - mn[1]))])) }; R.uvInfo = { mode, charts: 1 }; return R;
  }
  // face normals + adjacency
  const N = m.f.map((q) => nrm(B.normalOf(V, q))), E = new Map();
  m.f.forEach((q, fi) => { for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], k = ek(a, b); let l = E.get(k); if (!l) E.set(k, (l = [])); l.push(fi); } });
  const chart = new Int32Array(F).fill(-1), charts = []; const ang = o.angle || 52, cosMax = Math.cos(ang * D2R), cosNb = Math.cos(ang * 0.7 * D2R);
  const seeds = mode === "box" ? null : [...m.f.keys()].sort((a, b) => dotArea(m, b) - dotArea(m, a));
  if (mode === "box") { m.f.forEach((q, fi) => { const n = N[fi], a = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2, key = a * 2 + (n[a] >= 0 ? 1 : 0); let ci = charts.findIndex((x) => x.key === key); if (ci < 0) { ci = charts.length; charts.push({ key, faces: [], n: [0, 0, 0], axis: a }); } charts[ci].faces.push(fi); chart[fi] = ci; }); charts.forEach((ch) => { const n = [0, 0, 0]; n[ch.axis] = ch.key % 2 ? 1 : -1; ch.n = n; }); }
  else for (const s of seeds) {
    if (chart[s] >= 0) continue; const ci = charts.length, ch = { faces: [s], n: N[s].slice(), seed: N[s] }; charts.push(ch); chart[s] = ci; const st = [s];
    while (st.length) {
      const i = st.pop(), q = m.f[i];
      for (let k = 0; k < q.length; k++) { const l = E.get(ek(q[k], q[(k + 1) % q.length])); for (const j of l) { if (chart[j] >= 0) continue; if (dot(N[j], N[i]) < cosNb || dot(N[j], ch.seed) < cosMax) continue; chart[j] = ci; ch.faces.push(j); ch.n = add(ch.n, mul(N[j], 1)); st.push(j); } }
    }
  }
  // project every chart
  const polys = [];
  charts.forEach((ch, ci) => {
    const n = nrm(ch.n), [bu, bv] = basisFor(n); let mnU = Infinity, mnV = Infinity, mxU = -Infinity, mxV = -Infinity; const loc = new Map();
    for (const fi of ch.faces) { const q = m.f[fi]; loc.set(fi, q.map((i) => { const p = V[i], u = dot(p, bu), v = dot(p, bv); mnU = Math.min(mnU, u); mxU = Math.max(mxU, u); mnV = Math.min(mnV, v); mxV = Math.max(mxV, v); return [u, v]; })); }
    polys.push({ ci, faces: ch.faces, loc, mnU, mnV, w: Math.max(1e-4, mxU - mnU), h: Math.max(1e-4, mxV - mnV) });
  });
  // shelf pack, uniform texel density
  const pad = num(o.margin, 0.012); polys.sort((a, b) => b.h - a.h);
  const area = polys.reduce((s, p) => s + p.w * p.h, 0), side = Math.sqrt(area) * 1.18, maxW = Math.max(side, ...polys.map((p) => p.w)); let x = 0, y = 0, rowH = 0, usedW = 0;
  const gp = Math.max(1e-3, Math.sqrt(area) * pad);
  for (const p of polys) { if (x + p.w > maxW && x > 0) { x = 0; y += rowH + gp; rowH = 0; } p.ox = x; p.oy = y; x += p.w + gp; rowH = Math.max(rowH, p.h); usedW = Math.max(usedW, x); }
  const totH = y + rowH, scl = 1 / Math.max(usedW - gp, totH, 1e-6), offx = (1 - (usedW - gp) * scl) / 2, offy = (1 - totH * scl) / 2;
  for (const p of polys) for (const fi of p.faces) uv[fi] = p.loc.get(fi).map(([u, v]) => [r4n(offx + (p.ox + (u - p.mnU)) * scl), r4n(offy + (p.oy + (v - p.mnV)) * scl)]);
  // distortion = spread of texel density (uv area / 3d area) over faces
  let lo = Infinity, hi = 0; m.f.forEach((q, fi) => { const a3 = len(B.normalOf(V, q)) / 2; let a2 = 0; const u = uv[fi]; for (let i = 0; i < u.length; i++) { const p = u[i], r = u[(i + 1) % u.length]; a2 += p[0] * r[1] - r[0] * p[1]; } a2 = Math.abs(a2) / 2; if (a3 > 1e-9 && a2 > 1e-12) { const d = a2 / a3; lo = Math.min(lo, d); hi = Math.max(hi, d); } });
  const R = { v: m.v, f: m.f, s: m.s, uv }; R.uvInfo = { mode, charts: charts.length, utilization: r4n(area * scl * scl), stretch: lo < Infinity ? r4n(hi / lo) : 1 }; return R;
}
export const UV_MODES = ["smart", "auto", "cube", "box", "cylinder", "sphere", "planar", "lightmap"];
/** UV wrapping (Mesh Engine 1.5).
 *  mode: smart (angle based charts, packed) | cube (6 box charts) | cylinder | sphere | planar (axis x|y|z) | lightmap (many small islands, no overlap)
 *  extras: angle (smart, default 52), margin (island gap), scale (number or [u,v]), rotate (deg), offset [u,v], flip "u"|"v"|"uv"
 *  returns a new mesh with .uv (per face corner) and .uvInfo */
export function unwrap(m, o) {
  o = o || {}; let mode = o.mode || "smart"; const base = Object.assign({}, o);
  if (mode === "smart") base.mode = "auto"; else if (mode === "cube") base.mode = "box"; else if (mode === "lightmap") { base.mode = "auto"; base.angle = 1; base.margin = num(o.margin, 0.02); }
  const R = unwrapBase(m, base); R.uvInfo = Object.assign({}, R.uvInfo, { mode });
  const sc = Array.isArray(o.scale) ? [num(o.scale[0], 1), num(o.scale[1], 1)] : [num(o.scale, 1), num(o.scale, 1)], rot = num(o.rotate, 0) * D2R, off = Array.isArray(o.offset) ? [num(o.offset[0], 0), num(o.offset[1], 0)] : [0, 0], fl = String(o.flip || "");
  if (sc[0] !== 1 || sc[1] !== 1 || rot !== 0 || off[0] !== 0 || off[1] !== 0 || fl) {
    const c = Math.cos(rot), s = Math.sin(rot);
    R.uv = R.uv.map((q) => q.map(([u, v]) => { u -= 0.5; v -= 0.5; if (fl.includes("u")) u = -u; if (fl.includes("v")) v = -v; const x = u * c - v * s, y = u * s + v * c; return [r4n(x * sc[0] + 0.5 + off[0]), r4n(y * sc[1] + 0.5 + off[1])]; }));
    R.uvInfo.transform = { scale: sc, rotate: o.rotate || 0, offset: off, flip: fl };
  }
  return R;
}
const r4n = (x) => Math.round(x * 10000) / 10000;
const dotArea = (m, fi) => len(B.normalOf(m.v, m.f[fi]));
/** UV coordinate of corner `k` of face `fi` (or null) */
export function uvOf(m, fi, k) { return m.uv && m.uv[fi] && m.uv[fi][k] ? m.uv[fi][k] : null; }

/* =====================================================================
 *  Materials: presets map to the app's fields (mat, pbr, tr, tex)
 * ===================================================================== */
export const MATERIALS = {
  car_paint: { mat: "SmoothPlastic", pbr: { metalness: 0.65, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05 } },
  matte: { mat: "Plastic", pbr: { metalness: 0, roughness: 0.95 } }, plastic: { mat: "SmoothPlastic", pbr: { metalness: 0, roughness: 0.45 } },
  rubber: { mat: "Plastic", pbr: { metalness: 0, roughness: 0.92 }, color: "#1a1a1c" }, chrome: { mat: "Metal", pbr: { metalness: 1, roughness: 0.08 }, color: "#d8dde4" },
  steel: { mat: "Metal", pbr: { metalness: 0.9, roughness: 0.38 }, color: "#9aa1a8" }, aluminum: { mat: "Metal", pbr: { metalness: 1, roughness: 0.3 }, color: "#c3c8cd" },
  gold: { mat: "Metal", pbr: { metalness: 1, roughness: 0.22 }, color: "#e0b040" }, glass: { mat: "Glass", pbr: { metalness: 0.1, roughness: 0.03, opacity: 0.42 }, color: "#a8c8d8" },
  mirror: { mat: "Metal", pbr: { metalness: 1, roughness: 0.02 }, color: "#e8eef4" }, emissive_white: { mat: "Neon", pbr: { metalness: 0, roughness: 0.2, emissive: "#ffffff", emissiveIntensity: 2.2 }, color: "#ffffff" },
  emissive_red: { mat: "Neon", pbr: { metalness: 0, roughness: 0.3, emissive: "#ff1a1a", emissiveIntensity: 2 }, color: "#ff2020" }, emissive_orange: { mat: "Neon", pbr: { metalness: 0, roughness: 0.3, emissive: "#ff8a1a", emissiveIntensity: 2 }, color: "#ff9020" },
  wood: { mat: "Wood", pbr: { metalness: 0, roughness: 0.7 }, color: "#9a6b3c", tex: { proc: { kind: "wood", c1: "#9a6b3c", c2: "#6e4624", scale: 3 } } },
  leather: { mat: "Fabric", pbr: { metalness: 0, roughness: 0.55 }, color: "#3a2a22" }, concrete: { mat: "Concrete", pbr: { metalness: 0, roughness: 0.98 }, color: "#9a9a96", tex: { proc: { kind: "noise", c1: "#9a9a96", c2: "#7c7c78", scale: 6 } } },
  ceramic: { mat: "SmoothPlastic", pbr: { metalness: 0, roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.1 }, color: "#f2f2f0" },
  carbon_fiber: { mat: "SmoothPlastic", pbr: { metalness: 0.3, roughness: 0.35, clearcoat: 0.9, clearcoatRoughness: 0.1 }, color: "#202225", tex: { proc: { kind: "carbon", c1: "#16171a", c2: "#34363b", scale: 8 } } },
  brushed_metal: { mat: "Metal", pbr: { metalness: 0.95, roughness: 0.35 }, color: "#b9bec4", tex: { proc: { kind: "brushed", c1: "#b9bec4", c2: "#8d939a", scale: 2 } } },
  marble: { mat: "Marble", pbr: { metalness: 0, roughness: 0.25 }, color: "#eeeeee", tex: { proc: { kind: "marble", c1: "#f0f0ee", c2: "#7d8794", scale: 2 } } },
  brick: { mat: "Brick", pbr: { metalness: 0, roughness: 0.9 }, color: "#a14a35", tex: { proc: { kind: "brick", c1: "#a14a35", c2: "#d8d2c4", scale: 4 } } },
  fabric: { mat: "Fabric", pbr: { metalness: 0, roughness: 0.95 }, color: "#5c6f8e", tex: { proc: { kind: "fabric", c1: "#5c6f8e", c2: "#46567a", scale: 10 } } },
  grass: { mat: "Grass", pbr: { metalness: 0, roughness: 0.95 }, color: "#5b9c46", tex: { proc: { kind: "noise", c1: "#5b9c46", c2: "#3f7a31", scale: 12 } } },
  ice: { mat: "Ice", pbr: { metalness: 0, roughness: 0.1, opacity: 0.75 }, color: "#bfe6f5" },
};
export const MATERIAL_NAMES = Object.keys(MATERIALS);
const ROLE_MAT = [[/tire|tyre/i, "rubber"], [/rim|hub|exhaust|chrome|bumper_?bar/i, "chrome"], [/glass|window|windshield|windscreen|canopy|visor/i, "glass"], [/head_?light|lamp|led|beam/i, "emissive_white"], [/tail_?light|brake_?light/i, "emissive_red"], [/body|hood|bonnet|door|fender|roof|chassis|shell|panel|paint/i, "car_paint"], [/seat|upholstery|cushion/i, "leather"], [/wood|plank|log|table|crate/i, "wood"], [/brick|wall/i, "brick"], [/blade|knife|sword|steel|bolt|screw|pipe/i, "steel"], [/gold|crown|coin/i, "gold"]];
export function suggestMaterial(name, role) { const s = (role || "") + " " + (name || ""); for (const [re, m] of ROLE_MAT) if (re.test(s)) return m; return null; }
/** apply a preset / spec to a part. spec: "car_paint" | "car_paint:#aa1111" | {preset,color,pbr,tr,tex} ; undefined = guess from the name */
export function applyMaterialSpec(p, spec, color, comp) {
  let preset = null, over = {};
  if (typeof spec === "string") { const [a, b] = spec.split(":"); preset = a.trim().toLowerCase(); if (b) over.color = b.trim(); }
  else if (spec && typeof spec === "object") { preset = spec.preset ? String(spec.preset).toLowerCase() : null; over = spec; }
  else if (!(comp && comp.auto === false)) preset = suggestMaterial(p.name, p.role);
  if (!preset && !over.pbr && !over.tex && over.tr === undefined && !over.mat) return p;
  const M = preset ? MATERIALS[preset] : null; if (preset && !M) fail("unknown material '" + preset + "'. Presets: " + MATERIAL_NAMES.join(", "));
  if (M) { p.mat = M.mat; p.pbr = JSON.parse(JSON.stringify(M.pbr)); if (M.tex) p.tex = JSON.parse(JSON.stringify(M.tex)); if (M.color && !color) p.color = M.color; }
  if (over.color) p.color = over.color; if (over.mat) p.mat = over.mat; if (over.pbr) p.pbr = Object.assign(p.pbr || {}, over.pbr); if (over.tr !== undefined) p.tr = over.tr; if (over.tex) p.tex = over.tex;
  if (p.tex && p.tex.proc && over.color && !over.tex) { p.tex.proc = Object.assign({}, p.tex.proc, { c1: over.color }); }
  return p;
}

/* =====================================================================
 *  Procedural textures (pure JS rasteriser, same result in the app and on the server)
 * ===================================================================== */
const hx = (h) => { h = String(h || "#808080").replace("#", ""); if (h.length === 3) h = h.split("").map((c) => c + c).join(""); const n = parseInt(h, 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function hash2(x, y, s) { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; }
function vnoise(x, y, s, per) { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = (i) => (per ? ((i % per) + per) % per : i); const a = hash2(w(xi), w(yi), s), b = hash2(w(xi + 1), w(yi), s), c = hash2(w(xi), w(yi + 1), s), d = hash2(w(xi + 1), w(yi + 1), s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function fbm(x, y, s, per, oct) { let a = 0.5, t = 0, f = 1, p = per; for (let i = 0; i < (oct || 4); i++) { t += a * vnoise(x * f, y * f, s + i * 17, p ? p * f : 0); a *= 0.5; f *= 2; } return t; }
/** rasterTexture({kind,c1,c2,c3,scale,seed,size}) -> { w, h, rgba:Uint8ClampedArray, height:Uint8ClampedArray }  (tileable) */
export const TEXTURE_KINDS = ["checker", "grid", "noise", "wood", "marble", "brick", "tiles", "carbon", "brushed", "fabric", "panel", "dots", "gradient", "grunge"];
export function rasterTexture(spec) {
  spec = spec || {}; const kind = spec.kind || "noise", S = clamp(Math.round(num(spec.size, 128)), 16, 512), sc = Math.max(1, Math.round(num(spec.scale, 4))), seed = num(spec.seed, 7) | 0;
  const c1 = hx(spec.c1 || "#c8c8c8"), c2 = hx(spec.c2 || "#6a6a6a"), c3 = hx(spec.c3 || "#202020"), rgba = new Uint8ClampedArray(S * S * 4), hgt = new Uint8ClampedArray(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = i / S, v = j / S; let col = c1, h = 0.5;
    switch (kind) {
      case "checker": { const t = ((Math.floor(u * sc) + Math.floor(v * sc)) & 1); col = t ? c2 : c1; h = t ? 0.4 : 0.6; break; }
      case "grid": { const gu = Math.abs((u * sc) % 1 - 0.5), gv = Math.abs((v * sc) % 1 - 0.5), l = Math.max(gu, gv) > 0.46; col = l ? c2 : c1; h = l ? 0.2 : 0.7; break; }
      case "noise": { const n = fbm(u * sc, v * sc, seed, sc, 4); col = mix3(c1, c2, n); h = n; break; }
      case "grunge": { const n = fbm(u * sc, v * sc, seed, sc, 5), d = fbm(u * sc * 3, v * sc * 3, seed + 9, sc * 3, 3); col = mix3(mix3(c1, c2, n), c3, Math.max(0, d - 0.55) * 2); h = n * 0.7 + d * 0.3; break; }
      case "wood": { const w = fbm(u * 2, v * sc, seed, 0, 3), r = Math.sin((u * sc * 3 + w * 4) * Math.PI * 2) * 0.5 + 0.5; col = mix3(c1, c2, r * 0.7 + fbm(u * 40, v * 3, seed + 3, 0, 2) * 0.3); h = r; break; }
      case "marble": { const t = Math.sin((u + fbm(u * sc, v * sc, seed, sc, 5) * 1.6) * Math.PI * sc * 0.5), k = Math.pow(Math.abs(t), 0.3); col = mix3(c2, c1, k); h = 0.5; break; }
      case "brick": { const rows = sc * 2, row = Math.floor(v * rows), uu = (u * sc + (row & 1) * 0.5) % 1, vv = (v * rows) % 1, mortar = uu < 0.05 || vv < 0.1; const n = hash2(Math.floor(u * sc + (row & 1) * 0.5), row, seed); col = mortar ? c2 : mix3(c1, mix3(c1, c3, 0.5), n * 0.5); h = mortar ? 0.1 : 0.7 + n * 0.15; break; }
      case "tiles": { const uu = (u * sc) % 1, vv = (v * sc) % 1, g = uu < 0.04 || vv < 0.04, n = hash2(Math.floor(u * sc), Math.floor(v * sc), seed); col = g ? c2 : mix3(c1, c3, n * 0.25); h = g ? 0.1 : 0.7; break; }
      case "carbon": { const uu = (u * sc) % 1, vv = (v * sc) % 1, cu = Math.floor(u * sc), cv = Math.floor(v * sc), a = (cu + cv) & 1, w = a ? Math.sin(vv * Math.PI) : Math.sin(uu * Math.PI), s2 = a ? Math.sin(uu * Math.PI * 4) * 0.1 : Math.sin(vv * Math.PI * 4) * 0.1; col = mix3(c1, c2, clamp(w * 0.7 + s2 + 0.15, 0, 1)); h = w; break; }
      case "brushed": { const n = vnoise(u * 3, v * 220 * (sc / 2), seed, 0), m = vnoise(u * 11, v * 400, seed + 5, 0); col = mix3(c2, c1, n * 0.6 + m * 0.4); h = n; break; }
      case "fabric": { const a = Math.sin(u * sc * 6.2832 * 2) * 0.5 + 0.5, b = Math.sin(v * sc * 6.2832 * 2) * 0.5 + 0.5, w = ((Math.floor(u * sc * 2) + Math.floor(v * sc * 2)) & 1) ? a : b; col = mix3(c2, c1, w * 0.8 + vnoise(u * 80, v * 80, seed, 0) * 0.2); h = w; break; }
      case "panel": { const uu = (u * sc) % 1, vv = (v * sc * 0.5) % 1, g = Math.min(uu, vv, 1 - uu, 1 - vv) < 0.018, rv = (Math.floor(u * sc) * 7 + Math.floor(v * sc * 0.5) * 13) % 5 === 0 && Math.min((uu + 0.07) % 1, 1) > 0.9; col = g ? c3 : mix3(c1, c2, hash2(Math.floor(u * sc), Math.floor(v * sc * 0.5), seed) * 0.12); h = g ? 0.05 : 0.65; break; }
      case "dots": { const uu = (u * sc) % 1 - 0.5, vv = (v * sc) % 1 - 0.5, d = Math.hypot(uu, vv) < 0.28; col = d ? c2 : c1; h = d ? 0.05 : 0.7; break; }
      case "gradient": { col = mix3(c1, c2, spec.dir === "h" ? u : v); h = v; break; }
      default: col = c1;
    }
    const o = (j * S + i) * 4; rgba[o] = col[0]; rgba[o + 1] = col[1]; rgba[o + 2] = col[2]; rgba[o + 3] = 255; hgt[j * S + i] = Math.round(clamp(h, 0, 1) * 255);
  }
  return { w: S, h: S, rgba, height: hgt };
}

/* ---------------- 60-rig-api.js ---------------- */

/* =====================================================================
 *  Auto rig: joints from the real contact / parent graph, spin axes from geometry, ready-made animations
 * ===================================================================== */
const ROOT_RE = /^(body|torso|chassis|hull|trunk|root|base|fuselage|main|pelvis)/i;
function classify(name) {
  const n = String(name || "").toLowerCase();
  if (/wheel|tire|tyre|rim/.test(n)) return "wheel"; if (/propell|rotor|fan|blade/.test(n)) return "spinner";
  if (/leg|foot|thigh|shin|paw/.test(n)) return "leg"; if (/arm|hand|shoulder/.test(n)) return "arm"; if (/wing/.test(n)) return "wing";
  if (/tail/.test(n)) return "tail"; if (/head|neck|skull/.test(n)) return "head"; if (/jaw|mouth/.test(n)) return "jaw"; if (/door|hatch|lid|gate/.test(n)) return "door";
  return "part";
}
/** autoRig(scene, {ids?, root?, kind?:'auto'|'vehicle'|'biped'|'quadruped'|'generic', anims:true}) mutates scene.joints / scene.anims */
export function autoRig(scene, o) {
  o = o || {}; const C = connectivity(scene, { ids: o.ids, tol: 0.14 }); const items = C.items; if (items.length < 2) fail("need at least 2 parts to rig");
  const idx = new Map(items.map((it, i) => [it.id, i])), nbr = items.map(() => []); C.edges.forEach(([a, b]) => { nbr[a].push(b); nbr[b].push(a); });
  let root = o.root !== undefined ? idx.get(typeof o.root === "number" ? o.root : (scene.parts.find((p) => String(p.name).toLowerCase() === String(o.root).toLowerCase()) || {}).id) : undefined;
  if (root === undefined) root = items.findIndex((it) => ROOT_RE.test(String(it.part.name || ""))); if (root < 0) root = items.reduce((b, it, i) => (it.vol > items[b].vol ? i : b), 0);
  const parent = new Array(items.length).fill(-1), seen = new Set([root]), q = [root];
  // explicit parents first
  items.forEach((it, i) => { const pid = it.part.par; if (pid !== undefined && idx.has(pid) && i !== root) { parent[i] = idx.get(pid); } });
  while (q.length) { const c = q.shift(); for (const n of nbr[c]) { if (seen.has(n)) continue; seen.add(n); if (parent[n] < 0 && n !== root) parent[n] = c; q.push(n); } }
  scene.joints = scene.joints || []; let nid = nextId(scene); const made = [], kinds = {};
  const used = new Set(scene.joints.map((j) => j.a + ":" + j.b));
  items.forEach((it, i) => {
    if (i === root) return; const p = parent[i]; if (p < 0) return; if (used.has(items[p].id + ":" + it.id)) return;
    const np = nearestPair(it.pts, items[p].pts), pv = lerp(np.a, np.b, 0.5), cl = classify(it.part.name);
    const sz = it.box.size, ax = sz[0] <= sz[1] && sz[0] <= sz[2] ? 0 : sz[1] <= sz[2] ? 1 : 2;
    const j = { id: nid++, a: items[p].id, b: it.id, p: pv.map(r3), n: String(it.part.name || "Joint") + "_Joint", role: cl, ax: AXN[ax] }; scene.joints.push(j); made.push(j); kinds[cl] = (kinds[cl] || 0) + 1;
  });
  const kind = o.kind && o.kind !== "auto" ? o.kind : kinds.wheel ? "vehicle" : kinds.leg >= 4 ? "quadruped" : kinds.leg >= 2 ? "biped" : "generic";
  scene.rig = { type: "AUTO", root: items[root].id, kind };
  const anims = [];
  if (o.anims !== false) {
    scene.anims = scene.anims || []; let aid = (scene.anims.reduce((m, a) => Math.max(m, a.id || 0), 0) || 0) + 1; const L = (t, r, e) => ({ t, r, e: e || "s" });
    const cx = items[root].box.center, mk = (name, len, loop, keys) => { const a = { id: aid++, name, len, loop, keys }; scene.anims.push(a); anims.push(a); return a; };
    const byRole = (r) => made.filter((j) => j.role === r);
    const rotAbout = (axn, deg) => { const r = [0, 0, 0]; r[AXN.indexOf(axn)] = deg; return r; };
    const wheels = byRole("wheel").concat(byRole("spinner"));
    if (wheels.length) { const keys = {}; wheels.forEach((j) => { keys[j.id] = [L(0, rotAbout(j.ax, 0), "l"), L(0.5, rotAbout(j.ax, 180), "l"), L(1, rotAbout(j.ax, 360), "l")]; }); mk("Drive", 1, true, keys); }
    const legs = byRole("leg"), arms = byRole("arm");
    if (legs.length) {
      const keys = {}, amp = kind === "quadruped" ? 26 : 32;
      const phase = (j) => { const pt = scene.parts.find((p) => p.id === j.b).pos; return ((pt[0] > cx[0]) !== (pt[2] > cx[2])) ? 1 : -1; };
      legs.forEach((j) => { const s = phase(j); keys[j.id] = [L(0, [-amp * s, 0, 0]), L(0.4, [amp * s, 0, 0]), L(0.8, [-amp * s, 0, 0])]; });
      arms.forEach((j) => { const pt = scene.parts.find((p) => p.id === j.b).pos, s = pt[0] > cx[0] ? -1 : 1; keys[j.id] = [L(0, [-24 * s, 0, 0]), L(0.4, [24 * s, 0, 0]), L(0.8, [-24 * s, 0, 0])]; });
      byRole("tail").forEach((j) => { keys[j.id] = [L(0, [0, -14, 0]), L(0.4, [0, 14, 0]), L(0.8, [0, -14, 0])]; });
      byRole("head").forEach((j) => { keys[j.id] = [L(0, [-3, 0, 0]), L(0.4, [3, 0, 0]), L(0.8, [-3, 0, 0])]; });
      mk("Walk", 0.8, true, keys);
    }
    const idle = {}; made.filter((j) => ["head", "tail", "wing", "arm", "jaw"].includes(j.role)).forEach((j) => { const a = j.role === "wing" ? 12 : j.role === "tail" ? 8 : 3; idle[j.id] = [L(0, [0, 0, 0]), L(1, j.role === "tail" ? [0, a, 0] : [a, 0, 0]), L(2, [0, 0, 0])]; });
    if (Object.keys(idle).length) mk("Idle", 2, true, idle);
    byRole("door").forEach((j) => mk("Open_" + j.n.replace(/_Joint$/, ""), 1.2, false, { [j.id]: [L(0, [0, 0, 0]), L(0.6, [0, 65, 0]), L(1.2, [0, 65, 0])] }));
  }
  return { joints: made, anims: anims.map((a) => ({ id: a.id, name: a.name, len: a.len })), kind, root: items[root].id, summary: made.length + " joints, " + anims.length + " animations (" + kind + ")" };
}

/* =====================================================================
 *  High-level helpers used by the MCP tools and the app
 * ===================================================================== */
const findPart = (scene, ref) => scene.parts.find((p) => p.id === ref || String(p.id) === String(ref)) || scene.parts.find((p) => String(p.name).toLowerCase() === String(ref).toLowerCase());
/** Move part `id` so it attaches to `to` (see solveAttach). Returns the new pos. */
export function attachParts(scene, id, to, at) {
  const p = findPart(scene, id), t = findPart(scene, to); if (!p) fail("no part '" + id + "'"); if (!t) fail("no part '" + to + "'");
  const own = boxOf(B.worldVerts({ mesh: meshOf(p), size: p.size || [1, 1, 1], rot: p.rot || [0, 0, 0], pos: [0, 0, 0] })); const pos = solveAttach(own, partBox(t), at || { side: "top" });
  p.pos = pos.map(r3); p.par = t.id; return p.pos;
}
/** Drop the listed parts (or all) onto y=0. */
export function groundParts(scene, ids) { const sel = ids ? new Set(ids) : null; const ps = scene.parts.filter((p) => (!sel || sel.has(p.id)) && !p.hid); if (!ps.length) return 0; let mn = Infinity; ps.forEach((p) => { mn = Math.min(mn, partBox(p).min[1]); }); translateParts(scene, ps.map((p) => p.id), [0, -mn, 0]); return r3(-mn); }
/** Make `dst` the mirror image of `src` across plane axis=at. */
export function mirrorOnto(scene, src, dst, axis, at) {
  const s = findPart(scene, src), d = findPart(scene, dst); if (!s || !d) fail("mirror: part not found"); const q = mirrorPart(s, axis || "x", num(at, 0), d.id, d.name);
  Object.keys(d).forEach((k) => { if (!["id", "name"].includes(k)) delete d[k]; }); Object.assign(d, q); return d;
}
/** Short human/AI readable report text */
export function formatReport(rep) {
  const L = ["Model health " + rep.score + "/100 (" + rep.stats.parts + " parts, " + rep.stats.triangles + " triangles, " + rep.stats.components + " connected group" + (rep.stats.components === 1 ? "" : "s") + ")"];
  if (!rep.issues.length) L.push("No problems found."); else rep.issues.forEach((i) => L.push("[" + i.severity + "] " + i.message + (i.fix ? "  -> " + i.fix : "")));
  return L.join("\n");
}

/* ---------------- 70-v11.js ---------------- */
/* KILN Studio engine v11: curve surfaces, staged pipeline, fit checks / hinges / symmetry, reference matching, surface PBR */
var V11=(()=>{
const num=(x,d)=>typeof x==="number"&&isFinite(x)?x:d, clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), r3=x=>Math.round(x*1000)/1000;
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]], sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]], mul=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const isPt=p=>Array.isArray(p)&&p.length===3&&p.every(v=>typeof v==="number"&&isFinite(v));
const volume=(v,f)=>f.reduce((s,q)=>{for(let i=1;i<q.length-1;i++)s+=dot(v[q[0]],cross(v[q[i]],v[q[i+1]]));return s},0)/6;
const outward=m=>{if(volume(m.v,m.f)<0)m.f=m.f.map(q=>q.slice().reverse());return m};
/* Catmull-Rom */
function spline(P,count,closed){const n=P.length,seg=closed?n:n-1,out=[],get=i=>closed?P[((i%n)+n)%n]:P[clamp(i,0,n-1)];
 const total=closed?count:count-1;for(let k=0;k<count;k++){let u=k/total*seg,i=Math.min(Math.floor(u),seg-1),t=u-i;const a=get(i-1),b=get(i),c=get(i+1),d=get(i+2);
 out.push([0,1,2].map(j=>.5*(2*b[j]+(c[j]-a[j])*t+(2*a[j]-5*b[j]+4*c[j]-d[j])*t*t+(3*b[j]-a[j]-3*c[j]+d[j])*t*t*t)))}return out}
function gridMesh(G,closedU,closedV,caps){const R=G.length,C=G[0].length,v=G.flat(),f=[],id=(i,j)=>(i%R)*C+(j%C);
 for(let i=0;i<(closedV?R:R-1);i++)for(let j=0;j<(closedU?C:C-1);j++){f.push([id(i,j),id(i,j+1),id(i+1,j+1)]);f.push([id(i,j),id(i+1,j+1),id(i+1,j)])}
 if(caps&&closedU&&!closedV)for(const[row,flip]of[[0,true],[R-1,false]]){const ctr=v.length,c=G[row].reduce((s,p)=>add(s,p),[0,0,0]);v.push(mul(c,1/C));
  for(let j=0;j<C;j++){const a=id(row,j),b=id(row,j+1);f.push(flip?[ctr,b,a]:[ctr,a,b])}}
 return{v,f}}
function surface(e){const seg=clamp(num(e.segments,24)|0,4,64),rows=clamp(num(e.rows,24)|0,2,96);let m;
 if(e.kind==="tube"){const path=e.path;if(!Array.isArray(path)||path.length<2||!path.every(isPt))throw new Error("tube needs path = [[x,y,z],...] (2+ points)");
  const P=spline(path,rows,!!e.closed),rad=Array.isArray(e.radius)?e.radius:[num(e.radius,.5)];let prev=null;
  const G=P.map((p,i)=>{let t=sub(P[Math.min(i+1,rows-1)],P[Math.max(i-1,0)]);if(e.closed)t=sub(P[(i+1)%rows],P[(i-1+rows)%rows]);t=mul(t,1/(Math.hypot(...t)||1));
   let nx=prev?sub(prev,mul(t,dot(prev,t))):cross(t,Math.abs(t[1])<.9?[0,1,0]:[1,0,0]);nx=mul(nx,1/(Math.hypot(...nx)||1));prev=nx;const b=cross(t,nx);
   const u=i/(rows-1)*(rad.length-1),k=Math.floor(u),r=Math.max(.001,rad[k]+((rad[Math.min(k+1,rad.length-1)]-rad[k])*(u-k)));
   return Array.from({length:seg},(_,j)=>{const a=j/seg*Math.PI*2;return add(p,add(mul(nx,Math.cos(a)*r),mul(b,Math.sin(a)*r)))})});
  m=outward(gridMesh(G,true,!!e.closed,e.caps!==false))}
 else{const C=e.curves;if(!Array.isArray(C)||C.length<2||!C.every(c=>Array.isArray(c)&&c.length>=3&&c.every(isPt)))throw new Error("loft needs curves = 2+ cross-section curves, each 3+ [x,y,z] control points");
  const closed=e.closed!==false,S=C.map(c=>spline(c,seg,closed)),cols=Array.from({length:seg},(_,j)=>spline(S.map(s=>s[j]),rows,false)),G=Array.from({length:rows},(_,i)=>cols.map(c=>c[i]));
  m=gridMesh(G,closed,false,closed&&e.caps!==false);
  if(closed&&e.caps!==false)outward(m);else{if(e.flip)m.f=m.f.map(q=>q.reverse());const th=num(e.thickness,0);
   if(th>0){const n=m.v.map(()=>[0,0,0]);for(const q of m.f){const nn=cross(sub(m.v[q[1]],m.v[q[0]]),sub(m.v[q[2]],m.v[q[0]]));q.forEach(i=>n[i]=add(n[i],nn))}
    const off=m.v.length,edges=new Map;m.f.forEach(q=>q.forEach((a,k)=>{const b=q[(k+1)%3];edges.set(a+","+b,[a,b])}));
    m.v=m.v.concat(m.v.map((p,i)=>sub(p,mul(n[i],th/(Math.hypot(...n[i])||1)))));const inner=m.f.map(q=>q.map(i=>i+off).reverse()),rim=[];
    for(const[k,[a,b]]of edges)if(!edges.has(b+","+a))rim.push([b,a,a+off],[b,a+off,b+off]);m.f=m.f.concat(inner,rim)}}}
 m.v=m.v.map(p=>p.map(r3));return m}
/* world space helpers (three.js XYZ euler) */
function rot(p,r){const[a,b,c]=r.map(d=>d*Math.PI/180);let[x,y,z]=p,t;t=x*Math.cos(c)-y*Math.sin(c);y=x*Math.sin(c)+y*Math.cos(c);x=t;t=x*Math.cos(b)+z*Math.sin(b);z=-x*Math.sin(b)+z*Math.cos(b);x=t;t=y*Math.cos(a)-z*Math.sin(a);z=y*Math.sin(a)+z*Math.cos(a);y=t;return[x,y,z]}
function hull(p){if(p.shape==="mesh")return{v:p.mesh.v.map(v=>add(rot(v.map((c,i)=>c*p.size[i]),p.rot),p.pos)),f:p.mesh.f};
 const c=[];for(const x of[-.5,.5])for(const y of[-.5,.5])for(const z of[-.5,.5])c.push([x,y,z]);
 const f=[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]];return{v:c.map(v=>add(rot(v.map((k,i)=>k*p.size[i]),p.rot),p.pos)),f}}
const bbox=v=>{const min=[1/0,1/0,1/0],max=[-1/0,-1/0,-1/0];for(const p of v)for(let i=0;i<3;i++){min[i]=Math.min(min[i],p[i]);max[i]=Math.max(max[i],p[i])}return{min,max}};
function inside(p,h){const d=[.5773,.5771,.5777];let hits=0;for(const q of h.f)for(let i=1;i<q.length-1;i++){const a=h.v[q[0]],e1=sub(h.v[q[i]],a),e2=sub(h.v[q[i+1]],a),P=cross(d,e2),det=dot(e1,P);if(Math.abs(det)<1e-10)continue;
 const T=sub(p,a),u=dot(T,P)/det;if(u<0||u>1)continue;const Q=cross(T,e1),w=dot(d,Q)/det;if(w<0||u+w>1)continue;if(dot(e2,Q)/det>1e-7)hits++}return hits%2===1}
function checkFit(n,e){const ps=n.parts.filter(p=>!p.hid&&(!e.ids||e.ids.includes(p.id))).slice(0,300),H=ps.map(p=>{const h=hull(p);h.b=bbox(h.v);return h}),tol=num(e.tolerance,.12),limit=clamp(num(e.max_penetration,.35),.05,1),touching=new Set,bad=[];
 for(let i=0;i<ps.length;i++)for(let j=i+1;j<ps.length;j++){const A=H[i],B=H[j];if([0,1,2].some(k=>A.b.min[k]>B.b.max[k]+tol||B.b.min[k]>A.b.max[k]+tol))continue;touching.add(i).add(j);
  for(const[x,y]of[[i,j],[j,i]]){const step=Math.max(1,Math.floor(H[x].v.length/60)),s=H[x].v.filter((_,k)=>k%step===0),c=mul(s.reduce((a,p)=>add(a,p),[0,0,0]),1/s.length);
   const frac=s.filter(p=>inside(add(p,mul(sub(c,p),.04)),H[y])).length/s.length;if(frac>limit){bad.push({part:ps[x].id,name:ps[x].name,buried_in:ps[y].id,buried_percent:Math.round(frac*100)});break}}}
 const floating=ps.map((p,i)=>({p,i})).filter(({i})=>!touching.has(i)&&H[i].b.min[1]>tol).map(({p,i})=>({id:p.id,name:p.name,height_above_ground:r3(H[i].b.min[1])}));
 return{checked:ps.length,floating,intersecting:bad.slice(0,60),ok:!floating.length&&!bad.length,note:"Overlap is estimated from vertex samples and bounding boxes; confirm with take_screenshot."}}
function mirror(n,e){const ax={x:0,y:1,z:2}[e.axis||"x"],at=num(e.plane,0),made=[];if(ax===undefined)throw new Error("axis must be x, y or z");
 for(const id of e.ids||[]){const s=n.parts.find(p=>p.id===id);if(!s)throw new Error("no part with id "+id);const q=JSON.parse(JSON.stringify(s));
  q.name=/left/i.test(s.name)?s.name.replace(/left/i,"Right"):/right/i.test(s.name)?s.name.replace(/right/i,"Left"):s.name+" mirror";
  const old=n.parts.find(p=>p!==s&&p.name===q.name);q.id=old?old.id:n.nid++;q.pos[ax]=r3(2*at-q.pos[ax]);q.rot=q.rot.map((v,i)=>i===ax?v:-v);
  if(q.shape==="mesh"){q.mesh.v.forEach(v=>v[ax]=-v[ax]);q.mesh.f=q.mesh.f.map(f=>f.reverse());delete q.paint}
  else if(q.shape==="wedge"&&ax===2)q.rot[1]+=180;
  if(old)n.parts[n.parts.indexOf(old)]=q;else n.parts.push(q);made.push({id:q.id,name:q.name,replaced:!!old})}
 return{mirrored:made}}
/* reference images */
function prism(poly,axis,len){const s=[];for(let i=0;i<poly.length;i++)s.push(poly[i]);const area=s.reduce((a,p,i)=>{const q=s[(i+1)%s.length];return a+p[0]*q[1]-q[0]*p[1]},0);if(area<0)s.reverse();
 const idx=s.map((_,i)=>i),tris=[],c2=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);let guard=2000;
 while(idx.length>3&&guard--)for(let k=0;k<idx.length;k++){const a=idx[(k+idx.length-1)%idx.length],b=idx[k],c=idx[(k+1)%idx.length];if(c2(s[a],s[b],s[c])<=0)continue;
  if(idx.some(i=>i!==a&&i!==b&&i!==c&&c2(s[a],s[b],s[i])>=0&&c2(s[b],s[c],s[i])>=0&&c2(s[c],s[a],s[i])>=0))continue;tris.push([a,b,c]);idx.splice(k,1);break}
 tris.push(idx.slice(0,3));const N=s.length,P=(p,d)=>axis===2?[p[0],p[1],d]:axis===0?[d,p[1],p[0]]:[p[0],d,p[1]];
 const v=s.map(p=>P(p,-len/2)).concat(s.map(p=>P(p,len/2))),f=[];for(const t of tris){f.push([t[0],t[2],t[1]]);f.push(t.map(i=>i+N))}
 for(let i=0;i<N;i++){const j=(i+1)%N;f.push([i,j,j+N],[i,j+N,i+N])}return outward({v,f})}
/* outline in image pixels -> studs: horizontal centred, bottom of the outline at y=0 */
function toStuds(o,scale,isTop){if(!Array.isArray(o)||o.length<3||o.length>128)throw new Error("each outline needs 3-128 [px,py] points");const xs=o.map(p=>p[0]),ys=o.map(p=>p[1]),cx=(Math.min(...xs)+Math.max(...xs))/2,by=isTop?(Math.min(...ys)+Math.max(...ys))/2:Math.max(...ys);
 return o.map(p=>[(p[0]-cx)*scale,isTop?(p[1]-by)*scale:(by-p[1])*scale])}
const span=(P,i)=>Math.max(...P.map(p=>p[i]))-Math.min(...P.map(p=>p[i]));
function referenceModel(n,e){const H=num(e.height,8),V=e.views||{};if(!V.front&&!V.side)throw new Error("views.front or views.side is required");
 const hpx=o=>{const y=o.map(p=>p[1]);return Math.max(...y)-Math.min(...y)};
 const F=V.front&&toStuds(V.front,H/hpx(V.front)),S=V.side&&toStuds(V.side,H/hpx(V.side));
 const depth=S?span(S,0):num(e.depth,H*.4),width=F?span(F,0):num(e.width,H*.6);let m=F?prism(F,2,depth):prism(S,0,width);
 const cut=o=>{const r=ls(m,o,"intersect");if(!r)throw new Error("intersection unavailable or empty: check the outlines do not cross themselves");m=r};
 if(F&&S)cut(prism(S,0,width));
 if(V.top){const x=V.top.map(p=>p[0]),T=toStuds(V.top,width/(Math.max(...x)-Math.min(...x)),true);const p=prism(T,1,H*1.2);p.v.forEach(v=>v[1]+=H/2);cut(p)}
 if(m.v.length>5000||m.f.length>10000)throw new Error("result too dense: use fewer outline points");
 const part=kn(n,{...e,pos:e.pos||[0,0,0]},Qt(m.v,m.f,false),"Reference");
 return{added:part.added,size:[r3(width),H,r3(depth)],next:"This is a proportion blockout (visual hull). Refine with modify_mesh (bevel, subdivide), add details, then compare_reference."}}
function compareReference(n,e){const T=e.targets;if(!Array.isArray(T)||!T.length)throw new Error("targets = [{name, box:[x0,y0,x1,y1]}] in image pixels");
 const B=T.map(t=>t.box),ymin=Math.min(...B.map(b=>b[1])),ymax=Math.max(...B.map(b=>b[3])),cx=(Math.min(...B.map(b=>b[0]))+Math.max(...B.map(b=>b[2])))/2,H=num(e.height,8),k=H/(ymax-ymin),h=(e.view==="side")?2:0;
 const out=T.map(t=>{const p=n.parts.find(p=>p.name===t.name);const want={width:r3((t.box[2]-t.box[0])*k),height:r3((t.box[3]-t.box[1])*k),center:r3(((t.box[0]+t.box[2])/2-cx)*k),bottom:r3((ymax-t.box[3])*k)};if(!p)return{name:t.name,missing:true,want};
  const b=bbox(hull(p).v),got={width:r3(b.max[h]-b.min[h]),height:r3(b.max[1]-b.min[1]),center:r3((b.min[h]+b.max[h])/2),bottom:r3(b.min[1])};
  const diff={};for(const key in want)diff[key]=r3(want[key]-got[key]);return{name:t.name,id:p.id,want,got,add_to_current:diff,match:Object.values(diff).every(d=>Math.abs(d)<=Math.max(.15,H*.02))}});
 return{score:Math.round(out.filter(o=>o.match).length/out.length*100),components:out}}
/* surface materials */
const SURF={brushed_metal:[1,.32,0,"brushed",.5],scratched_metal:[1,.4,0,"scratches",.6],car_paint:[.6,.25,1,"orange_peel",.15],leather:[0,.6,0,"leather",.8],fabric:[0,.92,0,"fabric",.7],concrete:[0,.95,0,"pebbles",.6],brick:[0,.88,0,"bricks",1],wood:[0,.55,.2,"wood",.5],rubber:[0,.85,0,"grain",.3],plastic:[0,.4,.3,"grain",.12],skin:[0,.55,0,"leather",.25]};
const KINDS=["grain","brushed","scratches","leather","fabric","bricks","pebbles","wood","orange_peel","none"];
function setSurface(n,e){const ids=e.ids||[e.id],p=e.preset?SURF[e.preset]:null;if(e.preset&&!p)throw new Error("unknown preset");const done=[];
 for(const id of ids){const s=n.parts.find(q=>q.id===id);if(!s)throw new Error("no part with id "+id);const b={...(s.pbr||{})};
  if(p){b.metalness=p[0];b.roughness=p[1];b.clearcoat=p[2];b.detail={kind:p[3],strength:p[4],scale:1};if(b.ao===undefined)b.ao=.5}
  for(const[k,key]of[["metalness","metalness"],["roughness","roughness"],["clearcoat","clearcoat"],["ambient_occlusion","ao"]])if(typeof e[k]==="number")b[key]=clamp(e[k],0,1);
  if(e.detail!==undefined||e.detail_strength!==undefined||e.detail_scale!==undefined){const d={kind:"grain",strength:.5,scale:1,...(b.detail||{})};if(KINDS.includes(e.detail))d.kind=e.detail;d.strength=clamp(num(e.detail_strength,d.strength),0,2);d.scale=clamp(num(e.detail_scale,d.scale),.1,10);b.detail=d;if(d.kind==="none")delete b.detail}
  if(e.normal_map!==undefined){const u=String(e.normal_map);if(u&&!(/^https:\/\//.test(u)||/^data:image\//.test(u))||u.length>200000)throw new Error("normal_map must be an https url or data:image under 200k");if(u)b.normalMap=u;else delete b.normalMap}
  s.pbr=b;done.push(id)}
 return{updated:done,note:"Visible with set_render mode 'rendered'. Normal maps and AO are viewport effects and are not carried into Roblox export."}}
/* pipeline: stateless gates, so app syncs can never lose progress */
const STAGES=["analyze","blockout","geometry","topology","assemble","validate","render"];
const HINT={analyze:"Write down the object's real proportions and list every component with a unique name. Pass components[] to each later check.",
 blockout:"Create every component as a simple part with the right size and place (build_model, or reference_model from an image).",
 geometry:"Replace blocks with real geometry: add_surface, add_loft, add_lathe, add_sweep, add_sculpt.",
 topology:"modify_mesh: bevel hard edges, loop_cut, catmull_clark; repair_mesh.",
 assemble:"attach_parts, set_hinge, mirror_components; then check_fit.",
 validate:"validate_scene and check_fit must be clean.",render:"set_surface, set_render rendered, take_screenshot and inspect."};
function pipeline(n,e){const stage=STAGES.includes(e.stage)?e.stage:"analyze",C=Array.isArray(e.components)?e.components:[],problems=[];
 if(!C.length)problems.push("list the planned component names in components[]");
 if(stage!=="analyze"){const miss=C.filter(c=>!n.parts.some(p=>p.name===c));if(miss.length)problems.push("missing parts: "+miss.join(", "))}
 const at=STAGES.indexOf(stage);
 if(at>=2&&e.organic!==false){const boxes=n.parts.filter(p=>p.shape==="block").length;if(n.parts.length&&boxes/n.parts.length>.6)problems.push("over 60% of parts are still plain blocks (pass organic:false if the object is meant to be boxy)")}
 if(at>=3)for(const p of n.parts)if(p.shape==="mesh"){const E=new Map;for(const q of p.mesh.f)q.forEach((a,i)=>{const b=q[(i+1)%q.length],k=a<b?a+","+b:b+","+a;E.set(k,(E.get(k)||0)+1)});const open=[...E.values()].filter(x=>x!==2).length;if(open)problems.push(p.name+": "+open+" open or non-manifold edges (repair_mesh)")}
 if(at>=4){const f=checkFit(n,{});if(f.floating.length)problems.push("floating: "+f.floating.map(x=>x.name).join(", "));if(at>=5&&f.intersecting.length)problems.push("buried: "+f.intersecting.map(x=>x.name).join(", "))}
 const passed=!problems.length;return{stage,passed,problems:problems.slice(0,20),do_now:HINT[passed?STAGES[Math.min(at+1,6)]:stage],next_stage:passed?STAGES[at+1]||"done":stage}}
const S={type:"string"},N={type:"number"},B={type:"boolean"},A={type:"array"},O=(properties,required)=>({type:"object",properties,...(required?{required}:{})});
const tools=[
{name:"modeling_pipeline",description:"Professional workflow gate. Call with stage = "+STAGES.join(" > ")+" plus components[] (planned part names). It checks that stage against the real scene and says what to do next. Start every non-trivial model here and do not skip a failed stage.",inputSchema:O({stage:S,components:{type:"array",items:S},organic:B},["stage"])},
{name:"add_surface",description:"Smooth curved mesh from spline control points. kind 'loft': curves=[cross-section,...], each [[x,y,z],...] (car bodies, hulls, heads; closed default true, caps default true; open sheets take thickness, flip). kind 'tube': path=[[x,y,z],...], radius number or array for tapering (tails, horns, cables). segments 4-64 around, rows 2-96 along.",inputSchema:O({kind:{type:"string",enum:["loft","tube"]},curves:A,path:A,radius:{},segments:N,rows:N,closed:B,caps:B,thickness:N,flip:B,name:S,color:S,pos:A,rot:A,smooth:B},["kind"])},
{name:"check_fit",description:"Find floating parts and parts buried inside other parts.",inputSchema:O({ids:A,tolerance:N,max_penetration:N})},
{name:"set_hinge",description:"Parent a child part to another with a pivot (doors, wheels, lids, limbs) so it can be animated. pivot=[x,y,z] world studs.",inputSchema:O({parent:N,child:N,pivot:A,name:S},["parent","child","pivot"])},
{name:"mirror_components",description:"Enforce symmetry: mirror parts (geometry too) across a plane. Left/Right names swap and an existing counterpart is replaced.",inputSchema:O({ids:A,axis:S,plane:N},["ids"])},
{name:"reference_model",description:"Turn a reference image into a proportioned 3D blockout. Look at the image, trace the silhouette as pixel points: views.front, views.side (and optional views.top). height = real height in studs. Traced views are intersected into one mesh.",inputSchema:O({views:O({front:A,side:A,top:A}),height:N,depth:N,width:N,name:S,color:S,pos:A},["views","height"])},
{name:"compare_reference",description:"Measure your parts against boxes traced on the reference image. targets=[{name, box:[x0,y0,x1,y1]}] in pixels, view front|side, height = full height in studs. Returns how much to move/resize each part and a match score.",inputSchema:O({targets:A,view:S,height:N},["targets","height"])},
{name:"set_surface",description:"Advanced PBR: metalness, roughness, clearcoat, ambient_occlusion (0-1), procedural normal-map detail ("+KINDS.join("|")+") or your own normal_map url. preset: "+Object.keys(SURF).join("|")+".",inputSchema:O({id:N,ids:A,preset:S,metalness:N,roughness:N,clearcoat:N,ambient_occlusion:N,detail:S,detail_strength:N,detail_scale:N,normal_map:S})}
];
function run(t,e,n){n.parts=n.parts||[];n.joints=n.joints||[];const out=(scene,dirty=true)=>({scene,dirty});
 if(t==="modeling_pipeline")return out(pipeline(n,e),false);
 if(t==="add_surface"){const m=surface(e);return out(kn(n,e,Qt(m.v,m.f,e.smooth!==false),"Surface"))}
 if(t==="check_fit")return out(checkFit(n,e),false);
 if(t==="set_hinge"){const r=Sr0("add_bone",{parent:e.parent,child:e.child,pos:e.pivot,pivot:e.pivot,name:e.name},n);return out(r.scene)}
 if(t==="mirror_components")return out(mirror(n,e));
 if(t==="reference_model")return out(referenceModel(n,e));
 if(t==="compare_reference")return out(compareReference(n,e),false);
 if(t==="set_surface")return out(setSurface(n,e));
 return Sr0(t,e,n)}
return{tools,run,SURF}})();
function Sr(t,e,n){return V11.run(t,e,n)}

/* ---------------- 80-v2.js ---------------- */

/* =====================================================================
 *  Mesh Engine 1.5 additions: Blender-style statistics, loose-part separation
 * ===================================================================== */
/** Blender "Statistics" overlay numbers for one mesh */
export function meshStats(m) {
  if (!m || !m.v || !m.f) return { vertices: 0, edges: 0, faces: 0, triangles: 0, quads: 0, ngons: 0, loose_parts: 0, open_edges: 0, non_manifold_edges: 0, closed: false };
  const E = new Map(); let tri = 0, quad = 0, ngon = 0, trisum = 0;
  m.f.forEach((q) => { if (q.length === 3) tri++; else if (q.length === 4) quad++; else ngon++; trisum += Math.max(0, q.length - 2); for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], k = a < b ? a + "_" + b : b + "_" + a; E.set(k, (E.get(k) || 0) + 1); } });
  let open = 0, nonman = 0; for (const c of E.values()) { if (c === 1) open++; else if (c > 2) nonman++; }
  const used = new Set(); m.f.forEach((q) => q.forEach((i) => used.add(i)));
  return { vertices: used.size, edges: E.size, faces: m.f.length, triangles: trisum, tris: tri, quads: quad, ngons: ngon, loose_parts: separateLoose(m).length, open_edges: open, non_manifold_edges: nonman, closed: open === 0 && nonman === 0 && m.f.length > 0 };
}
/** split a mesh into its disconnected pieces (Blender: Separate > By Loose Parts) */
export function separateLoose(m) {
  const par = new Int32Array(m.v.length); for (let i = 0; i < par.length; i++) par[i] = i;
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  m.f.forEach((q) => { for (let i = 1; i < q.length; i++) { const a = find(q[0]), b = find(q[i]); if (a !== b) par[a] = b; } });
  const groups = new Map(); m.f.forEach((q, fi) => { const r = find(q[0]); let g = groups.get(r); if (!g) groups.set(r, (g = [])); g.push(fi); });
  return [...groups.values()].map((fis) => { const map = new Map(), v = [], f = []; for (const fi of fis) f.push(m.f[fi].map((i) => { if (!map.has(i)) { map.set(i, v.length); v.push(m.v[i].slice()); } return map.get(i); })); const R = { v, f, s: !!m.s }; if (m.uv) R.uv = fis.map((fi) => m.uv[fi]); return R; });
}
/** UV layout lines for drawing a UV editor: [[u0,v0,u1,v1],...] and the overlap-free island count */
export function uvEdges(m) { const out = []; if (!m || !m.uv) return out; m.f.forEach((q, fi) => { const u = m.uv[fi]; if (!u) return; for (let i = 0; i < q.length; i++) { const a = u[i], b = u[(i + 1) % q.length]; if (a && b) out.push([a[0], a[1], b[0], b[1]]); } }); return out; }
