import { circle } from "./looptools.js";
import { manifoldBool } from "./manifold.js";
import { loopCut, bridge } from "./halfedge.js";
// KILN Studio Blender toolkit (plain JS, no dependencies). Used by the MCP edge function and by the app.
// A mesh is { v:[[x,y,z]...], f:[[i,j,k,...]...], s:smooth }. Units = studs, Y up. Faces are counter-clockwise seen from outside.
// Every function returns a NEW mesh (inputs are never changed) and throws Error("...") with a readable message.
const TAU = Math.PI * 2, D2R = Math.PI / 180;
const isNum = (x) => typeof x === "number" && isFinite(x);
const num = (x, d) => (isNum(x) ? x : d);
const pos = (x, d) => (isNum(x) && x > 0 ? x : d);
const ci = (x, d, lo, hi) => Math.max(lo, Math.min(hi, isNum(x) ? Math.floor(x) : d));
const r4 = (x) => Math.round(x * 10000) / 10000;
const fail = (m) => { throw new Error(m); };
export const LIM = { V: 12000, F: 24000 };

/* ---------- vectors ---------- */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a) => { const l = len(a); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const AX = { x: 0, y: 1, z: 2, X: 0, Y: 1, Z: 2 };
const axisOf = (a, d = 1) => (a == null ? d : AX[a] !== undefined ? AX[a] : fail("axis must be x, y or z"));

export function clone(m) { return { v: m.v.map((p) => p.slice()), f: m.f.map((q) => q.slice()), s: !!m.s }; }
export function normalOf(v, q) { // unnormalised face normal (Newell), length = 2 * area
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < q.length; i++) { const a = v[q[i]], b = v[q[(i + 1) % q.length]]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); }
  return [x, y, z];
}
export function centerOf(v, q) { let x = 0, y = 0, z = 0; for (const i of q) { x += v[i][0]; y += v[i][1]; z += v[i][2]; } const n = q.length; return [x / n, y / n, z / n]; }
export function triCount(m) { return m.f.reduce((s, q) => s + Math.max(0, q.length - 2), 0); }
export function bounds(m) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of m.v) for (let k = 0; k < 3; k++) { if (p[k] < mn[k]) mn[k] = p[k]; if (p[k] > mx[k]) mx[k] = p[k]; }
  return { min: mn, max: mx, size: sub(mx, mn), center: mul(add(mn, mx), 0.5) };
}
function limits(m) {
  if (m.v.length > LIM.V || m.f.length > LIM.F) fail(`mesh would have ${m.v.length} vertices / ${m.f.length} faces (max ${LIM.V}/${LIM.F}). Use fewer levels/cuts or decimate first.`);
  return m;
}
const EK = 1048576;
const ek = (a, b) => (a < b ? a * EK + b : b * EK + a);
/** Map edge key -> [{fi, a, b, i}] (directed uses) */
function edgeMap(f) {
  const E = new Map();
  f.forEach((q, fi) => { for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], k = ek(a, b); let l = E.get(k); if (!l) E.set(k, (l = [])); l.push({ fi, a, b, i }); } });
  return E;
}

/* ---------- housekeeping ---------- */
/** Remove unused vertices and degenerate faces. */
export function compact(m) {
  const used = new Int32Array(m.v.length).fill(-1), v = [], f = [];
  for (const q of m.f) {
    const c = [];
    for (const i of q) if (c[c.length - 1] !== i) c.push(i);
    while (c.length > 1 && c[0] === c[c.length - 1]) c.pop();
    if (c.length < 3 || new Set(c).size < 3) continue;
    f.push(c.map((i) => { if (used[i] < 0) { used[i] = v.length; v.push(m.v[i]); } return used[i]; }));
  }
  return { v, f, s: !!m.s };
}
/** Merge vertices closer than eps (Blender: Merge by Distance / Remove Doubles). */
export function weld(m, o) {
  const eps = pos(o && o.distance, 1e-4), inv = 1 / eps, map = new Map(), idx = new Array(m.v.length), nv = [];
  m.v.forEach((p, i) => {
    const key = Math.round(p[0] * inv) + "," + Math.round(p[1] * inv) + "," + Math.round(p[2] * inv);
    let j = map.get(key); if (j === undefined) { j = nv.length; nv.push(p.slice()); map.set(key, j); } idx[i] = j;
  });
  return compact({ v: nv, f: m.f.map((q) => q.map((i) => idx[i])), s: m.s });
}
function earTri(V,q){var n=q.length,out=[],i;if(n<4){if(n===3)out.push([q[0],q[1],q[2]]);return out}
  var N=[0,0,0];for(i=0;i<n;i++){var a=V[q[i]],b=V[q[(i+1)%n]];N[0]+=(a[1]-b[1])*(a[2]+b[2]);N[1]+=(a[2]-b[2])*(a[0]+b[0]);N[2]+=(a[0]-b[0])*(a[1]+b[1])}
  var ax=Math.abs(N[0]),ay=Math.abs(N[1]),az=Math.abs(N[2]),d=ax>ay&&ax>az?0:(ay>az?1:2),u=(d+1)%3,w=(d+2)%3,sg=N[d]<0?-1:1,r=q.slice(),g=0;
  function cr(a,b,c){return sg*((V[b][u]-V[a][u])*(V[c][w]-V[a][w])-(V[b][w]-V[a][w])*(V[c][u]-V[a][u]))}
  while(r.length>3&&g++<300){var cut=false;for(i=0;i<r.length;i++){var A=r[(i+r.length-1)%r.length],B=r[i],C=r[(i+1)%r.length];if(cr(A,B,C)<=1e-12)continue;
    if(r.some(function(p){return p!==A&&p!==B&&p!==C&&cr(A,B,p)>=0&&cr(B,C,p)>=0&&cr(C,A,p)>=0}))continue;out.push([A,B,C]);r.splice(i,1);cut=true;break}if(!cut)break}
  for(i=1;i<r.length-1;i++)out.push([r[0],r[i],r[i+1]]);return out}
export function triangulate(m) { const f = []; for (const q of m.f) f.push(...earTri(m.v, q)); return limits({ v: m.v.map((p) => p.slice()), f, s: m.s }); }
export function flipNormals(m, o) { const R = clone(m), sel = new Set(pickFaces(R, o && o.faces)); R.f = R.f.map((q, i) => (sel.has(i) ? q.slice().reverse() : q)); return R; }
/** Make all faces agree and point outward (closed pieces). */
export function fixNormals(m, o) {
  const R = clone(m), F = R.f.length, E = edgeMap(R.f), comp = new Int32Array(F).fill(-1), closed = [];
  let nc = 0;
  for (let s = 0; s < F; s++) {
    if (comp[s] >= 0) continue;
    comp[s] = nc; closed[nc] = true; const st = [s];
    while (st.length) {
      const i = st.pop(), q = R.f[i];
      for (let k = 0; k < q.length; k++) {
        const a = q[k], b = q[(k + 1) % q.length], l = E.get(ek(a, b));
        if (l.length !== 2) { closed[nc] = false; continue; }
        const j = l[0].fi === i ? l[1].fi : l[0].fi; if (j === i) continue;
        if (comp[j] >= 0) continue;
        const g = R.f[j]; let same = false;
        for (let t = 0; t < g.length; t++) if (g[t] === a && g[(t + 1) % g.length] === b) same = true;
        if (same) g.reverse();
        comp[j] = nc; st.push(j);
      }
    }
    nc++;
  }
  if (!o || o.outward !== false) {
    const vol = new Float64Array(nc);
    R.f.forEach((q, i) => { for (let k = 1; k < q.length - 1; k++) vol[comp[i]] += dot(R.v[q[0]], cross(R.v[q[k]], R.v[q[k + 1]])) / 6; });
    R.f = R.f.map((q, i) => (closed[comp[i]] && vol[comp[i]] < 0 ? q.slice().reverse() : q));
  }
  return R;
}
export function deleteFaces(m, o) { const R = clone(m), sel = new Set(pickFaces(R, o && o.faces)); R.f = R.f.filter((_, i) => !sel.has(i)); if (!R.f.length) fail("that would delete every face"); return compact(R); }
export function keepFaces(m, o) { const R = clone(m), sel = new Set(pickFaces(R, o && o.faces)); R.f = R.f.filter((_, i) => sel.has(i)); if (!R.f.length) fail("selection is empty"); return compact(R); }
export function join(list) {
  const v = [], f = [];
  for (const m of list) { const o = v.length; m.v.forEach((p) => v.push(p.slice())); m.f.forEach((q) => f.push(q.map((i) => i + o))); }
  return limits({ v, f, s: list.length ? !!list[0].s : false });
}

/* ---------- selection ---------- */
const DIRS = { top: [0, 1, 0], bottom: [0, -1, 0], right: [1, 0, 0], left: [-1, 0, 0], front: [0, 0, -1], back: [0, 0, 1], "+x": [1, 0, 0], "-x": [-1, 0, 0], "+y": [0, 1, 0], "-y": [0, -1, 0], "+z": [0, 0, 1], "-z": [0, 0, -1] };
/** Face selection: "all" | [ids] | "top" | {dir:"+y"|[x,y,z], min_dot:0.6, box:[[x0,y0,z0],[x1,y1,z1]], axis:"y", min:0, max:2, ids:[...], invert:true} (all given tests must pass; box/min/max test the face centre) */
export function pickFaces(m, s) {
  const n = m.f.length;
  if (s == null || s === "all") return [...Array(n).keys()];
  if (Array.isArray(s)) { for (const x of s) if (!Number.isInteger(x) || x < 0 || x >= n) fail("face index out of range: " + x + " (mesh has " + n + " faces)"); return [...new Set(s)]; }
  if (typeof s === "string") { if (!DIRS[s]) fail("unknown face selection '" + s + "'. Use all, top, bottom, left, right, front, back, a list of ids, or an object."); s = { dir: s }; }
  if (typeof s !== "object") fail("bad face selection");
  const dir = s.dir !== undefined ? s.dir : s.facing;
  let d = null; if (dir != null) { d = typeof dir === "string" ? DIRS[dir] : dir; if (!d) fail("unknown dir '" + dir + "'"); d = nrm(d); }
  const minDot = num(s.min_dot, 0.6), ax = s.axis ? axisOf(s.axis) : -1, ids = Array.isArray(s.ids) ? new Set(s.ids) : null, bx = s.box;
  const out = [];
  for (let i = 0; i < n; i++) {
    const q = m.f[i]; let ok = true;
    if (d && dot(nrm(normalOf(m.v, q)), d) < minDot) ok = false;
    if (ok && (bx || ax >= 0)) {
      const c = centerOf(m.v, q);
      if (bx && !(c[0] >= bx[0][0] && c[1] >= bx[0][1] && c[2] >= bx[0][2] && c[0] <= bx[1][0] && c[1] <= bx[1][1] && c[2] <= bx[1][2])) ok = false;
      if (ax >= 0) { if (isNum(s.min) && c[ax] < s.min) ok = false; if (isNum(s.max) && c[ax] > s.max) ok = false; }
    }
    if (ok && ids && !ids.has(i)) ok = false;
    if (s.invert ? !ok : ok) out.push(i);
  }
  return out;
}
function vertsOf(m, faces) { const s = new Set(); for (const i of faces) for (const j of m.f[i]) s.add(j); return s; }

/* ---------- transform ---------- */
export function eulerMat(r) {
  const x = r[0] * D2R, y = r[1] * D2R, z = r[2] * D2R, a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  return [c * e, -c * f, d, a * f + b * e * d, a * e - b * f * d, -b * c, b * f - a * e * d, b * e + a * f * d, a * c]; // three.js Euler "XYZ"
}
const applyM = (M, p) => [M[0] * p[0] + M[1] * p[1] + M[2] * p[2], M[3] * p[0] + M[4] * p[1] + M[5] * p[2], M[6] * p[0] + M[7] * p[1] + M[8] * p[2]];
const applyMT = (M, p) => [M[0] * p[0] + M[3] * p[1] + M[6] * p[2], M[1] * p[0] + M[4] * p[1] + M[7] * p[2], M[2] * p[0] + M[5] * p[1] + M[8] * p[2]];
const vec3 = (a, d) => (Array.isArray(a) && a.length === 3 && a.every(isNum) ? a : isNum(a) ? [a, a, a] : d);
export function worldVerts(p) { const s = p.size || [1, 1, 1], M = eulerMat(p.rot || [0, 0, 0]); return p.mesh.v.map((a) => add(applyM(M, [a[0] * s[0], a[1] * s[1], a[2] * s[2]]), p.pos)); }
export function toLocal(p, W) { const s = p.size || [1, 1, 1], M = eulerMat(p.rot || [0, 0, 0]); return W.map((w) => { const q = applyMT(M, sub(w, p.pos)); return [q[0] / (s[0] || 1), q[1] / (s[1] || 1), q[2] / (s[2] || 1)]; }); }
/** Move / rotate / scale the selected faces' vertices (or everything). translate [x,y,z], rotate [x,y,z] deg, scale n|[x,y,z], pivot [x,y,z] (default centre of selection).
 * radius>0 adds Blender proportional editing: unselected vertices within radius follow with a smooth falloff. */
export function transform(m, o) {
  o = o || {}; const R = clone(m), faces = pickFaces(R, o.faces), selV = o.faces == null || o.faces === "all" ? new Set(R.v.keys()) : vertsOf(R, faces);
  let c = [0, 0, 0]; for (const i of selV) c = add(c, R.v[i]); c = mul(c, 1 / Math.max(1, selV.size));
  const pv = vec3(o.pivot, c), tr = vec3(o.translate, [0, 0, 0]), ro = vec3(o.rotate, [0, 0, 0]), sc = vec3(o.scale, [1, 1, 1]), rad = num(o.radius, 0);
  const wt = new Float32Array(R.v.length);
  for (const i of selV) wt[i] = 1;
  if (rad > 0 && selV.size < R.v.length) {
    const sel = [...selV], big = sel.length * R.v.length > 4e6;
    for (let i = 0; i < R.v.length; i++) {
      if (selV.has(i)) continue;
      let dm = Infinity;
      if (big) dm = len(sub(R.v[i], c)); else for (const j of sel) { const dd = len(sub(R.v[i], R.v[j])); if (dd < dm) dm = dd; }
      if (dm < rad) { const t = 1 - dm / rad; wt[i] = t * t * (3 - 2 * t); }
    }
  }
  for (let i = 0; i < R.v.length; i++) {
    const w = wt[i]; if (!w) continue;
    let p = sub(R.v[i], pv);
    p = [p[0] * (1 + (sc[0] - 1) * w), p[1] * (1 + (sc[1] - 1) * w), p[2] * (1 + (sc[2] - 1) * w)];
    if (ro[0] || ro[1] || ro[2]) p = applyM(eulerMat(mul(ro, w)), p);
    R.v[i] = add(add(p, pv), mul(tr, w));
  }
  return R;
}

/* ---------- extrude / inset / bevel ---------- */
const vnormals = (m, faces) => { const N = m.v.map(() => [0, 0, 0]); for (const fi of faces) { const q = m.f[fi], n = normalOf(m.v, q); for (const i of q) { N[i][0] += n[0]; N[i][1] += n[1]; N[i][2] += n[2]; } } return N.map(nrm); };
/** Blender Extrude Region: pull the selected faces out by distance along their normals (or direction [x,y,z]).
 * scale (number or [x,y,z]) scales the new cap about its centre (taper), rotate [x,y,z] twists it, individual=true extrudes every face on its own. */
export function extrude(m, o) {
  o = o || {}; const R = clone(m), sel = pickFaces(R, o.faces); if (!sel.length) fail("no faces selected for extrude");
  const dist = num(o.distance, 1), sc = vec3(o.scale, [1, 1, 1]), ro = vec3(o.rotate, [0, 0, 0]), dir = o.direction ? nrm(o.direction) : null;
  const groups = o.individual ? sel.map((x) => [x]) : [sel];
  for (const g of groups) {
    const cnt = new Map(), dirs = [];
    for (const fi of g) { const q = R.f[fi]; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], k = ek(a, b); cnt.set(k, (cnt.get(k) || 0) + 1); dirs.push([a, b, k]); } }
    const VN = dir ? null : vnormals(R, g), nidx = new Map();
    for (const fi of g) for (const i of R.f[fi]) if (!nidx.has(i)) { nidx.set(i, R.v.length); R.v.push(R.v[i].slice()); }
    let c = [0, 0, 0]; for (const [i, j] of nidx) { const p = add(R.v[i], mul(dir || VN[i], dist)); R.v[j] = p; c = add(c, p); }
    c = mul(c, 1 / nidx.size);
    if (sc[0] !== 1 || sc[1] !== 1 || sc[2] !== 1 || ro[0] || ro[1] || ro[2]) {
      const M = eulerMat(ro);
      for (const j of nidx.values()) { let p = sub(R.v[j], c); p = [p[0] * sc[0], p[1] * sc[1], p[2] * sc[2]]; R.v[j] = add(applyM(M, p), c); }
    }
    for (const [a, b, k] of dirs) if (cnt.get(k) === 1) R.f.push([a, b, nidx.get(b), nidx.get(a)]);
    for (const fi of g) R.f[fi] = R.f[fi].map((i) => nidx.get(i));
  }
  return limits(compact(R));
}
/** corner offsets of polygon q (positions) so every edge moves inward by t[i] (edge i = q[i]->q[i+1]) */
function insetCorners(v, q, t) {
  const k = q.length, n = nrm(normalOf(v, q)), inw = [], out = [];
  for (let i = 0; i < k; i++) inw.push(nrm(cross(n, sub(v[q[(i + 1) % k]], v[q[i]]))));
  for (let i = 0; i < k; i++) {
    const p = (i + k - 1) % k, n1 = inw[p], n2 = inw[i], t1 = t[p], t2 = t[i], c = dot(n1, n2);
    let o;
    if (c > 0.9995) o = mul(add(n1, n2), (t1 + t2) / 4);
    else { const d = 1 - c * c, a = (t1 - t2 * c) / d, b = (t2 - t1 * c) / d; o = add(mul(n1, a), mul(n2, b)); const l = len(o), mx = Math.max(t1, t2) * 4; if (l > mx) o = mul(o, mx / l); }
    out.push(add(v[q[i]], o));
  }
  return out;
}
const minEdge = (v, q) => { let m = Infinity; for (let i = 0; i < q.length; i++) m = Math.min(m, len(sub(v[q[(i + 1) % q.length]], v[q[i]]))); return m; };
/** Blender Inset Faces (each selected face separately). amount = fraction toward the centre (0-0.95, default 0.25) or thickness = studs; depth pushes the inner face along its normal. */
export function inset(m, o) {
  o = o || {}; const R = clone(m), sel = pickFaces(R, o.faces); if (!sel.length) fail("no faces selected for inset");
  const depth = num(o.depth, 0), keepFace = [];
  for (const fi of sel) {
    const q = R.f[fi], k = q.length, n = nrm(normalOf(R.v, q)), c = centerOf(R.v, q);
    let pts;
    if (isNum(o.thickness)) {
      let t = Math.abs(o.thickness), mx = 0.45 * minEdge(R.v, q); t = Math.min(t, mx);
      pts = insetCorners(R.v, q, q.map(() => t));
    } else { const a = Math.max(0.01, Math.min(0.95, num(o.amount, 0.25))); pts = q.map((i) => lerp3(R.v[i], c, a)); }
    const base = R.v.length; pts.forEach((p) => R.v.push(add(p, mul(n, depth))));
    for (let i = 0; i < k; i++) R.f.push([q[i], q[(i + 1) % k], base + ((i + 1) % k), base + i]);
    keepFace.push([fi, q.map((_, i) => base + i)]);
  }
  for (const [fi, nq] of keepFace) R.f[fi] = nq;
  return limits(R);
}
/** Blender Bevel (chamfer) on every hard edge of a closed mesh. amount = width in studs, angle = only edges sharper than this many degrees (default 30).
 * Follow with catmull_clark levels=1 for a rounded bevel. */
export function bevel(m, o) {
  o = o || {}; const R = clone(m), E = edgeMap(R.f), amt = Math.abs(num(o.amount, 0.1)), ang = num(o.angle, 30);
  for (const l of E.values()) if (l.length !== 2) fail("bevel needs a closed mesh (every edge shared by exactly 2 faces). Run merge_by_distance / fix_normals first, or use inset on single faces.");
  const N = R.f.map((q) => nrm(normalOf(R.v, q))), hard = new Map();
  for (const [k, l] of E) hard.set(k, Math.acos(Math.max(-1, Math.min(1, dot(N[l[0].fi], N[l[1].fi])))) / D2R >= ang - 1e-6);
  const dirE = new Map(); R.f.forEach((q, fi) => q.forEach((a, i) => dirE.set(a * EK + q[(i + 1) % q.length], [fi, i])));
  const nv = [], ring = [];
  R.f.forEach((q, fi) => {
    const k = q.length, mx = 0.45 * minEdge(R.v, q), t = q.map((a, i) => (hard.get(ek(a, q[(i + 1) % k])) ? Math.min(amt, mx) : 0));
    const pts = insetCorners(R.v, q, t); ring[fi] = pts.map((p) => { nv.push(p); return nv.length - 1; });
  });
  const F = [];
  ring.forEach((r) => F.push(r));
  for (const [, l] of E) { // bridge quad per edge
    const { fi: f, a, b, i } = l[0]; const kf = R.f[f].length;
    const g = dirE.get(b * EK + a); if (!g) continue; const [gi, j] = g, kg = R.f[gi].length;
    F.push([ring[f][(i + 1) % kf], ring[f][i], ring[gi][(j + 1) % kg], ring[gi][j]]);
  }
  const seen = new Set();
  R.f.forEach((q, fi) => q.forEach((_, i0) => { // corner polygons
    if (seen.has(fi * 64 + i0)) return;
    const poly = []; let cf = fi, ci0 = i0, guard = 0;
    do {
      seen.add(cf * 64 + ci0); poly.push(ring[cf][ci0]);
      const qq = R.f[cf], a = qq[ci0], b = qq[(ci0 + 1) % qq.length], g = dirE.get(b * EK + a); if (!g) { poly.length = 0; break; }
      cf = g[0]; ci0 = (g[1] + 1) % R.f[cf].length;
    } while (!(cf === fi && ci0 === i0) && guard++ < 64);
    if (poly.length >= 3) F.push(poly.reverse());
  }));
  return limits(weld({ v: nv.map((p) => p.map(r4)), f: F, s: false }, { distance: 1e-5 }));
}

/* ---------- subdivision ---------- */
/** Flat subdivide: every face is cut into quads. cuts = how many times (1-4). */
export function subdivide(m, o) {
  let R = clone(m); const n = ci(o && (o.cuts ?? o.levels), 1, 1, 4);
  for (let t = 0; t < n; t++) {
    const mid = new Map(), v = R.v.map((p) => p.slice()), f = [];
    const em = (a, b) => { const k = ek(a, b); let i = mid.get(k); if (i === undefined) { i = v.length; v.push(mul(add(R.v[a], R.v[b]), 0.5)); mid.set(k, i); } return i; };
    for (const q of R.f) {
      const k = q.length, c = v.length; v.push(centerOf(R.v, q)); const e = q.map((a, i) => em(a, q[(i + 1) % k]));
      for (let i = 0; i < k; i++) f.push([q[i], e[i], c, e[(i + k - 1) % k]]);
    }
    R = limits({ v, f, s: R.s });
  }
  return R;
}
/** Catmull-Clark subdivision surface (Blender Subdivision Surface modifier). levels 1-3. Makes smooth organic shapes from a coarse cage. */
export function catmull(m, o) {
  let R = clone(m); const n = ci(o && (o.levels ?? o.cuts), 1, 1, 3);
  for (let t = 0; t < n; t++) {
    const { v, f } = R, nV = v.length, nF = f.length, fp = f.map((q) => centerOf(v, q)), E = new Map(), vf = v.map(() => []), ve = v.map(() => new Set());
    f.forEach((q, fi) => q.forEach((a, i) => { const b = q[(i + 1) % q.length], k = ek(a, b); let e = E.get(k); if (!e) E.set(k, (e = { a, b, fs: [], id: -1 })); e.fs.push(fi); vf[a].push(fi); ve[a].add(k); ve[b].add(k); }));
    const nv = v.map((p) => p.slice()); fp.forEach((p) => nv.push(p));
    for (const e of E.values()) { e.id = nv.length; nv.push(e.fs.length === 2 ? mul(add(add(v[e.a], v[e.b]), add(fp[e.fs[0]], fp[e.fs[1]])), 0.25) : mul(add(v[e.a], v[e.b]), 0.5)); }
    for (let i = 0; i < nV; i++) {
      const n2 = vf[i].length; if (!n2) continue;
      const edges = [...ve[i]].map((k) => E.get(k)), bnd = edges.filter((e) => e.fs.length !== 2);
      if (bnd.length) {
        if (bnd.length === 2) { const o1 = bnd[0].a === i ? bnd[0].b : bnd[0].a, o2 = bnd[1].a === i ? bnd[1].b : bnd[1].a; nv[i] = mul(add(add(mul(v[i], 6), v[o1]), v[o2]), 1 / 8); }
        continue;
      }
      let F = [0, 0, 0]; vf[i].forEach((fi) => { F = add(F, fp[fi]); }); F = mul(F, 1 / n2);
      let Rr = [0, 0, 0]; edges.forEach((e) => { Rr = add(Rr, mul(add(v[e.a], v[e.b]), 0.5)); }); Rr = mul(Rr, 1 / edges.length);
      nv[i] = mul(add(add(F, mul(Rr, 2)), mul(v[i], n2 - 3)), 1 / n2);
    }
    const nf = [];
    f.forEach((q, fi) => { const k = q.length, e = q.map((a, i) => E.get(ek(a, q[(i + 1) % k])).id); for (let i = 0; i < k; i++) nf.push([q[i], e[i], nV + fi, e[(i + k - 1) % k]]); });
    R = limits({ v: nv, f: nf, s: true });
  }
  R.s = true; return R;
}
/** Smooth vertices (Blender Smooth Vertices / Laplacian). iterations 1-50, factor 0-1. keep_volume (default true) uses Taubin so the shape does not shrink. faces = only smooth those. */
export function smooth(m, o) {
  o = o || {}; const R = clone(m), it = ci(o.iterations, 2, 1, 50), lam = Math.max(0.01, Math.min(1, num(o.factor, 0.5))), keep = o.keep_volume !== false;
  const nb = R.v.map(() => new Set()); R.f.forEach((q) => q.forEach((a, i) => { const b = q[(i + 1) % q.length]; nb[a].add(b); nb[b].add(a); }));
  const E = edgeMap(R.f), edge = new Set(); for (const l of E.values()) if (l.length !== 2) { edge.add(l[0].a); edge.add(l[0].b); }
  const free = o.faces == null || o.faces === "all" ? null : vertsOf(R, pickFaces(R, o.faces));
  const step = (k) => { const P = R.v.map((p) => p.slice()); R.v.forEach((p, i) => { if (!nb[i].size || edge.has(i) || (free && !free.has(i))) return; let c = [0, 0, 0]; for (const j of nb[i]) c = add(c, P[j]); c = mul(c, 1 / nb[i].size); R.v[i] = add(p, mul(sub(c, p), k)); }); };
  for (let t = 0; t < it; t++) { step(lam); if (keep) step(-lam * 1.06); }
  R.s = true; return R;
}

/* ---------- modifiers: mirror / array / solidify ---------- */
/** Mirror modifier across the plane axis=center (default x=0 in the mesh's own space). Vertices on the plane are welded. half:"+"|"-" first deletes the other half. */
export function mirror(m, o) {
  o = o || {}; const ax = axisOf(o.axis, 0), c = num(o.center, 0), eps = pos(o.merge, 0.001);
  let R = clone(m);
  if (o.half === "+" || o.half === "-") { const sg = o.half === "+" ? 1 : -1; R.f = R.f.filter((q) => (centerOf(R.v, q)[ax] - c) * sg >= -eps); R = compact(R); }
  const n = R.v.length, map = new Int32Array(n);
  for (let i = 0; i < n; i++) { if (Math.abs(R.v[i][ax] - c) <= eps) { R.v[i][ax] = c; map[i] = i; } else { map[i] = -1; } }
  const nv = R.v.map((p) => p.slice());
  for (let i = 0; i < n; i++) if (map[i] < 0) { const p = R.v[i].slice(); p[ax] = 2 * c - p[ax]; map[i] = nv.length; nv.push(p); }
  const f = R.f.map((q) => q.slice());
  R.f.forEach((q) => f.push(q.map((i) => map[i]).reverse()));
  return limits(compact({ v: nv, f, s: R.s }));
}
/** Array modifier. count copies, each step: offset [x,y,z], rotate [x,y,z] deg about pivot, scale (multiplier). radial:{axis:"y",count:8} makes a ring of copies around the axis through pivot. */
export function array(m, o) {
  o = o || {}; let cnt = ci(o.count, 2, 1, 200), off = vec3(o.offset, [0, 0, 0]), ro = vec3(o.rotate, [0, 0, 0]);
  const sc = vec3(o.scale, [1, 1, 1]), pv = vec3(o.pivot, [0, 0, 0]);
  if (o.radial) { cnt = ci(o.radial.count, 6, 2, 200); const a = axisOf(o.radial.axis, 1), d = 360 / cnt; ro = [0, 0, 0]; ro[a] = d; }
  const parts = [clone(m)];
  for (let i = 1; i < cnt; i++) {
    const M = eulerMat(mul(ro, i)), s = [Math.pow(sc[0], i), Math.pow(sc[1], i), Math.pow(sc[2], i)], c = clone(m);
    c.v = c.v.map((p) => { let q = sub(p, pv); q = [q[0] * s[0], q[1] * s[1], q[2] * s[2]]; return add(add(applyM(M, q), pv), mul(off, i)); });
    if (ro[0] || ro[1] || ro[2]) { /* rotation can mirror nothing: winding stays */ }
    parts.push(c);
    if (parts.length * m.f.length > LIM.F) fail("array would exceed " + LIM.F + " faces; lower count");
  }
  return limits(join(parts));
}
/** Solidify modifier: give a surface thickness. offset -1 = grow inward (default), 1 = outward, 0 = centred. */
export function solidify(m, o) {
  o = o || {}; const t = num(o.thickness, 0.2), off = Math.max(-1, Math.min(1, num(o.offset, -1))); const R = clone(m);
  const N = vnormals(R, R.f.keys()), n = R.v.length, E = edgeMap(R.f);
  const outer = R.v.map((p, i) => add(p, mul(N[i], (t * (off + 1)) / 2))), inner = R.v.map((p, i) => add(p, mul(N[i], (t * (off - 1)) / 2)));
  const v = outer.concat(inner), f = R.f.map((q) => q.slice());
  R.f.forEach((q) => f.push(q.map((i) => i + n).reverse()));
  for (const l of E.values()) if (l.length === 1) { const { a, b } = l[0]; f.push([b, a, a + n, b + n]); }
  return limits({ v, f, s: R.s });
}

/* ---------- deform ---------- */
function hash3(x, y, z, s) { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177) + Math.imul(s, 144665)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; }
/** smooth value noise in [-1,1] */
export function noise3(x, y, z, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi, s = seed | 0;
  const u = fx * fx * (3 - 2 * fx), w = fy * fy * (3 - 2 * fy), q = fz * fz * (3 - 2 * fz), h = (a, b, c) => hash3(xi + a, yi + b, zi + c, s);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), w), l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), w), q) * 2 - 1;
}
/** Simple Deform + friends. type: twist{axis,angle} | bend{axis,angle,direction} | taper{axis,start,end} | noise{strength,scale,seed} | inflate{amount} | clamp{axis,min,max} | wave{axis,along,amplitude,wavelength}
 * faces = only affect those faces' vertices. */
export function deform(m, o) {
  o = o || {}; const R = clone(m), b = bounds(R), type = String(o.type || ""), ax = axisOf(o.axis, 1);
  const free = o.faces == null || o.faces === "all" ? null : vertsOf(R, pickFaces(R, o.faces)), span = Math.max(1e-6, b.size[ax]), lo = b.min[ax];
  const each = (fn) => R.v.forEach((p, i) => { if (!free || free.has(i)) R.v[i] = fn(p, i); });
  const other = (a) => [(a + 1) % 3, (a + 2) % 3];
  if (type === "twist") {
    const ang = num(o.angle, 90) * D2R, [u, w] = other(ax);
    each((p) => { const t = (p[ax] - lo) / span, a = ang * t, c = Math.cos(a), s = Math.sin(a), q = p.slice(); q[u] = p[u] * c - p[w] * s; q[w] = p[u] * s + p[w] * c; return q; });
  } else if (type === "bend") {
    const ang = num(o.angle, 45) * D2R, d = axisOf(o.direction, ax === 0 ? 1 : 0);
    if (d === ax) fail("bend direction must differ from axis");
    if (Math.abs(ang) < 1e-6) return R;
    const Rr = span / ang;
    each((p) => { const y = p[ax] - lo, x = p[d], phi = y / Rr, q = p.slice(); q[d] = Rr - (Rr - x) * Math.cos(phi); q[ax] = lo + (Rr - x) * Math.sin(phi); return q; });
  } else if (type === "taper") {
    const s0 = num(o.start, 1), s1 = num(o.end, 0.3), [u, w] = other(ax), c = b.center;
    each((p) => { const k = s0 + (s1 - s0) * ((p[ax] - lo) / span), q = p.slice(); q[u] = c[u] + (p[u] - c[u]) * k; q[w] = c[w] + (p[w] - c[w]) * k; return q; });
  } else if (type === "noise") {
    const st = num(o.strength, 0.2), fr = pos(o.scale, 1), seed = ci(o.seed, 1, 0, 99999), N = vnormals(R, R.f.keys());
    each((p, i) => { const n = noise3(p[0] * fr, p[1] * fr, p[2] * fr, seed) * st; return add(p, mul(N[i], n)); });
  } else if (type === "inflate") {
    const am = num(o.amount, 0.2), N = vnormals(R, R.f.keys()); each((p, i) => add(p, mul(N[i], am)));
  } else if (type === "clamp") {
    each((p) => { const q = p.slice(); if (isNum(o.min) && q[ax] < o.min) q[ax] = o.min; if (isNum(o.max) && q[ax] > o.max) q[ax] = o.max; return q; });
  } else if (type === "wave") {
    const al = axisOf(o.along, ax === 0 ? 2 : 0), amp = num(o.amplitude, 0.3), wl = pos(o.wavelength, 4);
    each((p) => { const q = p.slice(); q[ax] += Math.sin((p[al] / wl) * TAU) * amp; return q; });
  } else fail("deform type must be twist, bend, taper, noise, inflate, clamp or wave");
  return R;
}

/* ---------- cut (Bisect / Knife) ---------- */
/** Slice the mesh with the plane axis=value. keep:"both"|"above"|"below". fill:true caps the opening with one polygon (single convex-ish cross-section). */
export function cut(m, o) {
  o = o || {}; const ax = axisOf(o.axis, 1), val = num(o.value, 0), keep = o.keep || "both", eps = 1e-6; const R = clone(m);
  const d = (p) => p[ax] - val, cache = new Map(), v = R.v, out = [];
  const cv = (a, b) => { const k = ek(a, b); let i = cache.get(k); if (i === undefined) { const lo = Math.min(a, b), hi = Math.max(a, b), da = d(v[lo]), db = d(v[hi]); const p = lerp3(v[lo], v[hi], da / (da - db)); p[ax] = val; i = v.length; v.push(p); cache.set(k, i); } return i; };
  const up = keep !== "below", dn = keep !== "above";
  for (const q of R.f) {
    const ds = q.map((i) => d(v[i]));
    if (ds.every((x) => x >= -eps)) { if (up) out.push(q); else if (ds.every((x) => Math.abs(x) <= eps) && dn) out.push(q); continue; }
    if (ds.every((x) => x <= eps)) { if (dn) out.push(q); continue; }
    const U = [], L = [];
    for (let i = 0; i < q.length; i++) {
      const a = q[i], bb = q[(i + 1) % q.length], da = ds[i], db = ds[(i + 1) % q.length];
      if (da > eps) U.push(a); else if (da < -eps) L.push(a); else { U.push(a); L.push(a); }
      if ((da > eps && db < -eps) || (da < -eps && db > eps)) { const c = cv(a, bb); U.push(c); L.push(c); }
    }
    if (up && U.length >= 3) out.push(U); if (dn && L.length >= 3) out.push(L);
  }
  R.f = out;
  if (o.fill && keep !== "both") {
    const cnt = new Map(); for (const q of out) for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; if (Math.abs(d(v[a])) <= eps && Math.abs(d(v[b])) <= eps) cnt.set(ek(a, b), (cnt.get(ek(a, b)) || 0) + 1); }
    const on = new Set(); for (const [k, c] of cnt) if (c === 1) { on.add(Math.floor(k / EK)); on.add(k % EK); }
    if (on.size >= 3) {
      const ids = [...on], [u, w] = [(ax + 1) % 3, (ax + 2) % 3]; let cx = 0, cz = 0; ids.forEach((i) => { cx += v[i][u]; cz += v[i][w]; }); cx /= ids.length; cz /= ids.length;
      ids.sort((a, b) => Math.atan2(v[a][w] - cz, v[a][u] - cx) - Math.atan2(v[b][w] - cz, v[b][u] - cx));
      const nn = normalOf(v, ids), want = keep === "above" ? -1 : 1; if (nn[ax] * want < 0) ids.reverse();
      R.f.push(ids);
    }
  }
  return limits(compact(R));
}

/* ---------- decimate ---------- */
/** Reduce the triangle count by vertex clustering. target_triangles or ratio (0-1). */
export function decimate(m, o) {
  o = o || {}; const T = triangulate(m), tris = T.f.length, target = Math.max(8, Math.floor(isNum(o.target_triangles) ? o.target_triangles : tris * Math.max(0.02, Math.min(1, num(o.ratio, 0.5)))));
  if (tris <= target) return T;
  const b = bounds(T), maxd = Math.max(b.size[0], b.size[1], b.size[2], 1e-6);
  const run = (cell) => {
    const map = new Map(), idx = new Int32Array(T.v.length), sum = [], cn = [];
    T.v.forEach((p, i) => { const k = Math.floor((p[0] - b.min[0]) / cell) + "," + Math.floor((p[1] - b.min[1]) / cell) + "," + Math.floor((p[2] - b.min[2]) / cell); let j = map.get(k); if (j === undefined) { j = sum.length; map.set(k, j); sum.push([0, 0, 0]); cn.push(0); } idx[i] = j; sum[j] = add(sum[j], p); cn[j]++; });
    const seen = new Set(), f = [];
    for (const q of T.f) { const a = idx[q[0]], bb = idx[q[1]], c = idx[q[2]]; if (a === bb || bb === c || a === c) continue; const s = [a, bb, c].sort((x, y) => x - y).join("_"); if (seen.has(s)) continue; seen.add(s); f.push([a, bb, c]); }
    return { v: sum.map((s, i) => mul(s, 1 / cn[i]).map(r4)), f, s: T.s };
  };
  let lo = maxd / 400, hi = maxd / 2, best = run(hi);
  for (let i = 0; i < 14; i++) { const mid = Math.sqrt(lo * hi), r = run(mid); if (r.f.length > target) lo = mid; else { hi = mid; best = r; } }
  return compact(best);
}

/* ---------- boolean (BSP CSG) ---------- */
const EPS = 1e-5;
class Plane {
  constructor(n, w) { this.n = n; this.w = w; }
  static from(a, b, c) { const n = nrm(cross(sub(b, a), sub(c, a))); return new Plane(n, dot(n, a)); }
  flip() { this.n = mul(this.n, -1); this.w = -this.w; }
  split(poly, cf, cb, f, b) {
    let type = 0; const types = [];
    for (const p of poly.v) { const t = dot(this.n, p) - this.w, ty = t < -EPS ? 2 : t > EPS ? 1 : 0; type |= ty; types.push(ty); }
    if (type === 0) (dot(this.n, poly.plane.n) > 0 ? cf : cb).push(poly);
    else if (type === 1) f.push(poly);
    else if (type === 2) b.push(poly);
    else {
      const F = [], B = [];
      for (let i = 0; i < poly.v.length; i++) {
        const j = (i + 1) % poly.v.length, ti = types[i], tj = types[j], vi = poly.v[i], vj = poly.v[j];
        if (ti !== 2) F.push(vi); if (ti !== 1) B.push(vi);
        if ((ti | tj) === 3) { const t = (this.w - dot(this.n, vi)) / dot(this.n, sub(vj, vi)), v = lerp3(vi, vj, t); F.push(v); B.push(v); }
      }
      if (F.length >= 3) f.push(new Poly(F, poly.plane)); if (B.length >= 3) b.push(new Poly(B, poly.plane));
    }
  }
}
class Poly {
  constructor(v, plane) { this.v = v; this.plane = plane || Plane.from(v[0], v[1], v[2]); }
  flip() { this.v.reverse(); this.plane.flip(); }
}
class BSP {
  constructor(polys) { this.plane = null; this.front = null; this.back = null; this.polys = []; if (polys) this.build(polys); }
  clone() { const n = new BSP(); n.plane = this.plane && new Plane(this.plane.n.slice(), this.plane.w); n.front = this.front && this.front.clone(); n.back = this.back && this.back.clone(); n.polys = this.polys.map((p) => new Poly(p.v.map((x) => x.slice()), new Plane(p.plane.n.slice(), p.plane.w))); return n; }
  invert() { for (const p of this.polys) p.flip(); if (this.plane) this.plane.flip(); if (this.front) this.front.invert(); if (this.back) this.back.invert(); const t = this.front; this.front = this.back; this.back = t; }
  clip(polys) {
    if (!this.plane) return polys.slice();
    let f = [], b = []; for (const p of polys) this.plane.split(p, f, b, f, b);
    if (this.front) f = this.front.clip(f); b = this.back ? this.back.clip(b) : [];
    return f.concat(b);
  }
  clipTo(o) { this.polys = o.clip(this.polys); if (this.front) this.front.clipTo(o); if (this.back) this.back.clipTo(o); }
  all() { let r = this.polys.slice(); if (this.front) r = r.concat(this.front.all()); if (this.back) r = r.concat(this.back.all()); return r; }
  build(polys) {
    if (!polys.length) return;
    if (!this.plane) this.plane = new Plane(polys[polys.length >> 1].plane.n.slice(), polys[polys.length >> 1].plane.w);
    const f = [], b = []; for (const p of polys) this.plane.split(p, this.polys, this.polys, f, b);
    if (f.length) { if (!this.front) this.front = new BSP(); this.front.build(f); }
    if (b.length) { if (!this.back) this.back = new BSP(); this.back.build(b); }
  }
}
const toPolys = (m) => { const T = triangulate(m), o = []; for (const q of T.f) { const a = T.v[q[0]], b = T.v[q[1]], c = T.v[q[2]]; if (len(cross(sub(b, a), sub(c, a))) > 1e-10) o.push(new Poly([a, b, c])); } return o; };
/** Close cracks left by clipping: insert vertices that sit on another face's open edge (T-junctions). */
export function healTJunctions(m) {
  const R = clone(m);
  for (let pass = 0; pass < 4; pass++) {
    const E = edgeMap(R.f), open = [], vs = new Set();
    for (const l of E.values()) if (l.length === 1) { open.push(l[0]); vs.add(l[0].a); vs.add(l[0].b); }
    if (!open.length) break;
    const ins = new Map(); let n = 0;
    for (const e of open) {
      const A = R.v[e.a], AB = sub(R.v[e.b], A), L2 = dot(AB, AB); if (L2 < 1e-12) continue;
      for (const c of vs) {
        if (c === e.a || c === e.b) continue;
        const t = dot(sub(R.v[c], A), AB) / L2; if (t <= 1e-4 || t >= 1 - 1e-4) continue;
        if (len(sub(R.v[c], add(A, mul(AB, t)))) < 2e-4) { let l = ins.get(e.fi); if (!l) ins.set(e.fi, (l = [])); l.push({ i: e.i, t, c }); n++; }
      }
    }
    if (!n) break;
    for (const [fi, l] of ins) {
      const q = R.f[fi], nq = [];
      for (let i = 0; i < q.length; i++) { nq.push(q[i]); l.filter((x) => x.i === i).sort((a, b) => a.t - b.t).forEach((x) => { if (!nq.includes(x.c)) nq.push(x.c); }); }
      R.f[fi] = nq;
    }
  }
  return R;
}
/** Boolean between two meshes in the same space. mode: union | difference | intersect. Inputs should be closed (use fix_normals). Max 4000 triangles each. */
export function boolean(a, b, o) {
  const op = String((o && (o.mode || o.type)) || "difference");
  if (triCount(a) > 4000 || triCount(b) > 4000) fail("boolean inputs are limited to 4000 triangles each. Decimate or use fewer segments.");
  const mf = manifoldBool(triangulate(a), triangulate(b), op); if (mf) return limits(mf);
  const A = new BSP(toPolys(a)), B = new BSP(toPolys(b));
  if (op === "union") { A.clipTo(B); B.clipTo(A); B.invert(); B.clipTo(A); B.invert(); A.build(B.all()); }
  else if (op === "difference" || op === "subtract") { A.invert(); A.clipTo(B); B.clipTo(A); B.invert(); B.clipTo(A); B.invert(); A.build(B.all()); A.invert(); }
  else if (op === "intersect") { A.invert(); B.clipTo(A); B.invert(); A.clipTo(B); B.clipTo(A); A.build(B.all()); A.invert(); }
  else fail("boolean op must be union, difference or intersect");
  const v = [], f = [], map = new Map();
  for (const p of A.all()) f.push(p.v.map((x) => { const k = Math.round(x[0] * 1e4) + "," + Math.round(x[1] * 1e4) + "," + Math.round(x[2] * 1e4); let i = map.get(k); if (i === undefined) { i = v.length; v.push(x.map(r4)); map.set(k, i); } return i; }));
  if (!f.length) fail("the boolean produced an empty mesh (do the two meshes overlap, and are both closed?)");
  return limits(healTJunctions(compact({ v, f, s: a.s })));
}

/* ---------- SDF sculpting (organic shapes) ---------- */
const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
function sdPrim(pr) {
  const c = vec3(pr.center || pr.c, [0, 0, 0]), M = pr.rot ? eulerMat(pr.rot) : null, T = String(pr.type || "sphere");
  const loc = (p) => { const q = sub(p, c); return M ? applyMT(M, q) : q; };
  if (T === "sphere") { const r = pos(pr.radius ?? pr.r, 1); return (p) => len(sub(p, c)) - r; }
  if (T === "ellipsoid") { const r = vec3(pr.radius ?? pr.r, [1, 1, 1]); return (p) => { const q = loc(p), k0 = len([q[0] / r[0], q[1] / r[1], q[2] / r[2]]), k1 = len([q[0] / (r[0] * r[0]), q[1] / (r[1] * r[1]), q[2] / (r[2] * r[2])]); return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1; }; }
  if (T === "box") { const s = vec3(pr.size, [1, 1, 1]), rd = num(pr.round, 0); return (p) => { const q = loc(p), d = [Math.abs(q[0]) - s[0] / 2 + rd, Math.abs(q[1]) - s[1] / 2 + rd, Math.abs(q[2]) - s[2] / 2 + rd]; return len([Math.max(d[0], 0), Math.max(d[1], 0), Math.max(d[2], 0)]) + Math.min(Math.max(d[0], d[1], d[2]), 0) - rd; }; }
  if (T === "capsule" || T === "bone" || T === "cone") {
    const a = vec3(pr.a, [0, 0, 0]), b = vec3(pr.b, [0, 1, 0]), r1 = pos(pr.r1 ?? pr.radius ?? pr.r, 0.5), r2 = T === "cone" ? 0.001 : pos(pr.r2 ?? pr.radius2 ?? pr.r1 ?? pr.radius ?? pr.r, r1);
    const ba = sub(b, a), l2 = Math.max(1e-9, dot(ba, ba));
    return (p) => { const pa = sub(p, a), t = Math.max(0, Math.min(1, dot(pa, ba) / l2)); return len(sub(pa, mul(ba, t))) - (r1 + (r2 - r1) * t); }; // round cone
  }
  if (T === "cylinder") {
    const a = vec3(pr.a, [0, -1, 0]), b = vec3(pr.b, [0, 1, 0]), r = pos(pr.radius ?? pr.r, 0.5), ba = sub(b, a), bl = Math.max(1e-9, dot(ba, ba)), bn = Math.sqrt(bl);
    return (p) => { const pa = sub(p, a), t = dot(pa, ba) / bl, x = len(sub(pa, mul(ba, t))) - r, y = (Math.abs(t - 0.5) - 0.5) * bn, e = Math.max(x, 0), g = Math.max(y, 0); return Math.min(Math.max(x, y), 0) + Math.hypot(e, g); };
  }
  if (T === "torus") { const R = pos(pr.radius ?? pr.R, 1.5), r = pos(pr.tube ?? pr.r, 0.4), ax = axisOf(pr.axis, 1), u = (ax + 1) % 3, w = (ax + 2) % 3; return (p) => { const q = loc(p); return Math.hypot(Math.hypot(q[u], q[w]) - R, q[ax]) - r; }; }
  if (T === "plane") { const n = nrm(pr.normal || pr.n || [0, 1, 0]), d = num(pr.d, 0); return (p) => dot(p, n) - d; }
  fail("unknown sculpt part type '" + T + "'. Use sphere, ellipsoid, box, capsule (bone), cone, cylinder, torus or plane.");
}
function primBounds(pr) {
  const T = String(pr.type || "sphere"), c = vec3(pr.center || pr.c, [0, 0, 0]), rr = (x) => (Array.isArray(x) ? Math.max(...x) : x);
  const bx = (p, r) => ({ lo: [p[0] - r, p[1] - r, p[2] - r], hi: [p[0] + r, p[1] + r, p[2] + r] });
  if (T === "sphere") return bx(c, pos(pr.radius ?? pr.r, 1));
  if (T === "ellipsoid") return bx(c, rr(vec3(pr.radius ?? pr.r, [1, 1, 1])));
  if (T === "box") { const s = vec3(pr.size, [1, 1, 1]); return bx(c, len(s) / 2); }
  if (T === "torus") return bx(c, pos(pr.radius ?? pr.R, 1.5) + pos(pr.tube ?? pr.r, 0.4));
  if (T === "capsule" || T === "bone" || T === "cone" || T === "cylinder") {
    const a = vec3(pr.a, [0, 0, 0]), b = vec3(pr.b, [0, 1, 0]), r = Math.max(pos(pr.r1 ?? pr.radius ?? pr.r, 0.5), pos(pr.r2 ?? pr.radius2 ?? 0, 0));
    return { lo: [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r], hi: [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r] };
  }
  return null;
}
/** Sculpt a mesh from signed-distance shapes (metaball style). spec = {parts:[{type,..., op:"add"|"sub"|"intersect", k:smoothness}], mirror:"x", mirror_at:0, resolution:40,
 * target_triangles:4000, noise:{strength,scale,seed}, smooth_iterations:2}. Returns a triangle mesh (smooth shading). */
export function sdfMesh(spec) {
  const parts = spec && spec.parts; if (!Array.isArray(parts) || !parts.length || parts.length > 150) fail("parts must be 1-150 sculpt shapes");
  const fns = parts.map((p) => ({ f: sdPrim(p), op: p.op === "sub" || p.op === "subtract" ? 1 : p.op === "intersect" ? 2 : 0, k: Math.max(0, num(p.k ?? p.smooth, 0)) }));
  const mAx = spec.mirror ? axisOf(spec.mirror) : -1, mAt = num(spec.mirror_at, 0), nz = spec.noise && num(spec.noise.strength, 0) ? spec.noise : null;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], kmax = 0;
  parts.forEach((p, i) => { kmax = Math.max(kmax, fns[i].k); if (fns[i].op) return; const b = primBounds(p); if (!b) return; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.lo[k]); hi[k] = Math.max(hi[k], b.hi[k]); } });
  if (!isFinite(lo[0])) fail("sculpt needs at least one 'add' shape that is not a plane");
  if (mAx >= 0) { const a = 2 * mAt - hi[mAx], b = 2 * mAt - lo[mAx]; lo[mAx] = Math.min(lo[mAx], a); hi[mAx] = Math.max(hi[mAx], b); }
  const nzAmp = nz ? Math.abs(num(nz.strength, 0)) : 0;
  const field = (p) => {
    if (mAx >= 0) { p = p.slice(); p[mAx] = Math.abs(p[mAx] - mAt) + mAt; }
    let d = 1e9;
    for (const s of fns) { const x = s.f(p); d = s.op === 0 ? smin(d, x, s.k) : s.op === 1 ? smax(d, -x, s.k) : smax(d, x, s.k); }
    if (nz) d += noise3(p[0] * pos(nz.scale, 1), p[1] * pos(nz.scale, 1), p[2] * pos(nz.scale, 1), ci(nz.seed, 1, 0, 9999)) * nzAmp;
    return d;
  };
  const target = ci(spec.target_triangles, 4000, 200, LIM.F);
  let N = ci(spec.resolution, 40, 10, 110), best = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const maxd = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), h = maxd / N, pad = h * 2 + kmax * 0.5 + nzAmp;
    const o = [lo[0] - pad, lo[1] - pad, lo[2] - pad], nx = Math.ceil((hi[0] - lo[0] + 2 * pad) / h) + 1, ny = Math.ceil((hi[1] - lo[1] + 2 * pad) / h) + 1, nzc = Math.ceil((hi[2] - lo[2] + 2 * pad) / h) + 1;
    const G = new Float32Array(nx * ny * nzc), id = (i, j, k) => i + nx * (j + ny * k);
    for (let k = 0; k < nzc; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) G[id(i, j, k)] = field([o[0] + i * h, o[1] + j * h, o[2] + k * h]);
    const cx = nx - 1, cy = ny - 1, cz = nzc - 1, cid = (i, j, k) => i + cx * (j + cy * k), CV = new Int32Array(cx * cy * cz).fill(-1), V = [];
    const EDGES = []; for (let c = 0; c < 8; c++) for (const bt of [1, 2, 4]) if (!(c & bt)) EDGES.push([c, c | bt]);
    const cv = new Float64Array(8);
    for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
      let mask = 0;
      for (let c = 0; c < 8; c++) { const x = G[id(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))]; cv[c] = x; if (x < 0) mask |= 1 << c; }
      if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [a, b] of EDGES) {
        if ((cv[a] < 0) === (cv[b] < 0)) continue;
        const t = cv[a] / (cv[a] - cv[b]);
        sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t; n++;
      }
      CV[cid(i, j, k)] = V.length; V.push([o[0] + (i + sx / n) * h, o[1] + (j + sy / n) * h, o[2] + (k + sz / n) * h]);
    }
    const F = [];
    const quad = (c0, c1, c2, c3, ax, inside) => {
      if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return;
      const q = [c0, c1, c2, c3], nn = normalOf(V, q), want = inside ? 1 : -1;
      if (nn[ax] * want < 0) q.reverse();
      if (len(sub(V[q[0]], V[q[2]])) <= len(sub(V[q[1]], V[q[3]]))) { F.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]); } else { F.push([q[0], q[1], q[3]], [q[1], q[2], q[3]]); }
    };
    for (let k = 0; k < nzc; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const g0 = G[id(i, j, k)] < 0;
      if (i < nx - 1 && j > 0 && k > 0 && j < ny - 1 && k < nzc - 1 && (G[id(i + 1, j, k)] < 0) !== g0) quad(CV[cid(i, j - 1, k - 1)], CV[cid(i, j, k - 1)], CV[cid(i, j, k)], CV[cid(i, j - 1, k)], 0, g0);
      if (j < ny - 1 && i > 0 && k > 0 && i < nx - 1 && k < nzc - 1 && (G[id(i, j + 1, k)] < 0) !== g0) quad(CV[cid(i - 1, j, k - 1)], CV[cid(i, j, k - 1)], CV[cid(i, j, k)], CV[cid(i - 1, j, k)], 1, g0);
      if (k < nzc - 1 && i > 0 && j > 0 && i < nx - 1 && j < ny - 1 && (G[id(i, j, k + 1)] < 0) !== g0) quad(CV[cid(i - 1, j - 1, k)], CV[cid(i, j - 1, k)], CV[cid(i, j, k)], CV[cid(i - 1, j, k)], 2, g0);
    }
    best = { v: V, f: F, s: true, res: N };
    if (F.length <= target || N <= 12) break;
    N = Math.max(10, Math.floor(N * Math.sqrt(target / F.length) * 0.96));
  }
  if (!best.f.length) fail("the sculpt produced no surface (shapes empty, or 'sub' shapes removed everything)");
  let R = compact({ v: best.v.map((p) => p.map(r4)), f: best.f, s: true });
  const it = ci(spec.smooth_iterations, 2, 0, 10); if (it) R = smooth(R, { iterations: it, factor: 0.5 });
  R.s = true; R.v = R.v.map((p) => p.map(r4));
  if (R.f.length > LIM.F || R.v.length > LIM.V) fail(`sculpt too dense (${R.f.length} faces). Lower resolution or target_triangles.`);
  return R;
}

/* ---------- primitives (block, ball, cyl, wedge, corner) as editable meshes: unit size, scaled by part.size, same orientation as the app ---------- */
export function primMesh(shape) {
  if (shape === "block") {
    const v = [[-.5, -.5, -.5], [.5, -.5, -.5], [.5, .5, -.5], [-.5, .5, -.5], [-.5, -.5, .5], [.5, -.5, .5], [.5, .5, .5], [-.5, .5, .5]];
    return { v, f: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]], s: false };
  }
  if (shape === "ball") {
    const n = 16, rings = 10, v = [[0, .5, 0]], f = [];
    for (let i = 1; i < rings; i++) { const ph = Math.PI * i / rings; for (let j = 0; j < n; j++) { const t = TAU * j / n; v.push([.5 * Math.sin(ph) * Math.cos(t), .5 * Math.cos(ph), .5 * Math.sin(ph) * Math.sin(t)]); } }
    v.push([0, -.5, 0]); const bot = v.length - 1;
    for (let j = 0; j < n; j++) f.push([0, 1 + j, 1 + (j + 1) % n]);
    for (let i = 0; i < rings - 2; i++) for (let j = 0; j < n; j++) f.push([1 + i * n + j, 1 + (i + 1) * n + j, 1 + (i + 1) * n + (j + 1) % n, 1 + i * n + (j + 1) % n]);
    const last = 1 + (rings - 2) * n; for (let j = 0; j < n; j++) f.push([bot, last + (j + 1) % n, last + j]);
    return fixNormals({ v, f, s: true }); // v1.9.4: the UV sphere was wound inside-out (negative volume)
  }
  if (shape === "cyl") { // axis along X, like the app
    const n = 24, v = [], f = [];
    for (let j = 0; j < n; j++) { const t = TAU * j / n; v.push([-.5, .5 * Math.cos(t), .5 * Math.sin(t)]); }
    for (let j = 0; j < n; j++) { const t = TAU * j / n; v.push([.5, .5 * Math.cos(t), .5 * Math.sin(t)]); }
    for (let j = 0; j < n; j++) f.push([j, n + j, n + (j + 1) % n, (j + 1) % n]);
    f.push([...Array(n).keys()].map((j) => n + j)); f.push([...Array(n).keys()].map((j) => j).reverse());
    return fixNormals({ v, f, s: false });
  }
  if (shape === "wedge") {
    const v = [[-.5, -.5, -.5], [.5, -.5, -.5], [.5, -.5, .5], [-.5, -.5, .5], [-.5, .5, .5], [.5, .5, .5]];
    return { v, f: [[0, 1, 2, 3], [3, 2, 5, 4], [4, 5, 1, 0], [0, 3, 4], [1, 5, 2]], s: false };
  }
  if (shape === "corner") {
    const A = [-.5, -.5, -.5], Bb = [.5, -.5, -.5], C = [.5, -.5, .5], D = [-.5, -.5, .5], E = [-.5, .5, .5];
    return fixNormals({ v: [A, Bb, C, D, E], f: [[0, 2, 1], [0, 3, 2], [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]], s: false });
  }
  throw new Error("unknown part shape " + shape);
}

/* ---------- info + export ---------- */
export function info(m) {
  const b = bounds(m), E = edgeMap(m.f); let open = 0, non = 0, vol = 0, area = 0; const groups = { "+x": 0, "-x": 0, "+y": 0, "-y": 0, "+z": 0, "-z": 0 };
  for (const l of E.values()) { if (l.length === 1) open++; else if (l.length > 2) non++; }
  for (const q of m.f) { const n = normalOf(m.v, q), L = len(n); area += L / 2; for (let k = 1; k < q.length - 1; k++) vol += dot(m.v[q[0]], cross(m.v[q[k]], m.v[q[k + 1]])) / 6; if (L > 1e-12) { const a = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2; groups[(n[a] >= 0 ? "+" : "-") + "xyz"[a]]++; } }
  return { vertices: m.v.length, faces: m.f.length, triangles: triCount(m), bounds: { min: b.min.map(r4), max: b.max.map(r4), size: b.size.map(r4) }, closed: open === 0 && non === 0, open_edges: open, non_manifold_edges: non, volume: r4(vol), area: r4(area), faces_by_direction: groups };
}
/** Wavefront OBJ text of mesh parts (world space). parts = scene parts that have .mesh; opens in real Blender. */
export function toObj(parts, name) {
  const L = ["# KILN Studio export (Y up, 1 stud = 1 unit)", "o " + (name || "KILN Studio")]; let off = 1;
  for (const p of parts) {
    const mesh = p.mesh || (p.shape ? primMesh(p.shape) : null); if (!mesh) continue; const W = worldVerts({ mesh, size: p.size, rot: p.rot, pos: p.pos });
    L.push("g " + String(p.name || "part").replace(/\s+/g, "_"));
    W.forEach((a) => L.push("v " + r4(a[0]) + " " + r4(a[1]) + " " + r4(a[2])));
    mesh.f.forEach((q) => L.push("f " + q.map((i) => i + off).join(" ")));
    off += W.length;
  }
  return L.join("\n") + "\n";
}

/* ---------- operator stack (Blender modifier stack in one call) ---------- */
export const OP_NAMES = ["transform", "extrude", "inset", "bevel", "subdivide", "catmull_clark", "smooth", "mirror", "array", "solidify", "boolean", "deform", "cut", "decimate", "merge_by_distance", "fix_normals", "flip_normals", "triangulate", "delete_faces", "keep_faces", "shade", "loop_cut", "bridge", "circle"];
/** Run one operator. ctx.other(id) must return another mesh in this mesh's local space (for boolean). */
export function runOp(m, o, ctx) {
  const op = String(o && o.op);
  switch (op) {
    case "transform": return transform(m, o);
    case "extrude": return extrude(m, o);
    case "inset": return inset(m, o);
    case "bevel": return bevel(m, o);
    case "loop_cut": return limits(loopCut(m, o));
    case "bridge": return limits(bridge(m, o));
    case "circle": return circle(m, o);
    case "subdivide": return subdivide(m, o);
    case "catmull_clark": case "subsurf": return catmull(m, o);
    case "smooth": return smooth(m, o);
    case "mirror": return mirror(m, o);
    case "array": return array(m, o);
    case "solidify": return solidify(m, o);
    case "deform": return deform(m, o);
    case "cut": return cut(m, o);
    case "decimate": return decimate(m, o);
    case "merge_by_distance": return weld(m, o);
    case "fix_normals": return fixNormals(m, o);
    case "flip_normals": return flipNormals(m, o);
    case "triangulate": return triangulate(m);
    case "delete_faces": return deleteFaces(m, o);
    case "keep_faces": return keepFaces(m, o);
    case "shade": { const R = clone(m); R.s = o.smooth !== false; return R; }
    case "boolean": { if (!ctx || !ctx.other) fail("boolean needs another mesh"); const b = ctx.other(o.with); return boolean(m, b, o); }
    default: fail("unknown op '" + op + "'. Ops: " + OP_NAMES.join(", "));
  }
}
export function runStack(m, ops, ctx) {
  if (!Array.isArray(ops) || !ops.length || ops.length > 40) fail("ops must be a list of 1-40 operators");
  let R = m;
  ops.forEach((o, i) => { try { R = runOp(R, o, ctx); } catch (e) { throw new Error("op " + (i + 1) + " (" + (o && o.op) + "): " + e.message); } });
  return R;
}
