// KILN Studio shared geometry library (plain JS, no dependencies). Used by the MCP edge function and the app.
// A mesh is { v:[[x,y,z]...], f:[[i,j,k,...]...], s:smooth }. Units = studs, Y up, centered on the origin.
const TAU = Math.PI * 2;
const isNum = (x) => typeof x === "number" && isFinite(x);
const num = (x, d) => (isNum(x) && x > 0 ? x : d);
const any = (x, d) => (isNum(x) ? x : d);
const ci = (x, d, lo, hi) => Math.max(lo, Math.min(hi, isNum(x) ? Math.floor(x) : d));
const r3 = (x) => Math.round(x * 1000) / 1000;
const P = (a, k) => (a && a.params && a.params[k] !== undefined ? a.params[k] : a ? a[k] : undefined);

/* ---------- topology helpers ---------- */
function triOf(f) { const o = []; for (const q of f) for (let k = 1; k < q.length - 1; k++) o.push([q[0], q[k], q[k + 1]]); return o; }
function volume(v, f) {
  let s = 0;
  for (const t of triOf(f)) { const a = v[t[0]], b = v[t[1]], c = v[t[2]];
    s += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); }
  return s / 6;
}
/** Make every face wind the same way (BFS over shared edges) and point outward (positive volume). Closed meshes only. */
export function orient(m) {
  const f = m.f.map((q) => q.slice()), E = new Map();
  f.forEach((q, i) => { for (let k = 0; k < q.length; k++) { const a = q[k], b = q[(k + 1) % q.length], key = a < b ? a + "_" + b : b + "_" + a; (E.get(key) || E.set(key, []).get(key)).push([i, a, b]); } });
  const seen = new Array(f.length).fill(false);
  for (let s = 0; s < f.length; s++) {
    if (seen[s]) continue; seen[s] = true; const st = [s];
    while (st.length) {
      const i = st.pop(), q = f[i];
      for (let k = 0; k < q.length; k++) {
        const a = q[k], b = q[(k + 1) % q.length], key = a < b ? a + "_" + b : b + "_" + a;
        for (const e of E.get(key)) {
          const j = e[0]; if (j === i || seen[j]) continue;
          const fj = f[j]; let same = false;
          for (let t = 0; t < fj.length; t++) if (fj[t] === a && fj[(t + 1) % fj.length] === b) same = true;
          if (same) { fj.reverse(); }
          seen[j] = true; st.push(j);
        }
      }
    }
    // compute component volume and flip if negative
  }
  // flip globally per connected component is approximated by whole-mesh volume sign (components are merged separately via merge())
  if (volume(m.v, f) < 0) f.forEach((q) => q.reverse());
  return { v: m.v, f, s: m.s };
}
function fin(v, f, s, closed = true) {
  const m = { v: v.map((p) => [r3(p[0]), r3(p[1]), r3(p[2])]), f, s: !!s };
  return closed ? orient(m) : m;
}
/** merge several meshes (each oriented on its own first) */
export function merge(list, smooth) {
  const v = [], f = [];
  for (const m of list) { const o = m._o ? m : orient(m); const base = v.length; o.v.forEach((p) => v.push(p)); o.f.forEach((q) => f.push(q.map((i) => i + base))); }
  return { v, f, s: !!smooth };
}
export function xform(m, fn) { return { v: m.v.map((p) => fn(p).map(r3)), f: m.f, s: m.s }; }
export function scaleMesh(m, sx, sy, sz) { return xform(m, (p) => [p[0] * sx, p[1] * sy, p[2] * sz]); }
export function moveMesh(m, dx, dy, dz) { return xform(m, (p) => [p[0] + dx, p[1] + dy, p[2] + dz]); }
export function rotY(m, deg) { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return xform(m, (p) => [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]); }
export function rotX90(m) { return xform(m, (p) => [p[0], -p[2], p[1]]); }
/** rotate so an axis-Y shape lies along X (wheel axles etc): (x,y,z)->(y,-x,z) */
export function toAxisX(m) { return xform(m, (p) => [p[1], -p[0], p[2]]); }

/** Ear clipping for a simple polygon in 2D. Returns triangles (index triples, CCW). */
export function earClip(p) {
  const n = p.length; let area = 0;
  for (let i = 0; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const idx = [...Array(n).keys()]; if (area < 0) idx.reverse();
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (q, a, b, c) => cross(a, b, q) >= -1e-12 && cross(b, c, q) >= -1e-12 && cross(c, a, q) >= -1e-12;
  const out = []; let guard = 0;
  while (idx.length > 3 && guard++ < 4000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cross(p[a], p[b], p[c]) <= 1e-12) continue;
      let ok = true;
      for (const q of idx) { if (q === a || q === b || q === c) continue; if (inTri(p[q], p[a], p[b], p[c])) { ok = false; break; } }
      if (ok) { out.push([a, b, c]); idx.splice(i, 1); cut = true; break; }
    }
    if (!cut) break;
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

/** Prism from a simple 2D polygon (a,b) extruded along c (centered). map(a,b,c)->[x,y,z]. */
export function polyPrism(poly, h, map) {
  const n = poly.length, v = [], f = [];
  poly.forEach((p) => v.push(map(p[0], p[1], -h / 2)));
  poly.forEach((p) => v.push(map(p[0], p[1], h / 2)));
  for (let i = 0; i < n; i++) f.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]);
  const tris = earClip(poly);
  tris.forEach((t) => { f.push([t[0], t[2], t[1]]); f.push([n + t[0], n + t[1], n + t[2]]); });
  return fin(v, f, false);
}
const XZ = (a, b, c) => [a, c, b];           // polygon in XZ plane, extruded along Y
const ZY = (a, b, c) => [c, b, a];           // polygon in (z,y), extruded along X
const XY = (a, b, c) => [a, b, c];           // polygon in (x,y), extruded along Z

/** Prism with a hole: outer and inner point lists (same count M, in XZ plane), height h along Y. */
export function annulusPrism(outer, inner, h) {
  const M = outer.length, v = [], f = [];
  outer.forEach((p) => v.push([p[0], -h / 2, p[1]])); outer.forEach((p) => v.push([p[0], h / 2, p[1]]));
  inner.forEach((p) => v.push([p[0], -h / 2, p[1]])); inner.forEach((p) => v.push([p[0], h / 2, p[1]]));
  const ob = 0, ot = M, ib = 2 * M, it = 3 * M;
  for (let i = 0; i < M; i++) {
    const j = (i + 1) % M;
    f.push([ob + i, ob + j, ot + j, ot + i]);
    f.push([ib + i, it + i, it + j, ib + j]);
    f.push([ot + i, ot + j, it + j, it + i]);
    f.push([ob + i, ib + i, ib + j, ob + j]);
  }
  return fin(v, f, false);
}
const circ = (r, n, ph = 0) => Array.from({ length: n }, (_, j) => [r * Math.cos(ph + TAU * j / n), r * Math.sin(ph + TAU * j / n)]);

/** Surface of revolution around Y. profile=[[r,y]...] bottom->top. loop=true connects last to first (hollow solids). Caps added if ends are off-axis. */
export function lathe(profile, n, smooth = true, loop = false, caps = true) {
  const v = [], f = [], rows = [];
  for (const [r, y] of profile) {
    if (r < 1e-6) { rows.push([v.length]); v.push([0, y, 0]); }
    else { const row = []; for (let j = 0; j < n; j++) { const t = TAU * j / n; row.push(v.length); v.push([r * Math.cos(t), y, r * Math.sin(t)]); } rows.push(row); }
  }
  const link = (A, B) => {
    if (A.length === 1 && B.length === 1) return;
    for (let j = 0; j < n; j++) { const j2 = (j + 1) % n;
      if (A.length === 1) f.push([A[0], B[j2], B[j]]); else if (B.length === 1) f.push([A[j], A[j2], B[0]]); else f.push([A[j], A[j2], B[j2], B[j]]); }
  };
  for (let k = 0; k < rows.length - 1; k++) link(rows[k], rows[k + 1]);
  if (loop) link(rows[rows.length - 1], rows[0]);
  else if (caps) {
    if (rows[0].length > 1) f.push(rows[0].slice().reverse());
    if (rows[rows.length - 1].length > 1) f.push(rows[rows.length - 1].slice());
  }
  return fin(v, f, smooth);
}
/** Loft: rings = [[ [x,y,z]... ], ...] all with the same point count. closedPath joins last ring to first (no caps). */
export function loft(rings, smooth = false, closedPath = false, caps = true) {
  const M = rings[0].length, v = [], f = [];
  rings.forEach((r) => r.forEach((p) => v.push(p)));
  const K = rings.length;
  for (let i = 0; i < K - (closedPath ? 0 : 1); i++) {
    const A = i * M, B = ((i + 1) % K) * M;
    for (let j = 0; j < M; j++) { const j2 = (j + 1) % M; f.push([A + j, A + j2, B + j2, B + j]); }
  }
  if (!closedPath && caps) { f.push([...Array(M).keys()].reverse()); f.push([...Array(M).keys()].map((j) => (K - 1) * M + j)); }
  return fin(v, f, smooth);
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addv = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Sweep a closed 2D profile along a 3D path (parallel transport frames). scales = optional per-point scale. */
export function sweep(path, profile, scales, closedPath = false, smooth = true, frame = null) {
  const n = path.length, rings = []; let ref = null, Tprev = null, N = null;
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
    let T = closedPath ? nrm(sub(path[(i + 1) % n], path[(i + n - 1) % n])) : nrm(sub(b, a));
    let Nn, B;
    if (frame) { Nn = nrm(frame(path[i], T, i)); B = nrm(crs(T, Nn)); Nn = crs(B, T); }
    else {
      if (!N) { ref = Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; B = nrm(crs(T, ref)); N = crs(B, T); Nn = N; }
      else { // transport previous normal
        const k = dot(Tprev, T); let Nt = sub(N, mul(T, dot(N, T))); if (Math.hypot(...Nt) < 1e-6) Nt = N; Nn = nrm(Nt); B = nrm(crs(T, Nn)); Nn = crs(B, T); N = Nn; void k; }
    }
    Tprev = T; N = Nn;
    const sc = scales ? scales[i] : 1;
    rings.push(profile.map((q) => addv(path[i], addv(mul(Nn, q[0] * sc), mul(B, q[1] * sc)))));
  }
  return loft(rings, smooth, closedPath, true);
}
function hullFaces(pts) {
  const n = pts.length, faces = [], planes = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const nm = crs(sub(pts[j], pts[i]), sub(pts[k], pts[i])); const l = Math.hypot(...nm); if (l < 1e-9) continue;
    const nn = mul(nm, 1 / l), d = dot(nn, pts[i]); let pos = 0, neg = 0;
    for (let q = 0; q < n; q++) { const s = dot(nn, pts[q]) - d; if (s > 1e-6) pos++; else if (s < -1e-6) neg++; }
    if (pos && neg) continue;
    const sg = pos ? -1 : 1, N = mul(nn, sg), D = d * sg;
    if (planes.some((p) => dot(p[0], N) > 0.999 && Math.abs(p[1] - D) < 1e-5)) continue;
    planes.push([N, D]);
    const on = []; for (let q = 0; q < n; q++) if (Math.abs(dot(N, pts[q]) - D) < 1e-6) on.push(q);
    const c = on.reduce((s, q) => addv(s, pts[q]), [0, 0, 0]).map((x) => x / on.length);
    const u = nrm(sub(pts[on[0]], c)), w = crs(N, u);
    on.sort((a, b) => Math.atan2(dot(sub(pts[a], c), w), dot(sub(pts[a], c), u)) - Math.atan2(dot(sub(pts[b], c), w), dot(sub(pts[b], c), u)));
    faces.push(on);
  }
  return faces;
}
export function hull(pts, smooth = false) { return fin(pts, hullFaces(pts), smooth); }

/* ---------- noise ---------- */
function rng(seed) { let s = (seed | 0) || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }
function hash2(x, y, seed) { let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
}
function fbm(x, y, seed, oct) { let s = 0, amp = 0.5, fr = 1, tot = 0; for (let i = 0; i < oct; i++) { s += amp * vnoise(x * fr, y * fr, seed + i * 17); tot += amp; amp /= 2; fr *= 2; } return s / tot; }

/* ---------- sphere-like ---------- */
function latlong(n, rings, fn, smooth) {
  const v = [fn(0, 0)], f = [];
  for (let i = 1; i < rings; i++) for (let j = 0; j < n; j++) v.push(fn(Math.PI * i / rings, TAU * j / n));
  v.push(fn(Math.PI, 0));
  const bot = v.length - 1;
  for (let j = 0; j < n; j++) f.push([0, 1 + j, 1 + ((j + 1) % n)]);
  for (let i = 0; i < rings - 2; i++) for (let j = 0; j < n; j++) {
    const a = 1 + i * n + j, b = 1 + i * n + ((j + 1) % n), c = 1 + (i + 1) * n + j, d = 1 + (i + 1) * n + ((j + 1) % n); f.push([a, c, d, b]); }
  const last = 1 + (rings - 2) * n;
  for (let j = 0; j < n; j++) f.push([bot, last + ((j + 1) % n), last + j]);
  return fin(v, f, smooth);
}
function geo(detail, R, smooth) {
  const t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(nrm);
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let d = 0; d < detail; d++) {
    const cache = new Map(), mid = (a, b) => { const k = a < b ? a + "_" + b : b + "_" + a; if (cache.has(k)) return cache.get(k); V.push(nrm(mul(addv(V[a], V[b]), 0.5))); cache.set(k, V.length - 1); return V.length - 1; };
    const NF = []; for (const [a, b, c] of F) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); NF.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); } F = NF;
  }
  return { v: V.map((p) => mul(p, R)), f: F, s: smooth };
}
function cubeGrid(N) { // surface of cube [-1,1]^3 with N divisions per edge, shared vertices
  const v = [], f = [], map = new Map();
  const id = (p) => { const k = p.map((x) => Math.round(x * 1e6)).join(","); if (map.has(k)) return map.get(k); v.push(p); map.set(k, v.length - 1); return v.length - 1; };
  const faces = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
  for (const [n0, u, w] of faces) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const P0 = (a, b) => { const s = (a / N) * 2 - 1, t = (b / N) * 2 - 1; return [n0[0] + u[0] * s + w[0] * t, n0[1] + u[1] * s + w[1] * t, n0[2] + u[2] * s + w[2] * t]; };
    f.push([id(P0(i, j)), id(P0(i + 1, j)), id(P0(i + 1, j + 1)), id(P0(i, j + 1))]);
  }
  return { v, f };
}

/* ---------- the shape catalogue ---------- */
const GEN = {};
const D = (name, params, fn) => { GEN[name] = { params, fn }; };

D("box", "width,height,depth", (a) => { const w = num(P(a, "width"), 4) / 2, h = num(P(a, "height"), 2) / 2, d = num(P(a, "depth"), 4) / 2;
  const v = []; for (const x of [-w, w]) for (const y of [-h, h]) for (const z of [-d, d]) v.push([x, y, z]);
  return hull(v); });
D("rounded_box", "width,height,depth,radius,segments", (a) => {
  const w = num(P(a, "width"), 4) / 2, h = num(P(a, "height"), 2) / 2, d = num(P(a, "depth"), 4) / 2, r = Math.min(num(P(a, "radius"), 0.3), Math.min(w, h, d) * 0.98), k = ci(P(a, "segments"), 3, 1, 8);
  const g = cubeGrid(k * 2), iw = w - r, ih = h - r, id = d - r;
  const v = g.v.map((p) => { const q = [p[0] * w, p[1] * h, p[2] * d], c = [Math.max(-iw, Math.min(iw, q[0])), Math.max(-ih, Math.min(ih, q[1])), Math.max(-id, Math.min(id, q[2]))], dv = sub(q, c), l = Math.hypot(...dv); return l > 1e-9 ? addv(c, mul(dv, r / l)) : q; });
  return fin(v, g.f, true); });
D("capsule", "radius,height,segments", (a) => { const R = num(P(a, "radius"), 0.8), H = num(P(a, "height"), 2), n = ci(P(a, "segments"), 16, 6, 48), m = Math.max(3, n >> 2), pr = [];
  for (let i = 0; i <= m; i++) { const t = -Math.PI / 2 + (Math.PI / 2) * i / m; pr.push([Math.max(0, R * Math.cos(t)), -H / 2 + R * Math.sin(t)]); }
  for (let i = 0; i <= m; i++) { const t = (Math.PI / 2) * i / m; pr.push([Math.max(0, R * Math.cos(t)), H / 2 + R * Math.sin(t)]); }
  return lathe(pr, n, true); });
D("hemisphere", "radius,segments", (a) => { const R = num(P(a, "radius"), 2), n = ci(P(a, "segments"), 20, 6, 48), m = Math.max(3, n >> 2), pr = [[0, 0]];
  for (let i = 0; i <= m; i++) { const t = (Math.PI / 2) * i / m; pr.push([R * Math.cos(t), R * Math.sin(t)]); } pr[pr.length - 1][0] = 0; return lathe(pr, n, true); });
D("ellipsoid", "rx,ry,rz,segments,rings", (a) => { const rx = num(P(a, "rx"), 2), ry = num(P(a, "ry"), 1), rz = num(P(a, "rz"), 1.5), n = ci(P(a, "segments"), 20, 6, 48), r = ci(P(a, "rings"), 10, 3, 32);
  return latlong(n, r, (ph, t) => [rx * Math.sin(ph) * Math.cos(t), ry * Math.cos(ph), rz * Math.sin(ph) * Math.sin(t)], true); });
D("superellipsoid", "rx,ry,rz,e1,e2,segments", (a) => { const rx = num(P(a, "rx"), 2), ry = num(P(a, "ry"), 1.5), rz = num(P(a, "rz"), 2), e1 = num(P(a, "e1"), 0.4), e2 = num(P(a, "e2"), 0.4), n = ci(P(a, "segments"), 24, 8, 48), r = Math.max(6, n >> 1);
  const sp = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e);
  return latlong(n, r, (ph, t) => { const c = Math.cos(ph), s = Math.sin(ph); return [rx * sp(s, e1) * sp(Math.cos(t), e2), ry * sp(c, e1), rz * sp(s, e1) * sp(Math.sin(t), e2)]; }, true); });
D("plane", "width,depth,segments_x,segments_z", (a) => { const w = num(P(a, "width"), 8), d = num(P(a, "depth"), 8), sx = ci(P(a, "segments_x"), 1, 1, 64), sz = ci(P(a, "segments_z"), 1, 1, 64), v = [], f = [];
  for (let i = 0; i <= sz; i++) for (let j = 0; j <= sx; j++) v.push([(j / sx - 0.5) * w, 0, (i / sz - 0.5) * d]);
  for (let i = 0; i < sz; i++) for (let j = 0; j < sx; j++) f.push([i * (sx + 1) + j, (i + 1) * (sx + 1) + j, (i + 1) * (sx + 1) + j + 1, i * (sx + 1) + j + 1]);
  return fin(v, f, false, false); });
D("disk", "radius,thickness,segments", (a) => polyPrism(circ(num(P(a, "radius"), 2), ci(P(a, "segments"), 32, 6, 64)), num(P(a, "thickness"), 0.2), XZ));
D("ring", "radius,inner_radius,thickness,segments", (a) => { const R = num(P(a, "radius"), 2), r = Math.min(num(P(a, "inner_radius"), R * 0.6), R * 0.98), n = ci(P(a, "segments"), 32, 6, 64); return annulusPrism(circ(R, n), circ(r, n), num(P(a, "thickness"), 0.3)); });
D("tube", "radius,inner_radius,height,segments", (a) => { const R = num(P(a, "radius"), 1), r = Math.min(num(P(a, "inner_radius"), R * 0.75), R * 0.98), n = ci(P(a, "segments"), 24, 6, 64); return annulusPrism(circ(R, n), circ(r, n), num(P(a, "height"), 4)); });
D("wedge", "width,height,depth", (a) => { const w = num(P(a, "width"), 4), h = num(P(a, "height"), 2), d = num(P(a, "depth"), 4); return polyPrism([[-d / 2, -h / 2], [d / 2, -h / 2], [-d / 2, h / 2]], w, ZY); });
D("gable", "width,height,depth", (a) => { const w = num(P(a, "width"), 6), h = num(P(a, "height"), 3), d = num(P(a, "depth"), 8); return polyPrism([[-w / 2, -h / 2], [w / 2, -h / 2], [0, h / 2]], d, XY); });
D("trapezoid", "top_width,bottom_width,height,depth", (a) => { const t = num(P(a, "top_width"), 2) / 2, b = num(P(a, "bottom_width"), 4) / 2, h = num(P(a, "height"), 2), d = num(P(a, "depth"), 3); return polyPrism([[-b, -h / 2], [b, -h / 2], [t, h / 2], [-t, h / 2]], d, XY); });
D("truncated_pyramid", "bottom_width,bottom_depth,top_width,top_depth,height", (a) => { const bw = num(P(a, "bottom_width"), 4) / 2, bd = num(P(a, "bottom_depth"), 4) / 2, tw = any(P(a, "top_width"), 2) / 2, td = any(P(a, "top_depth"), 2) / 2, h = num(P(a, "height"), 3) / 2, v = [];
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) v.push([x * bw, -h, z * bd]); for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) v.push([x * Math.max(tw, 0.001), h, z * Math.max(td, 0.001)]);
  return hull(v); });
D("stairs", "steps,width,step_height,step_depth", (a) => { const n = ci(P(a, "steps"), 6, 1, 64), w = num(P(a, "width"), 4), sh = num(P(a, "step_height"), 0.5), sd = num(P(a, "step_depth"), 0.8), pts = [[0, 0]];
  for (let i = 0; i < n; i++) { pts.push([i * sd, (i + 1) * sh]); pts.push([(i + 1) * sd, (i + 1) * sh]); } pts.push([n * sd, 0]);
  const m = polyPrism(pts.map((p) => [p[0] - (n * sd) / 2, p[1] - (n * sh) / 2]), w, ZY); return m; });
D("spiral_stairs", "steps,radius,inner_radius,step_height,turn", (a) => { const n = ci(P(a, "steps"), 16, 3, 48), R = num(P(a, "radius"), 3), r = Math.min(num(P(a, "inner_radius"), 0.5), R * 0.9), sh = num(P(a, "step_height"), 0.5), turn = any(P(a, "turn"), 360) * Math.PI / 180, parts = [];
  for (let i = 0; i < n; i++) { const a0 = turn * i / n, a1 = turn * (i + 1) / n, pol = [[r * Math.cos(a0), r * Math.sin(a0)], [R * Math.cos(a0), R * Math.sin(a0)], [R * Math.cos((a0 + a1) / 2), R * Math.sin((a0 + a1) / 2)], [R * Math.cos(a1), R * Math.sin(a1)], [r * Math.cos(a1), r * Math.sin(a1)]];
    const hh = (i + 1) * sh; parts.push(moveMesh(polyPrism(pol, hh, XZ), 0, hh / 2 - (n * sh) / 2, 0)); }
  return merge(parts); });
D("arch", "width,height,depth,thickness,segments", (a) => { const w = num(P(a, "width"), 6) / 2, H = num(P(a, "height"), 6), d = num(P(a, "depth"), 1.5), t = Math.min(num(P(a, "thickness"), 1), w * 0.8), n = ci(P(a, "segments"), 14, 4, 40), ir = w - t, hs = Math.max(0.1, H - ir - t);
  const pts = [[-w, 0], [-w, H], [w, H], [w, 0], [ir, 0], [ir, hs]]; for (let i = 1; i < n; i++) { const th = Math.PI * i / n; pts.push([ir * Math.cos(th), hs + ir * Math.sin(th)]); } pts.push([-ir, hs], [-ir, 0]);
  return polyPrism(pts.map((p) => [p[0], p[1] - H / 2]), d, XY); });
D("half_pipe", "radius,thickness,length,segments", (a) => { const R = num(P(a, "radius"), 3), t = Math.min(num(P(a, "thickness"), 0.5), R * 0.9), L = num(P(a, "length"), 6), n = ci(P(a, "segments"), 16, 4, 48), pts = [];
  for (let i = 0; i <= n; i++) { const th = Math.PI + Math.PI * i / n; pts.push([R * Math.cos(th), R * Math.sin(th)]); } for (let i = n; i >= 0; i--) { const th = Math.PI + Math.PI * i / n; pts.push([(R - t) * Math.cos(th), (R - t) * Math.sin(th)]); }
  return polyPrism(pts, L, XY); });
D("prism", "sides,radius,height", (a) => polyPrism(circ(num(P(a, "radius"), 2), ci(P(a, "sides"), 6, 3, 64), Math.PI / 2), num(P(a, "height"), 2), XZ));
D("star", "points,outer_radius,inner_radius,height", (a) => { const n = ci(P(a, "points"), 5, 3, 24), R = num(P(a, "outer_radius"), 2), r = num(P(a, "inner_radius"), R * 0.45), pts = [];
  for (let i = 0; i < n * 2; i++) { const rr = i % 2 ? r : R, th = Math.PI / 2 + Math.PI * i / n; pts.push([rr * Math.cos(th), rr * Math.sin(th)]); } return polyPrism(pts, num(P(a, "height"), 0.6), XZ); });
D("heart", "size,height", (a) => { const s = num(P(a, "size"), 3) / 34, pts = []; for (let i = 0; i < 48; i++) { const t = TAU * i / 48; pts.push([16 * Math.pow(Math.sin(t), 3) * s, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * s]); } return polyPrism(pts, num(P(a, "height"), 0.8), XZ); });
D("cross", "size,thickness,height", (a) => { const s = num(P(a, "size"), 4) / 2, t = Math.min(num(P(a, "thickness"), 1.2), s * 1.8) / 2; return polyPrism([[-t, -s], [t, -s], [t, -t], [s, -t], [s, t], [t, t], [t, s], [-t, s], [-t, t], [-s, t], [-s, -t], [-t, -t]], num(P(a, "height"), 0.8), XZ); });
D("arrow", "length,width,head_length,head_width,height", (a) => { const L = num(P(a, "length"), 6), w = num(P(a, "width"), 1) / 2, hl = Math.min(num(P(a, "head_length"), 2), L * 0.9), hw = num(P(a, "head_width"), 2.4) / 2, x0 = -L / 2, xs = L / 2 - hl;
  return polyPrism([[x0, -w], [xs, -w], [xs, -hw], [L / 2, 0], [xs, hw], [xs, w], [x0, w]], num(P(a, "height"), 0.6), XZ); });
D("gear", "teeth,outer_radius,root_radius,hole_radius,height", (a) => { const T = ci(P(a, "teeth"), 12, 4, 40), R = num(P(a, "outer_radius"), 2.5), r = Math.min(num(P(a, "root_radius"), R * 0.82), R * 0.97), hole = any(P(a, "hole_radius"), R * 0.3), pts = [];
  for (let i = 0; i < T; i++) { const b = TAU * i / T, s = TAU / T; for (const [f, rr] of [[0.05, r], [0.22, R * 0.98], [0.5, R * 0.98], [0.67, r]]) pts.push([rr * Math.cos(b + s * f), rr * Math.sin(b + s * f)]); }
  const h = num(P(a, "height"), 0.8); if (hole <= 0.01) return polyPrism(pts, h, XZ);
  const inner = pts.map((_, i) => [hole * Math.cos(TAU * i / pts.length), hole * Math.sin(TAU * i / pts.length)]); return annulusPrism(pts, inner, h); });
D("spring", "radius,tube,turns,height,segments", (a) => { const R = num(P(a, "radius"), 1.2), r = num(P(a, "tube"), 0.18), tu = num(P(a, "turns"), 6), H = num(P(a, "height"), 4), n = ci(P(a, "segments"), 14, 6, 32), steps = Math.min(220, Math.ceil(tu * n)), path = [];
  for (let i = 0; i <= steps; i++) { const t = (i / steps) * tu * TAU; path.push([R * Math.cos(t), -H / 2 + (H * i) / steps, R * Math.sin(t)]); } return sweep(path, circ(r, 8), null, false, true); });
D("torus_knot", "radius,tube,p,q,segments", (a) => { const R = num(P(a, "radius"), 1.6), r = num(P(a, "tube"), 0.3), p = ci(P(a, "p"), 2, 1, 7), q = ci(P(a, "q"), 3, 1, 9), n = ci(P(a, "segments"), 120, 24, 240), path = [];
  for (let i = 0; i < n; i++) { const t = TAU * i / n, rr = Math.cos(q * t) + 2; path.push([R * 0.5 * rr * Math.cos(p * t), R * 0.5 * rr * Math.sin(p * t), R * 0.5 * -Math.sin(q * t)]); }
  return sweep(path, circ(r, 8), null, true, true, (pt, T) => { const d = dot(pt, T); return sub(pt, mul(T, d)); }); });
const platonic = (name, pts) => D(name, "radius", (a) => { const R = num(P(a, "radius"), 1.5); return hull(pts.map((p) => mul(nrm(p), R))); });
platonic("tetrahedron", [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]]);
platonic("octahedron", [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);
{ const t = (1 + Math.sqrt(5)) / 2, ic = []; for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) { ic.push([0, s1, s2 * t], [s1, s2 * t, 0], [s2 * t, 0, s1]); } platonic("icosahedron", ic);
  const dd = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) dd.push([x, y, z]); for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) dd.push([0, s1 / t, s2 * t], [s1 / t, s2 * t, 0], [s2 * t, 0, s1 / t]); platonic("dodecahedron", dd); }
D("geosphere", "radius,detail", (a) => fin(...(() => { const g = geo(ci(P(a, "detail"), 2, 0, 3), num(P(a, "radius"), 1.5), true); return [g.v, g.f, true]; })()));
D("rounded_cylinder", "radius,height,bevel,segments", (a) => { const R = num(P(a, "radius"), 1.5), H = num(P(a, "height"), 2), b = Math.min(num(P(a, "bevel"), 0.25), R * 0.9, H * 0.45), n = ci(P(a, "segments"), 24, 6, 64), pr = [[0, -H / 2]];
  for (let i = 0; i <= 4; i++) { const t = -Math.PI / 2 + (Math.PI / 2) * i / 4; pr.push([R - b + b * Math.cos(t), -H / 2 + b + b * Math.sin(t)]); } for (let i = 0; i <= 4; i++) { const t = (Math.PI / 2) * i / 4; pr.push([R - b + b * Math.cos(t), H / 2 - b + b * Math.sin(t)]); } pr.push([0, H / 2]); return lathe(pr, n, false); });
D("tire", "radius,width,rim_radius,segments", (a) => { const R = num(P(a, "radius"), 1.1), W = num(P(a, "width"), 0.8), rr = Math.min(num(P(a, "rim_radius"), R * 0.6), R * 0.9), n = ci(P(a, "segments"), 28, 8, 64), sw = (R - rr), pr = [];
  const rounded = (cx, cy, hr, vr, t0, t1, m) => { for (let i = 0; i <= m; i++) { const t = t0 + (t1 - t0) * i / m; pr.push([cx + hr * Math.cos(t), cy + vr * Math.sin(t)]); } };
  // profile in (r,y), axis = Y. Loop: inner-bottom -> bottom shoulder -> tread -> top shoulder -> inner-top
  pr.push([rr, -W / 2 * 0.9]); rounded(R - sw * 0.35, -W / 2 + sw * 0.35, sw * 0.35, sw * 0.35, -Math.PI / 2 - 0.2, 0, 3); rounded(R - sw * 0.35, W / 2 - sw * 0.35, sw * 0.35, sw * 0.35, 0, Math.PI / 2 + 0.2, 3); pr.push([rr, W / 2 * 0.9]);
  return toAxisX(lathe(pr, n, true, true)); });
D("rim", "radius,width,spokes,segments", (a) => { const R = num(P(a, "radius"), 0.66), W = num(P(a, "width"), 0.6), sp = ci(P(a, "spokes"), 5, 0, 12), n = ci(P(a, "segments"), 28, 8, 64);
  const barrel = lathe([[R * 0.78, -W / 2], [R, -W / 2], [R, W / 2], [R * 0.78, W / 2]], n, true, true), hub = lathe([[0, -W * 0.45], [R * 0.2, -W * 0.45], [R * 0.2, W * 0.45], [0, W * 0.45]], 16, false), parts = [barrel, hub];
  for (let i = 0; i < sp; i++) { const th = TAU * i / sp, L = R * 0.62; const b = polyPrism([[-R * 0.05, 0], [R * 0.05, 0], [R * 0.045, L], [-R * 0.045, L]], W * 0.5, XY); parts.push(xform(b, (p) => { const x = p[0], y = p[1] + R * 0.1; return [x * Math.cos(th) - y * Math.sin(th), p[2], x * Math.sin(th) + y * Math.cos(th)]; })); }
  return toAxisX(merge(parts)); });
D("wheel", "radius,width,spokes,segments", (a) => { const R = num(P(a, "radius"), 1.1), W = num(P(a, "width"), 0.8); return merge([GEN.tire.fn({ radius: R, width: W, segments: P(a, "segments") }), GEN.rim.fn({ radius: R * 0.6, width: W * 0.7, spokes: P(a, "spokes"), segments: P(a, "segments") })]); });
D("rock", "radius,seed,roughness,detail", (a) => { const R = num(P(a, "radius"), 1.5), sd = ci(P(a, "seed"), 7, 1, 99999), ro = num(P(a, "roughness"), 0.35), g = geo(ci(P(a, "detail"), 2, 1, 3), 1, false);
  const v = g.v.map((p) => { const n = fbm(p[0] * 1.6 + 5, p[1] * 1.6 + p[2] * 1.3 + 9, sd, 3); return mul(p, R * (0.75 + ro * (n * 1.2 - 0.2)) * (1 - 0.15 * Math.abs(p[1]) * 0)); }); return fin(v.map((p) => [p[0] * 1.05, p[1] * 0.8, p[2]]), g.f, false); });
D("terrain", "size,resolution,height,seed,octaves", (a) => { const S = num(P(a, "size"), 20), N = ci(P(a, "resolution"), 24, 4, 64), Hh = num(P(a, "height"), 4), sd = ci(P(a, "seed"), 3, 1, 99999), oc = ci(P(a, "octaves"), 4, 1, 6), v = [], f = [];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) v.push([(j / N - 0.5) * S, fbm(j / N * 3, i / N * 3, sd, oc) * Hh, (i / N - 0.5) * S]);
  const B = v.length; for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) v.push([(j / N - 0.5) * S, -0.5, (i / N - 0.5) * S]);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const a0 = i * (N + 1) + j, b0 = a0 + 1, c0 = a0 + N + 1, d0 = c0 + 1; f.push([a0, c0, d0, b0]); f.push([B + a0, B + b0, B + d0, B + c0]); }
  const ring = (idxs) => { for (let k = 0; k < idxs.length - 1; k++) f.push([idxs[k], idxs[k + 1], B + idxs[k + 1], B + idxs[k]]); };
  const top = [], right = [], bot = [], left = []; for (let j = 0; j <= N; j++) top.push(j); for (let i = 0; i <= N; i++) right.push(i * (N + 1) + N); for (let j = N; j >= 0; j--) bot.push(N * (N + 1) + j); for (let i = N; i >= 0; i--) left.push(i * (N + 1));
  ring(top); ring(right); ring(bot); ring(left); return fin(v, f, true); });
D("column", "radius,height,segments", (a) => { const R = num(P(a, "radius"), 0.7), H = num(P(a, "height"), 6), n = ci(P(a, "segments"), 20, 6, 48), y0 = -H / 2, pr = [[0, y0], [R * 1.5, y0], [R * 1.5, y0 + H * 0.04], [R * 1.2, y0 + H * 0.06], [R * 1.05, y0 + H * 0.09], [R * 0.95, y0 + H * 0.2], [R * 0.9, y0 + H * 0.55], [R * 0.85, y0 + H * 0.88], [R * 1.1, y0 + H * 0.91], [R * 1.3, y0 + H * 0.94], [R * 1.5, y0 + H * 0.94], [R * 1.5, y0 + H], [0, y0 + H]]; return lathe(pr, n, true); });
const prof = (name, pts, d) => D(name, "scale,segments", (a) => { const s = num(P(a, "scale"), 1); return lathe(pts.map((p) => [p[0] * s, (p[1] - 0.5) * s]), ci(P(a, "segments"), 24, 6, 64), true); });
prof("bottle", [[0, 0], [0.38, 0], [0.42, 0.04], [0.42, 0.55], [0.34, 0.7], [0.14, 0.78], [0.13, 0.95], [0.17, 0.97], [0.17, 1], [0, 1]]);
prof("vase", [[0, 0], [0.32, 0], [0.4, 0.06], [0.55, 0.3], [0.5, 0.55], [0.28, 0.78], [0.26, 0.9], [0.4, 1], [0, 1]]);
prof("bowl", [[0, 0.3], [0.3, 0.3], [0.45, 0.4], [0.7, 0.65], [0.85, 1], [0.8, 1], [0.66, 0.68], [0.42, 0.45], [0, 0.4]]);
prof("goblet", [[0, 0], [0.4, 0], [0.4, 0.05], [0.07, 0.12], [0.06, 0.45], [0.35, 0.55], [0.5, 0.8], [0.48, 1], [0.44, 1], [0.44, 0.82], [0.3, 0.6], [0, 0.56]]);
D("lens", "radius,thickness,segments", (a) => { const R = num(P(a, "radius"), 1.5), t = num(P(a, "thickness"), 0.8) / 2, n = ci(P(a, "segments"), 28, 8, 64), pr = []; for (let i = 0; i <= 8; i++) { const r = R * i / 8; pr.push([r, -t * (1 - (r / R) ** 2)]); } for (let i = 7; i >= 0; i--) { const r = R * i / 8; pr.push([r, t * (1 - (r / R) ** 2)]); } pr[0][0] = 0; pr[pr.length - 1][0] = 0; return lathe(pr, n, true); });
D("gem", "radius,height,facets", (a) => { const R = num(P(a, "radius"), 1.2), H = num(P(a, "height"), 1.6), n = ci(P(a, "facets"), 8, 5, 16); return lathe([[0, -H * 0.6], [R, 0], [R * 0.62, H * 0.22], [0, H * 0.22]], n, false); });
D("chain_link", "length,width,tube", (a) => { const L = num(P(a, "length"), 3), W = num(P(a, "width"), 1.6), r = num(P(a, "tube"), 0.22), rad = W / 2, st = Math.max(0, L / 2 - rad), path = [];
  for (let i = 0; i < 16; i++) { const t = Math.PI * i / 16; path.push([rad * Math.cos(t), st + rad * Math.sin(t), 0]); } for (let i = 0; i < 16; i++) { const t = Math.PI + Math.PI * i / 16; path.push([rad * Math.cos(t), -st + rad * Math.sin(t), 0]); }
  return sweep(path, circ(r, 8), null, true, true, () => [0, 0, 1]); });
D("pipe_elbow", "radius,bend_radius,angle,segments", (a) => { const r = num(P(a, "radius"), 0.4), B = num(P(a, "bend_radius"), 1.6), ang = num(P(a, "angle"), 90) * Math.PI / 180, n = ci(P(a, "segments"), 16, 3, 48), path = [];
  for (let i = 0; i <= n; i++) { const t = ang * i / n; path.push([B - B * Math.cos(t), 0, -B * Math.sin(t)]); } return sweep(path, circ(r, 12), null, false, true, () => [0, 1, 0]); });
D("crescent", "radius,thickness,height", (a) => { const R = num(P(a, "radius"), 2), r = R * 0.8, d = R * 0.45, x0 = (d * d + R * R - r * r) / (2 * d), y0 = Math.sqrt(Math.max(0.001, R * R - x0 * x0)), th0 = Math.atan2(y0, x0), pts = [];
  for (let i = 0; i <= 20; i++) { const t = th0 + (TAU - 2 * th0) * i / 20; pts.push([R * Math.cos(t), R * Math.sin(t)]); } const ps1 = Math.atan2(y0, x0 - d);
  for (let i = 1; i < 20; i++) { const ps = TAU - ps1 - (TAU - 2 * ps1) * i / 20; pts.push([d + r * Math.cos(ps), r * Math.sin(ps)]); } return polyPrism(pts, num(P(a, "height"), 0.6), XZ); });
D("wing", "chord,span,thickness,taper,sweep", (a) => { const c = num(P(a, "chord"), 3), s = num(P(a, "span"), 8), t = num(P(a, "thickness"), 0.12), tp = num(P(a, "taper"), 0.6), sw = any(P(a, "sweep"), 0.8), rings = [], m = 10;
  const af = (k) => { const pts = []; for (let i = 0; i <= m; i++) { const x = (i / m); pts.push([x, 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4)]); } for (let i = m - 1; i >= 1; i--) { const x = i / m; pts.push([x, -5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4)]); } return pts; };
  const base = af(); for (let k = 0; k < 4; k++) { const u = k / 3, ch = c * (1 - (1 - tp) * u); rings.push(base.map((p) => [(p[0] - 0.3) * ch + sw * u * s * 0.5, p[1] * ch, -s / 2 + s * u])); } return loft(rings, false); });
D("propeller", "blades,radius,hub_radius", (a) => { const nb = ci(P(a, "blades"), 3, 2, 8), R = num(P(a, "radius"), 2), hr = num(P(a, "hub_radius"), R * 0.14), parts = [lathe([[0, -hr * 0.9], [hr, -hr * 0.6], [hr, hr * 0.9], [0, hr * 1.3]], 14, true)];
  for (let i = 0; i < nb; i++) { const th = TAU * i / nb; const bl = loft([[[-0.12 * R, 0, 0], [0.12 * R, 0, 0], [0.12 * R, 0.03 * R, 0], [-0.12 * R, 0.03 * R, 0]], [[-0.1 * R, 0.04 * R, R * 0.5], [0.1 * R, -0.03 * R, R * 0.5], [0.1 * R, 0, R * 0.5], [-0.1 * R, 0.07 * R, R * 0.5]], [[-0.04 * R, 0.07 * R, R], [0.05 * R, -0.01 * R, R], [0.05 * R, 0.01 * R, R], [-0.04 * R, 0.09 * R, R]]], false);
    parts.push(xform(bl, (p) => { const x = p[0], z = p[2]; return [x * Math.cos(th) + z * Math.sin(th), p[1], -x * Math.sin(th) + z * Math.cos(th)]; })); } return merge(parts); });

/* original kinds kept for compatibility (handled by mesh.ts): sphere, cylinder, cone, pyramid, torus, grid */
export const KINDS = Object.keys(GEN);
export const KIND_PARAMS = Object.fromEntries(KINDS.map((k) => [k, GEN[k].params]));
export function make(kind, a) {
  if (!GEN[kind]) throw new Error("unknown shape: " + kind);
  const m = GEN[kind].fn(a || {});
  const smooth = a && typeof a.smooth === "boolean" ? a.smooth : m.s;
  return { v: m.v, f: m.f, s: smooth };
}

/* ---------- materials (PBR) ---------- */
export const PBR = {
  car_paint: { metalness: 0.65, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05 },
  matte: { metalness: 0, roughness: 0.95 }, plastic: { metalness: 0, roughness: 0.45 }, rubber: { metalness: 0, roughness: 0.92 },
  chrome: { metalness: 1, roughness: 0.08 }, steel: { metalness: 0.9, roughness: 0.38 }, aluminum: { metalness: 1, roughness: 0.3 }, gold: { metalness: 1, roughness: 0.22 },
  glass: { metalness: 0.1, roughness: 0.03, opacity: 0.42 }, mirror: { metalness: 1, roughness: 0.02 },
  emissive_white: { metalness: 0, roughness: 0.2, emissive: "#ffffff", emissiveIntensity: 2.2 }, emissive_red: { metalness: 0, roughness: 0.3, emissive: "#ff1a1a", emissiveIntensity: 2 },
  emissive_orange: { metalness: 0, roughness: 0.3, emissive: "#ff8a1a", emissiveIntensity: 2 }, neon: { metalness: 0, roughness: 0.3, emissive: "#ffffff", emissiveIntensity: 1.6 },
  wood: { metalness: 0, roughness: 0.7 }, leather: { metalness: 0, roughness: 0.55 }, concrete: { metalness: 0, roughness: 0.98 }, ceramic: { metalness: 0, roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.1 },
};
const lerp = (a, b, t) => a + (b - a) * t;
function interp(tab, u) { // piecewise smooth interpolation on [[u,y]...]
  if (u <= tab[0][0]) return tab[0][1]; if (u >= tab[tab.length - 1][0]) return tab[tab.length - 1][1];
  for (let i = 0; i < tab.length - 1; i++) if (u <= tab[i + 1][0]) { const t = (u - tab[i][0]) / (tab[i + 1][0] - tab[i][0]), s = t * t * (3 - 2 * t); return lerp(tab[i][1], tab[i + 1][1], s); }
  return tab[tab.length - 1][1];
}
function ring(hw, yb, yt, M, tumble, boxy) {
  const hh = Math.max(0.05, (yt - yb) / 2), ym = (yt + yb) / 2, pts = [];
  for (let k = 0; k < M; k++) { const ph = TAU * k / M, c = Math.cos(ph), s = Math.sin(ph); const sp = (x) => Math.sign(x) * Math.pow(Math.abs(x), 2 / boxy);
    let x = hw * sp(c), y = ym + hh * sp(s); const up = Math.max(0, (y - ym) / hh); x *= 1 - tumble * up; pts.push([x, y]); }
  return pts;
}
export function triCount(m) { return m.f.reduce((s, q) => s + Math.max(0, q.length - 2), 0); }
/** closed-mesh sanity test: every directed edge used once and its reverse once; positive volume. */
export function check(m) {
  const d = new Map(); let bad = 0;
  m.f.forEach((q) => { for (let k = 0; k < q.length; k++) { const a = q[k], b = q[(k + 1) % q.length]; d.set(a + ">" + b, (d.get(a + ">" + b) || 0) + 1); } });
  for (const [k, n] of d) { const [a, b] = k.split(">"); if (n !== 1 || d.get(b + ">" + a) !== 1) bad++; }
  return { badEdges: bad, volume: volume(m.v, m.f), tris: triCount(m), verts: m.v.length };
}
