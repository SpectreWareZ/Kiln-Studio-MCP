// worker/manifold.js
async function loadManifold() {
}
function manifoldBool() {
  return null;
}

// worker/mesh.ts
var MAXV = 5e3;
var MAXF = 1e4;
var TAU = Math.PI * 2;
var isNum = (x) => typeof x === "number" && isFinite(x);
var num = (x, d) => isNum(x) && x > 0 ? x : d;
var clampInt = (x, d, lo, hi) => {
  const n = isNum(x) ? Math.floor(x) : d;
  return Math.max(lo, Math.min(hi, n));
};
var r3 = (x) => Math.round(x * 1e3) / 1e3;
function cleanMesh(vertices, faces, smooth2) {
  if (!Array.isArray(vertices) || !Array.isArray(faces)) throw new Error("vertices and faces must be arrays");
  if (vertices.length < 3 || vertices.length > MAXV) throw new Error(`need 3 to ${MAXV} vertices`);
  if (faces.length < 1 || faces.length > MAXF) throw new Error(`need 1 to ${MAXF} faces`);
  const v = vertices.map((p) => {
    if (!Array.isArray(p) || p.length !== 3 || !p.every((x) => isNum(x) && Math.abs(x) <= 1e4)) {
      throw new Error("every vertex must be [x,y,z] numbers (max 10000 studs)");
    }
    return p.map(r3);
  });
  const f = faces.map((q) => {
    if (!Array.isArray(q) || q.length < 3 || q.length > 16 || !q.every((i) => Number.isInteger(i) && i >= 0 && i < v.length)) {
      throw new Error("every face must be 3 to 16 valid vertex indices (0-based)");
    }
    return q;
  });
  return { v, f, s: !!smooth2 };
}
function earClip(p) {
  const n = p.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const idx = [...Array(n).keys()];
  if (area < 0) idx.reverse();
  const cross3 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (q, a, b, c) => cross3(a, b, q) >= 0 && cross3(b, c, q) >= 0 && cross3(c, a, q) >= 0;
  const out2 = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 2e3) {
    let cut2 = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cross3(p[a], p[b], p[c]) <= 1e-12) continue;
      let ok = true;
      for (const q of idx) {
        if (q === a || q === b || q === c) continue;
        if (inTri(p[q], p[a], p[b], p[c])) {
          ok = false;
          break;
        }
      }
      if (ok) {
        out2.push([a, b, c]);
        idx.splice(i, 1);
        cut2 = true;
        break;
      }
    }
    if (!cut2) break;
  }
  if (idx.length === 3) out2.push([idx[0], idx[1], idx[2]]);
  return out2;
}
function frustum(n, rb, rt, h, phase, smooth2) {
  const v = [], f = [];
  const ring = (r, y) => {
    const s = v.length;
    for (let j = 0; j < n; j++) {
      const t = phase + TAU * j / n;
      v.push([r * Math.cos(t), y, r * Math.sin(t)]);
    }
    return s;
  };
  const b = ring(rb, -h / 2);
  if (rt > 1e-6) {
    const t = ring(rt, h / 2);
    for (let j = 0; j < n; j++) f.push([b + j, b + (j + 1) % n, t + (j + 1) % n, t + j]);
    f.push([...Array(n).keys()].map((j) => t + j).reverse());
  } else {
    const apex = v.length;
    v.push([0, h / 2, 0]);
    for (let j = 0; j < n; j++) f.push([b + j, b + (j + 1) % n, apex]);
  }
  f.push([...Array(n).keys()].map((j) => b + j));
  return { v: v.map((p) => p.map(r3)), f, s: smooth2 };
}
function primitive(kind, a) {
  const n = clampInt(a.segments, 16, 3, 64);
  if (kind === "sphere") {
    const R = num(a.radius, 1), rings = clampInt(a.rings, Math.max(2, Math.round(n / 2)), 2, 32);
    const v = [[0, R, 0]], f = [];
    for (let i = 1; i < rings; i++) {
      const ph = Math.PI * i / rings;
      for (let j = 0; j < n; j++) {
        const t = TAU * j / n;
        v.push([R * Math.sin(ph) * Math.cos(t), R * Math.cos(ph), R * Math.sin(ph) * Math.sin(t)]);
      }
    }
    v.push([0, -R, 0]);
    const bot = v.length - 1;
    for (let j = 0; j < n; j++) f.push([0, 1 + j, 1 + (j + 1) % n]);
    for (let i = 0; i < rings - 2; i++) for (let j = 0; j < n; j++) {
      const a0 = 1 + i * n + j, b0 = 1 + i * n + (j + 1) % n, c0 = 1 + (i + 1) * n + j, d0 = 1 + (i + 1) * n + (j + 1) % n;
      f.push([a0, c0, d0, b0]);
    }
    const last = 1 + (rings - 2) * n;
    for (let j = 0; j < n; j++) f.push([bot, last + (j + 1) % n, last + j]);
    return { v: v.map((p) => p.map(r3)), f, s: a.smooth !== false };
  }
  if (kind === "cylinder") {
    const r = num(a.radius, 1);
    return frustum(n, num(a.radius_bottom, r), isNum(a.radius_top) && a.radius_top >= 0 ? a.radius_top : r, num(a.height, 2), 0, !!a.smooth);
  }
  if (kind === "cone") return frustum(n, num(a.radius, 1), 0, num(a.height, 2), 0, !!a.smooth);
  if (kind === "pyramid") {
    const base = num(a.base, 2);
    return frustum(4, base / Math.SQRT2, 0, num(a.height, 2), Math.PI / 4, false);
  }
  if (kind === "torus") {
    const R = num(a.radius, 1.5), r = num(a.tube, 0.4), m = clampInt(a.tube_segments, 12, 3, 32);
    const v = [], f = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const t = TAU * i / n, p = TAU * j / m;
      v.push([(R + r * Math.cos(p)) * Math.cos(t), r * Math.sin(p), (R + r * Math.cos(p)) * Math.sin(t)]);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const i2 = (i + 1) % n, j2 = (j + 1) % m;
      f.push([i * m + j, i2 * m + j, i2 * m + j2, i * m + j2]);
    }
    return { v: v.map((p) => p.map(r3)), f, s: a.smooth !== false };
  }
  if (kind === "grid") {
    const H = a.heights;
    if (!Array.isArray(H) || H.length < 2 || H.length > 64 || !Array.isArray(H[0]) || H[0].length < 2 || H[0].length > 64) throw new Error("heights must be a 2D array, 2x2 up to 64x64");
    const rows = H.length, cols = H[0].length;
    if (!H.every((r) => Array.isArray(r) && r.length === cols && r.every(isNum))) throw new Error("heights rows must all have the same length and be numbers");
    const sx = num(a.width, 10), sz = num(a.depth, 10);
    const v = [], f = [];
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) v.push([r3((j / (cols - 1) - 0.5) * sx), r3(H[i][j]), r3((i / (rows - 1) - 0.5) * sz)]);
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) f.push([i * cols + j, (i + 1) * cols + j, (i + 1) * cols + j + 1, i * cols + j + 1]);
    return { v, f, s: a.smooth !== false };
  }
  throw new Error("unknown kind: " + kind);
}
function lathe(profile, a) {
  if (!Array.isArray(profile) || profile.length < 2 || profile.length > 64) throw new Error("profile needs 2 to 64 points [radius, y]");
  if (!profile.every((p) => Array.isArray(p) && p.length === 2 && isNum(p[0]) && isNum(p[1]) && p[0] >= 0)) throw new Error("profile points must be [radius>=0, y]");
  const n = clampInt(a.segments, 16, 3, 64);
  const v = [], f = [], rows = [];
  for (const [r, y] of profile) {
    if (r < 1e-6) {
      rows.push([v.length]);
      v.push([0, r3(y), 0]);
    } else {
      const row = [];
      for (let j = 0; j < n; j++) {
        const t = TAU * j / n;
        row.push(v.length);
        v.push([r3(r * Math.cos(t)), r3(y), r3(r * Math.sin(t))]);
      }
      rows.push(row);
    }
  }
  for (let k = 0; k < rows.length - 1; k++) {
    const A = rows[k], B = rows[k + 1];
    if (A.length === 1 && B.length === 1) continue;
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n;
      if (A.length === 1) f.push([A[0], B[j2], B[j]]);
      else if (B.length === 1) f.push([A[j], A[j2], B[0]]);
      else f.push([A[j], A[j2], B[j2], B[j]]);
    }
  }
  if (f.length < 1 || v.length < 3) throw new Error("profile produced no surface");
  return { v, f, s: a.smooth !== false };
}
function extrude(polygon, height) {
  if (!Array.isArray(polygon) || polygon.length < 3 || polygon.length > 64) throw new Error("polygon needs 3 to 64 points [x,z]");
  if (!polygon.every((p) => Array.isArray(p) && p.length === 2 && isNum(p[0]) && isNum(p[1]))) throw new Error("polygon points must be [x,z]");
  const h = num(height, 2), n = polygon.length;
  const v = [], f = [];
  polygon.forEach((p) => v.push([r3(p[0]), -h / 2, r3(p[1])]));
  polygon.forEach((p) => v.push([r3(p[0]), h / 2, r3(p[1])]));
  for (let i = 0; i < n; i++) f.push([i, (i + 1) % n, n + (i + 1) % n, n + i]);
  const tris = earClip(polygon);
  if (!tris.length) throw new Error("polygon must be a simple (non self-crossing) outline");
  tris.forEach((t) => {
    f.push([t[0], t[2], t[1]]);
    f.push([n + t[0], n + t[1], n + t[2]]);
  });
  return { v, f, s: false };
}

// worker/shapes.js
var TAU2 = Math.PI * 2;
var isNum2 = (x) => typeof x === "number" && isFinite(x);
var num2 = (x, d) => isNum2(x) && x > 0 ? x : d;
var any = (x, d) => isNum2(x) ? x : d;
var ci = (x, d, lo, hi) => Math.max(lo, Math.min(hi, isNum2(x) ? Math.floor(x) : d));
var r32 = (x) => Math.round(x * 1e3) / 1e3;
var P = (a, k) => a && a.params && a.params[k] !== void 0 ? a.params[k] : a ? a[k] : void 0;
function triOf(f) {
  const o = [];
  for (const q of f) for (let k = 1; k < q.length - 1; k++) o.push([q[0], q[k], q[k + 1]]);
  return o;
}
function volume(v, f) {
  let s = 0;
  for (const t of triOf(f)) {
    const a = v[t[0]], b = v[t[1]], c = v[t[2]];
    s += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return s / 6;
}
function orient(m) {
  const f = m.f.map((q) => q.slice()), E = /* @__PURE__ */ new Map();
  f.forEach((q, i) => {
    for (let k = 0; k < q.length; k++) {
      const a = q[k], b = q[(k + 1) % q.length], key = a < b ? a + "_" + b : b + "_" + a;
      (E.get(key) || E.set(key, []).get(key)).push([i, a, b]);
    }
  });
  const seen = new Array(f.length).fill(false);
  for (let s = 0; s < f.length; s++) {
    if (seen[s]) continue;
    seen[s] = true;
    const st = [s];
    while (st.length) {
      const i = st.pop(), q = f[i];
      for (let k = 0; k < q.length; k++) {
        const a = q[k], b = q[(k + 1) % q.length], key = a < b ? a + "_" + b : b + "_" + a;
        for (const e of E.get(key)) {
          const j = e[0];
          if (j === i || seen[j]) continue;
          const fj = f[j];
          let same = false;
          for (let t = 0; t < fj.length; t++) if (fj[t] === a && fj[(t + 1) % fj.length] === b) same = true;
          if (same) {
            fj.reverse();
          }
          seen[j] = true;
          st.push(j);
        }
      }
    }
  }
  if (volume(m.v, f) < 0) f.forEach((q) => q.reverse());
  return { v: m.v, f, s: m.s };
}
function fin(v, f, s, closed = true) {
  const m = { v: v.map((p) => [r32(p[0]), r32(p[1]), r32(p[2])]), f, s: !!s };
  return closed ? orient(m) : m;
}
function merge(list, smooth2) {
  const v = [], f = [];
  for (const m of list) {
    const o = m._o ? m : orient(m);
    const base = v.length;
    o.v.forEach((p) => v.push(p));
    o.f.forEach((q) => f.push(q.map((i) => i + base)));
  }
  return { v, f, s: !!smooth2 };
}
function xform(m, fn) {
  return { v: m.v.map((p) => fn(p).map(r32)), f: m.f, s: m.s };
}
function moveMesh(m, dx, dy, dz) {
  return xform(m, (p) => [p[0] + dx, p[1] + dy, p[2] + dz]);
}
function toAxisX(m) {
  return xform(m, (p) => [p[1], -p[0], p[2]]);
}
function earClip2(p) {
  const n = p.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const idx = [...Array(n).keys()];
  if (area < 0) idx.reverse();
  const cross3 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (q, a, b, c) => cross3(a, b, q) >= -1e-12 && cross3(b, c, q) >= -1e-12 && cross3(c, a, q) >= -1e-12;
  const out2 = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 4e3) {
    let cut2 = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cross3(p[a], p[b], p[c]) <= 1e-12) continue;
      let ok = true;
      for (const q of idx) {
        if (q === a || q === b || q === c) continue;
        if (inTri(p[q], p[a], p[b], p[c])) {
          ok = false;
          break;
        }
      }
      if (ok) {
        out2.push([a, b, c]);
        idx.splice(i, 1);
        cut2 = true;
        break;
      }
    }
    if (!cut2) break;
  }
  if (idx.length === 3) out2.push([idx[0], idx[1], idx[2]]);
  return out2;
}
function polyPrism(poly, h, map) {
  const n = poly.length, v = [], f = [];
  poly.forEach((p) => v.push(map(p[0], p[1], -h / 2)));
  poly.forEach((p) => v.push(map(p[0], p[1], h / 2)));
  for (let i = 0; i < n; i++) f.push([i, (i + 1) % n, n + (i + 1) % n, n + i]);
  const tris = earClip2(poly);
  tris.forEach((t) => {
    f.push([t[0], t[2], t[1]]);
    f.push([n + t[0], n + t[1], n + t[2]]);
  });
  return fin(v, f, false);
}
var XZ = (a, b, c) => [a, c, b];
var ZY = (a, b, c) => [c, b, a];
var XY = (a, b, c) => [a, b, c];
function annulusPrism(outer, inner, h) {
  const M = outer.length, v = [], f = [];
  outer.forEach((p) => v.push([p[0], -h / 2, p[1]]));
  outer.forEach((p) => v.push([p[0], h / 2, p[1]]));
  inner.forEach((p) => v.push([p[0], -h / 2, p[1]]));
  inner.forEach((p) => v.push([p[0], h / 2, p[1]]));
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
var circ = (r, n, ph = 0) => Array.from({ length: n }, (_, j) => [r * Math.cos(ph + TAU2 * j / n), r * Math.sin(ph + TAU2 * j / n)]);
function lathe2(profile, n, smooth2 = true, loop = false, caps = true) {
  const v = [], f = [], rows = [];
  for (const [r, y] of profile) {
    if (r < 1e-6) {
      rows.push([v.length]);
      v.push([0, y, 0]);
    } else {
      const row = [];
      for (let j = 0; j < n; j++) {
        const t = TAU2 * j / n;
        row.push(v.length);
        v.push([r * Math.cos(t), y, r * Math.sin(t)]);
      }
      rows.push(row);
    }
  }
  const link = (A, B) => {
    if (A.length === 1 && B.length === 1) return;
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n;
      if (A.length === 1) f.push([A[0], B[j2], B[j]]);
      else if (B.length === 1) f.push([A[j], A[j2], B[0]]);
      else f.push([A[j], A[j2], B[j2], B[j]]);
    }
  };
  for (let k = 0; k < rows.length - 1; k++) link(rows[k], rows[k + 1]);
  if (loop) link(rows[rows.length - 1], rows[0]);
  else if (caps) {
    if (rows[0].length > 1) f.push(rows[0].slice().reverse());
    if (rows[rows.length - 1].length > 1) f.push(rows[rows.length - 1].slice());
  }
  return fin(v, f, smooth2);
}
function loft(rings, smooth2 = false, closedPath = false, caps = true) {
  const M = rings[0].length, v = [], f = [];
  rings.forEach((r) => r.forEach((p) => v.push(p)));
  const K = rings.length;
  for (let i = 0; i < K - (closedPath ? 0 : 1); i++) {
    const A = i * M, B = (i + 1) % K * M;
    for (let j = 0; j < M; j++) {
      const j2 = (j + 1) % M;
      f.push([A + j, A + j2, B + j2, B + j]);
    }
  }
  if (!closedPath && caps) {
    f.push([...Array(M).keys()].reverse());
    f.push([...Array(M).keys()].map((j) => (K - 1) * M + j));
  }
  return fin(v, f, smooth2);
}
var sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
var addv = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
var mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
var dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
var crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
var nrm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
function sweep(path, profile, scales, closedPath = false, smooth2 = true, frame = null) {
  const n = path.length, rings = [];
  let ref = null, Tprev = null, N = null;
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
    let T = closedPath ? nrm(sub(path[(i + 1) % n], path[(i + n - 1) % n])) : nrm(sub(b, a));
    let Nn, B;
    if (frame) {
      Nn = nrm(frame(path[i], T, i));
      B = nrm(crs(T, Nn));
      Nn = crs(B, T);
    } else {
      if (!N) {
        ref = Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        B = nrm(crs(T, ref));
        N = crs(B, T);
        Nn = N;
      } else {
        const k = dot(Tprev, T);
        let Nt = sub(N, mul(T, dot(N, T)));
        if (Math.hypot(...Nt) < 1e-6) Nt = N;
        Nn = nrm(Nt);
        B = nrm(crs(T, Nn));
        Nn = crs(B, T);
        N = Nn;
        void k;
      }
    }
    Tprev = T;
    N = Nn;
    const sc = scales ? scales[i] : 1;
    rings.push(profile.map((q) => addv(path[i], addv(mul(Nn, q[0] * sc), mul(B, q[1] * sc)))));
  }
  return loft(rings, smooth2, closedPath, true);
}
function hullFaces(pts) {
  const n = pts.length, faces = [], planes = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const nm = crs(sub(pts[j], pts[i]), sub(pts[k], pts[i]));
    const l = Math.hypot(...nm);
    if (l < 1e-9) continue;
    const nn = mul(nm, 1 / l), d = dot(nn, pts[i]);
    let pos2 = 0, neg = 0;
    for (let q = 0; q < n; q++) {
      const s = dot(nn, pts[q]) - d;
      if (s > 1e-6) pos2++;
      else if (s < -1e-6) neg++;
    }
    if (pos2 && neg) continue;
    const sg = pos2 ? -1 : 1, N = mul(nn, sg), D2 = d * sg;
    if (planes.some((p) => dot(p[0], N) > 0.999 && Math.abs(p[1] - D2) < 1e-5)) continue;
    planes.push([N, D2]);
    const on = [];
    for (let q = 0; q < n; q++) if (Math.abs(dot(N, pts[q]) - D2) < 1e-6) on.push(q);
    const c = on.reduce((s, q) => addv(s, pts[q]), [0, 0, 0]).map((x) => x / on.length);
    const u = nrm(sub(pts[on[0]], c)), w = crs(N, u);
    on.sort((a, b) => Math.atan2(dot(sub(pts[a], c), w), dot(sub(pts[a], c), u)) - Math.atan2(dot(sub(pts[b], c), w), dot(sub(pts[b], c), u)));
    faces.push(on);
  }
  return faces;
}
function hull(pts, smooth2 = false) {
  return fin(pts, hullFaces(pts), smooth2);
}
function hash2(x, y, seed) {
  let h = x * 374761393 + y * 668265263 + seed * 1442695041 | 0;
  h = (h ^ h >>> 13) * 1274126177 | 0;
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}
function vnoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
}
function fbm(x, y, seed, oct) {
  let s = 0, amp = 0.5, fr = 1, tot = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * vnoise(x * fr, y * fr, seed + i * 17);
    tot += amp;
    amp /= 2;
    fr *= 2;
  }
  return s / tot;
}
function latlong(n, rings, fn, smooth2) {
  const v = [fn(0, 0)], f = [];
  for (let i = 1; i < rings; i++) for (let j = 0; j < n; j++) v.push(fn(Math.PI * i / rings, TAU2 * j / n));
  v.push(fn(Math.PI, 0));
  const bot = v.length - 1;
  for (let j = 0; j < n; j++) f.push([0, 1 + j, 1 + (j + 1) % n]);
  for (let i = 0; i < rings - 2; i++) for (let j = 0; j < n; j++) {
    const a = 1 + i * n + j, b = 1 + i * n + (j + 1) % n, c = 1 + (i + 1) * n + j, d = 1 + (i + 1) * n + (j + 1) % n;
    f.push([a, c, d, b]);
  }
  const last = 1 + (rings - 2) * n;
  for (let j = 0; j < n; j++) f.push([bot, last + (j + 1) % n, last + j]);
  return fin(v, f, smooth2);
}
function geo(detail, R, smooth2) {
  const t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(nrm);
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let d = 0; d < detail; d++) {
    const cache = /* @__PURE__ */ new Map(), mid = (a, b) => {
      const k = a < b ? a + "_" + b : b + "_" + a;
      if (cache.has(k)) return cache.get(k);
      V.push(nrm(mul(addv(V[a], V[b]), 0.5)));
      cache.set(k, V.length - 1);
      return V.length - 1;
    };
    const NF = [];
    for (const [a, b, c] of F) {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      NF.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    F = NF;
  }
  return { v: V.map((p) => mul(p, R)), f: F, s: smooth2 };
}
function cubeGrid(N) {
  const v = [], f = [], map = /* @__PURE__ */ new Map();
  const id = (p) => {
    const k = p.map((x) => Math.round(x * 1e6)).join(",");
    if (map.has(k)) return map.get(k);
    v.push(p);
    map.set(k, v.length - 1);
    return v.length - 1;
  };
  const faces = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
  for (const [n0, u, w] of faces) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const P0 = (a, b) => {
      const s = a / N * 2 - 1, t = b / N * 2 - 1;
      return [n0[0] + u[0] * s + w[0] * t, n0[1] + u[1] * s + w[1] * t, n0[2] + u[2] * s + w[2] * t];
    };
    f.push([id(P0(i, j)), id(P0(i + 1, j)), id(P0(i + 1, j + 1)), id(P0(i, j + 1))]);
  }
  return { v, f };
}
var GEN = {};
var D = (name, params, fn) => {
  GEN[name] = { params, fn };
};
D("box", "width,height,depth", (a) => {
  const w = num2(P(a, "width"), 4) / 2, h = num2(P(a, "height"), 2) / 2, d = num2(P(a, "depth"), 4) / 2;
  const v = [];
  for (const x of [-w, w]) for (const y of [-h, h]) for (const z of [-d, d]) v.push([x, y, z]);
  return hull(v);
});
D("rounded_box", "width,height,depth,radius,segments", (a) => {
  const w = num2(P(a, "width"), 4) / 2, h = num2(P(a, "height"), 2) / 2, d = num2(P(a, "depth"), 4) / 2, r = Math.min(num2(P(a, "radius"), 0.3), Math.min(w, h, d) * 0.98), k = ci(P(a, "segments"), 3, 1, 8);
  const g = cubeGrid(k * 2), iw = w - r, ih = h - r, id = d - r;
  const v = g.v.map((p) => {
    const q = [p[0] * w, p[1] * h, p[2] * d], c = [Math.max(-iw, Math.min(iw, q[0])), Math.max(-ih, Math.min(ih, q[1])), Math.max(-id, Math.min(id, q[2]))], dv = sub(q, c), l = Math.hypot(...dv);
    return l > 1e-9 ? addv(c, mul(dv, r / l)) : q;
  });
  return fin(v, g.f, true);
});
D("capsule", "radius,height,segments", (a) => {
  const R = num2(P(a, "radius"), 0.8), H = num2(P(a, "height"), 2), n = ci(P(a, "segments"), 16, 6, 48), m = Math.max(3, n >> 2), pr = [];
  for (let i = 0; i <= m; i++) {
    const t = -Math.PI / 2 + Math.PI / 2 * i / m;
    pr.push([Math.max(0, R * Math.cos(t)), -H / 2 + R * Math.sin(t)]);
  }
  for (let i = 0; i <= m; i++) {
    const t = Math.PI / 2 * i / m;
    pr.push([Math.max(0, R * Math.cos(t)), H / 2 + R * Math.sin(t)]);
  }
  return lathe2(pr, n, true);
});
D("hemisphere", "radius,segments", (a) => {
  const R = num2(P(a, "radius"), 2), n = ci(P(a, "segments"), 20, 6, 48), m = Math.max(3, n >> 2), pr = [[0, 0]];
  for (let i = 0; i <= m; i++) {
    const t = Math.PI / 2 * i / m;
    pr.push([R * Math.cos(t), R * Math.sin(t)]);
  }
  pr[pr.length - 1][0] = 0;
  return lathe2(pr, n, true);
});
D("ellipsoid", "rx,ry,rz,segments,rings", (a) => {
  const rx = num2(P(a, "rx"), 2), ry = num2(P(a, "ry"), 1), rz = num2(P(a, "rz"), 1.5), n = ci(P(a, "segments"), 20, 6, 48), r = ci(P(a, "rings"), 10, 3, 32);
  return latlong(n, r, (ph, t) => [rx * Math.sin(ph) * Math.cos(t), ry * Math.cos(ph), rz * Math.sin(ph) * Math.sin(t)], true);
});
D("superellipsoid", "rx,ry,rz,e1,e2,segments", (a) => {
  const rx = num2(P(a, "rx"), 2), ry = num2(P(a, "ry"), 1.5), rz = num2(P(a, "rz"), 2), e1 = num2(P(a, "e1"), 0.4), e2 = num2(P(a, "e2"), 0.4), n = ci(P(a, "segments"), 24, 8, 48), r = Math.max(6, n >> 1);
  const sp = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e);
  return latlong(n, r, (ph, t) => {
    const c = Math.cos(ph), s = Math.sin(ph);
    return [rx * sp(s, e1) * sp(Math.cos(t), e2), ry * sp(c, e1), rz * sp(s, e1) * sp(Math.sin(t), e2)];
  }, true);
});
D("plane", "width,depth,segments_x,segments_z", (a) => {
  const w = num2(P(a, "width"), 8), d = num2(P(a, "depth"), 8), sx = ci(P(a, "segments_x"), 1, 1, 64), sz = ci(P(a, "segments_z"), 1, 1, 64), v = [], f = [];
  for (let i = 0; i <= sz; i++) for (let j = 0; j <= sx; j++) v.push([(j / sx - 0.5) * w, 0, (i / sz - 0.5) * d]);
  for (let i = 0; i < sz; i++) for (let j = 0; j < sx; j++) f.push([i * (sx + 1) + j, (i + 1) * (sx + 1) + j, (i + 1) * (sx + 1) + j + 1, i * (sx + 1) + j + 1]);
  return fin(v, f, false, false);
});
D("disk", "radius,thickness,segments", (a) => polyPrism(circ(num2(P(a, "radius"), 2), ci(P(a, "segments"), 32, 6, 64)), num2(P(a, "thickness"), 0.2), XZ));
D("ring", "radius,inner_radius,thickness,segments", (a) => {
  const R = num2(P(a, "radius"), 2), r = Math.min(num2(P(a, "inner_radius"), R * 0.6), R * 0.98), n = ci(P(a, "segments"), 32, 6, 64);
  return annulusPrism(circ(R, n), circ(r, n), num2(P(a, "thickness"), 0.3));
});
D("tube", "radius,inner_radius,height,segments", (a) => {
  const R = num2(P(a, "radius"), 1), r = Math.min(num2(P(a, "inner_radius"), R * 0.75), R * 0.98), n = ci(P(a, "segments"), 24, 6, 64);
  return annulusPrism(circ(R, n), circ(r, n), num2(P(a, "height"), 4));
});
D("wedge", "width,height,depth", (a) => {
  const w = num2(P(a, "width"), 4), h = num2(P(a, "height"), 2), d = num2(P(a, "depth"), 4);
  return polyPrism([[-d / 2, -h / 2], [d / 2, -h / 2], [-d / 2, h / 2]], w, ZY);
});
D("gable", "width,height,depth", (a) => {
  const w = num2(P(a, "width"), 6), h = num2(P(a, "height"), 3), d = num2(P(a, "depth"), 8);
  return polyPrism([[-w / 2, -h / 2], [w / 2, -h / 2], [0, h / 2]], d, XY);
});
D("trapezoid", "top_width,bottom_width,height,depth", (a) => {
  const t = num2(P(a, "top_width"), 2) / 2, b = num2(P(a, "bottom_width"), 4) / 2, h = num2(P(a, "height"), 2), d = num2(P(a, "depth"), 3);
  return polyPrism([[-b, -h / 2], [b, -h / 2], [t, h / 2], [-t, h / 2]], d, XY);
});
D("truncated_pyramid", "bottom_width,bottom_depth,top_width,top_depth,height", (a) => {
  const bw = num2(P(a, "bottom_width"), 4) / 2, bd = num2(P(a, "bottom_depth"), 4) / 2, tw = any(P(a, "top_width"), 2) / 2, td = any(P(a, "top_depth"), 2) / 2, h = num2(P(a, "height"), 3) / 2, v = [];
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) v.push([x * bw, -h, z * bd]);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) v.push([x * Math.max(tw, 1e-3), h, z * Math.max(td, 1e-3)]);
  return hull(v);
});
D("stairs", "steps,width,step_height,step_depth", (a) => {
  const n = ci(P(a, "steps"), 6, 1, 64), w = num2(P(a, "width"), 4), sh = num2(P(a, "step_height"), 0.5), sd = num2(P(a, "step_depth"), 0.8), pts = [[0, 0]];
  for (let i = 0; i < n; i++) {
    pts.push([i * sd, (i + 1) * sh]);
    pts.push([(i + 1) * sd, (i + 1) * sh]);
  }
  pts.push([n * sd, 0]);
  const m = polyPrism(pts.map((p) => [p[0] - n * sd / 2, p[1] - n * sh / 2]), w, ZY);
  return m;
});
D("spiral_stairs", "steps,radius,inner_radius,step_height,turn", (a) => {
  const n = ci(P(a, "steps"), 16, 3, 48), R = num2(P(a, "radius"), 3), r = Math.min(num2(P(a, "inner_radius"), 0.5), R * 0.9), sh = num2(P(a, "step_height"), 0.5), turn = any(P(a, "turn"), 360) * Math.PI / 180, parts = [];
  for (let i = 0; i < n; i++) {
    const a0 = turn * i / n, a1 = turn * (i + 1) / n, pol = [[r * Math.cos(a0), r * Math.sin(a0)], [R * Math.cos(a0), R * Math.sin(a0)], [R * Math.cos((a0 + a1) / 2), R * Math.sin((a0 + a1) / 2)], [R * Math.cos(a1), R * Math.sin(a1)], [r * Math.cos(a1), r * Math.sin(a1)]];
    const hh = (i + 1) * sh;
    parts.push(moveMesh(polyPrism(pol, hh, XZ), 0, hh / 2 - n * sh / 2, 0));
  }
  return merge(parts);
});
D("arch", "width,height,depth,thickness,segments", (a) => {
  const w = num2(P(a, "width"), 6) / 2, H = num2(P(a, "height"), 6), d = num2(P(a, "depth"), 1.5), t = Math.min(num2(P(a, "thickness"), 1), w * 0.8), n = ci(P(a, "segments"), 14, 4, 40), ir = w - t, hs = Math.max(0.1, H - ir - t);
  const pts = [[-w, 0], [-w, H], [w, H], [w, 0], [ir, 0], [ir, hs]];
  for (let i = 1; i < n; i++) {
    const th = Math.PI * i / n;
    pts.push([ir * Math.cos(th), hs + ir * Math.sin(th)]);
  }
  pts.push([-ir, hs], [-ir, 0]);
  return polyPrism(pts.map((p) => [p[0], p[1] - H / 2]), d, XY);
});
D("half_pipe", "radius,thickness,length,segments", (a) => {
  const R = num2(P(a, "radius"), 3), t = Math.min(num2(P(a, "thickness"), 0.5), R * 0.9), L2 = num2(P(a, "length"), 6), n = ci(P(a, "segments"), 16, 4, 48), pts = [];
  for (let i = 0; i <= n; i++) {
    const th = Math.PI + Math.PI * i / n;
    pts.push([R * Math.cos(th), R * Math.sin(th)]);
  }
  for (let i = n; i >= 0; i--) {
    const th = Math.PI + Math.PI * i / n;
    pts.push([(R - t) * Math.cos(th), (R - t) * Math.sin(th)]);
  }
  return polyPrism(pts, L2, XY);
});
D("prism", "sides,radius,height", (a) => polyPrism(circ(num2(P(a, "radius"), 2), ci(P(a, "sides"), 6, 3, 64), Math.PI / 2), num2(P(a, "height"), 2), XZ));
D("star", "points,outer_radius,inner_radius,height", (a) => {
  const n = ci(P(a, "points"), 5, 3, 24), R = num2(P(a, "outer_radius"), 2), r = num2(P(a, "inner_radius"), R * 0.45), pts = [];
  for (let i = 0; i < n * 2; i++) {
    const rr = i % 2 ? r : R, th = Math.PI / 2 + Math.PI * i / n;
    pts.push([rr * Math.cos(th), rr * Math.sin(th)]);
  }
  return polyPrism(pts, num2(P(a, "height"), 0.6), XZ);
});
D("heart", "size,height", (a) => {
  const s = num2(P(a, "size"), 3) / 34, pts = [];
  for (let i = 0; i < 48; i++) {
    const t = TAU2 * i / 48;
    pts.push([16 * Math.pow(Math.sin(t), 3) * s, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * s]);
  }
  return polyPrism(pts, num2(P(a, "height"), 0.8), XZ);
});
D("cross", "size,thickness,height", (a) => {
  const s = num2(P(a, "size"), 4) / 2, t = Math.min(num2(P(a, "thickness"), 1.2), s * 1.8) / 2;
  return polyPrism([[-t, -s], [t, -s], [t, -t], [s, -t], [s, t], [t, t], [t, s], [-t, s], [-t, t], [-s, t], [-s, -t], [-t, -t]], num2(P(a, "height"), 0.8), XZ);
});
D("arrow", "length,width,head_length,head_width,height", (a) => {
  const L2 = num2(P(a, "length"), 6), w = num2(P(a, "width"), 1) / 2, hl = Math.min(num2(P(a, "head_length"), 2), L2 * 0.9), hw = num2(P(a, "head_width"), 2.4) / 2, x0 = -L2 / 2, xs = L2 / 2 - hl;
  return polyPrism([[x0, -w], [xs, -w], [xs, -hw], [L2 / 2, 0], [xs, hw], [xs, w], [x0, w]], num2(P(a, "height"), 0.6), XZ);
});
D("gear", "teeth,outer_radius,root_radius,hole_radius,height", (a) => {
  const T = ci(P(a, "teeth"), 12, 4, 40), R = num2(P(a, "outer_radius"), 2.5), r = Math.min(num2(P(a, "root_radius"), R * 0.82), R * 0.97), hole = any(P(a, "hole_radius"), R * 0.3), pts = [];
  for (let i = 0; i < T; i++) {
    const b = TAU2 * i / T, s = TAU2 / T;
    for (const [f, rr] of [[0.05, r], [0.22, R * 0.98], [0.5, R * 0.98], [0.67, r]]) pts.push([rr * Math.cos(b + s * f), rr * Math.sin(b + s * f)]);
  }
  const h = num2(P(a, "height"), 0.8);
  if (hole <= 0.01) return polyPrism(pts, h, XZ);
  const inner = pts.map((_, i) => [hole * Math.cos(TAU2 * i / pts.length), hole * Math.sin(TAU2 * i / pts.length)]);
  return annulusPrism(pts, inner, h);
});
D("spring", "radius,tube,turns,height,segments", (a) => {
  const R = num2(P(a, "radius"), 1.2), r = num2(P(a, "tube"), 0.18), tu = num2(P(a, "turns"), 6), H = num2(P(a, "height"), 4), n = ci(P(a, "segments"), 14, 6, 32), steps = Math.min(220, Math.ceil(tu * n)), path = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps * tu * TAU2;
    path.push([R * Math.cos(t), -H / 2 + H * i / steps, R * Math.sin(t)]);
  }
  return sweep(path, circ(r, 8), null, false, true);
});
D("torus_knot", "radius,tube,p,q,segments", (a) => {
  const R = num2(P(a, "radius"), 1.6), r = num2(P(a, "tube"), 0.3), p = ci(P(a, "p"), 2, 1, 7), q = ci(P(a, "q"), 3, 1, 9), n = ci(P(a, "segments"), 120, 24, 240), path = [];
  for (let i = 0; i < n; i++) {
    const t = TAU2 * i / n, rr = Math.cos(q * t) + 2;
    path.push([R * 0.5 * rr * Math.cos(p * t), R * 0.5 * rr * Math.sin(p * t), R * 0.5 * -Math.sin(q * t)]);
  }
  return sweep(path, circ(r, 8), null, true, true, (pt, T) => {
    const d = dot(pt, T);
    return sub(pt, mul(T, d));
  });
});
var platonic = (name, pts) => D(name, "radius", (a) => {
  const R = num2(P(a, "radius"), 1.5);
  return hull(pts.map((p) => mul(nrm(p), R)));
});
platonic("tetrahedron", [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]]);
platonic("octahedron", [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);
{
  const t = (1 + Math.sqrt(5)) / 2, ic = [];
  for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
    ic.push([0, s1, s2 * t], [s1, s2 * t, 0], [s2 * t, 0, s1]);
  }
  platonic("icosahedron", ic);
  const dd = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) dd.push([x, y, z]);
  for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) dd.push([0, s1 / t, s2 * t], [s1 / t, s2 * t, 0], [s2 * t, 0, s1 / t]);
  platonic("dodecahedron", dd);
}
D("geosphere", "radius,detail", (a) => fin(...(() => {
  const g = geo(ci(P(a, "detail"), 2, 0, 3), num2(P(a, "radius"), 1.5), true);
  return [g.v, g.f, true];
})()));
D("rounded_cylinder", "radius,height,bevel,segments", (a) => {
  const R = num2(P(a, "radius"), 1.5), H = num2(P(a, "height"), 2), b = Math.min(num2(P(a, "bevel"), 0.25), R * 0.9, H * 0.45), n = ci(P(a, "segments"), 24, 6, 64), pr = [[0, -H / 2]];
  for (let i = 0; i <= 4; i++) {
    const t = -Math.PI / 2 + Math.PI / 2 * i / 4;
    pr.push([R - b + b * Math.cos(t), -H / 2 + b + b * Math.sin(t)]);
  }
  for (let i = 0; i <= 4; i++) {
    const t = Math.PI / 2 * i / 4;
    pr.push([R - b + b * Math.cos(t), H / 2 - b + b * Math.sin(t)]);
  }
  pr.push([0, H / 2]);
  return lathe2(pr, n, false);
});
D("tire", "radius,width,rim_radius,segments", (a) => {
  const R = num2(P(a, "radius"), 1.1), W = num2(P(a, "width"), 0.8), rr = Math.min(num2(P(a, "rim_radius"), R * 0.6), R * 0.9), n = ci(P(a, "segments"), 28, 8, 64), sw = R - rr, pr = [];
  const rounded = (cx, cy, hr, vr, t0, t1, m) => {
    for (let i = 0; i <= m; i++) {
      const t = t0 + (t1 - t0) * i / m;
      pr.push([cx + hr * Math.cos(t), cy + vr * Math.sin(t)]);
    }
  };
  pr.push([rr, -W / 2 * 0.9]);
  rounded(R - sw * 0.35, -W / 2 + sw * 0.35, sw * 0.35, sw * 0.35, -Math.PI / 2 - 0.2, 0, 3);
  rounded(R - sw * 0.35, W / 2 - sw * 0.35, sw * 0.35, sw * 0.35, 0, Math.PI / 2 + 0.2, 3);
  pr.push([rr, W / 2 * 0.9]);
  return toAxisX(lathe2(pr, n, true, true));
});
D("rim", "radius,width,spokes,segments", (a) => {
  const R = num2(P(a, "radius"), 0.66), W = num2(P(a, "width"), 0.6), sp = ci(P(a, "spokes"), 5, 0, 12), n = ci(P(a, "segments"), 28, 8, 64);
  const barrel = lathe2([[R * 0.78, -W / 2], [R, -W / 2], [R, W / 2], [R * 0.78, W / 2]], n, true, true), hub = lathe2([[0, -W * 0.45], [R * 0.2, -W * 0.45], [R * 0.2, W * 0.45], [0, W * 0.45]], 16, false), parts = [barrel, hub];
  for (let i = 0; i < sp; i++) {
    const th = TAU2 * i / sp, L2 = R * 0.62;
    const b = polyPrism([[-R * 0.05, 0], [R * 0.05, 0], [R * 0.045, L2], [-R * 0.045, L2]], W * 0.5, XY);
    parts.push(xform(b, (p) => {
      const x = p[0], y = p[1] + R * 0.1;
      return [x * Math.cos(th) - y * Math.sin(th), p[2], x * Math.sin(th) + y * Math.cos(th)];
    }));
  }
  return toAxisX(merge(parts));
});
D("wheel", "radius,width,spokes,segments", (a) => {
  const R = num2(P(a, "radius"), 1.1), W = num2(P(a, "width"), 0.8);
  return merge([GEN.tire.fn({ radius: R, width: W, segments: P(a, "segments") }), GEN.rim.fn({ radius: R * 0.6, width: W * 0.7, spokes: P(a, "spokes"), segments: P(a, "segments") })]);
});
D("rock", "radius,seed,roughness,detail", (a) => {
  const R = num2(P(a, "radius"), 1.5), sd = ci(P(a, "seed"), 7, 1, 99999), ro = num2(P(a, "roughness"), 0.35), g = geo(ci(P(a, "detail"), 2, 1, 3), 1, false);
  const v = g.v.map((p) => {
    const n = fbm(p[0] * 1.6 + 5, p[1] * 1.6 + p[2] * 1.3 + 9, sd, 3);
    return mul(p, R * (0.75 + ro * (n * 1.2 - 0.2)) * (1 - 0.15 * Math.abs(p[1]) * 0));
  });
  return fin(v.map((p) => [p[0] * 1.05, p[1] * 0.8, p[2]]), g.f, false);
});
D("terrain", "size,resolution,height,seed,octaves", (a) => {
  const S = num2(P(a, "size"), 20), N = ci(P(a, "resolution"), 24, 4, 64), Hh = num2(P(a, "height"), 4), sd = ci(P(a, "seed"), 3, 1, 99999), oc = ci(P(a, "octaves"), 4, 1, 6), v = [], f = [];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) v.push([(j / N - 0.5) * S, fbm(j / N * 3, i / N * 3, sd, oc) * Hh, (i / N - 0.5) * S]);
  const B = v.length;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) v.push([(j / N - 0.5) * S, -0.5, (i / N - 0.5) * S]);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const a0 = i * (N + 1) + j, b0 = a0 + 1, c0 = a0 + N + 1, d0 = c0 + 1;
    f.push([a0, c0, d0, b0]);
    f.push([B + a0, B + b0, B + d0, B + c0]);
  }
  const ring = (idxs) => {
    for (let k = 0; k < idxs.length - 1; k++) f.push([idxs[k], idxs[k + 1], B + idxs[k + 1], B + idxs[k]]);
  };
  const top = [], right = [], bot = [], left = [];
  for (let j = 0; j <= N; j++) top.push(j);
  for (let i = 0; i <= N; i++) right.push(i * (N + 1) + N);
  for (let j = N; j >= 0; j--) bot.push(N * (N + 1) + j);
  for (let i = N; i >= 0; i--) left.push(i * (N + 1));
  ring(top);
  ring(right);
  ring(bot);
  ring(left);
  return fin(v, f, true);
});
D("column", "radius,height,segments", (a) => {
  const R = num2(P(a, "radius"), 0.7), H = num2(P(a, "height"), 6), n = ci(P(a, "segments"), 20, 6, 48), y0 = -H / 2, pr = [[0, y0], [R * 1.5, y0], [R * 1.5, y0 + H * 0.04], [R * 1.2, y0 + H * 0.06], [R * 1.05, y0 + H * 0.09], [R * 0.95, y0 + H * 0.2], [R * 0.9, y0 + H * 0.55], [R * 0.85, y0 + H * 0.88], [R * 1.1, y0 + H * 0.91], [R * 1.3, y0 + H * 0.94], [R * 1.5, y0 + H * 0.94], [R * 1.5, y0 + H], [0, y0 + H]];
  return lathe2(pr, n, true);
});
var prof = (name, pts, d) => D(name, "scale,segments", (a) => {
  const s = num2(P(a, "scale"), 1);
  return lathe2(pts.map((p) => [p[0] * s, (p[1] - 0.5) * s]), ci(P(a, "segments"), 24, 6, 64), true);
});
prof("bottle", [[0, 0], [0.38, 0], [0.42, 0.04], [0.42, 0.55], [0.34, 0.7], [0.14, 0.78], [0.13, 0.95], [0.17, 0.97], [0.17, 1], [0, 1]]);
prof("vase", [[0, 0], [0.32, 0], [0.4, 0.06], [0.55, 0.3], [0.5, 0.55], [0.28, 0.78], [0.26, 0.9], [0.4, 1], [0, 1]]);
prof("bowl", [[0, 0.3], [0.3, 0.3], [0.45, 0.4], [0.7, 0.65], [0.85, 1], [0.8, 1], [0.66, 0.68], [0.42, 0.45], [0, 0.4]]);
prof("goblet", [[0, 0], [0.4, 0], [0.4, 0.05], [0.07, 0.12], [0.06, 0.45], [0.35, 0.55], [0.5, 0.8], [0.48, 1], [0.44, 1], [0.44, 0.82], [0.3, 0.6], [0, 0.56]]);
D("lens", "radius,thickness,segments", (a) => {
  const R = num2(P(a, "radius"), 1.5), t = num2(P(a, "thickness"), 0.8) / 2, n = ci(P(a, "segments"), 28, 8, 64), pr = [];
  for (let i = 0; i <= 8; i++) {
    const r = R * i / 8;
    pr.push([r, -t * (1 - (r / R) ** 2)]);
  }
  for (let i = 7; i >= 0; i--) {
    const r = R * i / 8;
    pr.push([r, t * (1 - (r / R) ** 2)]);
  }
  pr[0][0] = 0;
  pr[pr.length - 1][0] = 0;
  return lathe2(pr, n, true);
});
D("gem", "radius,height,facets", (a) => {
  const R = num2(P(a, "radius"), 1.2), H = num2(P(a, "height"), 1.6), n = ci(P(a, "facets"), 8, 5, 16);
  return lathe2([[0, -H * 0.6], [R, 0], [R * 0.62, H * 0.22], [0, H * 0.22]], n, false);
});
D("chain_link", "length,width,tube", (a) => {
  const L2 = num2(P(a, "length"), 3), W = num2(P(a, "width"), 1.6), r = num2(P(a, "tube"), 0.22), rad = W / 2, st = Math.max(0, L2 / 2 - rad), path = [];
  for (let i = 0; i < 16; i++) {
    const t = Math.PI * i / 16;
    path.push([rad * Math.cos(t), st + rad * Math.sin(t), 0]);
  }
  for (let i = 0; i < 16; i++) {
    const t = Math.PI + Math.PI * i / 16;
    path.push([rad * Math.cos(t), -st + rad * Math.sin(t), 0]);
  }
  return sweep(path, circ(r, 8), null, true, true, () => [0, 0, 1]);
});
D("pipe_elbow", "radius,bend_radius,angle,segments", (a) => {
  const r = num2(P(a, "radius"), 0.4), B = num2(P(a, "bend_radius"), 1.6), ang = num2(P(a, "angle"), 90) * Math.PI / 180, n = ci(P(a, "segments"), 16, 3, 48), path = [];
  for (let i = 0; i <= n; i++) {
    const t = ang * i / n;
    path.push([B - B * Math.cos(t), 0, -B * Math.sin(t)]);
  }
  return sweep(path, circ(r, 12), null, false, true, () => [0, 1, 0]);
});
D("crescent", "radius,thickness,height", (a) => {
  const R = num2(P(a, "radius"), 2), r = R * 0.8, d = R * 0.45, x0 = (d * d + R * R - r * r) / (2 * d), y0 = Math.sqrt(Math.max(1e-3, R * R - x0 * x0)), th0 = Math.atan2(y0, x0), pts = [];
  for (let i = 0; i <= 20; i++) {
    const t = th0 + (TAU2 - 2 * th0) * i / 20;
    pts.push([R * Math.cos(t), R * Math.sin(t)]);
  }
  const ps1 = Math.atan2(y0, x0 - d);
  for (let i = 1; i < 20; i++) {
    const ps = TAU2 - ps1 - (TAU2 - 2 * ps1) * i / 20;
    pts.push([d + r * Math.cos(ps), r * Math.sin(ps)]);
  }
  return polyPrism(pts, num2(P(a, "height"), 0.6), XZ);
});
D("wing", "chord,span,thickness,taper,sweep", (a) => {
  const c = num2(P(a, "chord"), 3), s = num2(P(a, "span"), 8), t = num2(P(a, "thickness"), 0.12), tp = num2(P(a, "taper"), 0.6), sw = any(P(a, "sweep"), 0.8), rings = [], m = 10;
  const af = (k) => {
    const pts = [];
    for (let i = 0; i <= m; i++) {
      const x = i / m;
      pts.push([x, 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4)]);
    }
    for (let i = m - 1; i >= 1; i--) {
      const x = i / m;
      pts.push([x, -5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4)]);
    }
    return pts;
  };
  const base = af();
  for (let k = 0; k < 4; k++) {
    const u = k / 3, ch = c * (1 - (1 - tp) * u);
    rings.push(base.map((p) => [(p[0] - 0.3) * ch + sw * u * s * 0.5, p[1] * ch, -s / 2 + s * u]));
  }
  return loft(rings, false);
});
D("propeller", "blades,radius,hub_radius", (a) => {
  const nb = ci(P(a, "blades"), 3, 2, 8), R = num2(P(a, "radius"), 2), hr = num2(P(a, "hub_radius"), R * 0.14), parts = [lathe2([[0, -hr * 0.9], [hr, -hr * 0.6], [hr, hr * 0.9], [0, hr * 1.3]], 14, true)];
  for (let i = 0; i < nb; i++) {
    const th = TAU2 * i / nb;
    const bl = loft([[[-0.12 * R, 0, 0], [0.12 * R, 0, 0], [0.12 * R, 0.03 * R, 0], [-0.12 * R, 0.03 * R, 0]], [[-0.1 * R, 0.04 * R, R * 0.5], [0.1 * R, -0.03 * R, R * 0.5], [0.1 * R, 0, R * 0.5], [-0.1 * R, 0.07 * R, R * 0.5]], [[-0.04 * R, 0.07 * R, R], [0.05 * R, -0.01 * R, R], [0.05 * R, 0.01 * R, R], [-0.04 * R, 0.09 * R, R]]], false);
    parts.push(xform(bl, (p) => {
      const x = p[0], z = p[2];
      return [x * Math.cos(th) + z * Math.sin(th), p[1], -x * Math.sin(th) + z * Math.cos(th)];
    }));
  }
  return merge(parts);
});
var KINDS = Object.keys(GEN);
var KIND_PARAMS = Object.fromEntries(KINDS.map((k) => [k, GEN[k].params]));
function make(kind, a) {
  if (!GEN[kind]) throw new Error("unknown shape: " + kind);
  const m = GEN[kind].fn(a || {});
  const smooth2 = a && typeof a.smooth === "boolean" ? a.smooth : m.s;
  return { v: m.v, f: m.f, s: smooth2 };
}
var PBR = {
  car_paint: { metalness: 0.65, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05 },
  matte: { metalness: 0, roughness: 0.95 },
  plastic: { metalness: 0, roughness: 0.45 },
  rubber: { metalness: 0, roughness: 0.92 },
  chrome: { metalness: 1, roughness: 0.08 },
  steel: { metalness: 0.9, roughness: 0.38 },
  aluminum: { metalness: 1, roughness: 0.3 },
  gold: { metalness: 1, roughness: 0.22 },
  glass: { metalness: 0.1, roughness: 0.03, opacity: 0.42 },
  mirror: { metalness: 1, roughness: 0.02 },
  emissive_white: { metalness: 0, roughness: 0.2, emissive: "#ffffff", emissiveIntensity: 2.2 },
  emissive_red: { metalness: 0, roughness: 0.3, emissive: "#ff1a1a", emissiveIntensity: 2 },
  emissive_orange: { metalness: 0, roughness: 0.3, emissive: "#ff8a1a", emissiveIntensity: 2 },
  neon: { metalness: 0, roughness: 0.3, emissive: "#ffffff", emissiveIntensity: 1.6 },
  wood: { metalness: 0, roughness: 0.7 },
  leather: { metalness: 0, roughness: 0.55 },
  concrete: { metalness: 0, roughness: 0.98 },
  ceramic: { metalness: 0, roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.1 }
};
function triCount(m) {
  return m.f.reduce((s, q) => s + Math.max(0, q.length - 2), 0);
}

// worker/rig.js
var M_NECK = [-1, 0, 0, 0, 0, 1, 0, 1, 0];
var M_RSH = [0, 0, 1, 0, 1, 0, -1, 0, 0];
var M_LSH = [0, 0, -1, 0, 1, 0, 1, 0, 0];
var M_HIP_R = M_RSH;
var M_HIP_L = M_LSH;
var M_ROOT = M_NECK;
function makeR6(S, o) {
  o = o || {};
  const bp = Array.isArray(o.pos) && o.pos.length === 3 ? o.pos : [0, 0, 0];
  const at = (x, y, z) => [Math.round((bp[0] + x) * 1e3) / 1e3, Math.round((bp[1] + y) * 1e3) / 1e3, Math.round((bp[2] + z) * 1e3) / 1e3];
  S.parts = S.parts || [];
  S.joints = S.joints || [];
  S.nid = S.nid || 1;
  const spec = [
    ["HumanoidRootPart", [0, 3, 0], [2, 2, 1], "#a3a2a5", 1],
    ["Torso", [0, 3, 0], [2, 2, 1], o.torso_color || "#0d69ac", 0],
    ["Head", [0, 4.5, 0], [2, 1, 1], o.head_color || "#f5cd30", 0],
    ["Left Arm", [-1.5, 3, 0], [1, 2, 1], o.skin_color || "#f5cd30", 0],
    ["Right Arm", [1.5, 3, 0], [1, 2, 1], o.skin_color || "#f5cd30", 0],
    ["Left Leg", [-0.5, 1, 0], [1, 2, 1], o.legs_color || "#a4bd47", 0],
    ["Right Leg", [0.5, 1, 0], [1, 2, 1], o.legs_color || "#a4bd47", 0]
  ];
  const ids = {};
  for (const [name, pos2, size, color, ghost] of spec) {
    const p = { id: S.nid++, name, shape: "block", color, pos: at(...pos2), rot: [0, 0, 0], size, u: 0, rig: 1 };
    if (ghost) {
      p.tr = 1;
      p.lk = true;
    }
    S.parts.push(p);
    ids[name] = p.id;
  }
  const J = (n, a, b, pv, c) => {
    const j = { id: (S.joints.reduce((m, x) => Math.max(m, x.id || 0), 0) || 0) + 1, a: ids[a], b: ids[b], p: at(...pv), n, c };
    S.joints.push(j);
    return j.id;
  };
  const jid = {};
  jid["RootJoint"] = J("RootJoint", "HumanoidRootPart", "Torso", [0, 3, 0], M_ROOT);
  jid["Neck"] = J("Neck", "Torso", "Head", [0, 4, 0], M_NECK);
  jid["Right Shoulder"] = J("Right Shoulder", "Torso", "Right Arm", [1, 3.5, 0], M_RSH);
  jid["Left Shoulder"] = J("Left Shoulder", "Torso", "Left Arm", [-1, 3.5, 0], M_LSH);
  jid["Right Hip"] = J("Right Hip", "Torso", "Right Leg", [1, 2, 0], M_HIP_R);
  jid["Left Hip"] = J("Left Hip", "Torso", "Left Leg", [-1, 2, 0], M_HIP_L);
  S.rig = { type: "R6", root: ids["HumanoidRootPart"] };
  return { parts: ids, joints: jid };
}
var L = (t, r, e) => ({ t, r, e: e || "s" });
var PRESETS = {
  idle: { len: 2, loop: true, keys: {
    "Right Shoulder": [L(0, [0, 0, 3]), L(1, [0, 0, 5]), L(2, [0, 0, 3])],
    "Left Shoulder": [L(0, [0, 0, -3]), L(1, [0, 0, -5]), L(2, [0, 0, -3])],
    "Neck": [L(0, [0, 0, 0]), L(1, [3, 0, 0]), L(2, [0, 0, 0])],
    "RootJoint": [L(0, [0, 0, 0]), L(1, [-1.5, 0, 0]), L(2, [0, 0, 0])]
  } },
  walk: { len: 0.8, loop: true, keys: {
    "Right Hip": [L(0, [-32, 0, 0]), L(0.4, [32, 0, 0]), L(0.8, [-32, 0, 0])],
    "Left Hip": [L(0, [32, 0, 0]), L(0.4, [-32, 0, 0]), L(0.8, [32, 0, 0])],
    "Right Shoulder": [L(0, [28, 0, 2]), L(0.4, [-28, 0, 2]), L(0.8, [28, 0, 2])],
    "Left Shoulder": [L(0, [-28, 0, -2]), L(0.4, [28, 0, -2]), L(0.8, [-28, 0, -2])],
    "RootJoint": [L(0, [0, 4, 0]), L(0.4, [0, -4, 0]), L(0.8, [0, 4, 0])]
  } },
  run: { len: 0.55, loop: true, keys: {
    "Right Hip": [L(0, [-58, 0, 0]), L(0.275, [58, 0, 0]), L(0.55, [-58, 0, 0])],
    "Left Hip": [L(0, [58, 0, 0]), L(0.275, [-58, 0, 0]), L(0.55, [58, 0, 0])],
    "Right Shoulder": [L(0, [55, 0, 4]), L(0.275, [-55, 0, 4]), L(0.55, [55, 0, 4])],
    "Left Shoulder": [L(0, [-55, 0, -4]), L(0.275, [55, 0, -4]), L(0.55, [-55, 0, -4])],
    "RootJoint": [L(0, [-12, 6, 0]), L(0.275, [-12, -6, 0]), L(0.55, [-12, 6, 0])]
  } },
  wave: { len: 2, loop: true, keys: {
    "Right Shoulder": [L(0, [0, 0, 3]), L(0.4, [0, 0, 140]), L(0.8, [0, 0, 168]), L(1.2, [0, 0, 132]), L(1.6, [0, 0, 168]), L(2, [0, 0, 3])],
    "Neck": [L(0, [0, 0, 0]), L(0.4, [0, 0, -6]), L(1.6, [0, 0, -6]), L(2, [0, 0, 0])]
  } },
  jump: { len: 1, loop: false, keys: {
    "Right Hip": [L(0, [0, 0, 0]), L(0.2, [-28, 0, 0]), L(0.45, [12, 0, 0]), L(1, [0, 0, 0])],
    "Left Hip": [L(0, [0, 0, 0]), L(0.2, [-28, 0, 0]), L(0.45, [12, 0, 0]), L(1, [0, 0, 0])],
    "Right Shoulder": [L(0, [0, 0, 3]), L(0.2, [-20, 0, 30]), L(0.45, [0, 0, 150]), L(1, [0, 0, 3])],
    "Left Shoulder": [L(0, [0, 0, -3]), L(0.2, [-20, 0, -30]), L(0.45, [0, 0, -150]), L(1, [0, 0, -3])],
    "RootJoint": [L(0, [0, 0, 0], "s"), L(0.2, [-8, 0, 0]), L(0.45, [4, 0, 0]), L(1, [0, 0, 0])]
  } }
};
var PRESET_NAMES = Object.keys(PRESETS);
function findBone(S, ref) {
  const js = S.joints || [];
  if (ref === void 0 || ref === null) return null;
  const byId = js.find((j) => j.id === ref || String(j.id) === String(ref));
  if (byId) return byId;
  const nm = String(ref).toLowerCase();
  return js.find((j) => (j.n || "").toLowerCase() === nm) || js.find((j) => {
    const b = (S.parts || []).find((p) => p.id === j.b);
    return b && (b.name || "").toLowerCase() === nm;
  }) || null;
}
function nextAnimId(S) {
  return ((S.anims || []).reduce((m, a) => Math.max(m, a.id || 0), 0) || 0) + 1;
}
function findAnim(S, ref) {
  const as = S.anims || [];
  if (ref === void 0 || ref === null) return as[as.length - 1] || null;
  return as.find((a) => a.id === ref || String(a.id) === String(ref)) || as.find((a) => (a.name || "").toLowerCase() === String(ref).toLowerCase()) || null;
}
function addPreset(S, preset, name) {
  const pr = PRESETS[preset];
  if (!pr) throw new Error("unknown preset: " + preset);
  const a = { id: nextAnimId(S), name: name || preset[0].toUpperCase() + preset.slice(1), len: pr.len, loop: pr.loop, keys: {} };
  for (const bn of Object.keys(pr.keys)) {
    const j = findBone(S, bn);
    if (!j) continue;
    a.keys[j.id] = pr.keys[bn].map((k) => ({ t: k.t, r: k.r.slice(), e: k.e }));
  }
  S.anims = S.anims || [];
  S.anims.push(a);
  return a;
}
function cleanKey(k) {
  const t = Math.max(0, Math.min(600, +k.t || 0)), r = Array.isArray(k.r || k.rot) ? (k.r || k.rot).slice(0, 3).map((x) => Math.max(-3600, Math.min(3600, +x || 0))) : [0, 0, 0];
  while (r.length < 3) r.push(0);
  const o = { t: Math.round(t * 1e3) / 1e3, r: r.map((x) => Math.round(x * 100) / 100), e: ["l", "s", "c"].includes(k.e || k.ease) ? k.e || k.ease : k.ease === "linear" ? "l" : k.ease === "step" ? "c" : "s" };
  const p = k.p || k.pos;
  if (Array.isArray(p) && p.length >= 3) o.p = p.slice(0, 3).map((x) => Math.round(Math.max(-1e3, Math.min(1e3, +x || 0)) * 1e3) / 1e3);
  return o;
}
function setKeys(anim, jointId, keys) {
  const cur = anim.keys[jointId] = anim.keys[jointId] || [];
  for (const k0 of keys) {
    const k = cleanKey(k0);
    const i = cur.findIndex((x) => Math.abs(x.t - k.t) < 5e-4);
    if (i >= 0) cur[i] = k;
    else cur.push(k);
  }
  cur.sort((a, b) => a.t - b.t);
  if (cur.length > 600) cur.length = 600;
  anim.len = Math.max(anim.len || 1, cur[cur.length - 1].t);
}

// worker/tools2.ts
var HEX = /^#[0-9a-f]{6}$/i;
var num3 = (a, d) => Array.isArray(a) && a.length === 3 && a.every((x) => typeof x === "number" && isFinite(x)) ? a : d;
var V3 = { type: "array", items: { type: "number" } };
var ROBLOX_MATS = ["Plastic", "SmoothPlastic", "Neon", "Wood", "Marble", "Concrete", "Brick", "Metal", "Grass", "Fabric", "Ice", "Glass"];
var MAXV2 = 12e3;
var MAXF2 = 24e3;
function cleanPbr(a) {
  const o = {}, n = (k, src, lo, hi) => {
    const v = a[src] ?? a[k];
    if (typeof v === "number" && isFinite(v)) o[k] = Math.max(lo, Math.min(hi, v));
  };
  n("metalness", "metalness", 0, 1);
  n("roughness", "roughness", 0, 1);
  n("clearcoat", "clearcoat", 0, 1);
  n("clearcoatRoughness", "clearcoat_roughness", 0, 1);
  n("opacity", "opacity", 0, 1);
  n("emissiveIntensity", "emissive_intensity", 0, 10);
  n("envMapIntensity", "env_intensity", 0, 5);
  if (HEX.test(a.emissive || "")) o.emissive = a.emissive;
  return o;
}
function matFor(p) {
  if (!p) return void 0;
  if (p.emissive && (p.emissiveIntensity || 1) > 0.5) return "Neon";
  if (p.opacity != null && p.opacity < 0.7) return "Glass";
  if ((p.metalness || 0) > 0.6) return "Metal";
  if (p.roughness != null && p.roughness < 0.35) return "SmoothPlastic";
  return void 0;
}
function applyPbr(p, a) {
  let pb = p.pbr ? { ...p.pbr } : {};
  if (a.material && PBR[a.material]) pb = { ...PBR[a.material] };
  const src = a.pbr && typeof a.pbr === "object" ? { ...a, ...a.pbr } : a;
  pb = { ...pb, ...cleanPbr(src) };
  if (Object.keys(pb).length) {
    p.pbr = pb;
    const mt = ROBLOX_MATS.includes(a.roblox_material) ? a.roblox_material : matFor(pb);
    if (mt) p.mat = mt;
    if (pb.opacity != null && pb.opacity < 1) p.tr = Math.round((1 - pb.opacity) * 100) / 100;
  } else if (ROBLOX_MATS.includes(a.roblox_material)) p.mat = a.roblox_material;
}
var triTotal = (S) => S.parts.reduce((s, p) => s + (p.shape === "mesh" && p.mesh ? triCount(p.mesh) : 0), 0);
function addMeshPart(S, a, m, label, over) {
  if (S.parts.length >= 2e3) throw new Error("part limit reached");
  if (!m || !m.v || !m.f || m.v.length < 3 || m.f.length < 1) throw new Error("shape produced no geometry");
  if (m.v.length > MAXV2 || m.f.length > MAXF2) throw new Error(`mesh too large (${m.v.length} vertices, ${m.f.length} faces; max ${MAXV2}/${MAXF2}). Lower the detail.`);
  let minY = Infinity;
  for (const v of m.v) if (v[1] < minY) minY = v[1];
  const o = over || {};
  const p = {
    id: S.nid++,
    name: String(o.name || a.name || label + " " + (S.parts.length + 1)).slice(0, 60),
    shape: "mesh",
    color: HEX.test(o.color || a.color) ? o.color || a.color : "#a3a2a5",
    pos: num3(o.pos || a.pos, [0, Math.round(-minY * 100) / 100, 0]),
    rot: num3(o.rot || a.rot, [0, 0, 0]),
    size: num3(o.size || a.size, [1, 1, 1]),
    u: 0,
    mesh: { v: m.v, f: m.f, s: typeof a.smooth === "boolean" ? a.smooth : !!m.s }
  };
  applyPbr(p, o.pbrArgs || a);
  S.parts.push(p);
  return { id: p.id, name: p.name, vertices: p.mesh.v.length, faces: p.mesh.f.length, triangles: triCount(p.mesh) };
}
var MESH_COMMON = {
  name: { type: "string" },
  color: { type: "string", description: "#rrggbb" },
  pos: { ...V3, description: "[x,y,z] studs. Default: sits on the ground at the origin" },
  rot: { ...V3, description: "[x,y,z] degrees" },
  size: { ...V3, description: "scale multiplier, default [1,1,1]" },
  smooth: { type: "boolean", description: "smooth shading override" },
  material: { type: "string", enum: Object.keys(PBR), description: "PBR preset: car_paint, chrome, glass, rubber, plastic, matte, steel, aluminum, gold, mirror, emissive_white, emissive_red, ceramic, wood, leather, concrete..." },
  pbr: { type: "object", description: "PBR override: {metalness,roughness,clearcoat,clearcoat_roughness,opacity,emissive:'#rrggbb',emissive_intensity,env_intensity}" },
  roblox_material: { type: "string", enum: ROBLOX_MATS, description: "Roblox Material used when exporting (auto-picked from the PBR values when omitted)" }
};
var ANIM = { animation: { description: "animation id or name (default: the last one)" } };
var BONE = { bone: { description: "bone id, bone name (e.g. 'Right Shoulder') or the child part's name" } };
var KEY = { type: "object", properties: { time: { type: "number", description: "seconds" }, rot: { ...V3, description: "[x,y,z] degrees, world axes at the rest pose. R6: +X swings a hanging arm/leg forward (-Z), +Z lifts the Right Arm outward" }, pos: { ...V3, description: "optional slide [x,y,z] studs" }, ease: { type: "string", enum: ["linear", "smooth", "step"] } }, required: ["time", "rot"] };
var EXT_TOOLS = [
  { name: "list_shapes", description: "List every ready-made shape kind (with its parameters), PBR material presets and R6 animation presets. Call this first when building something new.", inputSchema: { type: "object", properties: {} } },
  {
    name: "add_shape",
    description: `Create a mesh from one of ${KINDS.length} ready-made shapes: ${KINDS.join(", ")}. Pass the shape's numeric parameters either at top level or inside 'params' (see list_shapes). Everything is centered on the origin, Y up, sits on the ground by default, and can be given PBR via 'material' or 'pbr'. Use 'smooth' to override shading.`,
    inputSchema: { type: "object", properties: { ...MESH_COMMON, kind: { type: "string", enum: KINDS }, params: { type: "object", description: "shape parameters, e.g. {teeth:16, outer_radius:3, height:1}" } }, required: ["kind"], additionalProperties: true }
  },
  {
    name: "add_loft",
    description: "Build a smooth solid by lofting ring cross-sections: rings = [[[x,y,z],...], ...], every ring has the same number of points (3-64) in the same winding order, 2-128 rings. Ends are capped. This is the tool for car bodies, hulls, fuselages, bottles and organic shapes: place one ring per station along the length. closed_path joins the last ring back to the first (torus-like).",
    inputSchema: { type: "object", properties: { ...MESH_COMMON, rings: { type: "array", items: { type: "array", items: V3 } }, closed_path: { type: "boolean" } }, required: ["rings"] }
  },
  {
    name: "add_sweep",
    description: "Sweep a closed 2D profile along a 3D path (pipes, rails, cables, roads, springs, tentacles, handles). path = [[x,y,z],...] (2-200 points), profile = [[x,y],...] closed outline (3-32 points) in the plane perpendicular to the path, scales = optional per-point scale (e.g. taper).",
    inputSchema: { type: "object", properties: { ...MESH_COMMON, path: { type: "array", items: V3 }, profile: { type: "array", items: { type: "array", items: { type: "number" } } }, scales: { type: "array", items: { type: "number" } }, closed_path: { type: "boolean" } }, required: ["path", "profile"] }
  },
  {
    name: "set_material",
    description: "Set PBR / material on one or more parts (id or ids). preset = a PBR preset name, or set metalness / roughness / clearcoat (0-1), opacity (0-1, glass), emissive '#rrggbb' + emissive_intensity (glow). Optional color and roblox_material. PBR is shown in the app's Render mode and mapped to Roblox Material/Transparency on export.",
    inputSchema: { type: "object", properties: { id: { type: "number" }, ids: { type: "array", items: { type: "number" } }, preset: { type: "string", enum: Object.keys(PBR) }, color: { type: "string" }, metalness: { type: "number" }, roughness: { type: "number" }, clearcoat: { type: "number" }, clearcoat_roughness: { type: "number" }, opacity: { type: "number" }, emissive: { type: "string" }, emissive_intensity: { type: "number" }, env_intensity: { type: "number" }, roblox_material: { type: "string", enum: ROBLOX_MATS } } }
  },
  {
    name: "set_render",
    description: "Switch the app viewport between 'solid' (fast) and 'rendered' (PBR: reflections from an environment, soft shadows). environment: studio | day | sunset | night | overcast. Persisted in the scene.",
    inputSchema: { type: "object", properties: { mode: { type: "string", enum: ["solid", "rendered"] }, environment: { type: "string", enum: ["studio", "day", "sunset", "night", "overcast"] }, shadows: { type: "boolean" } } }
  },
  {
    name: "duplicate_part",
    description: "Copy a part or mesh count times, each copy moved by offset [x,y,z] more than the previous (rows of windows, fences, columns). Returns the new ids.",
    inputSchema: { type: "object", properties: { id: { type: "number" }, count: { type: "integer" }, offset: V3, name: { type: "string" } }, required: ["id"] }
  },
  {
    name: "take_screenshot",
    description: "Take a screenshot of the user's KILN Studio viewport so you can SEE what you built and fix it. The KILN Studio app must be open with MCP Live on (it answers within ~3 seconds). Returns a JPEG image. view: front|back|left|right|top|iso or {yaw,pitch,distance} (degrees); fit:true frames the whole scene; target [x,y,z] aims the camera. hide_ui (default true) hides selection outlines, bone/joint markers and every helper so you get a clean render (the app panels are never in the picture). Pass animation + time to capture a pose of an animation. Turn on set_render 'rendered' first for realistic lighting.",
    inputSchema: { type: "object", properties: { view: { description: "preset name or {yaw,pitch,distance}" }, target: V3, fit: { type: "boolean" }, width: { type: "integer", description: "64-1920, default 960" }, height: { type: "integer", description: "64-1920, default 540" }, hide_ui: { type: "boolean" }, animation: { description: "animation id or name" }, time: { type: "number", description: "seconds into the animation" } } }
  },
  {
    name: "create_rig",
    description: "Add the Roblox R6 default rig (HumanoidRootPart, Torso, Head, Left/Right Arm, Left/Right Leg) with the six standard Motor6D bones (RootJoint, Neck, Right Shoulder, Left Shoulder, Right Hip, Left Hip) and the standard R6 joint frames, so it exports to Roblox as a working R6 character and animations play on it. Returns the part and bone ids. One default rig per scene.",
    inputSchema: { type: "object", properties: { pos: V3, torso_color: { type: "string" }, head_color: { type: "string" }, skin_color: { type: "string" }, legs_color: { type: "string" } } }
  },
  {
    name: "add_bone",
    description: "Create a bone (joint) so 'child' rotates around a pivot relative to 'parent' (any two parts: custom creatures, robots, vehicles, doors). Bones form a tree: a part can be the child of only one bone. pos = pivot point (default: the point of the child closest to the parent). Name bones clearly; keyframes refer to them by name.",
    inputSchema: { type: "object", properties: { parent: { type: "number", description: "parent part id" }, child: { type: "number", description: "child part id" }, pos: V3, name: { type: "string" } }, required: ["parent", "child"] }
  },
  { name: "update_bone", description: "Rename a bone or move its pivot.", inputSchema: { type: "object", properties: { ...BONE, name: { type: "string" }, pos: V3 }, required: ["bone"] } },
  { name: "delete_bone", description: "Remove a bone and its keyframes.", inputSchema: { type: "object", properties: { ...BONE }, required: ["bone"] } },
  { name: "list_bones", description: "List all bones with ids, names, parent/child parts and pivots.", inputSchema: { type: "object", properties: {} } },
  { name: "create_animation", description: "Create an empty animation. Then add keyframes with set_keyframes or set_pose. Returns its id.", inputSchema: { type: "object", properties: { name: { type: "string" }, length: { type: "number", description: "seconds, default 1" }, loop: { type: "boolean" } } } },
  {
    name: "set_keyframes",
    description: "Add or replace keyframes for ONE bone. keys = [{time, rot:[x,y,z] degrees, pos?, ease?}]. Rotation is around the bone pivot in world axes at the rest pose; unspecified bones stay at rest. Interpolation uses smooth slerp between keys (ease: linear|smooth|step, default smooth).",
    inputSchema: { type: "object", properties: { ...ANIM, ...BONE, keys: { type: "array", items: KEY } }, required: ["bone", "keys"] }
  },
  {
    name: "set_pose",
    description: 'Set a whole pose at one time for many bones at once: poses = {"Right Shoulder": [0,0,90], "Neck": {rot:[10,0,0]}, ...}. Call it for several times to build an animation quickly.',
    inputSchema: { type: "object", properties: { ...ANIM, time: { type: "number" }, poses: { type: "object" }, ease: { type: "string", enum: ["linear", "smooth", "step"] } }, required: ["time", "poses"] }
  },
  { name: "delete_keyframes", description: "Delete keyframes of an animation: for one bone and/or at one time (both omitted = all keys).", inputSchema: { type: "object", properties: { ...ANIM, bone: BONE.bone, time: { type: "number" } } } },
  { name: "update_animation", description: "Rename an animation or change its length / loop.", inputSchema: { type: "object", properties: { ...ANIM, name: { type: "string" }, length: { type: "number" }, loop: { type: "boolean" } } } },
  { name: "list_animations", description: "List animations (id, name, length, loop, bone count).", inputSchema: { type: "object", properties: {} } },
  { name: "get_animation", description: "Return one animation with all keyframes.", inputSchema: { type: "object", properties: { ...ANIM } } },
  { name: "delete_animation", description: "Delete an animation.", inputSchema: { type: "object", properties: { ...ANIM }, required: ["animation"] } },
  { name: "add_animation_preset", description: `Add a ready-made animation for the R6 default rig: ${PRESET_NAMES.join(" | ")}.`, inputSchema: { type: "object", properties: { preset: { type: "string", enum: PRESET_NAMES }, name: { type: "string" } }, required: ["preset"] } },
  { name: "play_animation", description: "Make the app open the Rig Editor and play an animation in the viewport (the user sees it). Combine with take_screenshot (animation + time) to inspect poses.", inputSchema: { type: "object", properties: { ...ANIM, loop: { type: "boolean" }, speed: { type: "number" } } } }
];
var EXT_NAMES = new Set(EXT_TOOLS.map((t) => t.name));
var ASYNC_TOOLS = /* @__PURE__ */ new Set(["take_screenshot"]);
function needAnim(S, ref) {
  const a = findAnim(S, ref);
  if (!a) throw new Error("no such animation (use create_animation or list_animations)");
  return a;
}
function needBone(S, ref) {
  const j = findBone(S, ref);
  if (!j) throw new Error("no such bone: " + JSON.stringify(ref) + " (use list_bones)");
  return j;
}
var bonesOut = (S) => (S.joints || []).map((j) => ({ id: j.id, name: j.n || (S.parts.find((p) => p.id === j.b) || {}).name, parent_part: j.a, child_part: j.b, pivot: j.p }));
function runExt(name, a, S) {
  S.anims = S.anims || [];
  if (name === "list_shapes") return { scene: { shapes: KIND_PARAMS, materials: Object.keys(PBR), roblox_materials: ROBLOX_MATS, animation_presets: PRESET_NAMES, notes: "Also available: sphere, cylinder, cone, pyramid, torus, grid via add_mesh_shape; add_lathe, add_extrude, add_loft, add_sweep, add_mesh for anything else." }, dirty: false };
  if (name === "add_shape") {
    const m = make(String(a.kind), a);
    const r = addMeshPart(S, a, m, String(a.kind).replace(/_/g, " "));
    return { scene: { added: r, scene_triangles: triTotal(S) }, dirty: true };
  }
  if (name === "add_loft") {
    const rings = a.rings;
    if (!Array.isArray(rings) || rings.length < 2 || rings.length > 128) throw new Error("rings must be 2-128 rings");
    const n = Array.isArray(rings[0]) ? rings[0].length : 0;
    if (n < 3 || n > 64) throw new Error("each ring needs 3-64 points");
    for (const r of rings) {
      if (!Array.isArray(r) || r.length !== n || !r.every((p) => Array.isArray(p) && p.length === 3 && p.every((x) => typeof x === "number" && isFinite(x) && Math.abs(x) < 1e4))) throw new Error("all rings must have the same number of [x,y,z] points");
    }
    const m = loft(rings, a.smooth !== false, !!a.closed_path, true);
    return { scene: { added: addMeshPart(S, a, m, "Loft"), scene_triangles: triTotal(S) }, dirty: true };
  }
  if (name === "add_sweep") {
    const path = a.path, prof2 = a.profile;
    if (!Array.isArray(path) || path.length < 2 || path.length > 200 || !path.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) throw new Error("path needs 2-200 [x,y,z] points");
    if (!Array.isArray(prof2) || prof2.length < 3 || prof2.length > 32 || !prof2.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) throw new Error("profile needs 3-32 [x,y] points");
    const sc = Array.isArray(a.scales) && a.scales.length === path.length && a.scales.every((x) => typeof x === "number" && x > 0) ? a.scales : null;
    const m = sweep(path, prof2, sc, !!a.closed_path, a.smooth !== false);
    return { scene: { added: addMeshPart(S, a, m, "Sweep"), scene_triangles: triTotal(S) }, dirty: true };
  }
  if (name === "set_material") {
    const ids = Array.isArray(a.ids) ? a.ids : a.id != null ? [a.id] : [];
    if (!ids.length) throw new Error("give id or ids");
    const done = [];
    for (const id of ids) {
      const p = S.parts.find((x) => x.id === id);
      if (!p) continue;
      if (HEX.test(a.color || "")) p.color = a.color;
      applyPbr(p, { ...a, material: a.preset, pbr: void 0 });
      done.push(id);
    }
    return { scene: { updated: done }, dirty: true };
  }
  if (name === "set_render") {
    S.render = { mode: "solid", env: "studio", shadows: true, ...S.render || {} };
    if (a.mode === "solid" || a.mode === "rendered") S.render.mode = a.mode;
    if (["studio", "day", "sunset", "night", "overcast"].includes(a.environment)) S.render.env = a.environment;
    if (typeof a.shadows === "boolean") S.render.shadows = a.shadows;
    return { scene: { render: S.render }, dirty: true };
  }
  if (name === "duplicate_part") {
    const p = S.parts.find((x) => x.id === a.id);
    if (!p) throw new Error("no part with that id");
    const cnt = Math.max(1, Math.min(50, Math.floor(a.count || 1))), off = num3(a.offset, [0, 0, 0]), ids = [];
    if (S.parts.length + cnt > 2e3) throw new Error("part limit reached");
    for (let i = 1; i <= cnt; i++) {
      const c = JSON.parse(JSON.stringify(p));
      c.id = S.nid++;
      c.u = 0;
      c.rig = void 0;
      c.name = String(a.name || p.name).slice(0, 52) + " " + (i + 1);
      c.pos = p.pos.map((v, k) => Math.round((v + off[k] * i) * 1e3) / 1e3);
      S.parts.push(c);
      ids.push(c.id);
    }
    return { scene: { ids }, dirty: true };
  }
  if (name === "create_rig") {
    if (S.parts.some((p) => p.rig)) throw new Error("this scene already has a default rig");
    const r = makeR6(S, { pos: num3(a.pos, [0, 0, 0]), torso_color: HEX.test(a.torso_color) ? a.torso_color : void 0, head_color: HEX.test(a.head_color) ? a.head_color : void 0, skin_color: HEX.test(a.skin_color) ? a.skin_color : void 0, legs_color: HEX.test(a.legs_color) ? a.legs_color : void 0 });
    return { scene: { parts: r.parts, bones: r.joints, tip: "Use add_animation_preset, set_keyframes or set_pose, then play_animation." }, dirty: true };
  }
  if (name === "add_bone") {
    const A = S.parts.find((p) => p.id === a.parent), B = S.parts.find((p) => p.id === a.child);
    if (!A || !B || A === B) throw new Error("parent and child must be two different existing parts");
    if ((S.joints || []).some((j2) => j2.b === B.id)) throw new Error("the child part already has a bone");
    let x = A.id, n = 0;
    const by = {};
    (S.joints || []).forEach((j2) => {
      by[j2.b] = j2;
    });
    while (by[x] && n++ < 500) {
      x = by[x].a;
      if (x === B.id) throw new Error("that would create a loop in the bone tree");
    }
    const h = B.size.map((v) => v / 2), pv = num3(a.pos, [0, 1, 2].map((k) => Math.round(Math.max(B.pos[k] - h[k], Math.min(B.pos[k] + h[k], A.pos[k])) * 100) / 100));
    S.joints = S.joints || [];
    const j = { id: (S.joints.reduce((m, q) => Math.max(m, q.id || 0), 0) || 0) + 1, a: A.id, b: B.id, p: pv, n: String(a.name || B.name).slice(0, 40) };
    S.joints.push(j);
    return { scene: { bone: j.id, name: j.n, pivot: j.p }, dirty: true };
  }
  if (name === "update_bone") {
    const j = needBone(S, a.bone);
    if (typeof a.name === "string") j.n = a.name.slice(0, 40);
    j.p = num3(a.pos, j.p);
    return { scene: { bone: j.id, name: j.n, pivot: j.p }, dirty: true };
  }
  if (name === "delete_bone") {
    const j = needBone(S, a.bone);
    S.joints = S.joints.filter((x) => x !== j);
    S.anims.forEach((an) => {
      delete an.keys[j.id];
    });
    return { scene: { deleted: j.id }, dirty: true };
  }
  if (name === "list_bones") return { scene: { bones: bonesOut(S) }, dirty: false };
  if (name === "create_animation") {
    const an = { id: nextAnimId(S), name: String(a.name || "Animation " + (S.anims.length + 1)).slice(0, 40), len: Math.max(0.1, Math.min(120, +a.length || 1)), loop: a.loop !== false, keys: {} };
    if (S.anims.length >= 40) throw new Error("animation limit reached (40)");
    S.anims.push(an);
    return { scene: { animation: an.id, name: an.name }, dirty: true };
  }
  if (name === "set_keyframes") {
    const an = needAnim(S, a.animation), j = needBone(S, a.bone);
    if (!Array.isArray(a.keys) || !a.keys.length || a.keys.length > 300) throw new Error("keys needs 1-300 entries");
    setKeys(an, j.id, a.keys.map((k) => ({ t: k.time ?? k.t, r: k.rot ?? k.r, p: k.pos ?? k.p, ease: k.ease, e: k.e })));
    return { scene: { animation: an.id, bone: j.n || j.id, keys: an.keys[j.id].length, length: an.len }, dirty: true };
  }
  if (name === "set_pose") {
    const an = needAnim(S, a.animation);
    if (!a.poses || typeof a.poses !== "object") throw new Error("poses must be an object {boneName: [x,y,z]}");
    const set = [], missing = [];
    for (const [bn, v] of Object.entries(a.poses)) {
      const j = findBone(S, bn);
      if (!j) {
        missing.push(bn);
        continue;
      }
      const k = Array.isArray(v) ? { t: a.time, r: v } : { t: a.time, r: v.rot ?? v.r ?? [0, 0, 0], p: v.pos ?? v.p, ease: v.ease || a.ease };
      if (!k.ease) k.ease = a.ease;
      setKeys(an, j.id, [k]);
      set.push(bn);
    }
    return { scene: { animation: an.id, time: a.time, set, missing_bones: missing, length: an.len }, dirty: true };
  }
  if (name === "delete_keyframes") {
    const an = needAnim(S, a.animation);
    const j = a.bone != null ? needBone(S, a.bone) : null;
    let n = 0;
    for (const k of Object.keys(an.keys)) {
      if (j && +k !== j.id) continue;
      const before = an.keys[k].length;
      an.keys[k] = a.time != null ? an.keys[k].filter((x) => Math.abs(x.t - a.time) > 0.01) : [];
      n += before - an.keys[k].length;
      if (!an.keys[k].length) delete an.keys[k];
    }
    return { scene: { removed: n }, dirty: true };
  }
  if (name === "update_animation") {
    const an = needAnim(S, a.animation);
    if (typeof a.name === "string") an.name = a.name.slice(0, 40);
    if (typeof a.length === "number" && a.length > 0) an.len = Math.min(120, a.length);
    if (typeof a.loop === "boolean") an.loop = a.loop;
    return { scene: { animation: an.id, name: an.name, length: an.len, loop: an.loop }, dirty: true };
  }
  if (name === "list_animations") return { scene: { animations: S.anims.map((x) => ({ id: x.id, name: x.name, length: x.len, loop: x.loop, bones: Object.keys(x.keys).length })) }, dirty: false };
  if (name === "get_animation") {
    const an = needAnim(S, a.animation);
    const names = {};
    (S.joints || []).forEach((j) => {
      names[j.id] = j.n || j.id;
    });
    return { scene: { id: an.id, name: an.name, length: an.len, loop: an.loop, bones: Object.fromEntries(Object.entries(an.keys).map(([k, v]) => [names[k] ?? k, v])) }, dirty: false };
  }
  if (name === "delete_animation") {
    const an = needAnim(S, a.animation);
    S.anims = S.anims.filter((x) => x !== an);
    return { scene: { deleted: an.id }, dirty: true };
  }
  if (name === "add_animation_preset") {
    if (!(S.joints || []).some((j) => j.n === "Right Shoulder")) throw new Error("presets need the default rig: call create_rig first");
    const an = addPreset(S, String(a.preset), a.name ? String(a.name).slice(0, 40) : void 0);
    return { scene: { animation: an.id, name: an.name, length: an.len, loop: an.loop }, dirty: true };
  }
  if (name === "play_animation") {
    const an = needAnim(S, a.animation);
    S.play = { anim: an.id, loop: typeof a.loop === "boolean" ? a.loop : an.loop, speed: Math.max(0.1, Math.min(4, +a.speed || 1)), n: Date.now() };
    return { scene: { playing: an.name, note: "The app starts playing within ~3 seconds (MCP Live must be on)." }, dirty: true };
  }
  throw new Error("unknown tool: " + name);
}

// worker/looptools.js
function circle(m, o) {
  const L2 = o && o.loop;
  if (!Array.isArray(L2) || L2.length < 3 || new Set(L2).size !== L2.length || L2.some((i) => !m.v[i])) throw new Error("circle needs loop:[vertex ids in order], at least 3");
  const P2 = L2.map((i) => m.v[i]), c = [0, 1, 2].map((k) => P2.reduce((s, p) => s + p[k], 0) / P2.length), n = [0, 0, 0];
  P2.forEach((a, i) => {
    const b = P2[(i + 1) % P2.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  });
  const unit = (a) => {
    const l = Math.hypot(...a);
    if (l < 1e-9) throw new Error("loop is degenerate");
    return a.map((x) => x / l);
  };
  const N = unit(n), flat = P2.map((p) => {
    const d = p.map((x, k) => x - c[k]), h = d[0] * N[0] + d[1] * N[1] + d[2] * N[2];
    return d.map((x, k) => x - N[k] * h);
  });
  const r = Number.isFinite(o.radius) && o.radius > 0 ? o.radius : flat.reduce((s, d) => s + Math.hypot(...d), 0) / P2.length;
  const X = unit(flat[0]), Y = [N[1] * X[2] - N[2] * X[1], N[2] * X[0] - N[0] * X[2], N[0] * X[1] - N[1] * X[0]];
  const v = m.v.map((p) => p.slice());
  L2.forEach((id, i) => {
    const a = i / L2.length * Math.PI * 2;
    v[id] = c.map((x, k) => x + r * (Math.cos(a) * X[k] + Math.sin(a) * Y[k]));
  });
  return { v, f: m.f.map((q) => q.slice()), s: m.s };
}

// worker/halfedge.js
function halfEdges(m) {
  const he = [], first = [], key = /* @__PURE__ */ new Map();
  m.f.forEach((q, fi) => {
    const s = he.length;
    first[fi] = s;
    q.forEach((a, i) => {
      const b = q[(i + 1) % q.length], k = a + ">" + b;
      if (key.has(k)) throw new Error("non-manifold edge or flipped face; run fix_normals / merge_by_distance first");
      key.set(k, he.length);
      he.push({ from: a, to: b, face: fi, next: s + (i + 1) % q.length, twin: -1 });
    });
  });
  he.forEach((h) => {
    const t = key.get(h.to + ">" + h.from);
    if (t !== void 0) h.twin = t;
  });
  return { he, first, find: (a, b) => key.get(a + ">" + b) ?? key.get(b + ">" + a) };
}
function loopCut(m, o) {
  const e = o && o.edge;
  if (!Array.isArray(e)) throw new Error("loop_cut needs edge:[vertexA,vertexB]");
  const H = halfEdges(m), he = H.he, start = H.find(e[0], e[1]);
  if (start === void 0) throw new Error("no such edge");
  const t = Math.max(0.01, Math.min(0.99, Number.isFinite(o.t) ? o.t : 0.5)), v = m.v.map((p) => p.slice()), mid = /* @__PURE__ */ new Map(), cut2 = /* @__PURE__ */ new Map();
  const point = (a, b) => {
    const k = Math.min(a, b) + "_" + Math.max(a, b);
    if (!mid.has(k)) {
      mid.set(k, v.length);
      v.push(v[a].map((x, i) => x + (v[b][i] - x) * t));
    }
    return mid.get(k);
  };
  const walk = (h) => {
    while (h >= 0) {
      const x = he[h];
      if (m.f[x.face].length !== 4 || cut2.has(x.face)) return;
      const opp = he[he[x.next].next];
      cut2.set(x.face, [x, opp, point(x.from, x.to), point(opp.to, opp.from)]);
      h = opp.twin;
    }
  };
  walk(start);
  walk(he[start].twin);
  if (!cut2.size) throw new Error("loop_cut only runs through quad faces");
  const f = [];
  m.f.forEach((q, fi) => {
    const c = cut2.get(fi);
    if (c) {
      const [x, opp, p, r] = c;
      f.push([x.from, p, r, opp.to], [p, x.to, opp.from, r]);
      return;
    }
    const n = [];
    q.forEach((a, i) => {
      n.push(a);
      const b = q[(i + 1) % q.length], k = Math.min(a, b) + "_" + Math.max(a, b);
      if (mid.has(k)) n.push(mid.get(k));
    });
    f.push(n);
  });
  return { v, f, s: m.s };
}
function bridge(m, o) {
  const [i, j] = o && o.faces || [], A = m.f[i], B = m.f[j];
  if (!A || !B || i === j || A.length !== B.length || A.some((x) => B.includes(x))) throw new Error("bridge needs faces:[i,j], two separate faces with equal corner counts");
  const n = A.length, R = B.slice().reverse(), d = (a, b) => Math.hypot(...m.v[a].map((x, k) => x - m.v[b][k]));
  let best = 0, min = Infinity;
  for (let s = 0; s < n; s++) {
    const sum = A.reduce((q, a, k) => q + d(a, R[(k + s) % n]), 0);
    if (sum < min) {
      min = sum;
      best = s;
    }
  }
  const f = m.f.filter((_, k) => k !== i && k !== j).map((q) => q.slice());
  A.forEach((a, k) => f.push([a, A[(k + 1) % n], R[(k + 1 + best) % n], R[(k + best) % n]]));
  return { v: m.v.map((p) => p.slice()), f, s: m.s };
}

// worker/blender.js
var TAU3 = Math.PI * 2;
var D2R = Math.PI / 180;
var isNum3 = (x) => typeof x === "number" && isFinite(x);
var num4 = (x, d) => isNum3(x) ? x : d;
var pos = (x, d) => isNum3(x) && x > 0 ? x : d;
var ci2 = (x, d, lo, hi) => Math.max(lo, Math.min(hi, isNum3(x) ? Math.floor(x) : d));
var r4 = (x) => Math.round(x * 1e4) / 1e4;
var fail = (m) => {
  throw new Error(m);
};
var LIM = { V: 12e3, F: 24e3 };
var sub2 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
var add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
var mul2 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
var dot2 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
var cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
var len = (a) => Math.hypot(a[0], a[1], a[2]);
var nrm2 = (a) => {
  const l = len(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
var lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
var AX = { x: 0, y: 1, z: 2, X: 0, Y: 1, Z: 2 };
var axisOf = (a, d = 1) => a == null ? d : AX[a] !== void 0 ? AX[a] : fail("axis must be x, y or z");
function clone(m) {
  return { v: m.v.map((p) => p.slice()), f: m.f.map((q) => q.slice()), s: !!m.s };
}
function normalOf(v, q) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < q.length; i++) {
    const a = v[q[i]], b = v[q[(i + 1) % q.length]];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return [x, y, z];
}
function centerOf(v, q) {
  let x = 0, y = 0, z = 0;
  for (const i of q) {
    x += v[i][0];
    y += v[i][1];
    z += v[i][2];
  }
  const n = q.length;
  return [x / n, y / n, z / n];
}
function triCount2(m) {
  return m.f.reduce((s, q) => s + Math.max(0, q.length - 2), 0);
}
function bounds(m) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of m.v) for (let k = 0; k < 3; k++) {
    if (p[k] < mn[k]) mn[k] = p[k];
    if (p[k] > mx[k]) mx[k] = p[k];
  }
  return { min: mn, max: mx, size: sub2(mx, mn), center: mul2(add(mn, mx), 0.5) };
}
function limits(m) {
  if (m.v.length > LIM.V || m.f.length > LIM.F) fail(`mesh would have ${m.v.length} vertices / ${m.f.length} faces (max ${LIM.V}/${LIM.F}). Use fewer levels/cuts or decimate first.`);
  return m;
}
var EK = 1048576;
var ek = (a, b) => a < b ? a * EK + b : b * EK + a;
function edgeMap(f) {
  const E = /* @__PURE__ */ new Map();
  f.forEach((q, fi) => {
    for (let i = 0; i < q.length; i++) {
      const a = q[i], b = q[(i + 1) % q.length], k = ek(a, b);
      let l = E.get(k);
      if (!l) E.set(k, l = []);
      l.push({ fi, a, b, i });
    }
  });
  return E;
}
function compact(m) {
  const used = new Int32Array(m.v.length).fill(-1), v = [], f = [];
  for (const q of m.f) {
    const c = [];
    for (const i of q) if (c[c.length - 1] !== i) c.push(i);
    while (c.length > 1 && c[0] === c[c.length - 1]) c.pop();
    if (c.length < 3 || new Set(c).size < 3) continue;
    f.push(c.map((i) => {
      if (used[i] < 0) {
        used[i] = v.length;
        v.push(m.v[i]);
      }
      return used[i];
    }));
  }
  return { v, f, s: !!m.s };
}
function weld(m, o) {
  const eps = pos(o && o.distance, 1e-4), inv = 1 / eps, map = /* @__PURE__ */ new Map(), idx = new Array(m.v.length), nv = [];
  m.v.forEach((p, i) => {
    const key = Math.round(p[0] * inv) + "," + Math.round(p[1] * inv) + "," + Math.round(p[2] * inv);
    let j = map.get(key);
    if (j === void 0) {
      j = nv.length;
      nv.push(p.slice());
      map.set(key, j);
    }
    idx[i] = j;
  });
  return compact({ v: nv, f: m.f.map((q) => q.map((i) => idx[i])), s: m.s });
}
function earTri(V, q) {
  var n = q.length, out2 = [], i;
  if (n < 4) {
    if (n === 3) out2.push([q[0], q[1], q[2]]);
    return out2;
  }
  var N = [0, 0, 0];
  for (i = 0; i < n; i++) {
    var a = V[q[i]], b = V[q[(i + 1) % n]];
    N[0] += (a[1] - b[1]) * (a[2] + b[2]);
    N[1] += (a[2] - b[2]) * (a[0] + b[0]);
    N[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  var ax = Math.abs(N[0]), ay = Math.abs(N[1]), az = Math.abs(N[2]), d = ax > ay && ax > az ? 0 : ay > az ? 1 : 2, u = (d + 1) % 3, w = (d + 2) % 3, sg = N[d] < 0 ? -1 : 1, r = q.slice(), g = 0;
  function cr2(a2, b2, c) {
    return sg * ((V[b2][u] - V[a2][u]) * (V[c][w] - V[a2][w]) - (V[b2][w] - V[a2][w]) * (V[c][u] - V[a2][u]));
  }
  while (r.length > 3 && g++ < 300) {
    var cut2 = false;
    for (i = 0; i < r.length; i++) {
      var A = r[(i + r.length - 1) % r.length], B = r[i], C = r[(i + 1) % r.length];
      if (cr2(A, B, C) <= 1e-12) continue;
      if (r.some(function(p) {
        return p !== A && p !== B && p !== C && cr2(A, B, p) >= 0 && cr2(B, C, p) >= 0 && cr2(C, A, p) >= 0;
      })) continue;
      out2.push([A, B, C]);
      r.splice(i, 1);
      cut2 = true;
      break;
    }
    if (!cut2) break;
  }
  for (i = 1; i < r.length - 1; i++) out2.push([r[0], r[i], r[i + 1]]);
  return out2;
}
function triangulate(m) {
  const f = [];
  for (const q of m.f) f.push(...earTri(m.v, q));
  return limits({ v: m.v.map((p) => p.slice()), f, s: m.s });
}
function flipNormals(m, o) {
  const R = clone(m), sel = new Set(pickFaces(R, o && o.faces));
  R.f = R.f.map((q, i) => sel.has(i) ? q.slice().reverse() : q);
  return R;
}
function fixNormals(m, o) {
  const R = clone(m), F = R.f.length, E = edgeMap(R.f), comp = new Int32Array(F).fill(-1), closed = [];
  let nc = 0;
  for (let s = 0; s < F; s++) {
    if (comp[s] >= 0) continue;
    comp[s] = nc;
    closed[nc] = true;
    const st = [s];
    while (st.length) {
      const i = st.pop(), q = R.f[i];
      for (let k = 0; k < q.length; k++) {
        const a = q[k], b = q[(k + 1) % q.length], l = E.get(ek(a, b));
        if (l.length !== 2) {
          closed[nc] = false;
          continue;
        }
        const j = l[0].fi === i ? l[1].fi : l[0].fi;
        if (j === i) continue;
        if (comp[j] >= 0) continue;
        const g = R.f[j];
        let same = false;
        for (let t = 0; t < g.length; t++) if (g[t] === a && g[(t + 1) % g.length] === b) same = true;
        if (same) g.reverse();
        comp[j] = nc;
        st.push(j);
      }
    }
    nc++;
  }
  if (!o || o.outward !== false) {
    const vol = new Float64Array(nc);
    R.f.forEach((q, i) => {
      for (let k = 1; k < q.length - 1; k++) vol[comp[i]] += dot2(R.v[q[0]], cross(R.v[q[k]], R.v[q[k + 1]])) / 6;
    });
    R.f = R.f.map((q, i) => closed[comp[i]] && vol[comp[i]] < 0 ? q.slice().reverse() : q);
  }
  return R;
}
function deleteFaces(m, o) {
  const R = clone(m), sel = new Set(pickFaces(R, o && o.faces));
  R.f = R.f.filter((_, i) => !sel.has(i));
  if (!R.f.length) fail("that would delete every face");
  return compact(R);
}
function keepFaces(m, o) {
  const R = clone(m), sel = new Set(pickFaces(R, o && o.faces));
  R.f = R.f.filter((_, i) => sel.has(i));
  if (!R.f.length) fail("selection is empty");
  return compact(R);
}
function join(list) {
  const v = [], f = [];
  for (const m of list) {
    const o = v.length;
    m.v.forEach((p) => v.push(p.slice()));
    m.f.forEach((q) => f.push(q.map((i) => i + o)));
  }
  return limits({ v, f, s: list.length ? !!list[0].s : false });
}
var DIRS = { top: [0, 1, 0], bottom: [0, -1, 0], right: [1, 0, 0], left: [-1, 0, 0], front: [0, 0, -1], back: [0, 0, 1], "+x": [1, 0, 0], "-x": [-1, 0, 0], "+y": [0, 1, 0], "-y": [0, -1, 0], "+z": [0, 0, 1], "-z": [0, 0, -1] };
function pickFaces(m, s) {
  const n = m.f.length;
  if (s == null || s === "all") return [...Array(n).keys()];
  if (Array.isArray(s)) {
    for (const x of s) if (!Number.isInteger(x) || x < 0 || x >= n) fail("face index out of range: " + x + " (mesh has " + n + " faces)");
    return [...new Set(s)];
  }
  if (typeof s === "string") {
    if (!DIRS[s]) fail("unknown face selection '" + s + "'. Use all, top, bottom, left, right, front, back, a list of ids, or an object.");
    s = { dir: s };
  }
  if (typeof s !== "object") fail("bad face selection");
  const dir = s.dir !== void 0 ? s.dir : s.facing;
  let d = null;
  if (dir != null) {
    d = typeof dir === "string" ? DIRS[dir] : dir;
    if (!d) fail("unknown dir '" + dir + "'");
    d = nrm2(d);
  }
  const minDot = num4(s.min_dot, 0.6), ax = s.axis ? axisOf(s.axis) : -1, ids = Array.isArray(s.ids) ? new Set(s.ids) : null, bx = s.box;
  const out2 = [];
  for (let i = 0; i < n; i++) {
    const q = m.f[i];
    let ok = true;
    if (d && dot2(nrm2(normalOf(m.v, q)), d) < minDot) ok = false;
    if (ok && (bx || ax >= 0)) {
      const c = centerOf(m.v, q);
      if (bx && !(c[0] >= bx[0][0] && c[1] >= bx[0][1] && c[2] >= bx[0][2] && c[0] <= bx[1][0] && c[1] <= bx[1][1] && c[2] <= bx[1][2])) ok = false;
      if (ax >= 0) {
        if (isNum3(s.min) && c[ax] < s.min) ok = false;
        if (isNum3(s.max) && c[ax] > s.max) ok = false;
      }
    }
    if (ok && ids && !ids.has(i)) ok = false;
    if (s.invert ? !ok : ok) out2.push(i);
  }
  return out2;
}
function vertsOf(m, faces) {
  const s = /* @__PURE__ */ new Set();
  for (const i of faces) for (const j of m.f[i]) s.add(j);
  return s;
}
function eulerMat(r) {
  const x = r[0] * D2R, y = r[1] * D2R, z = r[2] * D2R, a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  return [c * e, -c * f, d, a * f + b * e * d, a * e - b * f * d, -b * c, b * f - a * e * d, b * e + a * f * d, a * c];
}
var applyM = (M, p) => [M[0] * p[0] + M[1] * p[1] + M[2] * p[2], M[3] * p[0] + M[4] * p[1] + M[5] * p[2], M[6] * p[0] + M[7] * p[1] + M[8] * p[2]];
var applyMT = (M, p) => [M[0] * p[0] + M[3] * p[1] + M[6] * p[2], M[1] * p[0] + M[4] * p[1] + M[7] * p[2], M[2] * p[0] + M[5] * p[1] + M[8] * p[2]];
var vec3 = (a, d) => Array.isArray(a) && a.length === 3 && a.every(isNum3) ? a : isNum3(a) ? [a, a, a] : d;
function worldVerts(p) {
  const s = p.size || [1, 1, 1], M = eulerMat(p.rot || [0, 0, 0]);
  return p.mesh.v.map((a) => add(applyM(M, [a[0] * s[0], a[1] * s[1], a[2] * s[2]]), p.pos));
}
function toLocal(p, W) {
  const s = p.size || [1, 1, 1], M = eulerMat(p.rot || [0, 0, 0]);
  return W.map((w) => {
    const q = applyMT(M, sub2(w, p.pos));
    return [q[0] / (s[0] || 1), q[1] / (s[1] || 1), q[2] / (s[2] || 1)];
  });
}
function transform(m, o) {
  o = o || {};
  const R = clone(m), faces = pickFaces(R, o.faces), selV = o.faces == null || o.faces === "all" ? new Set(R.v.keys()) : vertsOf(R, faces);
  let c = [0, 0, 0];
  for (const i of selV) c = add(c, R.v[i]);
  c = mul2(c, 1 / Math.max(1, selV.size));
  const pv = vec3(o.pivot, c), tr = vec3(o.translate, [0, 0, 0]), ro = vec3(o.rotate, [0, 0, 0]), sc = vec3(o.scale, [1, 1, 1]), rad = num4(o.radius, 0);
  const wt = new Float32Array(R.v.length);
  for (const i of selV) wt[i] = 1;
  if (rad > 0 && selV.size < R.v.length) {
    const sel = [...selV], big = sel.length * R.v.length > 4e6;
    for (let i = 0; i < R.v.length; i++) {
      if (selV.has(i)) continue;
      let dm = Infinity;
      if (big) dm = len(sub2(R.v[i], c));
      else for (const j of sel) {
        const dd = len(sub2(R.v[i], R.v[j]));
        if (dd < dm) dm = dd;
      }
      if (dm < rad) {
        const t = 1 - dm / rad;
        wt[i] = t * t * (3 - 2 * t);
      }
    }
  }
  for (let i = 0; i < R.v.length; i++) {
    const w = wt[i];
    if (!w) continue;
    let p = sub2(R.v[i], pv);
    p = [p[0] * (1 + (sc[0] - 1) * w), p[1] * (1 + (sc[1] - 1) * w), p[2] * (1 + (sc[2] - 1) * w)];
    if (ro[0] || ro[1] || ro[2]) p = applyM(eulerMat(mul2(ro, w)), p);
    R.v[i] = add(add(p, pv), mul2(tr, w));
  }
  return R;
}
var vnormals = (m, faces) => {
  const N = m.v.map(() => [0, 0, 0]);
  for (const fi of faces) {
    const q = m.f[fi], n = normalOf(m.v, q);
    for (const i of q) {
      N[i][0] += n[0];
      N[i][1] += n[1];
      N[i][2] += n[2];
    }
  }
  return N.map(nrm2);
};
function extrude2(m, o) {
  o = o || {};
  const R = clone(m), sel = pickFaces(R, o.faces);
  if (!sel.length) fail("no faces selected for extrude");
  const dist2 = num4(o.distance, 1), sc = vec3(o.scale, [1, 1, 1]), ro = vec3(o.rotate, [0, 0, 0]), dir = o.direction ? nrm2(o.direction) : null;
  const groups = o.individual ? sel.map((x) => [x]) : [sel];
  for (const g of groups) {
    const cnt = /* @__PURE__ */ new Map(), dirs = [];
    for (const fi of g) {
      const q = R.f[fi];
      for (let i = 0; i < q.length; i++) {
        const a = q[i], b = q[(i + 1) % q.length], k = ek(a, b);
        cnt.set(k, (cnt.get(k) || 0) + 1);
        dirs.push([a, b, k]);
      }
    }
    const VN = dir ? null : vnormals(R, g), nidx = /* @__PURE__ */ new Map();
    for (const fi of g) for (const i of R.f[fi]) if (!nidx.has(i)) {
      nidx.set(i, R.v.length);
      R.v.push(R.v[i].slice());
    }
    let c = [0, 0, 0];
    for (const [i, j] of nidx) {
      const p = add(R.v[i], mul2(dir || VN[i], dist2));
      R.v[j] = p;
      c = add(c, p);
    }
    c = mul2(c, 1 / nidx.size);
    if (sc[0] !== 1 || sc[1] !== 1 || sc[2] !== 1 || ro[0] || ro[1] || ro[2]) {
      const M = eulerMat(ro);
      for (const j of nidx.values()) {
        let p = sub2(R.v[j], c);
        p = [p[0] * sc[0], p[1] * sc[1], p[2] * sc[2]];
        R.v[j] = add(applyM(M, p), c);
      }
    }
    for (const [a, b, k] of dirs) if (cnt.get(k) === 1) R.f.push([a, b, nidx.get(b), nidx.get(a)]);
    for (const fi of g) R.f[fi] = R.f[fi].map((i) => nidx.get(i));
  }
  return limits(compact(R));
}
function insetCorners(v, q, t) {
  const k = q.length, n = nrm2(normalOf(v, q)), inw = [], out2 = [];
  for (let i = 0; i < k; i++) inw.push(nrm2(cross(n, sub2(v[q[(i + 1) % k]], v[q[i]]))));
  for (let i = 0; i < k; i++) {
    const p = (i + k - 1) % k, n1 = inw[p], n2 = inw[i], t1 = t[p], t2 = t[i], c = dot2(n1, n2);
    let o;
    if (c > 0.9995) o = mul2(add(n1, n2), (t1 + t2) / 4);
    else {
      const d = 1 - c * c, a = (t1 - t2 * c) / d, b = (t2 - t1 * c) / d;
      o = add(mul2(n1, a), mul2(n2, b));
      const l = len(o), mx = Math.max(t1, t2) * 4;
      if (l > mx) o = mul2(o, mx / l);
    }
    out2.push(add(v[q[i]], o));
  }
  return out2;
}
var minEdge = (v, q) => {
  let m = Infinity;
  for (let i = 0; i < q.length; i++) m = Math.min(m, len(sub2(v[q[(i + 1) % q.length]], v[q[i]])));
  return m;
};
function inset(m, o) {
  o = o || {};
  const R = clone(m), sel = pickFaces(R, o.faces);
  if (!sel.length) fail("no faces selected for inset");
  const depth = num4(o.depth, 0), keepFace = [];
  for (const fi of sel) {
    const q = R.f[fi], k = q.length, n = nrm2(normalOf(R.v, q)), c = centerOf(R.v, q);
    let pts;
    if (isNum3(o.thickness)) {
      let t = Math.abs(o.thickness), mx = 0.45 * minEdge(R.v, q);
      t = Math.min(t, mx);
      pts = insetCorners(R.v, q, q.map(() => t));
    } else {
      const a = Math.max(0.01, Math.min(0.95, num4(o.amount, 0.25)));
      pts = q.map((i) => lerp3(R.v[i], c, a));
    }
    const base = R.v.length;
    pts.forEach((p) => R.v.push(add(p, mul2(n, depth))));
    for (let i = 0; i < k; i++) R.f.push([q[i], q[(i + 1) % k], base + (i + 1) % k, base + i]);
    keepFace.push([fi, q.map((_, i) => base + i)]);
  }
  for (const [fi, nq] of keepFace) R.f[fi] = nq;
  return limits(R);
}
function bevel(m, o) {
  o = o || {};
  const R = clone(m), E = edgeMap(R.f), amt = Math.abs(num4(o.amount, 0.1)), ang = num4(o.angle, 30);
  for (const l of E.values()) if (l.length !== 2) fail("bevel needs a closed mesh (every edge shared by exactly 2 faces). Run merge_by_distance / fix_normals first, or use inset on single faces.");
  const N = R.f.map((q) => nrm2(normalOf(R.v, q))), hard = /* @__PURE__ */ new Map();
  for (const [k, l] of E) hard.set(k, Math.acos(Math.max(-1, Math.min(1, dot2(N[l[0].fi], N[l[1].fi])))) / D2R >= ang - 1e-6);
  const dirE = /* @__PURE__ */ new Map();
  R.f.forEach((q, fi) => q.forEach((a, i) => dirE.set(a * EK + q[(i + 1) % q.length], [fi, i])));
  const nv = [], ring = [];
  R.f.forEach((q, fi) => {
    const k = q.length, mx = 0.45 * minEdge(R.v, q), t = q.map((a, i) => hard.get(ek(a, q[(i + 1) % k])) ? Math.min(amt, mx) : 0);
    const pts = insetCorners(R.v, q, t);
    ring[fi] = pts.map((p) => {
      nv.push(p);
      return nv.length - 1;
    });
  });
  const F = [];
  ring.forEach((r) => F.push(r));
  for (const [, l] of E) {
    const { fi: f, a, b, i } = l[0];
    const kf = R.f[f].length;
    const g = dirE.get(b * EK + a);
    if (!g) continue;
    const [gi, j] = g, kg = R.f[gi].length;
    F.push([ring[f][(i + 1) % kf], ring[f][i], ring[gi][(j + 1) % kg], ring[gi][j]]);
  }
  const seen = /* @__PURE__ */ new Set();
  R.f.forEach((q, fi) => q.forEach((_, i0) => {
    if (seen.has(fi * 64 + i0)) return;
    const poly = [];
    let cf = fi, ci0 = i0, guard = 0;
    do {
      seen.add(cf * 64 + ci0);
      poly.push(ring[cf][ci0]);
      const qq = R.f[cf], a = qq[ci0], b = qq[(ci0 + 1) % qq.length], g = dirE.get(b * EK + a);
      if (!g) {
        poly.length = 0;
        break;
      }
      cf = g[0];
      ci0 = (g[1] + 1) % R.f[cf].length;
    } while (!(cf === fi && ci0 === i0) && guard++ < 64);
    if (poly.length >= 3) F.push(poly.reverse());
  }));
  return limits(weld({ v: nv.map((p) => p.map(r4)), f: F, s: false }, { distance: 1e-5 }));
}
function subdivide(m, o) {
  let R = clone(m);
  const n = ci2(o && (o.cuts ?? o.levels), 1, 1, 4);
  for (let t = 0; t < n; t++) {
    const mid = /* @__PURE__ */ new Map(), v = R.v.map((p) => p.slice()), f = [];
    const em = (a, b) => {
      const k = ek(a, b);
      let i = mid.get(k);
      if (i === void 0) {
        i = v.length;
        v.push(mul2(add(R.v[a], R.v[b]), 0.5));
        mid.set(k, i);
      }
      return i;
    };
    for (const q of R.f) {
      const k = q.length, c = v.length;
      v.push(centerOf(R.v, q));
      const e = q.map((a, i) => em(a, q[(i + 1) % k]));
      for (let i = 0; i < k; i++) f.push([q[i], e[i], c, e[(i + k - 1) % k]]);
    }
    R = limits({ v, f, s: R.s });
  }
  return R;
}
function catmull(m, o) {
  let R = clone(m);
  const n = ci2(o && (o.levels ?? o.cuts), 1, 1, 3);
  for (let t = 0; t < n; t++) {
    const { v, f } = R, nV = v.length, nF = f.length, fp = f.map((q) => centerOf(v, q)), E = /* @__PURE__ */ new Map(), vf = v.map(() => []), ve = v.map(() => /* @__PURE__ */ new Set());
    f.forEach((q, fi) => q.forEach((a, i) => {
      const b = q[(i + 1) % q.length], k = ek(a, b);
      let e = E.get(k);
      if (!e) E.set(k, e = { a, b, fs: [], id: -1 });
      e.fs.push(fi);
      vf[a].push(fi);
      ve[a].add(k);
      ve[b].add(k);
    }));
    const nv = v.map((p) => p.slice());
    fp.forEach((p) => nv.push(p));
    for (const e of E.values()) {
      e.id = nv.length;
      nv.push(e.fs.length === 2 ? mul2(add(add(v[e.a], v[e.b]), add(fp[e.fs[0]], fp[e.fs[1]])), 0.25) : mul2(add(v[e.a], v[e.b]), 0.5));
    }
    for (let i = 0; i < nV; i++) {
      const n2 = vf[i].length;
      if (!n2) continue;
      const edges = [...ve[i]].map((k) => E.get(k)), bnd = edges.filter((e) => e.fs.length !== 2);
      if (bnd.length) {
        if (bnd.length === 2) {
          const o1 = bnd[0].a === i ? bnd[0].b : bnd[0].a, o2 = bnd[1].a === i ? bnd[1].b : bnd[1].a;
          nv[i] = mul2(add(add(mul2(v[i], 6), v[o1]), v[o2]), 1 / 8);
        }
        continue;
      }
      let F = [0, 0, 0];
      vf[i].forEach((fi) => {
        F = add(F, fp[fi]);
      });
      F = mul2(F, 1 / n2);
      let Rr = [0, 0, 0];
      edges.forEach((e) => {
        Rr = add(Rr, mul2(add(v[e.a], v[e.b]), 0.5));
      });
      Rr = mul2(Rr, 1 / edges.length);
      nv[i] = mul2(add(add(F, mul2(Rr, 2)), mul2(v[i], n2 - 3)), 1 / n2);
    }
    const nf = [];
    f.forEach((q, fi) => {
      const k = q.length, e = q.map((a, i) => E.get(ek(a, q[(i + 1) % k])).id);
      for (let i = 0; i < k; i++) nf.push([q[i], e[i], nV + fi, e[(i + k - 1) % k]]);
    });
    R = limits({ v: nv, f: nf, s: true });
  }
  R.s = true;
  return R;
}
function smooth(m, o) {
  o = o || {};
  const R = clone(m), it = ci2(o.iterations, 2, 1, 50), lam = Math.max(0.01, Math.min(1, num4(o.factor, 0.5))), keep = o.keep_volume !== false;
  const nb = R.v.map(() => /* @__PURE__ */ new Set());
  R.f.forEach((q) => q.forEach((a, i) => {
    const b = q[(i + 1) % q.length];
    nb[a].add(b);
    nb[b].add(a);
  }));
  const E = edgeMap(R.f), edge = /* @__PURE__ */ new Set();
  for (const l of E.values()) if (l.length !== 2) {
    edge.add(l[0].a);
    edge.add(l[0].b);
  }
  const free = o.faces == null || o.faces === "all" ? null : vertsOf(R, pickFaces(R, o.faces));
  const step = (k) => {
    const P2 = R.v.map((p) => p.slice());
    R.v.forEach((p, i) => {
      if (!nb[i].size || edge.has(i) || free && !free.has(i)) return;
      let c = [0, 0, 0];
      for (const j of nb[i]) c = add(c, P2[j]);
      c = mul2(c, 1 / nb[i].size);
      R.v[i] = add(p, mul2(sub2(c, p), k));
    });
  };
  for (let t = 0; t < it; t++) {
    step(lam);
    if (keep) step(-lam * 1.06);
  }
  R.s = true;
  return R;
}
function mirror(m, o) {
  o = o || {};
  const ax = axisOf(o.axis, 0), c = num4(o.center, 0), eps = pos(o.merge, 1e-3);
  let R = clone(m);
  if (o.half === "+" || o.half === "-") {
    const sg = o.half === "+" ? 1 : -1;
    R.f = R.f.filter((q) => (centerOf(R.v, q)[ax] - c) * sg >= -eps);
    R = compact(R);
  }
  const n = R.v.length, map = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (Math.abs(R.v[i][ax] - c) <= eps) {
      R.v[i][ax] = c;
      map[i] = i;
    } else {
      map[i] = -1;
    }
  }
  const nv = R.v.map((p) => p.slice());
  for (let i = 0; i < n; i++) if (map[i] < 0) {
    const p = R.v[i].slice();
    p[ax] = 2 * c - p[ax];
    map[i] = nv.length;
    nv.push(p);
  }
  const f = R.f.map((q) => q.slice());
  R.f.forEach((q) => f.push(q.map((i) => map[i]).reverse()));
  return limits(compact({ v: nv, f, s: R.s }));
}
function array(m, o) {
  o = o || {};
  let cnt = ci2(o.count, 2, 1, 200), off = vec3(o.offset, [0, 0, 0]), ro = vec3(o.rotate, [0, 0, 0]);
  const sc = vec3(o.scale, [1, 1, 1]), pv = vec3(o.pivot, [0, 0, 0]);
  if (o.radial) {
    cnt = ci2(o.radial.count, 6, 2, 200);
    const a = axisOf(o.radial.axis, 1), d = 360 / cnt;
    ro = [0, 0, 0];
    ro[a] = d;
  }
  const parts = [clone(m)];
  for (let i = 1; i < cnt; i++) {
    const M = eulerMat(mul2(ro, i)), s = [Math.pow(sc[0], i), Math.pow(sc[1], i), Math.pow(sc[2], i)], c = clone(m);
    c.v = c.v.map((p) => {
      let q = sub2(p, pv);
      q = [q[0] * s[0], q[1] * s[1], q[2] * s[2]];
      return add(add(applyM(M, q), pv), mul2(off, i));
    });
    if (ro[0] || ro[1] || ro[2]) {
    }
    parts.push(c);
    if (parts.length * m.f.length > LIM.F) fail("array would exceed " + LIM.F + " faces; lower count");
  }
  return limits(join(parts));
}
function solidify(m, o) {
  o = o || {};
  const t = num4(o.thickness, 0.2), off = Math.max(-1, Math.min(1, num4(o.offset, -1)));
  const R = clone(m);
  const N = vnormals(R, R.f.keys()), n = R.v.length, E = edgeMap(R.f);
  const outer = R.v.map((p, i) => add(p, mul2(N[i], t * (off + 1) / 2))), inner = R.v.map((p, i) => add(p, mul2(N[i], t * (off - 1) / 2)));
  const v = outer.concat(inner), f = R.f.map((q) => q.slice());
  R.f.forEach((q) => f.push(q.map((i) => i + n).reverse()));
  for (const l of E.values()) if (l.length === 1) {
    const { a, b } = l[0];
    f.push([b, a, a + n, b + n]);
  }
  return limits({ v, f, s: R.s });
}
function hash3(x, y, z, s) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177) + Math.imul(s, 144665) | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
function noise3(x, y, z, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi, s = seed | 0;
  const u = fx * fx * (3 - 2 * fx), w = fy * fy * (3 - 2 * fy), q = fz * fz * (3 - 2 * fz), h = (a, b, c) => hash3(xi + a, yi + b, zi + c, s);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), w), l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), w), q) * 2 - 1;
}
function deform(m, o) {
  o = o || {};
  const R = clone(m), b = bounds(R), type = String(o.type || ""), ax = axisOf(o.axis, 1);
  const free = o.faces == null || o.faces === "all" ? null : vertsOf(R, pickFaces(R, o.faces)), span = Math.max(1e-6, b.size[ax]), lo = b.min[ax];
  const each = (fn) => R.v.forEach((p, i) => {
    if (!free || free.has(i)) R.v[i] = fn(p, i);
  });
  const other = (a) => [(a + 1) % 3, (a + 2) % 3];
  if (type === "twist") {
    const ang = num4(o.angle, 90) * D2R, [u, w] = other(ax);
    each((p) => {
      const t = (p[ax] - lo) / span, a = ang * t, c = Math.cos(a), s = Math.sin(a), q = p.slice();
      q[u] = p[u] * c - p[w] * s;
      q[w] = p[u] * s + p[w] * c;
      return q;
    });
  } else if (type === "bend") {
    const ang = num4(o.angle, 45) * D2R, d = axisOf(o.direction, ax === 0 ? 1 : 0);
    if (d === ax) fail("bend direction must differ from axis");
    if (Math.abs(ang) < 1e-6) return R;
    const Rr = span / ang;
    each((p) => {
      const y = p[ax] - lo, x = p[d], phi = y / Rr, q = p.slice();
      q[d] = Rr - (Rr - x) * Math.cos(phi);
      q[ax] = lo + (Rr - x) * Math.sin(phi);
      return q;
    });
  } else if (type === "taper") {
    const s0 = num4(o.start, 1), s1 = num4(o.end, 0.3), [u, w] = other(ax), c = b.center;
    each((p) => {
      const k = s0 + (s1 - s0) * ((p[ax] - lo) / span), q = p.slice();
      q[u] = c[u] + (p[u] - c[u]) * k;
      q[w] = c[w] + (p[w] - c[w]) * k;
      return q;
    });
  } else if (type === "noise") {
    const st = num4(o.strength, 0.2), fr = pos(o.scale, 1), seed = ci2(o.seed, 1, 0, 99999), N = vnormals(R, R.f.keys());
    each((p, i) => {
      const n = noise3(p[0] * fr, p[1] * fr, p[2] * fr, seed) * st;
      return add(p, mul2(N[i], n));
    });
  } else if (type === "inflate") {
    const am = num4(o.amount, 0.2), N = vnormals(R, R.f.keys());
    each((p, i) => add(p, mul2(N[i], am)));
  } else if (type === "clamp") {
    each((p) => {
      const q = p.slice();
      if (isNum3(o.min) && q[ax] < o.min) q[ax] = o.min;
      if (isNum3(o.max) && q[ax] > o.max) q[ax] = o.max;
      return q;
    });
  } else if (type === "wave") {
    const al = axisOf(o.along, ax === 0 ? 2 : 0), amp = num4(o.amplitude, 0.3), wl = pos(o.wavelength, 4);
    each((p) => {
      const q = p.slice();
      q[ax] += Math.sin(p[al] / wl * TAU3) * amp;
      return q;
    });
  } else fail("deform type must be twist, bend, taper, noise, inflate, clamp or wave");
  return R;
}
function cut(m, o) {
  o = o || {};
  const ax = axisOf(o.axis, 1), val = num4(o.value, 0), keep = o.keep || "both", eps = 1e-6;
  const R = clone(m);
  const d = (p) => p[ax] - val, cache = /* @__PURE__ */ new Map(), v = R.v, out2 = [];
  const cv = (a, b) => {
    const k = ek(a, b);
    let i = cache.get(k);
    if (i === void 0) {
      const lo = Math.min(a, b), hi = Math.max(a, b), da = d(v[lo]), db = d(v[hi]);
      const p = lerp3(v[lo], v[hi], da / (da - db));
      p[ax] = val;
      i = v.length;
      v.push(p);
      cache.set(k, i);
    }
    return i;
  };
  const up = keep !== "below", dn = keep !== "above";
  for (const q of R.f) {
    const ds = q.map((i) => d(v[i]));
    if (ds.every((x) => x >= -eps)) {
      if (up) out2.push(q);
      else if (ds.every((x) => Math.abs(x) <= eps) && dn) out2.push(q);
      continue;
    }
    if (ds.every((x) => x <= eps)) {
      if (dn) out2.push(q);
      continue;
    }
    const U = [], L2 = [];
    for (let i = 0; i < q.length; i++) {
      const a = q[i], bb = q[(i + 1) % q.length], da = ds[i], db = ds[(i + 1) % q.length];
      if (da > eps) U.push(a);
      else if (da < -eps) L2.push(a);
      else {
        U.push(a);
        L2.push(a);
      }
      if (da > eps && db < -eps || da < -eps && db > eps) {
        const c = cv(a, bb);
        U.push(c);
        L2.push(c);
      }
    }
    if (up && U.length >= 3) out2.push(U);
    if (dn && L2.length >= 3) out2.push(L2);
  }
  R.f = out2;
  if (o.fill && keep !== "both") {
    const cnt = /* @__PURE__ */ new Map();
    for (const q of out2) for (let i = 0; i < q.length; i++) {
      const a = q[i], b = q[(i + 1) % q.length];
      if (Math.abs(d(v[a])) <= eps && Math.abs(d(v[b])) <= eps) cnt.set(ek(a, b), (cnt.get(ek(a, b)) || 0) + 1);
    }
    const on = /* @__PURE__ */ new Set();
    for (const [k, c] of cnt) if (c === 1) {
      on.add(Math.floor(k / EK));
      on.add(k % EK);
    }
    if (on.size >= 3) {
      const ids = [...on], [u, w] = [(ax + 1) % 3, (ax + 2) % 3];
      let cx = 0, cz = 0;
      ids.forEach((i) => {
        cx += v[i][u];
        cz += v[i][w];
      });
      cx /= ids.length;
      cz /= ids.length;
      ids.sort((a, b) => Math.atan2(v[a][w] - cz, v[a][u] - cx) - Math.atan2(v[b][w] - cz, v[b][u] - cx));
      const nn = normalOf(v, ids), want = keep === "above" ? -1 : 1;
      if (nn[ax] * want < 0) ids.reverse();
      R.f.push(ids);
    }
  }
  return limits(compact(R));
}
function decimate(m, o) {
  o = o || {};
  const T = triangulate(m), tris = T.f.length, target = Math.max(8, Math.floor(isNum3(o.target_triangles) ? o.target_triangles : tris * Math.max(0.02, Math.min(1, num4(o.ratio, 0.5)))));
  if (tris <= target) return T;
  const b = bounds(T), maxd = Math.max(b.size[0], b.size[1], b.size[2], 1e-6);
  const run = (cell) => {
    const map = /* @__PURE__ */ new Map(), idx = new Int32Array(T.v.length), sum = [], cn = [];
    T.v.forEach((p, i) => {
      const k = Math.floor((p[0] - b.min[0]) / cell) + "," + Math.floor((p[1] - b.min[1]) / cell) + "," + Math.floor((p[2] - b.min[2]) / cell);
      let j = map.get(k);
      if (j === void 0) {
        j = sum.length;
        map.set(k, j);
        sum.push([0, 0, 0]);
        cn.push(0);
      }
      idx[i] = j;
      sum[j] = add(sum[j], p);
      cn[j]++;
    });
    const seen = /* @__PURE__ */ new Set(), f = [];
    for (const q of T.f) {
      const a = idx[q[0]], bb = idx[q[1]], c = idx[q[2]];
      if (a === bb || bb === c || a === c) continue;
      const s = [a, bb, c].sort((x, y) => x - y).join("_");
      if (seen.has(s)) continue;
      seen.add(s);
      f.push([a, bb, c]);
    }
    return { v: sum.map((s, i) => mul2(s, 1 / cn[i]).map(r4)), f, s: T.s };
  };
  let lo = maxd / 400, hi = maxd / 2, best = run(hi);
  for (let i = 0; i < 14; i++) {
    const mid = Math.sqrt(lo * hi), r = run(mid);
    if (r.f.length > target) lo = mid;
    else {
      hi = mid;
      best = r;
    }
  }
  return compact(best);
}
var EPS = 1e-5;
var Plane = class _Plane {
  constructor(n, w) {
    this.n = n;
    this.w = w;
  }
  static from(a, b, c) {
    const n = nrm2(cross(sub2(b, a), sub2(c, a)));
    return new _Plane(n, dot2(n, a));
  }
  flip() {
    this.n = mul2(this.n, -1);
    this.w = -this.w;
  }
  split(poly, cf, cb, f, b) {
    let type = 0;
    const types = [];
    for (const p of poly.v) {
      const t = dot2(this.n, p) - this.w, ty = t < -EPS ? 2 : t > EPS ? 1 : 0;
      type |= ty;
      types.push(ty);
    }
    if (type === 0) (dot2(this.n, poly.plane.n) > 0 ? cf : cb).push(poly);
    else if (type === 1) f.push(poly);
    else if (type === 2) b.push(poly);
    else {
      const F = [], B = [];
      for (let i = 0; i < poly.v.length; i++) {
        const j = (i + 1) % poly.v.length, ti = types[i], tj = types[j], vi = poly.v[i], vj = poly.v[j];
        if (ti !== 2) F.push(vi);
        if (ti !== 1) B.push(vi);
        if ((ti | tj) === 3) {
          const t = (this.w - dot2(this.n, vi)) / dot2(this.n, sub2(vj, vi)), v = lerp3(vi, vj, t);
          F.push(v);
          B.push(v);
        }
      }
      if (F.length >= 3) f.push(new Poly(F, poly.plane));
      if (B.length >= 3) b.push(new Poly(B, poly.plane));
    }
  }
};
var Poly = class {
  constructor(v, plane) {
    this.v = v;
    this.plane = plane || Plane.from(v[0], v[1], v[2]);
  }
  flip() {
    this.v.reverse();
    this.plane.flip();
  }
};
var BSP = class _BSP {
  constructor(polys) {
    this.plane = null;
    this.front = null;
    this.back = null;
    this.polys = [];
    if (polys) this.build(polys);
  }
  clone() {
    const n = new _BSP();
    n.plane = this.plane && new Plane(this.plane.n.slice(), this.plane.w);
    n.front = this.front && this.front.clone();
    n.back = this.back && this.back.clone();
    n.polys = this.polys.map((p) => new Poly(p.v.map((x) => x.slice()), new Plane(p.plane.n.slice(), p.plane.w)));
    return n;
  }
  invert() {
    for (const p of this.polys) p.flip();
    if (this.plane) this.plane.flip();
    if (this.front) this.front.invert();
    if (this.back) this.back.invert();
    const t = this.front;
    this.front = this.back;
    this.back = t;
  }
  clip(polys) {
    if (!this.plane) return polys.slice();
    let f = [], b = [];
    for (const p of polys) this.plane.split(p, f, b, f, b);
    if (this.front) f = this.front.clip(f);
    b = this.back ? this.back.clip(b) : [];
    return f.concat(b);
  }
  clipTo(o) {
    this.polys = o.clip(this.polys);
    if (this.front) this.front.clipTo(o);
    if (this.back) this.back.clipTo(o);
  }
  all() {
    let r = this.polys.slice();
    if (this.front) r = r.concat(this.front.all());
    if (this.back) r = r.concat(this.back.all());
    return r;
  }
  build(polys) {
    if (!polys.length) return;
    if (!this.plane) this.plane = new Plane(polys[polys.length >> 1].plane.n.slice(), polys[polys.length >> 1].plane.w);
    const f = [], b = [];
    for (const p of polys) this.plane.split(p, this.polys, this.polys, f, b);
    if (f.length) {
      if (!this.front) this.front = new _BSP();
      this.front.build(f);
    }
    if (b.length) {
      if (!this.back) this.back = new _BSP();
      this.back.build(b);
    }
  }
};
var toPolys = (m) => {
  const T = triangulate(m), o = [];
  for (const q of T.f) {
    const a = T.v[q[0]], b = T.v[q[1]], c = T.v[q[2]];
    if (len(cross(sub2(b, a), sub2(c, a))) > 1e-10) o.push(new Poly([a, b, c]));
  }
  return o;
};
function healTJunctions(m) {
  const R = clone(m);
  for (let pass = 0; pass < 4; pass++) {
    const E = edgeMap(R.f), open = [], vs = /* @__PURE__ */ new Set();
    for (const l of E.values()) if (l.length === 1) {
      open.push(l[0]);
      vs.add(l[0].a);
      vs.add(l[0].b);
    }
    if (!open.length) break;
    const ins = /* @__PURE__ */ new Map();
    let n = 0;
    for (const e of open) {
      const A = R.v[e.a], AB = sub2(R.v[e.b], A), L2 = dot2(AB, AB);
      if (L2 < 1e-12) continue;
      for (const c of vs) {
        if (c === e.a || c === e.b) continue;
        const t = dot2(sub2(R.v[c], A), AB) / L2;
        if (t <= 1e-4 || t >= 1 - 1e-4) continue;
        if (len(sub2(R.v[c], add(A, mul2(AB, t)))) < 2e-4) {
          let l = ins.get(e.fi);
          if (!l) ins.set(e.fi, l = []);
          l.push({ i: e.i, t, c });
          n++;
        }
      }
    }
    if (!n) break;
    for (const [fi, l] of ins) {
      const q = R.f[fi], nq = [];
      for (let i = 0; i < q.length; i++) {
        nq.push(q[i]);
        l.filter((x) => x.i === i).sort((a, b) => a.t - b.t).forEach((x) => {
          if (!nq.includes(x.c)) nq.push(x.c);
        });
      }
      R.f[fi] = nq;
    }
  }
  return R;
}
function boolean(a, b, o) {
  const op = String(o && (o.mode || o.type) || "difference");
  if (triCount2(a) > 4e3 || triCount2(b) > 4e3) fail("boolean inputs are limited to 4000 triangles each. Decimate or use fewer segments.");
  const mf = manifoldBool(triangulate(a), triangulate(b), op);
  if (mf) return limits(mf);
  const A = new BSP(toPolys(a)), B = new BSP(toPolys(b));
  if (op === "union") {
    A.clipTo(B);
    B.clipTo(A);
    B.invert();
    B.clipTo(A);
    B.invert();
    A.build(B.all());
  } else if (op === "difference" || op === "subtract") {
    A.invert();
    A.clipTo(B);
    B.clipTo(A);
    B.invert();
    B.clipTo(A);
    B.invert();
    A.build(B.all());
    A.invert();
  } else if (op === "intersect") {
    A.invert();
    B.clipTo(A);
    B.invert();
    A.clipTo(B);
    B.clipTo(A);
    A.build(B.all());
    A.invert();
  } else fail("boolean op must be union, difference or intersect");
  const v = [], f = [], map = /* @__PURE__ */ new Map();
  for (const p of A.all()) f.push(p.v.map((x) => {
    const k = Math.round(x[0] * 1e4) + "," + Math.round(x[1] * 1e4) + "," + Math.round(x[2] * 1e4);
    let i = map.get(k);
    if (i === void 0) {
      i = v.length;
      v.push(x.map(r4));
      map.set(k, i);
    }
    return i;
  }));
  if (!f.length) fail("the boolean produced an empty mesh (do the two meshes overlap, and are both closed?)");
  return limits(healTJunctions(compact({ v, f, s: a.s })));
}
var smin = (a, b, k) => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
var smax = (a, b, k) => -smin(-a, -b, k);
function sdPrim(pr) {
  const c = vec3(pr.center || pr.c, [0, 0, 0]), M = pr.rot ? eulerMat(pr.rot) : null, T = String(pr.type || "sphere");
  const loc = (p) => {
    const q = sub2(p, c);
    return M ? applyMT(M, q) : q;
  };
  if (T === "sphere") {
    const r = pos(pr.radius ?? pr.r, 1);
    return (p) => len(sub2(p, c)) - r;
  }
  if (T === "ellipsoid") {
    const r = vec3(pr.radius ?? pr.r, [1, 1, 1]);
    return (p) => {
      const q = loc(p), k0 = len([q[0] / r[0], q[1] / r[1], q[2] / r[2]]), k1 = len([q[0] / (r[0] * r[0]), q[1] / (r[1] * r[1]), q[2] / (r[2] * r[2])]);
      return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : k0 * (k0 - 1) / k1;
    };
  }
  if (T === "box") {
    const s = vec3(pr.size, [1, 1, 1]), rd = num4(pr.round, 0);
    return (p) => {
      const q = loc(p), d = [Math.abs(q[0]) - s[0] / 2 + rd, Math.abs(q[1]) - s[1] / 2 + rd, Math.abs(q[2]) - s[2] / 2 + rd];
      return len([Math.max(d[0], 0), Math.max(d[1], 0), Math.max(d[2], 0)]) + Math.min(Math.max(d[0], d[1], d[2]), 0) - rd;
    };
  }
  if (T === "capsule" || T === "bone" || T === "cone") {
    const a = vec3(pr.a, [0, 0, 0]), b = vec3(pr.b, [0, 1, 0]), r1 = pos(pr.r1 ?? pr.radius ?? pr.r, 0.5), r2 = T === "cone" ? 1e-3 : pos(pr.r2 ?? pr.radius2 ?? pr.r1 ?? pr.radius ?? pr.r, r1);
    const ba = sub2(b, a), l2 = Math.max(1e-9, dot2(ba, ba));
    return (p) => {
      const pa = sub2(p, a), t = Math.max(0, Math.min(1, dot2(pa, ba) / l2));
      return len(sub2(pa, mul2(ba, t))) - (r1 + (r2 - r1) * t);
    };
  }
  if (T === "cylinder") {
    const a = vec3(pr.a, [0, -1, 0]), b = vec3(pr.b, [0, 1, 0]), r = pos(pr.radius ?? pr.r, 0.5), ba = sub2(b, a), bl = Math.max(1e-9, dot2(ba, ba)), bn = Math.sqrt(bl);
    return (p) => {
      const pa = sub2(p, a), t = dot2(pa, ba) / bl, x = len(sub2(pa, mul2(ba, t))) - r, y = (Math.abs(t - 0.5) - 0.5) * bn, e = Math.max(x, 0), g = Math.max(y, 0);
      return Math.min(Math.max(x, y), 0) + Math.hypot(e, g);
    };
  }
  if (T === "torus") {
    const R = pos(pr.radius ?? pr.R, 1.5), r = pos(pr.tube ?? pr.r, 0.4), ax = axisOf(pr.axis, 1), u = (ax + 1) % 3, w = (ax + 2) % 3;
    return (p) => {
      const q = loc(p);
      return Math.hypot(Math.hypot(q[u], q[w]) - R, q[ax]) - r;
    };
  }
  if (T === "plane") {
    const n = nrm2(pr.normal || pr.n || [0, 1, 0]), d = num4(pr.d, 0);
    return (p) => dot2(p, n) - d;
  }
  fail("unknown sculpt part type '" + T + "'. Use sphere, ellipsoid, box, capsule (bone), cone, cylinder, torus or plane.");
}
function primBounds(pr) {
  const T = String(pr.type || "sphere"), c = vec3(pr.center || pr.c, [0, 0, 0]), rr = (x) => Array.isArray(x) ? Math.max(...x) : x;
  const bx = (p, r) => ({ lo: [p[0] - r, p[1] - r, p[2] - r], hi: [p[0] + r, p[1] + r, p[2] + r] });
  if (T === "sphere") return bx(c, pos(pr.radius ?? pr.r, 1));
  if (T === "ellipsoid") return bx(c, rr(vec3(pr.radius ?? pr.r, [1, 1, 1])));
  if (T === "box") {
    const s = vec3(pr.size, [1, 1, 1]);
    return bx(c, len(s) / 2);
  }
  if (T === "torus") return bx(c, pos(pr.radius ?? pr.R, 1.5) + pos(pr.tube ?? pr.r, 0.4));
  if (T === "capsule" || T === "bone" || T === "cone" || T === "cylinder") {
    const a = vec3(pr.a, [0, 0, 0]), b = vec3(pr.b, [0, 1, 0]), r = Math.max(pos(pr.r1 ?? pr.radius ?? pr.r, 0.5), pos(pr.r2 ?? pr.radius2 ?? 0, 0));
    return { lo: [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r], hi: [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r] };
  }
  return null;
}
function sdfMesh(spec) {
  const parts = spec && spec.parts;
  if (!Array.isArray(parts) || !parts.length || parts.length > 150) fail("parts must be 1-150 sculpt shapes");
  const fns = parts.map((p) => ({ f: sdPrim(p), op: p.op === "sub" || p.op === "subtract" ? 1 : p.op === "intersect" ? 2 : 0, k: Math.max(0, num4(p.k ?? p.smooth, 0)) }));
  const mAx = spec.mirror ? axisOf(spec.mirror) : -1, mAt = num4(spec.mirror_at, 0), nz = spec.noise && num4(spec.noise.strength, 0) ? spec.noise : null;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], kmax = 0;
  parts.forEach((p, i) => {
    kmax = Math.max(kmax, fns[i].k);
    if (fns[i].op) return;
    const b = primBounds(p);
    if (!b) return;
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], b.lo[k]);
      hi[k] = Math.max(hi[k], b.hi[k]);
    }
  });
  if (!isFinite(lo[0])) fail("sculpt needs at least one 'add' shape that is not a plane");
  if (mAx >= 0) {
    const a = 2 * mAt - hi[mAx], b = 2 * mAt - lo[mAx];
    lo[mAx] = Math.min(lo[mAx], a);
    hi[mAx] = Math.max(hi[mAx], b);
  }
  const nzAmp = nz ? Math.abs(num4(nz.strength, 0)) : 0;
  const field = (p) => {
    if (mAx >= 0) {
      p = p.slice();
      p[mAx] = Math.abs(p[mAx] - mAt) + mAt;
    }
    let d = 1e9;
    for (const s of fns) {
      const x = s.f(p);
      d = s.op === 0 ? smin(d, x, s.k) : s.op === 1 ? smax(d, -x, s.k) : smax(d, x, s.k);
    }
    if (nz) d += noise3(p[0] * pos(nz.scale, 1), p[1] * pos(nz.scale, 1), p[2] * pos(nz.scale, 1), ci2(nz.seed, 1, 0, 9999)) * nzAmp;
    return d;
  };
  const target = ci2(spec.target_triangles, 4e3, 200, LIM.F);
  let N = ci2(spec.resolution, 40, 10, 110), best = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const maxd = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), h = maxd / N, pad = h * 2 + kmax * 0.5 + nzAmp;
    const o = [lo[0] - pad, lo[1] - pad, lo[2] - pad], nx = Math.ceil((hi[0] - lo[0] + 2 * pad) / h) + 1, ny = Math.ceil((hi[1] - lo[1] + 2 * pad) / h) + 1, nzc = Math.ceil((hi[2] - lo[2] + 2 * pad) / h) + 1;
    const G = new Float32Array(nx * ny * nzc), id = (i, j, k) => i + nx * (j + ny * k);
    for (let k = 0; k < nzc; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) G[id(i, j, k)] = field([o[0] + i * h, o[1] + j * h, o[2] + k * h]);
    const cx = nx - 1, cy = ny - 1, cz = nzc - 1, cid = (i, j, k) => i + cx * (j + cy * k), CV = new Int32Array(cx * cy * cz).fill(-1), V = [];
    const EDGES = [];
    for (let c = 0; c < 8; c++) for (const bt of [1, 2, 4]) if (!(c & bt)) EDGES.push([c, c | bt]);
    const cv = new Float64Array(8);
    for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
      let mask = 0;
      for (let c = 0; c < 8; c++) {
        const x = G[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2 & 1))];
        cv[c] = x;
        if (x < 0) mask |= 1 << c;
      }
      if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [a, b] of EDGES) {
        if (cv[a] < 0 === cv[b] < 0) continue;
        const t = cv[a] / (cv[a] - cv[b]);
        sx += (a & 1) + ((b & 1) - (a & 1)) * t;
        sy += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t;
        sz += (a >> 2 & 1) + ((b >> 2 & 1) - (a >> 2 & 1)) * t;
        n++;
      }
      CV[cid(i, j, k)] = V.length;
      V.push([o[0] + (i + sx / n) * h, o[1] + (j + sy / n) * h, o[2] + (k + sz / n) * h]);
    }
    const F = [];
    const quad = (c0, c1, c2, c3, ax, inside) => {
      if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return;
      const q = [c0, c1, c2, c3], nn = normalOf(V, q), want = inside ? 1 : -1;
      if (nn[ax] * want < 0) q.reverse();
      if (len(sub2(V[q[0]], V[q[2]])) <= len(sub2(V[q[1]], V[q[3]]))) {
        F.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]);
      } else {
        F.push([q[0], q[1], q[3]], [q[1], q[2], q[3]]);
      }
    };
    for (let k = 0; k < nzc; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const g0 = G[id(i, j, k)] < 0;
      if (i < nx - 1 && j > 0 && k > 0 && j < ny - 1 && k < nzc - 1 && G[id(i + 1, j, k)] < 0 !== g0) quad(CV[cid(i, j - 1, k - 1)], CV[cid(i, j, k - 1)], CV[cid(i, j, k)], CV[cid(i, j - 1, k)], 0, g0);
      if (j < ny - 1 && i > 0 && k > 0 && i < nx - 1 && k < nzc - 1 && G[id(i, j + 1, k)] < 0 !== g0) quad(CV[cid(i - 1, j, k - 1)], CV[cid(i, j, k - 1)], CV[cid(i, j, k)], CV[cid(i - 1, j, k)], 1, g0);
      if (k < nzc - 1 && i > 0 && j > 0 && i < nx - 1 && j < ny - 1 && G[id(i, j, k + 1)] < 0 !== g0) quad(CV[cid(i - 1, j - 1, k)], CV[cid(i, j - 1, k)], CV[cid(i, j, k)], CV[cid(i - 1, j, k)], 2, g0);
    }
    best = { v: V, f: F, s: true, res: N };
    if (F.length <= target || N <= 12) break;
    N = Math.max(10, Math.floor(N * Math.sqrt(target / F.length) * 0.96));
  }
  if (!best.f.length) fail("the sculpt produced no surface (shapes empty, or 'sub' shapes removed everything)");
  let R = compact({ v: best.v.map((p) => p.map(r4)), f: best.f, s: true });
  const it = ci2(spec.smooth_iterations, 2, 0, 10);
  if (it) R = smooth(R, { iterations: it, factor: 0.5 });
  R.s = true;
  R.v = R.v.map((p) => p.map(r4));
  if (R.f.length > LIM.F || R.v.length > LIM.V) fail(`sculpt too dense (${R.f.length} faces). Lower resolution or target_triangles.`);
  return R;
}
function primMesh(shape) {
  if (shape === "block") {
    const v = [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5], [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]];
    return { v, f: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]], s: false };
  }
  if (shape === "ball") {
    const n = 16, rings = 10, v = [[0, 0.5, 0]], f = [];
    for (let i = 1; i < rings; i++) {
      const ph = Math.PI * i / rings;
      for (let j = 0; j < n; j++) {
        const t = TAU3 * j / n;
        v.push([0.5 * Math.sin(ph) * Math.cos(t), 0.5 * Math.cos(ph), 0.5 * Math.sin(ph) * Math.sin(t)]);
      }
    }
    v.push([0, -0.5, 0]);
    const bot = v.length - 1;
    for (let j = 0; j < n; j++) f.push([0, 1 + j, 1 + (j + 1) % n]);
    for (let i = 0; i < rings - 2; i++) for (let j = 0; j < n; j++) f.push([1 + i * n + j, 1 + (i + 1) * n + j, 1 + (i + 1) * n + (j + 1) % n, 1 + i * n + (j + 1) % n]);
    const last = 1 + (rings - 2) * n;
    for (let j = 0; j < n; j++) f.push([bot, last + (j + 1) % n, last + j]);
    return fixNormals({ v, f, s: true });
  }
  if (shape === "cyl") {
    const n = 24, v = [], f = [];
    for (let j = 0; j < n; j++) {
      const t = TAU3 * j / n;
      v.push([-0.5, 0.5 * Math.cos(t), 0.5 * Math.sin(t)]);
    }
    for (let j = 0; j < n; j++) {
      const t = TAU3 * j / n;
      v.push([0.5, 0.5 * Math.cos(t), 0.5 * Math.sin(t)]);
    }
    for (let j = 0; j < n; j++) f.push([j, n + j, n + (j + 1) % n, (j + 1) % n]);
    f.push([...Array(n).keys()].map((j) => n + j));
    f.push([...Array(n).keys()].map((j) => j).reverse());
    return fixNormals({ v, f, s: false });
  }
  if (shape === "wedge") {
    const v = [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5]];
    return { v, f: [[0, 1, 2, 3], [3, 2, 5, 4], [4, 5, 1, 0], [0, 3, 4], [1, 5, 2]], s: false };
  }
  if (shape === "corner") {
    const A = [-0.5, -0.5, -0.5], Bb = [0.5, -0.5, -0.5], C = [0.5, -0.5, 0.5], D2 = [-0.5, -0.5, 0.5], E = [-0.5, 0.5, 0.5];
    return fixNormals({ v: [A, Bb, C, D2, E], f: [[0, 2, 1], [0, 3, 2], [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]], s: false });
  }
  throw new Error("unknown part shape " + shape);
}
function info(m) {
  const b = bounds(m), E = edgeMap(m.f);
  let open = 0, non = 0, vol = 0, area = 0;
  const groups = { "+x": 0, "-x": 0, "+y": 0, "-y": 0, "+z": 0, "-z": 0 };
  for (const l of E.values()) {
    if (l.length === 1) open++;
    else if (l.length > 2) non++;
  }
  for (const q of m.f) {
    const n = normalOf(m.v, q), L2 = len(n);
    area += L2 / 2;
    for (let k = 1; k < q.length - 1; k++) vol += dot2(m.v[q[0]], cross(m.v[q[k]], m.v[q[k + 1]])) / 6;
    if (L2 > 1e-12) {
      const a = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
      groups[(n[a] >= 0 ? "+" : "-") + "xyz"[a]]++;
    }
  }
  return { vertices: m.v.length, faces: m.f.length, triangles: triCount2(m), bounds: { min: b.min.map(r4), max: b.max.map(r4), size: b.size.map(r4) }, closed: open === 0 && non === 0, open_edges: open, non_manifold_edges: non, volume: r4(vol), area: r4(area), faces_by_direction: groups };
}
var OP_NAMES = ["transform", "extrude", "inset", "bevel", "subdivide", "catmull_clark", "smooth", "mirror", "array", "solidify", "boolean", "deform", "cut", "decimate", "merge_by_distance", "fix_normals", "flip_normals", "triangulate", "delete_faces", "keep_faces", "shade", "loop_cut", "bridge", "circle"];
function runOp(m, o, ctx) {
  const op = String(o && o.op);
  switch (op) {
    case "transform":
      return transform(m, o);
    case "extrude":
      return extrude2(m, o);
    case "inset":
      return inset(m, o);
    case "bevel":
      return bevel(m, o);
    case "loop_cut":
      return limits(loopCut(m, o));
    case "bridge":
      return limits(bridge(m, o));
    case "circle":
      return circle(m, o);
    case "subdivide":
      return subdivide(m, o);
    case "catmull_clark":
    case "subsurf":
      return catmull(m, o);
    case "smooth":
      return smooth(m, o);
    case "mirror":
      return mirror(m, o);
    case "array":
      return array(m, o);
    case "solidify":
      return solidify(m, o);
    case "deform":
      return deform(m, o);
    case "cut":
      return cut(m, o);
    case "decimate":
      return decimate(m, o);
    case "merge_by_distance":
      return weld(m, o);
    case "fix_normals":
      return fixNormals(m, o);
    case "flip_normals":
      return flipNormals(m, o);
    case "triangulate":
      return triangulate(m);
    case "delete_faces":
      return deleteFaces(m, o);
    case "keep_faces":
      return keepFaces(m, o);
    case "shade": {
      const R = clone(m);
      R.s = o.smooth !== false;
      return R;
    }
    case "boolean": {
      if (!ctx || !ctx.other) fail("boolean needs another mesh");
      const b = ctx.other(o.with);
      return boolean(m, b, o);
    }
    default:
      fail("unknown op '" + op + "'. Ops: " + OP_NAMES.join(", "));
  }
}
function runStack(m, ops, ctx) {
  if (!Array.isArray(ops) || !ops.length || ops.length > 40) fail("ops must be a list of 1-40 operators");
  let R = m;
  ops.forEach((o, i) => {
    try {
      R = runOp(R, o, ctx);
    } catch (e) {
      throw new Error("op " + (i + 1) + " (" + (o && o.op) + "): " + e.message);
    }
  });
  return R;
}

// worker/tools3.ts
var TAU4 = Math.PI * 2;
var primMesh2 = primMesh;
var meshOf = (p) => p.shape === "mesh" ? p.mesh : primMesh2(p.shape);
var worldOf = (p) => worldVerts({ mesh: meshOf(p), size: p.size, rot: p.rot, pos: p.pos });
function ensureMesh(p) {
  if (p.shape === "mesh") return p;
  const m = primMesh2(p.shape), s = p.size || [1, 1, 1];
  p.mesh = { v: m.v.map((a) => [a[0] * s[0], a[1] * s[1], a[2] * s[2]]), f: m.f, s: m.s };
  p.shape = "mesh";
  p.size = [1, 1, 1];
  p.u = 0;
  return p;
}
var HEX2 = /^#[0-9a-f]{6}$/i;
var sizeInfo = (m) => {
  const i = info(m);
  return { vertices: i.vertices, faces: i.faces, triangles: i.triangles, size: i.bounds.size, closed: i.closed };
};
var OPS_DOC = `Operators (each is {op:"...", ...params}). Face selection 'faces' = "all" | "top"|"bottom"|"left"|"right"|"front"|"back" | [ids] | {dir:"+y"|[x,y,z], min_dot:0.6, box:[[x0,y0,z0],[x1,y1,z1]], axis:"y", min:0, max:2, invert:true}. 'top' = +Y, 'front' = -Z (Roblox front), 'right' = +X. Selection tests face centres/normals in the mesh's own space.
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
var BL_TOOLS = [
  {
    name: "blender_help",
    description: "READ THIS FIRST for any non-trivial model. Returns the Blender-style workflow, every operator and recipes (creatures, buildings, hard-surface props). One call replaces dozens of add_part calls.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "batch",
    description: "Run MANY tool calls in ONE request (up to 100). This is how you build a whole model without placing parts one by one. calls = [{tool:'add_shape', args:{...}, as:'body'}, {tool:'modify_mesh', args:{id:'$body', ops:[...]}}]. 'as' names the id of the part that call created; later args may use the string '$name' wherever an id is expected (id, ids, with, a, b, parent, child). Calls run in order. If any call fails, NOTHING is saved and the error says which call failed, so fix it and resend. Not for take_screenshot or get_scene.",
    inputSchema: { type: "object", properties: { calls: { type: "array", items: { type: "object", properties: { tool: { type: "string" }, args: { type: "object" }, as: { type: "string" } }, required: ["tool"] } } }, required: ["calls"] }
  },
  {
    name: "modify_mesh",
    description: "Also loop_cut {edge:[vertexA,vertexB], t} and bridge {faces:[i,j]}, circle {loop:[vertex ids in order], radius?}. Blender-style modifier/operator STACK applied in order to an existing mesh (primitives are converted to meshes automatically). Use it to extrude, inset, bevel, subdivide, smooth, mirror, array, boolean, solidify, deform, cut and decimate. Returns the new counts and size. " + OPS_DOC,
    inputSchema: { type: "object", properties: { id: { description: "part id (or '$name' inside batch)" }, ops: { type: "array", items: { type: "object", properties: { op: { type: "string", enum: OP_NAMES } }, required: ["op"], additionalProperties: true } }, name: { type: "string" }, color: { type: "string" }, smooth: { type: "boolean" } }, required: ["id", "ops"] }
  },
  {
    name: "add_sculpt",
    description: "ORGANIC SCULPTING from signed-distance shapes (like metaballs / Blender skin + remesh). Blend spheres, ellipsoids, capsules/bones, cones, boxes, tori and cylinders with smooth unions into ONE seamless watertight mesh: bodies, creatures, characters, birds, dragons, hands, rocks, trees, clouds, food. parts = [{type:'ellipsoid', center:[0,3,0], radius:[1.2,1.8,0.9]}, {type:'capsule', a:[0,2,0], b:[2,4,1], r1:0.5, r2:0.25, k:0.6}, ...]. type: sphere{center,radius} | ellipsoid{center,radius:[rx,ry,rz],rot?} | box{center,size,round?,rot?} | capsule or bone{a,b,r1,r2} (tapered limb) | cone{a,b,r1} | cylinder{a,b,radius} | torus{center,radius,tube,axis} | plane{normal,d} (only for cutting). op:'add'(default)|'sub'(carve away)|'intersect'. k = blend smoothness in studs (0 = hard union, 0.3-1 = organic joins; use ~half the thinner limb radius). Later shapes blend with the earlier ones, so list the big body first, then limbs, then details, then 'sub' for eye sockets/mouths. mirror:'x' makes the left/right side symmetric for free (give only the +X half). noise:{strength,scale,seed} adds rocky/skin bumps. target_triangles (default 4000) automatically picks the resolution to fit the Roblox export budget; raise it for hero pieces. Result is smooth-shaded; follow with modify_mesh for booleans/bevel. Single colour per sculpt: make separate sculpts for differently coloured parts (beak, feathers, eyes).",
    inputSchema: { type: "object", properties: { ...MESH_COMMON, parts: { type: "array", items: { type: "object", additionalProperties: true } }, mirror: { type: "string", enum: ["x", "y", "z"] }, mirror_at: { type: "number" }, resolution: { type: "integer", description: "grid cells along the longest side, 10-110 (default 40, auto-lowered to fit target_triangles)" }, target_triangles: { type: "integer" }, noise: { type: "object", properties: { strength: { type: "number" }, scale: { type: "number" }, seed: { type: "integer" } } }, smooth_iterations: { type: "integer" } }, required: ["parts"] }
  },
  { name: "mesh_info", description: "Inspect a mesh like Blender's statistics: vertex/face/triangle counts, bounds, whether it is closed (watertight), volume, area and how many faces point +x/-x/+y/-y/+z/-z. Use it to verify size and to choose face selections.", inputSchema: { type: "object", properties: { id: {} }, required: ["id"] } },
  { name: "to_mesh", description: "Convert a block/ball/cyl/wedge part into an editable mesh (Blender 'Convert to Mesh'), keeping its look. Not needed before modify_mesh (it converts automatically).", inputSchema: { type: "object", properties: { id: {} }, required: ["id"] } },
  { name: "bake_transform", description: "Apply rotation and size into the mesh vertices (Blender 'Apply Scale/Rotation') so size becomes [1,1,1] and rot [0,0,0]. origin: 'keep' (default) | 'center' (origin at the bounding-box centre) | 'bottom' (origin at the bottom centre, handy for placing on the ground).", inputSchema: { type: "object", properties: { id: {}, origin: { type: "string", enum: ["keep", "center", "bottom"] } }, required: ["id"] } },
  { name: "mirror_part", description: "Create a mirrored copy of a part across a WORLD plane (Blender Mirror for placed objects): build the left wing/arm/leg/headlight once and get the right one. axis 'x' (default), 'y' or 'z'; center = plane position (default 0). The copy is a mesh with flipped winding, same colour/material, name + ' (mirror)'.", inputSchema: { type: "object", properties: { id: {}, axis: { type: "string", enum: ["x", "y", "z"] }, center: { type: "number" }, name: { type: "string" } }, required: ["id"] } },
  { name: "join_meshes", description: "Join several parts into ONE mesh part (Blender Ctrl+J). Cuts part count, makes one selectable object for the whole model. Colours merge into the first part's colour. delete_sources defaults to true.", inputSchema: { type: "object", properties: { ids: { type: "array", items: {} }, name: { type: "string" }, delete_sources: { type: "boolean" }, smooth: { type: "boolean" } }, required: ["ids"] } }
];
var BL_NAMES = new Set(BL_TOOLS.map((t) => t.name));
var HELP = `KILN Studio / Blender-style workflow (read once)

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
function deepResolve(x, names) {
  if (typeof x === "string" && x.startsWith("$") && Object.prototype.hasOwnProperty.call(names, x.slice(1))) return names[x.slice(1)];
  if (Array.isArray(x)) return x.map((y) => deepResolve(y, names));
  if (x && typeof x === "object") {
    const o = {};
    for (const k of Object.keys(x)) o[k] = deepResolve(x[k], names);
    return o;
  }
  return x;
}
var idOf = (r) => r && (r.added?.id ?? r.id ?? r.updated?.id ?? (typeof r.added === "number" ? r.added : void 0));
function runBlender(name, a, S, run) {
  const P2 = (id) => {
    const p = S.parts.find((x) => x.id === id);
    if (!p) throw new Error("no part with id " + JSON.stringify(id));
    return p;
  };
  const del = (ids) => {
    S.parts = S.parts.filter((p) => !ids.includes(p.id));
    S.joints = (S.joints || []).filter((j) => !ids.includes(j.a) && !ids.includes(j.b));
  };
  if (name === "blender_help") return { scene: { guide: HELP, operators: OPS_DOC }, dirty: false };
  if (name === "batch") {
    const calls = a.calls;
    if (!Array.isArray(calls) || !calls.length || calls.length > 100) throw new Error("calls must be 1-100 entries");
    const names = {}, results = [];
    let dirty = false;
    calls.forEach((c, i) => {
      const tn = c && (c.tool || c.name);
      if (typeof tn !== "string") throw new Error(`call ${i + 1}: missing 'tool' \u2014 nothing was saved`);
      if (tn === "batch" || tn === "take_screenshot") throw new Error(`call ${i + 1}: '${tn}' cannot run inside batch \u2014 nothing was saved`);
      let r;
      try {
        r = run(tn, deepResolve(c.args || c.arguments || {}, names), S);
      } catch (e) {
        throw new Error(`call ${i + 1} (${tn}) failed: ${e.message} \u2014 nothing was saved, fix it and resend the batch`);
      }
      if (r.dirty) dirty = true;
      const id = idOf(r.scene);
      if (c.as && id != null) names[String(c.as)] = id;
      let txt = JSON.stringify(r.scene);
      if (txt.length > 600) txt = txt.slice(0, 600) + "\u2026";
      results.push({ n: i + 1, tool: tn, as: c.as, id, result: txt.length < 600 ? r.scene : txt });
    });
    return { scene: { ok: true, calls: results.length, results, scene_triangles: triTotal(S) }, dirty };
  }
  if (name === "mesh_info") {
    const p = P2(a.id), m = p.shape === "mesh" ? p.mesh : primMesh2(p.shape);
    return { scene: { id: p.id, name: p.name, shape: p.shape, pos: p.pos, rot: p.rot, size: p.size, ...info(m) }, dirty: false };
  }
  if (name === "to_mesh") {
    const p = ensureMesh(P2(a.id));
    return { scene: { id: p.id, ...sizeInfo(p.mesh) }, dirty: true };
  }
  if (name === "modify_mesh") {
    const p = ensureMesh(P2(a.id)), kill = [];
    const ctx = {
      other: (id) => {
        const o = P2(id);
        if (o === p) throw new Error("boolean needs a different part");
        const m = meshOf(o);
        return { v: toLocal(p, worldOf(o)), f: m.f.map((q) => q.slice()), s: m.s };
      }
    };
    (a.ops || []).forEach((o) => {
      if (o && o.op === "boolean" && o.delete_other) kill.push(o.with);
    });
    let R = runStack({ v: p.mesh.v, f: p.mesh.f, s: p.mesh.s }, a.ops, ctx);
    if (typeof a.smooth === "boolean") R.s = a.smooth;
    p.mesh = { v: R.v.map((q) => q.map((x) => Math.round(x * 1e3) / 1e3)), f: R.f, s: !!R.s };
    if (typeof a.name === "string") p.name = a.name.slice(0, 60);
    if (HEX2.test(a.color || "")) p.color = a.color;
    if (kill.length) del(kill.filter((id) => id !== p.id));
    return { scene: { id: p.id, name: p.name, ...sizeInfo(p.mesh), scene_triangles: triTotal(S) }, dirty: true };
  }
  if (name === "add_sculpt") {
    const m = sdfMesh(a);
    const r = addMeshPart(S, a, m, "Sculpt");
    return { scene: { added: r, scene_triangles: triTotal(S), tip: "Use modify_mesh for booleans/bevel, mirror_part for symmetric pieces." }, dirty: true };
  }
  if (name === "bake_transform") {
    const p = ensureMesh(P2(a.id)), W = worldVerts({ mesh: p.mesh, size: p.size, rot: p.rot, pos: [0, 0, 0] });
    let off = [0, 0, 0];
    if (a.origin === "center" || a.origin === "bottom") {
      const b = bounds({ v: W });
      off = a.origin === "center" ? b.center : [b.center[0], b.min[1], b.center[2]];
    }
    p.mesh = { v: W.map((q) => [q[0] - off[0], q[1] - off[1], q[2] - off[2]].map((x) => Math.round(x * 1e3) / 1e3)), f: p.mesh.f, s: p.mesh.s };
    p.pos = p.pos.map((x, i) => Math.round((x + off[i]) * 1e3) / 1e3);
    p.rot = [0, 0, 0];
    p.size = [1, 1, 1];
    return { scene: { id: p.id, pos: p.pos, ...sizeInfo(p.mesh) }, dirty: true };
  }
  if (name === "mirror_part") {
    const p = P2(a.id), ax = { x: 0, y: 1, z: 2 }[String(a.axis || "x")], c = typeof a.center === "number" ? a.center : 0;
    if (ax === void 0) throw new Error("axis must be x, y or z");
    const m = meshOf(p), W = worldOf(p).map((q) => {
      const r2 = q.slice();
      r2[ax] = 2 * c - r2[ax];
      return r2;
    });
    const b = bounds({ v: W }), cen = b.center.map((x) => Math.round(x * 1e3) / 1e3);
    const mm = { v: W.map((q) => q.map((x, i) => x - cen[i])), f: m.f.map((q) => q.slice().reverse()), s: m.s };
    const r = addMeshPart(S, {}, mm, p.name, { name: a.name || String(p.name).slice(0, 48) + " (mirror)", color: p.color, pos: cen, rot: [0, 0, 0], size: [1, 1, 1], pbrArgs: { pbr: p.pbr || {} } });
    const np = P2(r.id);
    if (p.mat) np.mat = p.mat;
    if (p.tr) np.tr = p.tr;
    if (p.pbr) np.pbr = { ...p.pbr };
    return { scene: { added: r, scene_triangles: triTotal(S) }, dirty: true };
  }
  if (name === "join_meshes") {
    const ids = (a.ids || []).filter((x, i, l) => l.indexOf(x) === i);
    if (ids.length < 2) throw new Error("give at least 2 ids");
    const ps = ids.map(P2), list = ps.map((p) => ({ v: worldOf(p), f: meshOf(p).f.map((q) => q.slice()), s: meshOf(p).s }));
    const J = join(list), b = bounds(J), cen = b.center.map((x) => Math.round(x * 1e3) / 1e3);
    J.v = J.v.map((q) => q.map((x, i) => x - cen[i]));
    if (typeof a.smooth === "boolean") J.s = a.smooth;
    const first = ps[0];
    const r = addMeshPart(S, {}, J, "Joined", { name: a.name || first.name + " (joined)", color: first.color, pos: cen, rot: [0, 0, 0], size: [1, 1, 1], pbrArgs: { pbr: first.pbr || {} } });
    const np = P2(r.id);
    if (first.mat) np.mat = first.mat;
    if (first.pbr) np.pbr = { ...first.pbr };
    if (a.delete_sources !== false) del(ids);
    return { scene: { added: r, joined: ids.length, scene_triangles: triTotal(S) }, dirty: true };
  }
  throw new Error("unknown tool: " + name);
}

// worker/engine.js
var FE_VERSION = "1.5.0";
var TAU5 = Math.PI * 2;
var D2R2 = Math.PI / 180;
var isNum4 = (x) => typeof x === "number" && isFinite(x);
var num5 = (x, d) => isNum4(x) ? x : d;
var r33 = (x) => Math.round(x * 1e3) / 1e3;
var fail2 = (m) => {
  throw new Error(m);
};
var sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
var add2 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
var mul3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
var dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
var cross2 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
var len2 = (a) => Math.hypot(a[0], a[1], a[2]);
var nrm3 = (a) => {
  const l = len2(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
var dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
var lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
var clamp = (x, a, b) => Math.max(a, Math.min(b, x));
var AXN = ["x", "y", "z"];
function meshOf2(p) {
  return p.shape === "mesh" ? p.mesh : primMesh(p.shape);
}
function okMesh(m) {
  return !!(m && Array.isArray(m.v) && Array.isArray(m.f) && m.v.length && m.f.length);
}
function worldMesh(p) {
  const m = meshOf2(p);
  if (!okMesh(m)) return { v: [], f: [] };
  return { v: worldVerts({ mesh: m, size: p.size || [1, 1, 1], rot: p.rot || [0, 0, 0], pos: p.pos || [0, 0, 0] }), f: m.f };
}
function boxOf(v) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of v) for (let k = 0; k < 3; k++) {
    if (p[k] < mn[k]) mn[k] = p[k];
    if (p[k] > mx[k]) mx[k] = p[k];
  }
  if (!v.length) return { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0], center: [0, 0, 0] };
  return { min: mn, max: mx, size: sub3(mx, mn), center: mul3(add2(mn, mx), 0.5) };
}
function partBox(p) {
  return boxOf(worldMesh(p).v);
}
var boxVol = (b) => Math.max(1e-9, b.size[0]) * Math.max(1e-9, b.size[1]) * Math.max(1e-9, b.size[2]);
function boxGap(a, b) {
  let s = 0;
  for (let k = 0; k < 3; k++) {
    const d = Math.max(a.min[k] - b.max[k], b.min[k] - a.max[k], 0);
    s += d * d;
  }
  return Math.sqrt(s);
}
function surfacePoints(w, step, cap) {
  const V = w.v, pts = [];
  step = Math.max(0.02, step || 0.3);
  cap = cap || 2500;
  const tris = [];
  let est = 0;
  for (const q of w.f) for (let k = 1; k < q.length - 1; k++) {
    const a = V[q[0]], b = V[q[k]], c = V[q[k + 1]];
    tris.push([a, b, c]);
    const e = Math.max(dist(a, b), dist(b, c), dist(c, a)), n = Math.max(1, Math.ceil(e / step));
    est += n * n / 2;
  }
  const sc = est > cap ? Math.sqrt(est / cap) : 1, st = step * sc;
  for (const p of V) pts.push(p);
  for (const [a, b, c] of tris) {
    const e = Math.max(dist(a, b), dist(b, c), dist(c, a)), n = Math.max(1, Math.ceil(e / st));
    if (n < 2) {
      pts.push([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]);
      continue;
    }
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const u = i / n, v = j / n, w2 = 1 - u - v;
      pts.push([a[0] * w2 + b[0] * u + c[0] * v, a[1] * w2 + b[1] * u + c[1] * v, a[2] * w2 + b[2] * u + c[2] * v]);
    }
  }
  return pts;
}
function grid(pts, r) {
  const g = /* @__PURE__ */ new Map(), inv = 1 / r;
  const key = (x, y, z) => ((x + 4096) * 8192 + (y + 4096)) * 8192 + (z + 4096);
  pts.forEach((p, i) => {
    const k = key(Math.floor(p[0] * inv), Math.floor(p[1] * inv), Math.floor(p[2] * inv));
    let l = g.get(k);
    if (!l) g.set(k, l = []);
    l.push(i);
  });
  g.near = (p, off) => {
    const x = p[0] + off[0], y = p[1] + off[1], z = p[2] + off[2], cx = Math.floor(x * inv), cy = Math.floor(y * inv), cz = Math.floor(z * inv);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const l = g.get(key(cx + a, cy + b, cz + c));
      if (!l) continue;
      for (const i of l) {
        const q = pts[i];
        if (Math.hypot(q[0] - x, q[1] - y, q[2] - z) <= r) return i;
      }
    }
    return -1;
  };
  return g;
}
function touching(A, gridB, off) {
  for (let i = 0; i < A.length; i++) if (gridB.near(A[i], off || [0, 0, 0]) >= 0) return true;
  return false;
}
function subsample(pts, n) {
  if (pts.length <= n) return pts;
  const o = [], s = pts.length / n;
  for (let i = 0; i < n; i++) o.push(pts[Math.floor(i * s)]);
  return o;
}
function nearestPair(A, Bp) {
  A = subsample(A, 320);
  Bp = subsample(Bp, 320);
  let best = Infinity, ia = 0, ib = 0;
  for (let i = 0; i < A.length; i++) {
    const p = A[i];
    for (let j = 0; j < Bp.length; j++) {
      const q = Bp[j], d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
      if (d < best) {
        best = d;
        ia = i;
        ib = j;
      }
    }
  }
  return { d: Math.sqrt(best), a: A[ia], b: Bp[ib] };
}
function insideMesh(w, p) {
  const V = w.v, o = p, d = [1, 13e-5, 7e-5];
  let hits = 0;
  for (const q of w.f) for (let k = 1; k < q.length - 1; k++) {
    const a = V[q[0]], b = V[q[k]], c = V[q[k + 1]];
    if (Math.max(a[0], b[0], c[0]) < o[0]) continue;
    const e1 = sub3(b, a), e2 = sub3(c, a), h = cross2(d, e2), det = dot3(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const f = 1 / det, s = sub3(o, a), u = f * dot3(s, h);
    if (u < 0 || u > 1) continue;
    const qv = cross2(s, e1), v = f * dot3(d, qv);
    if (v < 0 || u + v > 1) continue;
    if (f * dot3(e2, qv) > 1e-9) hits++;
  }
  return (hits & 1) === 1;
}
var EK2 = 1048576;
var ek2 = (a, b) => a < b ? a * EK2 + b : b * EK2 + a;
function validateMesh(m, o) {
  o = o || {};
  const iss = [], push = (type, severity, message, count) => iss.push({ type, severity, message, count });
  if (!okMesh(m)) {
    push("empty", "error", "mesh has no vertices or faces", 0);
    return { ok: false, issues: iss, stats: null };
  }
  let bad = 0;
  for (const p of m.v) if (!(p && p.length === 3 && p.every(isNum4))) bad++;
  if (bad) {
    push("nan", "error", bad + " vertices have missing or non-finite coordinates", bad);
    return { ok: false, issues: iss, stats: null };
  }
  let oob = 0, degenerate = 0, tiny = 0;
  const E = /* @__PURE__ */ new Map();
  let dupFaces = 0;
  const seen = /* @__PURE__ */ new Set();
  m.f.forEach((q) => {
    if (q.length < 3 || q.some((i) => !(i >= 0 && i < m.v.length && i % 1 === 0))) {
      oob++;
      return;
    }
    const n = normalOf(m.v, q), L2 = len2(n);
    if (L2 < 1e-10) degenerate++;
    else if (L2 < 1e-5) tiny++;
    const sk = q.slice().sort((a, b) => a - b).join(",");
    if (seen.has(sk)) dupFaces++;
    seen.add(sk);
    for (let i = 0; i < q.length; i++) {
      const a = q[i], b = q[(i + 1) % q.length], k = ek2(a, b);
      let l = E.get(k);
      if (!l) E.set(k, l = []);
      l.push(a < b ? 1 : -1);
    }
  });
  if (oob) push("bad_index", "error", oob + " faces reference missing vertices", oob);
  let open = 0, non = 0, flip = 0;
  for (const l of E.values()) {
    if (l.length === 1) open++;
    else if (l.length > 2) non++;
    else if (l[0] === l[1]) flip++;
  }
  const info2 = info(m);
  const used = new Uint8Array(m.v.length);
  m.f.forEach((q) => q.forEach((i) => {
    if (i >= 0 && i < used.length) used[i] = 1;
  }));
  const isolated = used.reduce((s, x) => s + (x ? 0 : 1), 0);
  const seenV = /* @__PURE__ */ new Map();
  let dupV = 0;
  m.v.forEach((p) => {
    const k = Math.round(p[0] * 1e4) + "," + Math.round(p[1] * 1e4) + "," + Math.round(p[2] * 1e4);
    if (seenV.has(k)) dupV++;
    else seenV.set(k, 1);
  });
  if (degenerate) push("degenerate_faces", "warn", degenerate + " zero-area faces", degenerate);
  if (dupFaces) push("duplicate_faces", "warn", dupFaces + " duplicated faces (z-fighting)", dupFaces);
  if (isolated) push("isolated_vertices", "info", isolated + " unused vertices", isolated);
  if (dupV) push("duplicate_vertices", "info", dupV + " vertices share a position (not welded)", dupV);
  if (flip) push("inconsistent_winding", "error", flip + " edges are shared by faces that disagree on direction (some faces point inwards)", flip);
  if (non) push("non_manifold", "warn", non + " edges are shared by 3+ faces", non);
  if (open && !o.open) push("open_edges", "warn", open + " open edges (holes in the surface)", open);
  if (!open && !non && !flip && info2.volume < -1e-6) push("inverted", "error", "the whole mesh is inside-out (negative volume)", 1);
  const tri = info2.triangles;
  if (tri > (o.maxTriangles || 12e3)) push("heavy", "warn", tri + " triangles (budget " + (o.maxTriangles || 12e3) + ")", tri);
  const sz = info2.bounds.size;
  if (Math.max(...sz) < 1e-4) push("collapsed", "error", "mesh is collapsed to a point", 1);
  const ok = !iss.some((x) => x.severity === "error");
  return { ok, issues: iss, stats: { vertices: info2.vertices, faces: info2.faces, triangles: tri, open_edges: open, non_manifold: non, flipped_edges: flip, volume: info2.volume, size: sz, closed: info2.closed } };
}
function boundaryLoops(m) {
  const E = /* @__PURE__ */ new Map();
  m.f.forEach((q) => {
    for (let i = 0; i < q.length; i++) {
      const a = q[i], b = q[(i + 1) % q.length], k = ek2(a, b);
      let l = E.get(k);
      if (!l) E.set(k, l = []);
      l.push([a, b]);
    }
  });
  const next = /* @__PURE__ */ new Map();
  let ok = true;
  for (const l of E.values()) if (l.length === 1) {
    const [a, b] = l[0];
    if (next.has(b)) ok = false;
    next.set(b, a);
  }
  const loops = [], done = /* @__PURE__ */ new Set();
  for (const s of next.keys()) {
    if (done.has(s)) continue;
    const loop = [];
    let c = s, guard = 0;
    while (!done.has(c) && guard++ < 1e5) {
      done.add(c);
      loop.push(c);
      const n = next.get(c);
      if (n === void 0) {
        loop.length = 0;
        break;
      }
      c = n;
    }
    if (loop.length >= 3 && c === s) loops.push(loop);
  }
  return { loops, ok };
}
function repairMesh(m, o) {
  o = o || {};
  const log = [];
  if (!okMesh(m)) return { mesh: m, log: ["nothing to repair"] };
  let R = { v: m.v.map((p) => p.map((x) => isNum4(x) ? x : 0)), f: m.f.filter((q) => q.length >= 3 && q.every((i) => i >= 0 && i < m.v.length && i % 1 === 0)).map((q) => q.slice()), s: !!m.s };
  const before = validateMesh(R, o);
  const bv = R.v.length, bf = R.f.length;
  R = weld(R, { distance: o.weld || 1e-4 });
  if (R.v.length < bv) log.push("welded " + (bv - R.v.length) + " duplicate vertices");
  const seen = /* @__PURE__ */ new Set();
  R.f = R.f.filter((q) => {
    const k = q.slice().sort((a, b) => a - b).join(",");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  R = compact(R);
  if (R.f.length < bf) log.push("removed " + (bf - R.f.length) + " degenerate/duplicate faces");
  if (!R.f.length) return { mesh: m, log: ["repair would delete everything; kept original"] };
  R = fixNormals(R);
  if (before.issues.some((x) => x.type === "inverted" || x.type === "inconsistent_winding")) log.push("fixed face directions so every face points outwards");
  if (!o.keepOpen) {
    const { loops } = boundaryLoops(R);
    let capped = 0;
    const maxLoop = o.maxHoleEdges || 64;
    for (const lp of loops) {
      if (lp.length > maxLoop) continue;
      if (lp.length === 3) R.f.push(lp.slice());
      else {
        const c = [0, 0, 0];
        lp.forEach((i) => {
          c[0] += R.v[i][0];
          c[1] += R.v[i][1];
          c[2] += R.v[i][2];
        });
        const ci3 = R.v.length;
        R.v.push(mul3(c, 1 / lp.length));
        for (let i = 0; i < lp.length; i++) R.f.push([lp[i], lp[(i + 1) % lp.length], ci3]);
      }
      capped++;
    }
    if (capped) {
      log.push("closed " + capped + " hole" + (capped > 1 ? "s" : ""));
      R = fixNormals(R);
    }
  }
  const after = validateMesh(R, o);
  if (after.stats && after.stats.volume < 0 && after.stats.closed) {
    R.f = R.f.map((q) => q.slice().reverse());
    log.push("flipped inside-out mesh");
  }
  if (!log.length) log.push("mesh was already clean");
  return { mesh: R, log, before, after: validateMesh(R, o) };
}
var SYM = [
  [/_l$/i, "_r"],
  [/_r$/i, "_l"],
  [/ l$/i, " r"],
  [/ r$/i, " l"],
  [/^left[ _-]?/i, "right "],
  [/^right[ _-]?/i, "left "],
  [/left/i, "right"],
  [/right/i, "left"],
  [/_fl$/i, "_fr"],
  [/_fr$/i, "_fl"],
  [/_rl$/i, "_rr"],
  [/_rr$/i, "_rl"],
  [/_bl$/i, "_br"],
  [/_br$/i, "_bl"],
  [/-l$/i, "-r"],
  [/-r$/i, "-l"]
];
function mirrorName(n) {
  for (const [re, to] of SYM) if (re.test(n)) {
    const m = n.replace(re, (s) => s[0] === s[0].toUpperCase() && s.length > 1 && /[A-Z]/.test(s[0]) ? to[0].toUpperCase() + to.slice(1) : to);
    return m.toLowerCase();
  }
  return null;
}
var PCACHE = /* @__PURE__ */ new WeakMap();
var MESHID = 0;
var MID = /* @__PURE__ */ new WeakMap();
var meshId = (m) => {
  if (!m || typeof m !== "object") return 0;
  let i = MID.get(m);
  if (!i) MID.set(m, i = ++MESHID);
  return i;
};
function prepare(scene, o) {
  const skip = new Set(o.ids ? [] : o.ignore || []), only = o.ids ? new Set(o.ids) : null, items = [];
  for (const p of scene.parts || []) {
    if (p.hid || p.nocheck || o.ignore && o.ignore.indexOf(p.id) >= 0 || only && !only.has(p.id)) continue;
    if (p.rig && p.lk && p.tr === 1) continue;
    const sig = (p.shape === "mesh" ? meshId(p.mesh) + ":" + (p.mesh && p.mesh.v ? p.mesh.v.length : 0) : p.shape) + "|" + (p.pos || []).join(",") + "|" + (p.rot || []).join(",") + "|" + (p.size || []).join(",") + "|" + (o.step || 0);
    const c = PCACHE.get(p);
    if (c && c.sig === sig) {
      items.push(c.item);
      continue;
    }
    const w = worldMesh(p);
    if (!w.v.length) continue;
    const box = boxOf(w.v), step = Math.max(o.step || 0.28, Math.max(...box.size) / 60);
    const item = { id: p.id, part: p, w, box, pts: surfacePoints(w, step, 1500), vol: boxVol(box), air: !!p.air };
    PCACHE.set(p, { sig, item });
    items.push(item);
  }
  return items;
}
var bigX = (items) => {
  let b = null;
  for (const it of items) if (!b || it.vol > b.vol) b = it;
  return b ? b.box.center[0] : 0;
};
function uf(n) {
  const p = Array.from({ length: n }, (_, i) => i);
  const f = (x) => p[x] === x ? x : p[x] = f(p[x]);
  return { f, u: (a, b) => {
    a = f(a);
    b = f(b);
    if (a !== b) p[a] = b;
  } };
}
function connectivity(scene, o) {
  o = o || {};
  const tol = num5(o.tol, 0.12), items = prepare(scene, o), n = items.length, U = uf(n), edges = [];
  const gr = items.map((it) => null), G = (i) => gr[i] || (gr[i] = grid(items[i].pts, tol));
  const jointPairs = /* @__PURE__ */ new Set();
  for (const j of scene.joints || []) {
    jointPairs.add(j.a + ":" + j.b);
    jointPairs.add(j.b + ":" + j.a);
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const A = items[i], Bq = items[j];
    let how = null;
    if (jointPairs.has(A.id + ":" + Bq.id)) how = "joint";
    else if (boxGap(A.box, Bq.box) <= tol) {
      const [S, T] = A.pts.length <= Bq.pts.length ? [i, j] : [j, i];
      if (touching(items[S].pts, G(T))) how = "contact";
      else if (boxGap(A.box, Bq.box) === 0) {
        const probe = (it, other) => {
          const c = it.box.center;
          return insideMesh(other.w, c) || insideMesh(other.w, it.w.v[0]);
        };
        if (probe(A, Bq) || probe(Bq, A)) how = "embedded";
      }
    }
    if (how) {
      U.u(i, j);
      edges.push([i, j, how]);
    }
  }
  const map = /* @__PURE__ */ new Map();
  items.forEach((it, i) => {
    const r = U.f(i);
    if (!map.has(r)) map.set(r, []);
    map.get(r).push(i);
  });
  const gt = num5(o.groundTol, 0.15);
  const comps = [...map.values()].map((idx) => {
    const pts = [];
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], vol = 0, air = false;
    for (const i of idx) {
      const b = items[i].box;
      for (let k = 0; k < 3; k++) {
        mn[k] = Math.min(mn[k], b.min[k]);
        mx[k] = Math.max(mx[k], b.max[k]);
      }
      vol += items[i].vol;
      if (items[i].air) air = true;
    }
    const box = { min: mn, max: mx, size: sub3(mx, mn), center: mul3(add2(mn, mx), 0.5) };
    return { idx, box, vol, air, grounded: mn[1] <= gt && mx[1] >= -gt };
  });
  return { items, edges, comps, tol };
}
function analyze(scene, o) {
  o = o || {};
  const C = connectivity(scene, o), issues = [], items = C.items, comps = C.comps;
  let uid = 0;
  const add22 = (type, severity, parts, message, fix, extra) => issues.push(Object.assign({ id: "i" + ++uid, type, severity, parts, message, fix }, extra || {}));
  const nm = (i) => items[i].part.name || "part " + items[i].id;
  const total = items.length;
  if (!total) return { ok: true, score: 100, issues: [], stats: { parts: 0, triangles: 0, components: 0 }, components: [] };
  const order = comps.map((c, i) => i).sort((a, b) => comps[b].vol - comps[a].vol), main = order[0];
  const allowAir = !!o.allowAir;
  comps.forEach((c, ci3) => {
    if (c.air || allowAir && ci3 === main) return;
    const others = comps.filter((x, k) => k !== ci3);
    if (comps.length === 1) {
      if (!c.grounded) {
        const h = c.box.min[1];
        if (h > 0) add22("hovering", "warn", c.idx.map((i) => items[i].id), "the whole model hovers " + r33(h) + " studs above the baseplate", "drop to the ground", { height: r33(h) });
        else add22("buried", "warn", c.idx.map((i) => items[i].id), "the whole model is " + r33(-c.box.max[1]) + " studs below the baseplate", "lift to the ground");
      }
      return;
    }
    const nearestOf = () => {
      const cp = c.idx.flatMap((i) => items[i].pts), order2 = others.map((x) => ({ x, g: boxGap(c.box, x.box) })).sort((p, q) => p.g - q.g);
      let near2 = null;
      for (const { x, g } of order2) {
        if (near2 && g >= near2.d) break;
        const np = nearestPair(cp, x.idx.flatMap((i) => items[i].pts));
        if (!near2 || np.d < near2.d) near2 = Object.assign(np, { comp: x });
      }
      return near2;
    };
    if (c.grounded && ci3 !== main) {
      const near2 = nearestOf();
      if (near2 && !near2.comp.grounded) return;
      if (near2 && near2.d > C.tol && near2.d < Math.max(0.6, 0.12 * Math.max(...c.box.size))) add22("gap", "warn", c.idx.map((i) => items[i].id), "parts [" + c.idx.map(nm).join(", ") + "] stop " + r33(near2.d) + " studs short of touching [" + near2.comp.idx.map(nm).slice(0, 3).join(", ") + "]", "close the gap", { gap: r33(near2.d) });
      return;
    }
    if (ci3 === main && c.grounded) return;
    const near = nearestOf();
    const names = c.idx.map(nm), ids = c.idx.map((i) => items[i].id);
    add22("floating", near && near.d < 0.5 ? "warn" : "error", ids, "[" + names.slice(0, 4).join(", ") + (names.length > 4 ? ", +" + (names.length - 4) : "") + "] float" + (names.length > 1 ? "" : "s") + " " + r33(near ? near.d : 0) + " studs away from the rest of the model", "move it onto the nearest part", { gap: r33(near ? near.d : 0), nearest: near ? near.comp.idx.map((i) => items[i].id) : [] });
  });
  items.forEach((it, i) => {
    if (it.box.max[1] < -0.05 && !it.air) add22("below_ground", "warn", [it.id], nm(i) + " is entirely under the baseplate", "lift it above y=0");
  });
  items.forEach((it, i) => {
    const s = it.part.size || [1, 1, 1], d = it.box.size, mx = Math.max(...d), mn = Math.min(...d);
    if (s.some((x) => !isNum4(x) || Math.abs(x) < 1e-3)) add22("zero_size", "error", [it.id], nm(i) + " has a zero or invalid size", "set a real size");
    else if (mx > 600) add22("huge", "warn", [it.id], nm(i) + " is " + r33(mx) + " studs long", "check the scale");
    else if (mx < 0.04) add22("tiny", "info", [it.id], nm(i) + " is smaller than 0.04 studs and will not be visible", "scale it up or delete it");
    else if (mx / Math.max(mn, 1e-4) > 400 && mn < 0.02) add22("paper_thin", "info", [it.id], nm(i) + " is paper-thin (" + r33(mn) + " studs): it will flicker", "give it thickness");
  });
  if (o.checkMeshes !== false) items.forEach((it, i) => {
    if (it.part.shape !== "mesh") return;
    const v = validateMesh(it.part.mesh, { open: it.part.open });
    for (const x of v.issues) if (x.severity !== "info") add22("mesh_" + x.type, x.severity, [it.id], nm(i) + ": " + x.message, "repair mesh");
  });
  if (o.symmetry !== false) {
    const byName = new Map(items.map((it, i) => [String(it.part.name || "").toLowerCase(), i])), seen = /* @__PURE__ */ new Set();
    const cx = o.symmetryCenter !== void 0 ? o.symmetryCenter : bigX(items);
    items.forEach((it, i) => {
      const mn = mirrorName(String(it.part.name || ""));
      if (!mn || !byName.has(mn)) return;
      const j = byName.get(mn);
      if (j === i) return;
      const k = Math.min(i, j) + ":" + Math.max(i, j);
      if (seen.has(k)) return;
      seen.add(k);
      const a = items[i], b = items[j], mp = [2 * cx - b.part.pos[0], b.part.pos[1], b.part.pos[2]];
      const d = dist(a.part.pos, mp), sizeDiff = Math.max(...a.box.size.map((x, q) => Math.abs(x - b.box.size[q])));
      if (d > 0.25 || sizeDiff > 0.25) add22("asymmetric", "warn", [a.id, b.id], nm(i) + " and " + nm(j) + " should mirror each other but are " + r33(d) + " studs off (size diff " + r33(sizeDiff) + ")", "mirror one onto the other", { offset: r33(d) });
    });
  }
  const sceneBox = comps.length ? boxOf(comps.flatMap((c) => [c.box.min, c.box.max])) : null;
  if (o.expect && sceneBox) {
    const ex = o.expect, a = sceneBox.size.slice().sort((x, y) => y - x), b = ex.slice().sort((x, y) => y - x);
    const worst = Math.max(...a.map((x, i) => Math.abs(x - b[i]) / Math.max(b[i], 1e-3)));
    if (worst > 0.35) add22("proportions", "warn", [], "overall size " + sceneBox.size.map(r33).join(" x ") + " is far from the expected " + ex.join(" x "), "rescale the model");
  }
  let tris = 0;
  items.forEach((it) => {
    tris += it.w.f.reduce((s, q) => s + q.length - 2, 0);
  });
  const penalty = issues.reduce((s, x) => s + (x.severity === "error" ? 18 : x.severity === "warn" ? 7 : 1), 0);
  return {
    ok: !issues.some((x) => x.severity === "error" || x.severity === "warn"),
    score: Math.max(0, 100 - penalty),
    issues,
    stats: { parts: total, triangles: tris, components: comps.length, grounded: comps.filter((c) => c.grounded).length, bounds: sceneBox ? { min: sceneBox.min.map(r33), max: sceneBox.max.map(r33), size: sceneBox.size.map(r33) } : null },
    components: comps.map((c) => ({ parts: c.idx.map((i) => items[i].id), grounded: c.grounded, size: c.box.size.map(r33) }))
  };
}
function translateParts(scene, ids, t) {
  const s = new Set(ids);
  for (const p of scene.parts) if (s.has(p.id)) {
    p.pos = [p.pos[0] + t[0], p.pos[1] + t[1], p.pos[2] + t[2]].map(r33);
  }
}
function autoFix(scene, o) {
  o = o || {};
  const applied = [], unresolved = [], tol = num5(o.tol, 0.12), embed = num5(o.embed, 0.04);
  const before = analyze(scene, o);
  if (o.repair !== false) {
    for (const p of scene.parts) {
      if (p.shape !== "mesh" || !okMesh(p.mesh) || o.ids && o.ids.indexOf(p.id) < 0) continue;
      const v = validateMesh(p.mesh, { open: p.open });
      if (!v.issues.some((x) => x.severity !== "info")) continue;
      const r = repairMesh(p.mesh, { keepOpen: p.open });
      if (r.log[0] !== "mesh was already clean") {
        p.mesh = r.mesh;
        applied.push({ type: "repair", part: p.id, name: p.name, detail: r.log.join("; ") });
      }
    }
  }
  {
    const byId = new Map(scene.parts.map((p) => [p.id, p])), depth = (p) => {
      let d = 0, q = p;
      while (q && q.par !== void 0 && d < 60) {
        q = byId.get(q.par);
        d++;
      }
      return d + (p.mir ? 0.5 : 0);
    };
    const cand = scene.parts.filter((p) => (p.att || p.mir) && p.par !== void 0 && byId.has(p.par) && (!o.ids || o.ids.indexOf(p.id) >= 0)).sort((a, b) => depth(a) - depth(b));
    for (const p of cand) {
      const par = byId.get(p.par);
      if (connectivity({ parts: [p, par], joints: [] }, { tol }).comps.length < 2) continue;
      let np = null;
      if (p.mir && byId.has(p.mir.of)) {
        const src = byId.get(p.mir.of), k = AXN.indexOf(p.mir.axis);
        np = src.pos.slice();
        np[k] = 2 * p.mir.at - np[k];
      } else if (p.att) np = solveAttach(boxOf(worldVerts({ mesh: meshOf2(p), size: p.size || [1, 1, 1], rot: p.rot || [0, 0, 0], pos: [0, 0, 0] })), partBox(par), p.att);
      if (!np) continue;
      const d = dist(np, p.pos);
      if (d < 1e-4) continue;
      const old = p.pos.slice();
      p.pos = np.map(r33);
      if (connectivity({ parts: [p, par], joints: [] }, { tol }).comps.length > 1 && !p.mir) {
        p.pos = old;
        continue;
      }
      applied.push({ type: "resnap", parts: [p.id], move: sub3(p.pos, old).map(r33), detail: "put [" + p.name + "] back on [" + par.name + "] (" + r33(d) + " studs)" });
    }
  }
  const maxIt = o.iterations || 40;
  for (let it = 0; it < maxIt; it++) {
    const C = connectivity(scene, { tol, ids: o.ids, ignore: o.ignore });
    if (C.comps.length < 2) break;
    const clusters = C.comps.map((c) => ({ ids: c.idx.map((i) => C.items[i].id), pts: c.idx.flatMap((i) => C.items[i].pts), box: c.box, vol: c.vol, grounded: c.grounded, air: c.air }));
    const owner = /* @__PURE__ */ new Map();
    clusters.forEach((cl, ci3) => cl.ids.forEach((id) => owner.set(id, ci3)));
    const link = clusters.map(() => /* @__PURE__ */ new Map());
    for (const p of scene.parts) {
      if (p.par === void 0 || !owner.has(p.id) || !owner.has(p.par)) continue;
      const a = owner.get(p.id), b = owner.get(p.par);
      if (a !== b) link[a].set(b, true);
    }
    let best = null;
    for (let i = 0; i < clusters.length; i++) for (let j = i + 1; j < clusters.length; j++) {
      const hinted = link[i].has(j) || link[j].has(i), bg = boxGap(clusters[i].box, clusters[j].box);
      if (best && !hinted && bg >= best.score) continue;
      const np = nearestPair(clusters[i].pts, clusters[j].pts), score = hinted ? np.d * 0.25 : np.d;
      if (!best || score < best.score) best = { i, j, d: np.d, a: np.a, b: np.b, score, child: link[i].has(j) ? i : link[j].has(i) ? j : -1 };
    }
    if (!best) break;
    const A = clusters[best.i], Bc = clusters[best.j];
    const diag = Math.max(len2(A.box.size), len2(Bc.box.size)), maxMove = num5(o.maxMove, Math.max(1.5, 0.3 * diag));
    if (best.d > maxMove) {
      unresolved.push({ type: "far", parts: [...A.ids, ...Bc.ids], gap: r33(best.d), detail: "closest parts are " + r33(best.d) + " studs apart (more than the allowed " + r33(maxMove) + ")" });
      break;
    }
    let mover = A, anchor = Bc, mp = best.a, ap = best.b;
    const aw = (c) => c.vol;
    if (best.child >= 0 ? best.child === best.j : aw(A) > aw(Bc)) {
      mover = Bc;
      anchor = A;
      mp = best.b;
      ap = best.a;
    }
    if (mover.air && !anchor.air) {
      [mover, anchor, mp, ap] = [anchor, mover, ap, mp];
    }
    const gA = grid(anchor.pts, tol), dv = sub3(ap, mp), dirn = nrm3(dv);
    const cands = [{ t: add2(dv, mul3(dirn, embed)), tag: "diag", axes: 3 }];
    for (let mask = 1; mask < 8; mask++) {
      const t = [0, 0, 0];
      let n = 0;
      for (let k = 0; k < 3; k++) if (mask & 1 << k) {
        t[k] = dv[k] + (Math.abs(dv[k]) < 1e-9 ? 0 : Math.sign(dv[k]) * embed);
        n++;
      }
      cands.push({ t, tag: AXN.filter((_, k) => mask & 1 << k).join(""), axes: n });
    }
    let pick = null;
    for (const c of cands) {
      if (len2(c.t) < 1e-9) continue;
      if (!touching(mover.pts, gA, c.t)) continue;
      const cost = len2(c.t) * (1 + 0.12 * (c.axes - 1)) + (mover.grounded && Math.abs(c.t[1]) > 0.05 ? 5 : 0);
      if (!pick || cost < pick.cost) pick = { t: c.t, tag: c.tag, cost };
    }
    if (!pick) {
      unresolved.push({ type: "no_contact", parts: [...A.ids, ...Bc.ids], gap: r33(best.d), detail: "could not find a move that makes them touch" });
      break;
    }
    translateParts(scene, mover.ids, pick.t);
    const names = mover.ids.map((id) => (scene.parts.find((p) => p.id === id) || {}).name).filter(Boolean);
    applied.push({ type: "attach", parts: mover.ids, move: pick.t.map(r33), gap: r33(best.d), detail: "moved [" + names.slice(0, 4).join(", ") + (names.length > 4 ? ", ..." : "") + "] by (" + pick.t.map(r33).join(", ") + ") so it touches its neighbour" });
  }
  if (o.symmetry !== false) {
    const moved = /* @__PURE__ */ new Set();
    applied.forEach((a) => {
      if (a.type === "attach") a.parts.forEach((id) => moved.add(id));
    });
    if (moved.size) {
      const rep = analyze(scene, Object.assign({}, o, { checkMeshes: false }));
      for (const is of rep.issues) {
        if (is.type !== "asymmetric") continue;
        const [a, b] = is.parts;
        if (moved.has(a) === moved.has(b)) continue;
        const ref = scene.parts.find((p) => p.id === (moved.has(a) ? b : a)), mv = scene.parts.find((p) => p.id === (moved.has(a) ? a : b));
        const cx = o.symmetryCenter !== void 0 ? o.symmetryCenter : bigX(prepare(scene, Object.assign({}, o, { ids: void 0 }))), old = mv.pos.slice();
        mv.pos = [r33(2 * cx - ref.pos[0]), mv.pos[1], mv.pos[2]];
        if (connectivity(scene, { tol, ids: [mv.id, ...scene.parts.filter((p) => p.id !== mv.id).map((p) => p.id)] }).comps.length <= connectivity(Object.assign({}, scene, { parts: scene.parts.map((p) => p.id === mv.id ? Object.assign({}, p, { pos: old }) : p) }), { tol }).comps.length) applied.push({ type: "mirror", parts: [mv.id], detail: "mirrored [" + mv.name + "] onto [" + ref.name + "]" });
        else mv.pos = old;
      }
    }
  }
  if (o.ground !== false && !o.allowAir) {
    const C = connectivity(scene, { tol, ids: o.ids, ignore: o.ignore });
    for (const c of C.comps) {
      if (c.air) continue;
      const y = c.box.min[1];
      if (Math.abs(y) > 0.03 && (y > 0 || c.box.max[1] < 0.2 || y < -0.05)) {
        if (y < 0 && c.box.max[1] > 1 && y > -0.15) continue;
        const ids = c.idx.map((i) => C.items[i].id);
        translateParts(scene, ids, [0, -y, 0]);
        applied.push({ type: "ground", parts: ids, move: [0, r33(-y), 0], detail: (y > 0 ? "lowered " : "raised ") + ids.length + " part" + (ids.length > 1 ? "s" : "") + " by " + r33(Math.abs(y)) + " studs to rest on the baseplate" });
      }
    }
  }
  const after = analyze(scene, o);
  return { applied, unresolved, before: { score: before.score, issues: before.issues.length }, after: { score: after.score, issues: after.issues }, ok: after.ok };
}
var sgnp = (x, p) => Math.sign(x) * Math.pow(Math.abs(x), p);
var SEGS = (n, d, lo, hi) => Math.max(lo || 6, Math.min(hi || 96, isNum4(n) ? Math.round(n) : d));
function cr(a, b, c, d, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
}
function crSeq(arr, i, t) {
  const n = arr.length, g = (k) => arr[Math.max(0, Math.min(n - 1, k))];
  return cr(g(i - 1), g(i), g(i + 1), g(i + 2), t);
}
function finish(v, f, smooth2) {
  return fixNormals({ v, f, s: smooth2 !== false });
}
function lathe3(profile, o) {
  o = o || {};
  const seg = SEGS(o.seg, 24, 4, 96);
  if (!Array.isArray(profile) || profile.length < 2) fail2("lathe needs a profile with at least 2 points [[radius,y],...]");
  const v = [], f = [], rings = [];
  const sx = num5(o.sx, 1), sz = num5(o.sz, 1);
  for (const pt of profile) {
    const r = Math.max(0, num5(pt[0], 0)), y = num5(pt[1], 0);
    if (r < 1e-6) {
      rings.push({ pole: v.length });
      v.push([0, y, 0]);
      continue;
    }
    const ring = [];
    for (let k = 0; k < seg; k++) {
      const t = TAU5 * k / seg;
      ring.push(v.length);
      v.push([r * sx * Math.cos(t), y, r * sz * Math.sin(t)]);
    }
    rings.push({ ring });
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i], C = rings[i + 1];
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      if (A.pole !== void 0 && C.pole !== void 0) continue;
      if (A.pole !== void 0) f.push([A.pole, C.ring[k2], C.ring[k]]);
      else if (C.pole !== void 0) f.push([A.ring[k], A.ring[k2], C.pole]);
      else f.push([A.ring[k], A.ring[k2], C.ring[k2], C.ring[k]]);
    }
  }
  if (o.closed && rings.length > 2 && rings[0].ring && rings[rings.length - 1].ring) {
    const A = rings[rings.length - 1], C = rings[0];
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      f.push([A.ring[k], A.ring[k2], C.ring[k2], C.ring[k]]);
    }
    o = Object.assign({}, o, { caps: false });
  }
  const cap = (R, y, flip) => {
    if (R.pole !== void 0) return;
    const c = v.length;
    v.push([0, y, 0]);
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      f.push(flip ? [c, R.ring[k2], R.ring[k]] : [c, R.ring[k], R.ring[k2]]);
    }
  };
  if (o.caps !== false) {
    cap(rings[0], profile[0][1], false);
    cap(rings[rings.length - 1], profile[profile.length - 1][1], true);
  }
  return finish(v, f, o.smooth);
}
function loft2(sections, o) {
  o = o || {};
  if (!Array.isArray(sections) || sections.length < 2) fail2("loft needs at least 2 sections");
  const axis = o.axis || "z", seg = Math.max(8, Math.round(SEGS(o.seg, 24, 8, 96) / 4) * 4);
  const keys = ["at", "w", "h", "cx", "cy", "n", "roll", "fb", "ft"], S = sections.map((s) => ({ at: num5(s.at, 0), w: Math.max(0, num5(s.w, 1)), h: Math.max(0, num5(s.h, 1)), cx: num5(s.cx, 0), cy: num5(s.cy, 0), n: Math.max(1, num5(s.n, 2)), roll: num5(s.roll, 0), fb: s.flatBottom === void 0 ? 1e9 : s.flatBottom, ft: s.flatTop === void 0 ? 1e9 : s.flatTop }));
  const steps = Math.max(0, Math.min(8, o.steps === void 0 ? o.smooth === false || S.length < 3 ? 0 : 2 : o.steps)), R = [];
  for (let i = 0; i < S.length; i++) {
    R.push(S[i]);
    if (i === S.length - 1) break;
    for (let q = 1; q <= steps; q++) {
      const t = q / (steps + 1), s = {};
      for (const k of keys) {
        if (k === "fb" || k === "ft") {
          const a = S[i][k], b = S[i + 1][k];
          s[k] = a >= 1e8 && b >= 1e8 ? 1e9 : Math.min(a, 1e3) + (Math.min(b, 1e3) - Math.min(a, 1e3)) * t;
        } else s[k] = crSeq(S.map((x) => x[k]), i, t);
      }
      s.w = Math.max(0, s.w);
      s.h = Math.max(0, s.h);
      s.n = Math.max(1, s.n);
      R.push(s);
    }
  }
  const v = [], f = [], rings = [], put = (u, w, a) => axis === "x" ? [a, w, u] : axis === "y" ? [u, a, w] : [u, w, a];
  for (const s of R) {
    if (s.w < 1e-5 && s.h < 1e-5) {
      rings.push({ pole: v.length, at: s });
      v.push(put(s.cx, s.cy, s.at));
      continue;
    }
    const ring = [];
    for (let k = 0; k < seg; k++) {
      const t = TAU5 * k / seg + s.roll * D2R2, c = Math.cos(t), sn = Math.sin(t), pw = 2 / s.n;
      let u = s.cx + s.w * sgnp(c, pw), w = s.cy + s.h * sgnp(sn, pw);
      if (s.fb < 1e8) w = Math.max(w, s.cy - s.fb);
      if (s.ft < 1e8) w = Math.min(w, s.cy + s.ft);
      ring.push(v.length);
      v.push(put(u, w, s.at));
    }
    rings.push({ ring, at: s });
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i], C = rings[i + 1];
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      if (A.pole !== void 0 && C.pole !== void 0) continue;
      if (A.pole !== void 0) f.push([A.pole, C.ring[k2], C.ring[k]]);
      else if (C.pole !== void 0) f.push([A.ring[k], A.ring[k2], C.pole]);
      else f.push([A.ring[k], A.ring[k2], C.ring[k2], C.ring[k]]);
    }
  }
  const cap = (Rg, flip) => {
    if (Rg.pole !== void 0) return;
    const s = Rg.at, c = v.length;
    v.push(put(s.cx, s.cy, s.at));
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      f.push(flip ? [c, Rg.ring[k2], Rg.ring[k]] : [c, Rg.ring[k], Rg.ring[k2]]);
    }
  };
  if (o.capStart !== false) cap(rings[0], false);
  if (o.capEnd !== false) cap(rings[rings.length - 1], true);
  return finish(v, f, o.smooth);
}
function sweep2(path, o) {
  o = o || {};
  if (!Array.isArray(path) || path.length < 2) fail2("sweep needs a path with at least 2 points");
  const seg = SEGS(o.seg, 12, 3, 48), n = path.length, steps = Math.max(1, Math.min(24, o.steps || (o.smooth === false ? 1 : 6)));
  const rxArr = o.rx !== void 0 ? o.rx : o.radius, ryArr = o.ry !== void 0 ? o.ry : o.radius;
  const arrAt = (a, i, t, d) => {
    if (isNum4(a)) return a;
    if (!Array.isArray(a)) return d;
    const m2 = a.length;
    if (m2 === 1) return a[0];
    const f2 = (i + t) / (n - 1) * (m2 - 1), j = Math.min(m2 - 2, Math.floor(f2));
    return a[j] + (a[j + 1] - a[j]) * (f2 - j);
  };
  const P2 = [], RX = [], RY = [];
  for (let i = 0; i < n - 1; i++) for (let q = 0; q < steps; q++) {
    const t = q / steps, smooth2 = o.smooth !== false && n > 2;
    P2.push(smooth2 ? [0, 1, 2].map((k) => crSeq(path.map((p) => p[k]), i, t)) : lerp(path[i], path[i + 1], t));
    RX.push(Math.max(1e-4, arrAt(rxArr, i, t, 0.5)));
    RY.push(Math.max(1e-4, arrAt(ryArr, i, t, 0.5)));
  }
  P2.push(path[n - 1].slice());
  RX.push(Math.max(1e-4, arrAt(rxArr, n - 1, 0, 0.5)));
  RY.push(Math.max(1e-4, arrAt(ryArr, n - 1, 0, 0.5)));
  const m = P2.length, T = P2.map((p, i) => nrm3(sub3(P2[Math.min(m - 1, i + 1)], P2[Math.max(0, i - 1)]))), N = [], Bn = [];
  let n0 = Math.abs(T[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  n0 = nrm3(sub3(n0, mul3(T[0], dot3(n0, T[0]))));
  if (o.up) {
    const u = sub3(o.up, mul3(T[0], dot3(o.up, T[0])));
    if (len2(u) > 1e-6) n0 = nrm3(u);
  }
  N.push(n0);
  Bn.push(cross2(T[0], n0));
  for (let i = 1; i < m; i++) {
    const v1 = sub3(P2[i], P2[i - 1]), c1 = dot3(v1, v1) || 1e-12, rL = sub3(N[i - 1], mul3(v1, 2 / c1 * dot3(v1, N[i - 1]))), tL = sub3(T[i - 1], mul3(v1, 2 / c1 * dot3(v1, T[i - 1])));
    const v2 = sub3(T[i], tL), c2 = dot3(v2, v2) || 1e-12, ni = sub3(rL, mul3(v2, 2 / c2 * dot3(v2, rL)));
    N.push(nrm3(ni));
    Bn.push(cross2(T[i], N[i]));
  }
  const v = [], f = [], rings = [], tw = (o.twist || 0) * D2R2;
  const ringAt = (i, sc, shift) => {
    const r = [];
    for (let k = 0; k < seg; k++) {
      const a = TAU5 * k / seg + tw * i / Math.max(1, m - 1), c = Math.cos(a) * RX[i] * sc, s = Math.sin(a) * RY[i] * sc;
      r.push(v.length);
      v.push(add2(add2(P2[i], mul3(N[i], c)), add2(mul3(Bn[i], s), mul3(T[i], shift || 0))));
    }
    return r;
  };
  const cap = o.cap || "flat";
  if (cap === "round") {
    const e = Math.max(RX[0], RY[0]);
    rings.push(ringAt(0, 0.45, -e * 0.89), ringAt(0, 0.86, -e * 0.5));
  }
  for (let i = 0; i < m; i++) rings.push(ringAt(i, 1, 0));
  if (cap === "round") {
    const e = Math.max(RX[m - 1], RY[m - 1]);
    rings.push(ringAt(m - 1, 0.86, e * 0.5), ringAt(m - 1, 0.45, e * 0.89));
  }
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) {
    const k2 = (k + 1) % seg;
    f.push([rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]]);
  }
  const pole = (ring, pt, flip) => {
    const c = v.length;
    v.push(pt);
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      f.push(flip ? [c, ring[k2], ring[k]] : [c, ring[k], ring[k2]]);
    }
  };
  if (cap === "round") {
    const e0 = Math.max(RX[0], RY[0]), e1 = Math.max(RX[m - 1], RY[m - 1]);
    pole(rings[0], add2(P2[0], mul3(T[0], -e0)), false);
    pole(rings[rings.length - 1], add2(P2[m - 1], mul3(T[m - 1], e1)), true);
  } else if (cap !== "none") {
    pole(rings[0], P2[0].slice(), false);
    pole(rings[rings.length - 1], P2[m - 1].slice(), true);
  }
  return finish(v, f, o.smooth);
}
function earClip22(poly) {
  const n = poly.length, idx = poly.map((_, i) => i);
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (area < 0) idx.reverse();
  const out2 = [], cr2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let g = 0;
  while (idx.length > 3 && g++ < 5e3) {
    let cut2 = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cr2(poly[a], poly[b], poly[c]) <= 1e-12) continue;
      if (idx.some((p) => p !== a && p !== b && p !== c && cr2(poly[a], poly[b], poly[p]) >= 0 && cr2(poly[b], poly[c], poly[p]) >= 0 && cr2(poly[c], poly[a], poly[p]) >= 0)) continue;
      out2.push([a, b, c]);
      idx.splice(i, 1);
      cut2 = true;
      break;
    }
    if (!cut2) break;
  }
  if (idx.length === 3) out2.push([idx[0], idx[1], idx[2]]);
  return out2;
}
function extrudePoly(poly, o) {
  o = o || {};
  if (!Array.isArray(poly) || poly.length < 3) fail2("extrude needs an outline with at least 3 points [[x,y],...]");
  const d = num5(o.depth, 1) / 2, n = poly.length, tp = num5(o.taper, 1), v = [], f = [];
  poly.forEach((p) => v.push([p[0], p[1], -d]));
  poly.forEach((p) => v.push([p[0] * tp, p[1] * tp, d]));
  for (let i = 0; i < n; i++) f.push([i, (i + 1) % n, n + (i + 1) % n, n + i]);
  const tr = earClip22(poly);
  for (const t of tr) {
    f.push([n + t[0], n + t[1], n + t[2]]);
    f.push([t[2], t[1], t[0]]);
  }
  return finish(v, f, o.smooth === true);
}
function roundedBox(size, r, n) {
  const [sx, sy, sz] = size.map((x) => Math.max(1e-3, x)), hx = sx / 2, hy = sy / 2, hz = sz / 2;
  r = clamp(num5(r, 0.1), 0, Math.min(hx, hy, hz) * 0.999);
  n = Math.max(1, Math.min(12, n || 3));
  const g = n * 2 + 2, v = [], f = [], at = (i) => -0.5 + i / (g - 1);
  const face = (ax, sg) => {
    const base = v.length, u = (ax + 1) % 3, w = (ax + 2) % 3;
    for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
      const p = [0, 0, 0];
      p[ax] = sg * 0.5;
      p[u] = at(i);
      p[w] = at(j);
      const h = [hx, hy, hz], inner = [0, 1, 2].map((k) => clamp(p[k] * 2 * h[k], -(h[k] - r), h[k] - r)), d = [p[0] * 2 * hx - inner[0], p[1] * 2 * hy - inner[1], p[2] * 2 * hz - inner[2]], L2 = len2(d);
      v.push(L2 < 1e-9 || r < 1e-9 ? [p[0] * 2 * hx, p[1] * 2 * hy, p[2] * 2 * hz] : add2(inner, mul3(d, r / L2)));
    }
    for (let i = 0; i < g - 1; i++) for (let j = 0; j < g - 1; j++) f.push([base + i * g + j, base + (i + 1) * g + j, base + (i + 1) * g + j + 1, base + i * g + j + 1]);
  };
  for (let ax = 0; ax < 3; ax++) {
    face(ax, 1);
    face(ax, -1);
  }
  return fixNormals(weld({ v, f, s: true }, { distance: 1e-5 }));
}
function primitive2(type, o) {
  o = o || {};
  const d = o.dims || o.size || [1, 1, 1];
  switch (String(type)) {
    case "box":
    case "block":
      return primMesh("block");
    case "rounded_box":
    case "roundedbox":
      return roundedBox([1, 1, 1].map((x, i) => 1), clamp(num5(o.radius, 0.12) / Math.max(1e-3, Math.min(...d.map((x) => x || 1))), 0.01, 0.49), o.segments || 3);
    case "sphere":
    case "ellipsoid": {
      const r = SEGS(o.rings, 14, 4, 64), pr = [];
      for (let i = 0; i <= r; i++) {
        const a = Math.PI * i / r;
        pr.push([0.5 * Math.sin(a), 0.5 * Math.cos(a)]);
      }
      return lathe3(pr.map((p, i) => [i === 0 || i === r ? 0 : p[0], p[1]]), { seg: o.seg || 24 });
    }
    case "cylinder":
    case "cone":
    case "tube": {
      const rt = type === "cone" ? 0 : num5(o.rTop, 0.5), rb = num5(o.rBottom, 0.5);
      const m = o.bevel ? Math.min(0.12, num5(o.bevel, 0.05)) : 0;
      const pr = m ? [[0, -0.5], [rb - m, -0.5], [rb, -0.5 + m], [Math.max(rt, 0), 0.5 - m], [Math.max(rt - m, 0), 0.5], [0, 0.5]] : [[0, -0.5], [rb, -0.5], [rt, 0.5], [0, 0.5]];
      return lathe3(rt === 0 ? pr.slice(0, -2).concat([[0, 0.5]]) : pr, { seg: o.seg || 24, smooth: o.smooth });
    }
    case "capsule": {
      const h = clamp(num5(o.cap, 0.25), 0.05, 0.5), pr = [[0, -0.5]];
      const k = 6;
      for (let i = 1; i <= k; i++) {
        const a = Math.PI / 2 * i / k;
        pr.push([0.5 * Math.sin(a), -0.5 + h - h * Math.cos(a)]);
      }
      for (let i = k; i >= 1; i--) {
        const a = Math.PI / 2 * i / k;
        pr.push([0.5 * Math.sin(a), 0.5 - h + h * Math.cos(a)]);
      }
      pr.push([0, 0.5]);
      return lathe3(pr, { seg: o.seg || 20 });
    }
    case "torus": {
      const R = 0.5 - clamp(num5(o.tube, 0.12), 0.02, 0.4), r = clamp(num5(o.tube, 0.12), 0.02, 0.4), a = SEGS(o.seg, 28, 6, 96), b = SEGS(o.tubeSeg, 12, 4, 40), v = [], f = [];
      for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) {
        const t = TAU5 * i / a, p = TAU5 * j / b;
        v.push([(R + r * Math.cos(p)) * Math.cos(t), r * Math.sin(p), (R + r * Math.cos(p)) * Math.sin(t)]);
      }
      for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) f.push([i * b + j, (i + 1) % a * b + j, (i + 1) % a * b + (j + 1) % b, i * b + (j + 1) % b]);
      return finish(v, f, true);
    }
    case "prism": {
      const n = SEGS(o.sides, 6, 3, 32), poly = [];
      for (let i = 0; i < n; i++) poly.push([0.5 * Math.cos(TAU5 * i / n), 0.5 * Math.sin(TAU5 * i / n)]);
      const m = extrudePoly(poly, { depth: 1 });
      return transform(m, { rotate: [90, 0, 0] });
    }
    case "pyramid": {
      const n = SEGS(o.sides, 4, 3, 32), v = [[0, 0.5, 0]], f = [];
      for (let i = 0; i < n; i++) v.push([0.5 * Math.cos(TAU5 * (i + 0.5) / n), -0.5, 0.5 * Math.sin(TAU5 * (i + 0.5) / n)]);
      const c = v.length;
      v.push([0, -0.5, 0]);
      for (let i = 0; i < n; i++) {
        f.push([0, 1 + (i + 1) % n, 1 + i]);
        f.push([c, 1 + i, 1 + (i + 1) % n]);
      }
      return finish(v, f, false);
    }
    case "wedge":
      return primMesh("wedge");
    case "corner":
      return primMesh("corner");
    case "plane":
    case "grid": {
      const nx = SEGS(o.nx, 8, 1, 64), nz = SEGS(o.nz, 8, 1, 64), v = [], f = [];
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) v.push([i / nx - 0.5, 0, j / nz - 0.5]);
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) f.push([i * (nz + 1) + j, i * (nz + 1) + j + 1, (i + 1) * (nz + 1) + j + 1, (i + 1) * (nz + 1) + j]);
      return { v, f, s: true };
    }
    default:
      fail2("unknown primitive '" + type + "'");
  }
}
var PRIMITIVES = ["box", "rounded_box", "sphere", "cylinder", "cone", "capsule", "torus", "prism", "pyramid", "wedge", "corner", "plane"];
function generate(spec, ctx) {
  spec = spec || {};
  const t = String(spec.type || "box");
  let m;
  if (t === "lathe") m = lathe3(spec.profile, spec);
  else if (t === "loft") m = loft2(spec.sections, spec);
  else if (t === "sweep") m = sweep2(spec.path, spec);
  else if (t === "extrude") m = extrudePoly(spec.outline || spec.polygon || spec.points, spec);
  else if (t === "sdf" || t === "sculpt") m = sdfMesh(spec);
  else if (t === "mesh") {
    if (!okMesh(spec.mesh)) fail2("gen.mesh needs {v,f}");
    m = { v: spec.mesh.v.map((p) => p.slice()), f: spec.mesh.f.map((q) => q.slice()), s: !!spec.mesh.s };
  } else m = primitive2(t === "primitive" ? spec.shape : t, spec);
  if (Array.isArray(spec.ops) && spec.ops.length) m = runStack(m, spec.ops, ctx);
  return m;
}
function fitMesh(m, dims, o) {
  o = o || {};
  const b = bounds(m);
  let sc = [1, 1, 1];
  if (Array.isArray(dims)) {
    let ref = null;
    for (let k = 0; k < 3; k++) if (isNum4(dims[k]) && dims[k] > 0 && b.size[k] > 1e-9) {
      ref = dims[k] / b.size[k];
      break;
    }
    for (let k = 0; k < 3; k++) sc[k] = isNum4(dims[k]) && dims[k] > 0 && b.size[k] > 1e-9 ? dims[k] / b.size[k] : ref === null ? 1 : ref;
    if (o.uniform) {
      const u = Math.min(...sc.filter((x) => x > 0));
      sc = [u, u, u];
    }
  }
  const c = o.keepOrigin ? [0, 0, 0] : b.center;
  return { v: m.v.map((p) => [(p[0] - c[0]) * sc[0], (p[1] - c[1]) * sc[1], (p[2] - c[2]) * sc[2]]), f: m.f.map((q) => q.slice()), s: !!m.s };
}
var SIDE = { top: [1, 1], up: [1, 1], above: [1, 1], bottom: [1, -1], down: [1, -1], below: [1, -1], right: [0, 1], left: [0, -1], back: [2, 1], rear: [2, 1], front: [2, -1], "+x": [0, 1], "-x": [0, -1], "+y": [1, 1], "-y": [1, -1], "+z": [2, 1], "-z": [2, -1] };
var PRIM_SHAPES = { block: 1, ball: 1, cyl: 1, wedge: 1, corner: 1 };
var ALIGN_WORDS = { min: 0, start: 0, low: 0, center: 0.5, middle: 0.5, mid: 0.5, max: 1, end: 1, high: 1 };
function alignPair(a, d) {
  if (a === void 0 || a === null) return [d, d];
  if (typeof a === "string") {
    const w = ALIGN_WORDS[a.toLowerCase()];
    return w === void 0 ? [d, d] : [w, w];
  }
  if (typeof a === "number") return [a, a];
  if (Array.isArray(a)) return [num5(a[0], d), num5(a[1], num5(a[0], d))];
  if (typeof a === "object") return [num5(a.at, d), num5(a.my, num5(a.at, d))];
  return [d, d];
}
var rotBox = (mesh, size, rot) => boxOf(worldVerts({ mesh, size, rot, pos: [0, 0, 0] }));
function solveAttach(own, tgt, at) {
  at = at || {};
  const side = at.side === void 0 ? "center" : String(at.side).toLowerCase();
  const pos2 = [0, 0, 0], ov = num5(at.overlap, 0.05), gap = num5(at.gap, 0);
  const sd = SIDE[side], al = at.align || {};
  const offs = at.offset || [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    if (sd && sd[0] === k) {
      const depth = ov - gap;
      pos2[k] = sd[1] > 0 ? tgt.max[k] - depth - own.min[k] : tgt.min[k] + depth - own.max[k];
    } else {
      const [f, g] = alignPair(al[AXN[k]] !== void 0 ? al[AXN[k]] : at.align !== void 0 && typeof at.align !== "object" ? at.align : void 0, 0.5);
      pos2[k] = tgt.min[k] + f * (tgt.max[k] - tgt.min[k]) - own.min[k] - g * (own.max[k] - own.min[k]);
    }
    pos2[k] += num5(offs[k], 0);
  }
  return pos2;
}
var mirrorRot = (rot, k) => rot.map((a, i) => i === k ? a : -a);
function mirrorPart(p, axis, at, newId, name) {
  const k = AXN.indexOf(axis), q = JSON.parse(JSON.stringify(p));
  q.id = newId;
  q.name = name;
  q.pos[k] = 2 * at - q.pos[k];
  q.rot = mirrorRot(q.rot || [0, 0, 0], k);
  if (q.shape === "mesh") {
    const m = q.mesh;
    q.mesh = { v: m.v.map((a) => {
      const b = a.slice();
      b[k] = -b[k];
      return b;
    }), f: m.f.map((f2) => f2.slice().reverse()), s: !!m.s };
    if (m.uv) q.mesh.uv = m.uv.map((f2) => f2.slice().reverse());
  } else if (q.shape === "wedge" || q.shape === "corner") {
    const m = primMesh(q.shape), s = q.size || [1, 1, 1];
    q.mesh = { v: m.v.map((a) => {
      const b = [a[0] * s[0], a[1] * s[1], a[2] * s[2]];
      b[k] = -b[k];
      return b;
    }), f: m.f.map((f2) => f2.slice().reverse()), s: !!m.s };
    q.shape = "mesh";
    q.size = [1, 1, 1];
    q.rot = (p.rot || [0, 0, 0]).slice();
    q.rot = mirrorRot(q.rot, k);
  }
  return q;
}
function nextId(scene) {
  let m = scene.nid || 1;
  for (const p of scene.parts) if (typeof p.id === "number" && p.id >= m) m = p.id + 1;
  for (const j of scene.joints || []) if (typeof j.id === "number" && j.id >= m) m = j.id + 1;
  return m;
}
function buildModel(plan, scene, opts) {
  opts = opts || {};
  plan = plan || {};
  scene = scene || { name: "Untitled", nid: 1, uid: 1, parts: [], joints: [] };
  scene.parts = scene.parts || [];
  scene.joints = scene.joints || [];
  const comps = (plan.components || plan.parts || []).map((c, i) => Object.assign({}, c, { id: c.id !== void 0 ? String(c.id) : "c" + (i + 1) }));
  if (!comps.length) fail2("plan needs at least one component");
  if (comps.length > 300) fail2("plan has " + comps.length + " components (max 300)");
  const byId = /* @__PURE__ */ new Map();
  for (const c of comps) {
    if (byId.has(c.id)) fail2("duplicate component id '" + c.id + "'");
    byId.set(c.id, c);
  }
  const existing = (ref) => scene.parts.find((p) => p.id === ref || String(p.id) === String(ref)) || scene.parts.find((p) => String(p.name).toLowerCase() === String(ref).toLowerCase());
  const dep = (c) => {
    const d = [];
    const a = c.attach;
    if (a && a.to !== void 0 && a.to !== "ground") {
      const t = String(a.to);
      if (byId.has(t)) d.push(t);
      else if (!existing(a.to)) fail2("component '" + c.id + "' attaches to '" + a.to + "' which does not exist (use a component id from this plan or an existing part id/name)");
    }
    return d;
  };
  const order = [], state = /* @__PURE__ */ new Map();
  const visit = (c, trail) => {
    if (state.get(c.id) === 2) return;
    if (state.get(c.id) === 1) fail2("attachment loop: " + trail.concat(c.id).join(" -> "));
    state.set(c.id, 1);
    for (const d of dep(c)) visit(byId.get(d), trail.concat(c.id));
    state.set(c.id, 2);
    order.push(c);
  };
  comps.forEach((c) => visit(c, []));
  const placed = /* @__PURE__ */ new Map(), made = [], toolMeshes = /* @__PURE__ */ new Map(), nameCount = /* @__PURE__ */ new Map();
  let nid = nextId(scene);
  const newIds = [];
  const unique = (n) => {
    const k = n.toLowerCase();
    const c = nameCount.get(k) || 0;
    nameCount.set(k, c + 1);
    return c ? n + "_" + (c + 1) : n;
  };
  const phaseB = [];
  for (const c of order) {
    const dims = c.dims || c.size, rot = (c.rot || c.rotate || [0, 0, 0]).map((x) => num5(x, 0)), col = c.color || "#a3a2a5", name = unique(String(c.name || c.id));
    const spec = c.gen || (c.type ? Object.assign({ type: c.type }, c.params || {}) : c.shape ? { type: c.shape } : { type: "box" });
    const simple = !c.gen && !c.ops && PRIM_SHAPES[c.shape || c.type] && !c.mirror_mesh;
    const shapeName = c.shape || c.type;
    let part;
    if (simple) {
      const s = (dims || [1, 1, 1]).map((x) => Math.max(0.05, num5(x, 1)));
      part = { id: 0, name, shape: shapeName === "cylinder" ? "cyl" : shapeName, color: col, pos: [0, 0, 0], rot, size: s, u: 0 };
    } else {
      const aliases = { box: "box", cube: "box", block: "box", ball: "sphere", cyl: "cylinder" };
      if (!spec.type && spec.shape) spec.type = spec.shape;
      spec.type = aliases[spec.type] || spec.type;
      const preOps = [];
      let m;
      const ops = spec.ops || c.ops || [];
      const split = ops.findIndex((o) => o && o.op === "boolean");
      const early = split < 0 ? ops : ops.slice(0, split), late = split < 0 ? [] : ops.slice(split);
      m = generate(Object.assign({}, spec, { ops: early }), {});
      const dd = Array.isArray(dims) ? dims : null;
      if (dd || !c.keepScale) m = fitMesh(m, dd, { uniform: c.uniform, keepOrigin: c.keepOrigin });
      part = { id: 0, name, shape: "mesh", color: col, pos: [0, 0, 0], rot, size: [1, 1, 1], u: 0, mesh: m };
      if (late.length) phaseB.push({ c, part, late });
    }
    if (c.smooth !== void 0 && part.mesh) part.mesh.s = !!c.smooth;
    const own = simple ? rotBox(primMesh(part.shape), part.size, rot) : rotBox(part.mesh, [1, 1, 1], rot);
    let pos2;
    if (c.attach && c.attach.to === "ground") pos2 = [num5((c.pos || c.at || [])[0], 0) + num5((c.attach.offset || [])[0], 0), -own.min[1], num5((c.pos || c.at || [])[2], 0) + num5((c.attach.offset || [])[2], 0)];
    else if (c.attach) {
      const t = String(c.attach.to), tp = byId.has(t) ? placed.get(t) : null;
      let tgt;
      if (tp) tgt = tp.box;
      else {
        const ex = existing(c.attach.to);
        tgt = partBox(ex);
      }
      pos2 = solveAttach(own, tgt, c.attach);
    } else pos2 = (c.pos || c.at || [0, 0, 0]).map((x) => num5(x, 0));
    part.pos = pos2.map(r33);
    part.id = nid++;
    if (c.attach && c.attach.to !== "ground") part.par = byId.has(String(c.attach.to)) ? placed.get(String(c.attach.to)).part.id : (existing(c.attach.to) || {}).id;
    if (c.attach && c.attach.to !== "ground" && part.par !== void 0) part.att = { side: c.attach.side, align: c.attach.align, overlap: c.attach.overlap, gap: c.attach.gap, offset: c.attach.offset };
    if (c.role) part.role = c.role;
    if (plan.name) part.grp = plan.name;
    if (c.air) part.air = true;
    if (c.open) part.open = true;
    applyMaterialSpec(part, c.material, c.color, c);
    placed.set(c.id, { part, box: partBox(part), comp: c });
    if (c.tool) {
      toolMeshes.set(c.id, part);
      continue;
    }
    made.push({ c, part });
    if (c.repeat && c.repeat.count > 1) {
      const n = Math.min(60, c.repeat.count | 0), st = c.repeat.step || [1, 0, 0];
      for (let i = 1; i < n; i++) {
        const q = JSON.parse(JSON.stringify(part));
        q.id = nid++;
        q.name = unique(name.replace(/_\d+$/, "") + "_" + (i + 1));
        q.pos = [part.pos[0] + st[0] * i, part.pos[1] + st[1] * i, part.pos[2] + st[2] * i].map(r33);
        made.push({ c: Object.assign({}, c, { mirror: void 0 }), part: q });
      }
    }
  }
  for (const { c, part, late } of phaseB) {
    const ctx = { other: (ref) => {
      const tp = toolMeshes.get(String(ref)) || (placed.get(String(ref)) || {}).part || existing(ref);
      if (!tp) fail2("boolean: unknown component '" + ref + "'");
      const w = worldMesh(tp);
      return { v: toLocal(part, w.v), f: w.f.map((q) => q.slice()), s: false };
    } };
    part.mesh = runStack(part.mesh, late, ctx);
  }
  const twins = [];
  for (const { c, part } of made) {
    if (!c.mirror) continue;
    const mo = typeof c.mirror === "object" ? c.mirror : { axis: c.mirror }, ax = String(mo.axis || "x").toLowerCase();
    if (AXN.indexOf(ax) < 0) fail2("mirror axis must be x, y or z");
    const at = num5(mo.at, num5(plan.symmetry_x, 0)), nm = mo.name || (mirrorName(part.name) ? part.name.replace(/left/i, (s) => s[0] === "L" ? "Right" : "right").replace(/_l$/i, "_R").replace(/_fl$/i, "_FR") : part.name + "_mirror");
    const finalName = mirrorName(part.name) && !mo.name ? autoMirrorName(part.name) : mo.name || part.name + "_mirror";
    const q = mirrorPart(part, ax, at, nid++, unique(finalName));
    delete q.att;
    q.mir = { of: part.id, axis: ax, at };
    twins.push({ c, part: q });
    if (part.par) {
      const pc = scene.parts.find((x) => x.id === part.par) || made.find((x) => x.part.id === part.par);
      q.par = part.par;
    }
  }
  made.push(...twins);
  for (const { part } of made) {
    scene.parts.push(part);
    newIds.push(part.id);
  }
  scene.nid = nid;
  if (plan.name && !scene.name) scene.name = plan.name;
  const result = { scene, ids: newIds, names: made.map((x) => x.part.name), report: null, fixes: [] };
  if (opts.validate !== false) {
    const ao = { ids: newIds, allowAir: !!plan.allow_air, expect: plan.expect, ground: plan.ground !== false, symmetryCenter: plan.symmetry_x };
    let rep = analyze(scene, ao);
    if (!rep.ok && opts.autofix !== false) {
      const fx = autoFix(scene, ao);
      result.fixes = fx.applied;
      rep = analyze(scene, ao);
      result.unresolved = fx.unresolved;
    } else if (plan.ground !== false && !plan.allow_air) {
      const fx = autoFix(scene, Object.assign({}, ao, { repair: false }));
      result.fixes = fx.applied;
      rep = analyze(scene, ao);
    }
    result.report = rep;
  }
  return result;
}
function autoMirrorName(n) {
  const R = [[/_l$/, "_R"], [/_L$/, "_R"], [/_r$/, "_L"], [/_R$/, "_L"], [/_fl$/i, "_FR"], [/_fr$/i, "_FL"], [/_rl$/i, "_RR"], [/_rr$/i, "_RL"], [/Left/, "Right"], [/Right/, "Left"], [/left/, "right"], [/right/, "left"], [/ L$/, " R"], [/ R$/, " L"]];
  for (const [re, to] of R) if (re.test(n)) return n.replace(re, to);
  return n + "_mirror";
}
var basisFor = (n) => {
  const t = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = nrm3(cross2(t, n)), v = cross2(n, u);
  return [u, v];
};
function unwrapBase(m, o) {
  o = o || {};
  if (!okMesh(m)) fail2("unwrap needs a mesh");
  const mode = o.mode || "auto", F = m.f.length, V = m.v, uv = new Array(F);
  const bb = bounds(m), sz = bb.size.map((x2) => Math.max(x2, 1e-6)), c = bb.center;
  if (mode === "planar" || mode === "cylinder" || mode === "sphere") {
    const ax = o.axis === "x" ? 0 : o.axis === "z" ? 2 : 1, a1 = (ax + 1) % 3, a2 = (ax + 2) % 3;
    m.f.forEach((q, fi) => {
      const raw = q.map((i) => {
        const p = V[i];
        if (mode === "planar") return [(p[a1] - bb.min[a1]) / sz[a1], (p[a2] - bb.min[a2]) / sz[a2]];
        const ang2 = Math.atan2(p[a2] - c[a2], p[a1] - c[a1]);
        return [ang2 / TAU5 + 0.5, mode === "cylinder" ? (p[ax] - bb.min[ax]) / sz[ax] : Math.atan2(p[ax] - c[ax], Math.hypot(p[a1] - c[a1], p[a2] - c[a2])) / Math.PI + 0.5];
      });
      let lo2 = Infinity, hi2 = -Infinity;
      raw.forEach((r) => {
        lo2 = Math.min(lo2, r[0]);
        hi2 = Math.max(hi2, r[0]);
      });
      if (mode !== "planar" && hi2 - lo2 > 0.5) raw.forEach((r) => {
        if (r[0] < 0.5) r[0] += 1;
      });
      uv[fi] = raw;
    });
    let mn = [Infinity, Infinity], mx = [-Infinity, -Infinity];
    uv.forEach((q) => q.forEach((r) => {
      for (let k = 0; k < 2; k++) {
        mn[k] = Math.min(mn[k], r[k]);
        mx[k] = Math.max(mx[k], r[k]);
      }
    }));
    const R2 = { v: m.v, f: m.f, s: m.s, uv: uv.map((q) => q.map((r) => [r4n((r[0] - mn[0]) / Math.max(1e-9, mx[0] - mn[0])), r4n((r[1] - mn[1]) / Math.max(1e-9, mx[1] - mn[1]))])) };
    R2.uvInfo = { mode, charts: 1 };
    return R2;
  }
  const N = m.f.map((q) => nrm3(normalOf(V, q))), E = /* @__PURE__ */ new Map();
  m.f.forEach((q, fi) => {
    for (let i = 0; i < q.length; i++) {
      const a = q[i], b = q[(i + 1) % q.length], k = ek2(a, b);
      let l = E.get(k);
      if (!l) E.set(k, l = []);
      l.push(fi);
    }
  });
  const chart = new Int32Array(F).fill(-1), charts = [];
  const ang = o.angle || 52, cosMax = Math.cos(ang * D2R2), cosNb = Math.cos(ang * 0.7 * D2R2);
  const seeds = mode === "box" ? null : [...m.f.keys()].sort((a, b) => dotArea(m, b) - dotArea(m, a));
  if (mode === "box") {
    m.f.forEach((q, fi) => {
      const n = N[fi], a = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2, key = a * 2 + (n[a] >= 0 ? 1 : 0);
      let ci3 = charts.findIndex((x2) => x2.key === key);
      if (ci3 < 0) {
        ci3 = charts.length;
        charts.push({ key, faces: [], n: [0, 0, 0], axis: a });
      }
      charts[ci3].faces.push(fi);
      chart[fi] = ci3;
    });
    charts.forEach((ch) => {
      const n = [0, 0, 0];
      n[ch.axis] = ch.key % 2 ? 1 : -1;
      ch.n = n;
    });
  } else for (const s of seeds) {
    if (chart[s] >= 0) continue;
    const ci3 = charts.length, ch = { faces: [s], n: N[s].slice(), seed: N[s] };
    charts.push(ch);
    chart[s] = ci3;
    const st = [s];
    while (st.length) {
      const i = st.pop(), q = m.f[i];
      for (let k = 0; k < q.length; k++) {
        const l = E.get(ek2(q[k], q[(k + 1) % q.length]));
        for (const j of l) {
          if (chart[j] >= 0) continue;
          if (dot3(N[j], N[i]) < cosNb || dot3(N[j], ch.seed) < cosMax) continue;
          chart[j] = ci3;
          ch.faces.push(j);
          ch.n = add2(ch.n, mul3(N[j], 1));
          st.push(j);
        }
      }
    }
  }
  const polys = [];
  charts.forEach((ch, ci3) => {
    const n = nrm3(ch.n), [bu, bv] = basisFor(n);
    let mnU = Infinity, mnV = Infinity, mxU = -Infinity, mxV = -Infinity;
    const loc = /* @__PURE__ */ new Map();
    for (const fi of ch.faces) {
      const q = m.f[fi];
      loc.set(fi, q.map((i) => {
        const p = V[i], u = dot3(p, bu), v = dot3(p, bv);
        mnU = Math.min(mnU, u);
        mxU = Math.max(mxU, u);
        mnV = Math.min(mnV, v);
        mxV = Math.max(mxV, v);
        return [u, v];
      }));
    }
    polys.push({ ci: ci3, faces: ch.faces, loc, mnU, mnV, w: Math.max(1e-4, mxU - mnU), h: Math.max(1e-4, mxV - mnV) });
  });
  const pad = num5(o.margin, 0.012);
  polys.sort((a, b) => b.h - a.h);
  const area = polys.reduce((s, p) => s + p.w * p.h, 0), side = Math.sqrt(area) * 1.18, maxW = Math.max(side, ...polys.map((p) => p.w));
  let x = 0, y = 0, rowH = 0, usedW = 0;
  const gp = Math.max(1e-3, Math.sqrt(area) * pad);
  for (const p of polys) {
    if (x + p.w > maxW && x > 0) {
      x = 0;
      y += rowH + gp;
      rowH = 0;
    }
    p.ox = x;
    p.oy = y;
    x += p.w + gp;
    rowH = Math.max(rowH, p.h);
    usedW = Math.max(usedW, x);
  }
  const totH = y + rowH, scl = 1 / Math.max(usedW - gp, totH, 1e-6), offx = (1 - (usedW - gp) * scl) / 2, offy = (1 - totH * scl) / 2;
  for (const p of polys) for (const fi of p.faces) uv[fi] = p.loc.get(fi).map(([u, v]) => [r4n(offx + (p.ox + (u - p.mnU)) * scl), r4n(offy + (p.oy + (v - p.mnV)) * scl)]);
  let lo = Infinity, hi = 0;
  m.f.forEach((q, fi) => {
    const a3 = len2(normalOf(V, q)) / 2;
    let a2 = 0;
    const u = uv[fi];
    for (let i = 0; i < u.length; i++) {
      const p = u[i], r = u[(i + 1) % u.length];
      a2 += p[0] * r[1] - r[0] * p[1];
    }
    a2 = Math.abs(a2) / 2;
    if (a3 > 1e-9 && a2 > 1e-12) {
      const d = a2 / a3;
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
  });
  const R = { v: m.v, f: m.f, s: m.s, uv };
  R.uvInfo = { mode, charts: charts.length, utilization: r4n(area * scl * scl), stretch: lo < Infinity ? r4n(hi / lo) : 1 };
  return R;
}
function unwrap(m, o) {
  o = o || {};
  let mode = o.mode || "smart";
  const base = Object.assign({}, o);
  if (mode === "smart") base.mode = "auto";
  else if (mode === "cube") base.mode = "box";
  else if (mode === "lightmap") {
    base.mode = "auto";
    base.angle = 1;
    base.margin = num5(o.margin, 0.02);
  }
  const R = unwrapBase(m, base);
  R.uvInfo = Object.assign({}, R.uvInfo, { mode });
  const sc = Array.isArray(o.scale) ? [num5(o.scale[0], 1), num5(o.scale[1], 1)] : [num5(o.scale, 1), num5(o.scale, 1)], rot = num5(o.rotate, 0) * D2R2, off = Array.isArray(o.offset) ? [num5(o.offset[0], 0), num5(o.offset[1], 0)] : [0, 0], fl = String(o.flip || "");
  if (sc[0] !== 1 || sc[1] !== 1 || rot !== 0 || off[0] !== 0 || off[1] !== 0 || fl) {
    const c = Math.cos(rot), s = Math.sin(rot);
    R.uv = R.uv.map((q) => q.map(([u, v]) => {
      u -= 0.5;
      v -= 0.5;
      if (fl.includes("u")) u = -u;
      if (fl.includes("v")) v = -v;
      const x = u * c - v * s, y = u * s + v * c;
      return [r4n(x * sc[0] + 0.5 + off[0]), r4n(y * sc[1] + 0.5 + off[1])];
    }));
    R.uvInfo.transform = { scale: sc, rotate: o.rotate || 0, offset: off, flip: fl };
  }
  return R;
}
var r4n = (x) => Math.round(x * 1e4) / 1e4;
var dotArea = (m, fi) => len2(normalOf(m.v, m.f[fi]));
var MATERIALS = {
  car_paint: { mat: "SmoothPlastic", pbr: { metalness: 0.65, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05 } },
  matte: { mat: "Plastic", pbr: { metalness: 0, roughness: 0.95 } },
  plastic: { mat: "SmoothPlastic", pbr: { metalness: 0, roughness: 0.45 } },
  rubber: { mat: "Plastic", pbr: { metalness: 0, roughness: 0.92 }, color: "#1a1a1c" },
  chrome: { mat: "Metal", pbr: { metalness: 1, roughness: 0.08 }, color: "#d8dde4" },
  steel: { mat: "Metal", pbr: { metalness: 0.9, roughness: 0.38 }, color: "#9aa1a8" },
  aluminum: { mat: "Metal", pbr: { metalness: 1, roughness: 0.3 }, color: "#c3c8cd" },
  gold: { mat: "Metal", pbr: { metalness: 1, roughness: 0.22 }, color: "#e0b040" },
  glass: { mat: "Glass", pbr: { metalness: 0.1, roughness: 0.03, opacity: 0.42 }, color: "#a8c8d8" },
  mirror: { mat: "Metal", pbr: { metalness: 1, roughness: 0.02 }, color: "#e8eef4" },
  emissive_white: { mat: "Neon", pbr: { metalness: 0, roughness: 0.2, emissive: "#ffffff", emissiveIntensity: 2.2 }, color: "#ffffff" },
  emissive_red: { mat: "Neon", pbr: { metalness: 0, roughness: 0.3, emissive: "#ff1a1a", emissiveIntensity: 2 }, color: "#ff2020" },
  emissive_orange: { mat: "Neon", pbr: { metalness: 0, roughness: 0.3, emissive: "#ff8a1a", emissiveIntensity: 2 }, color: "#ff9020" },
  wood: { mat: "Wood", pbr: { metalness: 0, roughness: 0.7 }, color: "#9a6b3c", tex: { proc: { kind: "wood", c1: "#9a6b3c", c2: "#6e4624", scale: 3 } } },
  leather: { mat: "Fabric", pbr: { metalness: 0, roughness: 0.55 }, color: "#3a2a22" },
  concrete: { mat: "Concrete", pbr: { metalness: 0, roughness: 0.98 }, color: "#9a9a96", tex: { proc: { kind: "noise", c1: "#9a9a96", c2: "#7c7c78", scale: 6 } } },
  ceramic: { mat: "SmoothPlastic", pbr: { metalness: 0, roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.1 }, color: "#f2f2f0" },
  carbon_fiber: { mat: "SmoothPlastic", pbr: { metalness: 0.3, roughness: 0.35, clearcoat: 0.9, clearcoatRoughness: 0.1 }, color: "#202225", tex: { proc: { kind: "carbon", c1: "#16171a", c2: "#34363b", scale: 8 } } },
  brushed_metal: { mat: "Metal", pbr: { metalness: 0.95, roughness: 0.35 }, color: "#b9bec4", tex: { proc: { kind: "brushed", c1: "#b9bec4", c2: "#8d939a", scale: 2 } } },
  marble: { mat: "Marble", pbr: { metalness: 0, roughness: 0.25 }, color: "#eeeeee", tex: { proc: { kind: "marble", c1: "#f0f0ee", c2: "#7d8794", scale: 2 } } },
  brick: { mat: "Brick", pbr: { metalness: 0, roughness: 0.9 }, color: "#a14a35", tex: { proc: { kind: "brick", c1: "#a14a35", c2: "#d8d2c4", scale: 4 } } },
  fabric: { mat: "Fabric", pbr: { metalness: 0, roughness: 0.95 }, color: "#5c6f8e", tex: { proc: { kind: "fabric", c1: "#5c6f8e", c2: "#46567a", scale: 10 } } },
  grass: { mat: "Grass", pbr: { metalness: 0, roughness: 0.95 }, color: "#5b9c46", tex: { proc: { kind: "noise", c1: "#5b9c46", c2: "#3f7a31", scale: 12 } } },
  ice: { mat: "Ice", pbr: { metalness: 0, roughness: 0.1, opacity: 0.75 }, color: "#bfe6f5" }
};
var MATERIAL_NAMES = Object.keys(MATERIALS);
var ROLE_MAT = [[/tire|tyre/i, "rubber"], [/rim|hub|exhaust|chrome|bumper_?bar/i, "chrome"], [/glass|window|windshield|windscreen|canopy|visor/i, "glass"], [/head_?light|lamp|led|beam/i, "emissive_white"], [/tail_?light|brake_?light/i, "emissive_red"], [/body|hood|bonnet|door|fender|roof|chassis|shell|panel|paint/i, "car_paint"], [/seat|upholstery|cushion/i, "leather"], [/wood|plank|log|table|crate/i, "wood"], [/brick|wall/i, "brick"], [/blade|knife|sword|steel|bolt|screw|pipe/i, "steel"], [/gold|crown|coin/i, "gold"]];
function suggestMaterial(name, role) {
  const s = (role || "") + " " + (name || "");
  for (const [re, m] of ROLE_MAT) if (re.test(s)) return m;
  return null;
}
function applyMaterialSpec(p, spec, color, comp) {
  let preset = null, over = {};
  if (typeof spec === "string") {
    const [a, b] = spec.split(":");
    preset = a.trim().toLowerCase();
    if (b) over.color = b.trim();
  } else if (spec && typeof spec === "object") {
    preset = spec.preset ? String(spec.preset).toLowerCase() : null;
    over = spec;
  } else if (!(comp && comp.auto === false)) preset = suggestMaterial(p.name, p.role);
  if (!preset && !over.pbr && !over.tex && over.tr === void 0 && !over.mat) return p;
  const M = preset ? MATERIALS[preset] : null;
  if (preset && !M) fail2("unknown material '" + preset + "'. Presets: " + MATERIAL_NAMES.join(", "));
  if (M) {
    p.mat = M.mat;
    p.pbr = JSON.parse(JSON.stringify(M.pbr));
    if (M.tex) p.tex = JSON.parse(JSON.stringify(M.tex));
    if (M.color && !color) p.color = M.color;
  }
  if (over.color) p.color = over.color;
  if (over.mat) p.mat = over.mat;
  if (over.pbr) p.pbr = Object.assign(p.pbr || {}, over.pbr);
  if (over.tr !== void 0) p.tr = over.tr;
  if (over.tex) p.tex = over.tex;
  if (p.tex && p.tex.proc && over.color && !over.tex) {
    p.tex.proc = Object.assign({}, p.tex.proc, { c1: over.color });
  }
  return p;
}
var TEXTURE_KINDS = ["checker", "grid", "noise", "wood", "marble", "brick", "tiles", "carbon", "brushed", "fabric", "panel", "dots", "gradient", "grunge"];
var ROOT_RE = /^(body|torso|chassis|hull|trunk|root|base|fuselage|main|pelvis)/i;
function classify(name) {
  const n = String(name || "").toLowerCase();
  if (/wheel|tire|tyre|rim/.test(n)) return "wheel";
  if (/propell|rotor|fan|blade/.test(n)) return "spinner";
  if (/leg|foot|thigh|shin|paw/.test(n)) return "leg";
  if (/arm|hand|shoulder/.test(n)) return "arm";
  if (/wing/.test(n)) return "wing";
  if (/tail/.test(n)) return "tail";
  if (/head|neck|skull/.test(n)) return "head";
  if (/jaw|mouth/.test(n)) return "jaw";
  if (/door|hatch|lid|gate/.test(n)) return "door";
  return "part";
}
function autoRig(scene, o) {
  o = o || {};
  const C = connectivity(scene, { ids: o.ids, tol: 0.14 });
  const items = C.items;
  if (items.length < 2) fail2("need at least 2 parts to rig");
  const idx = new Map(items.map((it, i) => [it.id, i])), nbr = items.map(() => []);
  C.edges.forEach(([a, b]) => {
    nbr[a].push(b);
    nbr[b].push(a);
  });
  let root = o.root !== void 0 ? idx.get(typeof o.root === "number" ? o.root : (scene.parts.find((p) => String(p.name).toLowerCase() === String(o.root).toLowerCase()) || {}).id) : void 0;
  if (root === void 0) root = items.findIndex((it) => ROOT_RE.test(String(it.part.name || "")));
  if (root < 0) root = items.reduce((b, it, i) => it.vol > items[b].vol ? i : b, 0);
  const parent = new Array(items.length).fill(-1), seen = /* @__PURE__ */ new Set([root]), q = [root];
  items.forEach((it, i) => {
    const pid = it.part.par;
    if (pid !== void 0 && idx.has(pid) && i !== root) {
      parent[i] = idx.get(pid);
    }
  });
  while (q.length) {
    const c = q.shift();
    for (const n of nbr[c]) {
      if (seen.has(n)) continue;
      seen.add(n);
      if (parent[n] < 0 && n !== root) parent[n] = c;
      q.push(n);
    }
  }
  scene.joints = scene.joints || [];
  let nid = nextId(scene);
  const made = [], kinds = {};
  const used = new Set(scene.joints.map((j) => j.a + ":" + j.b));
  items.forEach((it, i) => {
    if (i === root) return;
    const p = parent[i];
    if (p < 0) return;
    if (used.has(items[p].id + ":" + it.id)) return;
    const np = nearestPair(it.pts, items[p].pts), pv = lerp(np.a, np.b, 0.5), cl = classify(it.part.name);
    const sz = it.box.size, ax = sz[0] <= sz[1] && sz[0] <= sz[2] ? 0 : sz[1] <= sz[2] ? 1 : 2;
    const j = { id: nid++, a: items[p].id, b: it.id, p: pv.map(r33), n: String(it.part.name || "Joint") + "_Joint", role: cl, ax: AXN[ax] };
    scene.joints.push(j);
    made.push(j);
    kinds[cl] = (kinds[cl] || 0) + 1;
  });
  const kind = o.kind && o.kind !== "auto" ? o.kind : kinds.wheel ? "vehicle" : kinds.leg >= 4 ? "quadruped" : kinds.leg >= 2 ? "biped" : "generic";
  scene.rig = { type: "AUTO", root: items[root].id, kind };
  const anims = [];
  if (o.anims !== false) {
    scene.anims = scene.anims || [];
    let aid = (scene.anims.reduce((m, a) => Math.max(m, a.id || 0), 0) || 0) + 1;
    const L2 = (t, r, e) => ({ t, r, e: e || "s" });
    const cx = items[root].box.center, mk = (name, len3, loop, keys) => {
      const a = { id: aid++, name, len: len3, loop, keys };
      scene.anims.push(a);
      anims.push(a);
      return a;
    };
    const byRole = (r) => made.filter((j) => j.role === r);
    const rotAbout = (axn, deg) => {
      const r = [0, 0, 0];
      r[AXN.indexOf(axn)] = deg;
      return r;
    };
    const wheels = byRole("wheel").concat(byRole("spinner"));
    if (wheels.length) {
      const keys = {};
      wheels.forEach((j) => {
        keys[j.id] = [L2(0, rotAbout(j.ax, 0), "l"), L2(0.5, rotAbout(j.ax, 180), "l"), L2(1, rotAbout(j.ax, 360), "l")];
      });
      mk("Drive", 1, true, keys);
    }
    const legs = byRole("leg"), arms = byRole("arm");
    if (legs.length) {
      const keys = {}, amp = kind === "quadruped" ? 26 : 32;
      const phase = (j) => {
        const pt = scene.parts.find((p) => p.id === j.b).pos;
        return pt[0] > cx[0] !== pt[2] > cx[2] ? 1 : -1;
      };
      legs.forEach((j) => {
        const s = phase(j);
        keys[j.id] = [L2(0, [-amp * s, 0, 0]), L2(0.4, [amp * s, 0, 0]), L2(0.8, [-amp * s, 0, 0])];
      });
      arms.forEach((j) => {
        const pt = scene.parts.find((p) => p.id === j.b).pos, s = pt[0] > cx[0] ? -1 : 1;
        keys[j.id] = [L2(0, [-24 * s, 0, 0]), L2(0.4, [24 * s, 0, 0]), L2(0.8, [-24 * s, 0, 0])];
      });
      byRole("tail").forEach((j) => {
        keys[j.id] = [L2(0, [0, -14, 0]), L2(0.4, [0, 14, 0]), L2(0.8, [0, -14, 0])];
      });
      byRole("head").forEach((j) => {
        keys[j.id] = [L2(0, [-3, 0, 0]), L2(0.4, [3, 0, 0]), L2(0.8, [-3, 0, 0])];
      });
      mk("Walk", 0.8, true, keys);
    }
    const idle = {};
    made.filter((j) => ["head", "tail", "wing", "arm", "jaw"].includes(j.role)).forEach((j) => {
      const a = j.role === "wing" ? 12 : j.role === "tail" ? 8 : 3;
      idle[j.id] = [L2(0, [0, 0, 0]), L2(1, j.role === "tail" ? [0, a, 0] : [a, 0, 0]), L2(2, [0, 0, 0])];
    });
    if (Object.keys(idle).length) mk("Idle", 2, true, idle);
    byRole("door").forEach((j) => mk("Open_" + j.n.replace(/_Joint$/, ""), 1.2, false, { [j.id]: [L2(0, [0, 0, 0]), L2(0.6, [0, 65, 0]), L2(1.2, [0, 65, 0])] }));
  }
  return { joints: made, anims: anims.map((a) => ({ id: a.id, name: a.name, len: a.len })), kind, root: items[root].id, summary: made.length + " joints, " + anims.length + " animations (" + kind + ")" };
}
var findPart = (scene, ref) => scene.parts.find((p) => p.id === ref || String(p.id) === String(ref)) || scene.parts.find((p) => String(p.name).toLowerCase() === String(ref).toLowerCase());
function attachParts(scene, id, to, at) {
  const p = findPart(scene, id), t = findPart(scene, to);
  if (!p) fail2("no part '" + id + "'");
  if (!t) fail2("no part '" + to + "'");
  const own = boxOf(worldVerts({ mesh: meshOf2(p), size: p.size || [1, 1, 1], rot: p.rot || [0, 0, 0], pos: [0, 0, 0] }));
  const pos2 = solveAttach(own, partBox(t), at || { side: "top" });
  p.pos = pos2.map(r33);
  p.par = t.id;
  return p.pos;
}
function groundParts(scene, ids) {
  const sel = ids ? new Set(ids) : null;
  const ps = scene.parts.filter((p) => (!sel || sel.has(p.id)) && !p.hid);
  if (!ps.length) return 0;
  let mn = Infinity;
  ps.forEach((p) => {
    mn = Math.min(mn, partBox(p).min[1]);
  });
  translateParts(scene, ps.map((p) => p.id), [0, -mn, 0]);
  return r33(-mn);
}
function formatReport(rep) {
  const L2 = ["Model health " + rep.score + "/100 (" + rep.stats.parts + " parts, " + rep.stats.triangles + " triangles, " + rep.stats.components + " connected group" + (rep.stats.components === 1 ? "" : "s") + ")"];
  if (!rep.issues.length) L2.push("No problems found.");
  else rep.issues.forEach((i) => L2.push("[" + i.severity + "] " + i.message + (i.fix ? "  -> " + i.fix : "")));
  return L2.join("\n");
}
var V11 = (() => {
  const num6 = (x, d) => typeof x === "number" && isFinite(x) ? x : d, clamp2 = (x, a, b) => Math.max(a, Math.min(b, x)), r34 = (x) => Math.round(x * 1e3) / 1e3;
  const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub4 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul4 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const isPt = (p) => Array.isArray(p) && p.length === 3 && p.every((v) => typeof v === "number" && isFinite(v));
  const volume2 = (v, f) => f.reduce((s, q) => {
    for (let i = 1; i < q.length - 1; i++) s += dot4(v[q[0]], cross3(v[q[i]], v[q[i + 1]]));
    return s;
  }, 0) / 6;
  const outward = (m) => {
    if (volume2(m.v, m.f) < 0) m.f = m.f.map((q) => q.slice().reverse());
    return m;
  };
  function spline(P2, count, closed) {
    const n = P2.length, seg = closed ? n : n - 1, out2 = [], get = (i) => closed ? P2[(i % n + n) % n] : P2[clamp2(i, 0, n - 1)];
    const total = closed ? count : count - 1;
    for (let k = 0; k < count; k++) {
      let u = k / total * seg, i = Math.min(Math.floor(u), seg - 1), t = u - i;
      const a = get(i - 1), b = get(i), c = get(i + 1), d = get(i + 2);
      out2.push([0, 1, 2].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)));
    }
    return out2;
  }
  function gridMesh(G, closedU, closedV, caps) {
    const R = G.length, C = G[0].length, v = G.flat(), f = [], id = (i, j) => i % R * C + j % C;
    for (let i = 0; i < (closedV ? R : R - 1); i++) for (let j = 0; j < (closedU ? C : C - 1); j++) {
      f.push([id(i, j), id(i, j + 1), id(i + 1, j + 1)]);
      f.push([id(i, j), id(i + 1, j + 1), id(i + 1, j)]);
    }
    if (caps && closedU && !closedV) for (const [row, flip] of [[0, true], [R - 1, false]]) {
      const ctr = v.length, c = G[row].reduce((s, p) => add3(s, p), [0, 0, 0]);
      v.push(mul4(c, 1 / C));
      for (let j = 0; j < C; j++) {
        const a = id(row, j), b = id(row, j + 1);
        f.push(flip ? [ctr, b, a] : [ctr, a, b]);
      }
    }
    return { v, f };
  }
  function surface(e) {
    const seg = clamp2(num6(e.segments, 24) | 0, 4, 64), rows = clamp2(num6(e.rows, 24) | 0, 2, 96);
    let m;
    if (e.kind === "tube") {
      const path = e.path;
      if (!Array.isArray(path) || path.length < 2 || !path.every(isPt)) throw new Error("tube needs path = [[x,y,z],...] (2+ points)");
      const P2 = spline(path, rows, !!e.closed), rad = Array.isArray(e.radius) ? e.radius : [num6(e.radius, 0.5)];
      let prev = null;
      const G = P2.map((p, i) => {
        let t = sub4(P2[Math.min(i + 1, rows - 1)], P2[Math.max(i - 1, 0)]);
        if (e.closed) t = sub4(P2[(i + 1) % rows], P2[(i - 1 + rows) % rows]);
        t = mul4(t, 1 / (Math.hypot(...t) || 1));
        let nx = prev ? sub4(prev, mul4(t, dot4(prev, t))) : cross3(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
        nx = mul4(nx, 1 / (Math.hypot(...nx) || 1));
        prev = nx;
        const b = cross3(t, nx);
        const u = i / (rows - 1) * (rad.length - 1), k = Math.floor(u), r = Math.max(1e-3, rad[k] + (rad[Math.min(k + 1, rad.length - 1)] - rad[k]) * (u - k));
        return Array.from({ length: seg }, (_, j) => {
          const a = j / seg * Math.PI * 2;
          return add3(p, add3(mul4(nx, Math.cos(a) * r), mul4(b, Math.sin(a) * r)));
        });
      });
      m = outward(gridMesh(G, true, !!e.closed, e.caps !== false));
    } else {
      const C = e.curves;
      if (!Array.isArray(C) || C.length < 2 || !C.every((c) => Array.isArray(c) && c.length >= 3 && c.every(isPt))) throw new Error("loft needs curves = 2+ cross-section curves, each 3+ [x,y,z] control points");
      const closed = e.closed !== false, S2 = C.map((c) => spline(c, seg, closed)), cols = Array.from({ length: seg }, (_, j) => spline(S2.map((s) => s[j]), rows, false)), G = Array.from({ length: rows }, (_, i) => cols.map((c) => c[i]));
      m = gridMesh(G, closed, false, closed && e.caps !== false);
      if (closed && e.caps !== false) outward(m);
      else {
        if (e.flip) m.f = m.f.map((q) => q.reverse());
        const th = num6(e.thickness, 0);
        if (th > 0) {
          const n = m.v.map(() => [0, 0, 0]);
          for (const q of m.f) {
            const nn = cross3(sub4(m.v[q[1]], m.v[q[0]]), sub4(m.v[q[2]], m.v[q[0]]));
            q.forEach((i) => n[i] = add3(n[i], nn));
          }
          const off = m.v.length, edges = /* @__PURE__ */ new Map();
          m.f.forEach((q) => q.forEach((a, k) => {
            const b = q[(k + 1) % 3];
            edges.set(a + "," + b, [a, b]);
          }));
          m.v = m.v.concat(m.v.map((p, i) => sub4(p, mul4(n[i], th / (Math.hypot(...n[i]) || 1)))));
          const inner = m.f.map((q) => q.map((i) => i + off).reverse()), rim = [];
          for (const [k, [a, b]] of edges) if (!edges.has(b + "," + a)) rim.push([b, a, a + off], [b, a + off, b + off]);
          m.f = m.f.concat(inner, rim);
        }
      }
    }
    m.v = m.v.map((p) => p.map(r34));
    return m;
  }
  function rot(p, r) {
    const [a, b, c] = r.map((d) => d * Math.PI / 180);
    let [x, y, z] = p, t;
    t = x * Math.cos(c) - y * Math.sin(c);
    y = x * Math.sin(c) + y * Math.cos(c);
    x = t;
    t = x * Math.cos(b) + z * Math.sin(b);
    z = -x * Math.sin(b) + z * Math.cos(b);
    x = t;
    t = y * Math.cos(a) - z * Math.sin(a);
    z = y * Math.sin(a) + z * Math.cos(a);
    y = t;
    return [x, y, z];
  }
  function hull2(p) {
    if (p.shape === "mesh") return { v: p.mesh.v.map((v) => add3(rot(v.map((c2, i) => c2 * p.size[i]), p.rot), p.pos)), f: p.mesh.f };
    const c = [];
    for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) c.push([x, y, z]);
    const f = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
    return { v: c.map((v) => add3(rot(v.map((k, i) => k * p.size[i]), p.rot), p.pos)), f };
  }
  const bbox = (v) => {
    const min = [1 / 0, 1 / 0, 1 / 0], max = [-1 / 0, -1 / 0, -1 / 0];
    for (const p of v) for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], p[i]);
      max[i] = Math.max(max[i], p[i]);
    }
    return { min, max };
  };
  function inside(p, h) {
    const d = [0.5773, 0.5771, 0.5777];
    let hits = 0;
    for (const q of h.f) for (let i = 1; i < q.length - 1; i++) {
      const a = h.v[q[0]], e1 = sub4(h.v[q[i]], a), e2 = sub4(h.v[q[i + 1]], a), P2 = cross3(d, e2), det = dot4(e1, P2);
      if (Math.abs(det) < 1e-10) continue;
      const T = sub4(p, a), u = dot4(T, P2) / det;
      if (u < 0 || u > 1) continue;
      const Q = cross3(T, e1), w = dot4(d, Q) / det;
      if (w < 0 || u + w > 1) continue;
      if (dot4(e2, Q) / det > 1e-7) hits++;
    }
    return hits % 2 === 1;
  }
  function checkFit(n, e) {
    const ps = n.parts.filter((p) => !p.hid && (!e.ids || e.ids.includes(p.id))).slice(0, 300), H = ps.map((p) => {
      const h = hull2(p);
      h.b = bbox(h.v);
      return h;
    }), tol = num6(e.tolerance, 0.12), limit = clamp2(num6(e.max_penetration, 0.35), 0.05, 1), touching2 = /* @__PURE__ */ new Set(), bad = [];
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const A2 = H[i], B2 = H[j];
      if ([0, 1, 2].some((k) => A2.b.min[k] > B2.b.max[k] + tol || B2.b.min[k] > A2.b.max[k] + tol)) continue;
      touching2.add(i).add(j);
      for (const [x, y] of [[i, j], [j, i]]) {
        const step = Math.max(1, Math.floor(H[x].v.length / 60)), s = H[x].v.filter((_, k) => k % step === 0), c = mul4(s.reduce((a, p) => add3(a, p), [0, 0, 0]), 1 / s.length);
        const frac = s.filter((p) => inside(add3(p, mul4(sub4(c, p), 0.04)), H[y])).length / s.length;
        if (frac > limit) {
          bad.push({ part: ps[x].id, name: ps[x].name, buried_in: ps[y].id, buried_percent: Math.round(frac * 100) });
          break;
        }
      }
    }
    const floating = ps.map((p, i) => ({ p, i })).filter(({ i }) => !touching2.has(i) && H[i].b.min[1] > tol).map(({ p, i }) => ({ id: p.id, name: p.name, height_above_ground: r34(H[i].b.min[1]) }));
    return { checked: ps.length, floating, intersecting: bad.slice(0, 60), ok: !floating.length && !bad.length, note: "Overlap is estimated from vertex samples and bounding boxes; confirm with take_screenshot." };
  }
  function mirror2(n, e) {
    const ax = { x: 0, y: 1, z: 2 }[e.axis || "x"], at = num6(e.plane, 0), made = [];
    if (ax === void 0) throw new Error("axis must be x, y or z");
    for (const id of e.ids || []) {
      const s = n.parts.find((p) => p.id === id);
      if (!s) throw new Error("no part with id " + id);
      const q = JSON.parse(JSON.stringify(s));
      q.name = /left/i.test(s.name) ? s.name.replace(/left/i, "Right") : /right/i.test(s.name) ? s.name.replace(/right/i, "Left") : s.name + " mirror";
      const old = n.parts.find((p) => p !== s && p.name === q.name);
      q.id = old ? old.id : n.nid++;
      q.pos[ax] = r34(2 * at - q.pos[ax]);
      q.rot = q.rot.map((v, i) => i === ax ? v : -v);
      if (q.shape === "mesh") {
        q.mesh.v.forEach((v) => v[ax] = -v[ax]);
        q.mesh.f = q.mesh.f.map((f) => f.reverse());
        delete q.paint;
      } else if (q.shape === "wedge" && ax === 2) q.rot[1] += 180;
      if (old) n.parts[n.parts.indexOf(old)] = q;
      else n.parts.push(q);
      made.push({ id: q.id, name: q.name, replaced: !!old });
    }
    return { mirrored: made };
  }
  function prism(poly, axis, len3) {
    const s = [];
    for (let i = 0; i < poly.length; i++) s.push(poly[i]);
    const area = s.reduce((a, p, i) => {
      const q = s[(i + 1) % s.length];
      return a + p[0] * q[1] - q[0] * p[1];
    }, 0);
    if (area < 0) s.reverse();
    const idx = s.map((_, i) => i), tris = [], c2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    let guard = 2e3;
    while (idx.length > 3 && guard--) for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length], b = idx[k], c = idx[(k + 1) % idx.length];
      if (c2(s[a], s[b], s[c]) <= 0) continue;
      if (idx.some((i) => i !== a && i !== b && i !== c && c2(s[a], s[b], s[i]) >= 0 && c2(s[b], s[c], s[i]) >= 0 && c2(s[c], s[a], s[i]) >= 0)) continue;
      tris.push([a, b, c]);
      idx.splice(k, 1);
      break;
    }
    tris.push(idx.slice(0, 3));
    const N2 = s.length, P2 = (p, d) => axis === 2 ? [p[0], p[1], d] : axis === 0 ? [d, p[1], p[0]] : [p[0], d, p[1]];
    const v = s.map((p) => P2(p, -len3 / 2)).concat(s.map((p) => P2(p, len3 / 2))), f = [];
    for (const t of tris) {
      f.push([t[0], t[2], t[1]]);
      f.push(t.map((i) => i + N2));
    }
    for (let i = 0; i < N2; i++) {
      const j = (i + 1) % N2;
      f.push([i, j, j + N2], [i, j + N2, i + N2]);
    }
    return outward({ v, f });
  }
  function toStuds(o, scale, isTop) {
    if (!Array.isArray(o) || o.length < 3 || o.length > 128) throw new Error("each outline needs 3-128 [px,py] points");
    const xs = o.map((p) => p[0]), ys = o.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, by = isTop ? (Math.min(...ys) + Math.max(...ys)) / 2 : Math.max(...ys);
    return o.map((p) => [(p[0] - cx) * scale, isTop ? (p[1] - by) * scale : (by - p[1]) * scale]);
  }
  const span = (P2, i) => Math.max(...P2.map((p) => p[i])) - Math.min(...P2.map((p) => p[i]));
  function referenceModel(n, e) {
    const H = num6(e.height, 8), V = e.views || {};
    if (!V.front && !V.side) throw new Error("views.front or views.side is required");
    const hpx = (o) => {
      const y = o.map((p) => p[1]);
      return Math.max(...y) - Math.min(...y);
    };
    const F = V.front && toStuds(V.front, H / hpx(V.front)), S2 = V.side && toStuds(V.side, H / hpx(V.side));
    const depth = S2 ? span(S2, 0) : num6(e.depth, H * 0.4), width = F ? span(F, 0) : num6(e.width, H * 0.6);
    let m = F ? prism(F, 2, depth) : prism(S2, 0, width);
    const cut2 = (o) => {
      const r = ls(m, o, "intersect");
      if (!r) throw new Error("intersection unavailable or empty: check the outlines do not cross themselves");
      m = r;
    };
    if (F && S2) cut2(prism(S2, 0, width));
    if (V.top) {
      const x = V.top.map((p2) => p2[0]), T = toStuds(V.top, width / (Math.max(...x) - Math.min(...x)), true);
      const p = prism(T, 1, H * 1.2);
      p.v.forEach((v) => v[1] += H / 2);
      cut2(p);
    }
    if (m.v.length > 5e3 || m.f.length > 1e4) throw new Error("result too dense: use fewer outline points");
    const part = kn(n, { ...e, pos: e.pos || [0, 0, 0] }, Qt(m.v, m.f, false), "Reference");
    return { added: part.added, size: [r34(width), H, r34(depth)], next: "This is a proportion blockout (visual hull). Refine with modify_mesh (bevel, subdivide), add details, then compare_reference." };
  }
  function compareReference(n, e) {
    const T = e.targets;
    if (!Array.isArray(T) || !T.length) throw new Error("targets = [{name, box:[x0,y0,x1,y1]}] in image pixels");
    const B2 = T.map((t) => t.box), ymin = Math.min(...B2.map((b) => b[1])), ymax = Math.max(...B2.map((b) => b[3])), cx = (Math.min(...B2.map((b) => b[0])) + Math.max(...B2.map((b) => b[2]))) / 2, H = num6(e.height, 8), k = H / (ymax - ymin), h = e.view === "side" ? 2 : 0;
    const out2 = T.map((t) => {
      const p = n.parts.find((p2) => p2.name === t.name);
      const want = { width: r34((t.box[2] - t.box[0]) * k), height: r34((t.box[3] - t.box[1]) * k), center: r34(((t.box[0] + t.box[2]) / 2 - cx) * k), bottom: r34((ymax - t.box[3]) * k) };
      if (!p) return { name: t.name, missing: true, want };
      const b = bbox(hull2(p).v), got = { width: r34(b.max[h] - b.min[h]), height: r34(b.max[1] - b.min[1]), center: r34((b.min[h] + b.max[h]) / 2), bottom: r34(b.min[1]) };
      const diff = {};
      for (const key in want) diff[key] = r34(want[key] - got[key]);
      return { name: t.name, id: p.id, want, got, add_to_current: diff, match: Object.values(diff).every((d) => Math.abs(d) <= Math.max(0.15, H * 0.02)) };
    });
    return { score: Math.round(out2.filter((o) => o.match).length / out2.length * 100), components: out2 };
  }
  const SURF = { brushed_metal: [1, 0.32, 0, "brushed", 0.5], scratched_metal: [1, 0.4, 0, "scratches", 0.6], car_paint: [0.6, 0.25, 1, "orange_peel", 0.15], leather: [0, 0.6, 0, "leather", 0.8], fabric: [0, 0.92, 0, "fabric", 0.7], concrete: [0, 0.95, 0, "pebbles", 0.6], brick: [0, 0.88, 0, "bricks", 1], wood: [0, 0.55, 0.2, "wood", 0.5], rubber: [0, 0.85, 0, "grain", 0.3], plastic: [0, 0.4, 0.3, "grain", 0.12], skin: [0, 0.55, 0, "leather", 0.25] };
  const KINDS2 = ["grain", "brushed", "scratches", "leather", "fabric", "bricks", "pebbles", "wood", "orange_peel", "none"];
  function setSurface(n, e) {
    const ids = e.ids || [e.id], p = e.preset ? SURF[e.preset] : null;
    if (e.preset && !p) throw new Error("unknown preset");
    const done = [];
    for (const id of ids) {
      const s = n.parts.find((q) => q.id === id);
      if (!s) throw new Error("no part with id " + id);
      const b = { ...s.pbr || {} };
      if (p) {
        b.metalness = p[0];
        b.roughness = p[1];
        b.clearcoat = p[2];
        b.detail = { kind: p[3], strength: p[4], scale: 1 };
        if (b.ao === void 0) b.ao = 0.5;
      }
      for (const [k, key] of [["metalness", "metalness"], ["roughness", "roughness"], ["clearcoat", "clearcoat"], ["ambient_occlusion", "ao"]]) if (typeof e[k] === "number") b[key] = clamp2(e[k], 0, 1);
      if (e.detail !== void 0 || e.detail_strength !== void 0 || e.detail_scale !== void 0) {
        const d = { kind: "grain", strength: 0.5, scale: 1, ...b.detail || {} };
        if (KINDS2.includes(e.detail)) d.kind = e.detail;
        d.strength = clamp2(num6(e.detail_strength, d.strength), 0, 2);
        d.scale = clamp2(num6(e.detail_scale, d.scale), 0.1, 10);
        b.detail = d;
        if (d.kind === "none") delete b.detail;
      }
      if (e.normal_map !== void 0) {
        const u = String(e.normal_map);
        if (u && !(/^https:\/\//.test(u) || /^data:image\//.test(u)) || u.length > 2e5) throw new Error("normal_map must be an https url or data:image under 200k");
        if (u) b.normalMap = u;
        else delete b.normalMap;
      }
      s.pbr = b;
      done.push(id);
    }
    return { updated: done, note: "Visible with set_render mode 'rendered'. Normal maps and AO are viewport effects and are not carried into Roblox export." };
  }
  const STAGES = ["analyze", "blockout", "geometry", "topology", "assemble", "validate", "render"];
  const HINT = {
    analyze: "Write down the object's real proportions and list every component with a unique name. Pass components[] to each later check.",
    blockout: "Create every component as a simple part with the right size and place (build_model, or reference_model from an image).",
    geometry: "Replace blocks with real geometry: add_surface, add_loft, add_lathe, add_sweep, add_sculpt.",
    topology: "modify_mesh: bevel hard edges, loop_cut, catmull_clark; repair_mesh.",
    assemble: "attach_parts, set_hinge, mirror_components; then check_fit.",
    validate: "validate_scene and check_fit must be clean.",
    render: "set_surface, set_render rendered, take_screenshot and inspect."
  };
  function pipeline(n, e) {
    const stage = STAGES.includes(e.stage) ? e.stage : "analyze", C = Array.isArray(e.components) ? e.components : [], problems = [];
    if (!C.length) problems.push("list the planned component names in components[]");
    if (stage !== "analyze") {
      const miss = C.filter((c) => !n.parts.some((p) => p.name === c));
      if (miss.length) problems.push("missing parts: " + miss.join(", "));
    }
    const at = STAGES.indexOf(stage);
    if (at >= 2 && e.organic !== false) {
      const boxes = n.parts.filter((p) => p.shape === "block").length;
      if (n.parts.length && boxes / n.parts.length > 0.6) problems.push("over 60% of parts are still plain blocks (pass organic:false if the object is meant to be boxy)");
    }
    if (at >= 3) {
      for (const p of n.parts) if (p.shape === "mesh") {
        const E = /* @__PURE__ */ new Map();
        for (const q of p.mesh.f) q.forEach((a, i) => {
          const b = q[(i + 1) % q.length], k = a < b ? a + "," + b : b + "," + a;
          E.set(k, (E.get(k) || 0) + 1);
        });
        const open = [...E.values()].filter((x) => x !== 2).length;
        if (open) problems.push(p.name + ": " + open + " open or non-manifold edges (repair_mesh)");
      }
    }
    if (at >= 4) {
      const f = checkFit(n, {});
      if (f.floating.length) problems.push("floating: " + f.floating.map((x) => x.name).join(", "));
      if (at >= 5 && f.intersecting.length) problems.push("buried: " + f.intersecting.map((x) => x.name).join(", "));
    }
    const passed = !problems.length;
    return { stage, passed, problems: problems.slice(0, 20), do_now: HINT[passed ? STAGES[Math.min(at + 1, 6)] : stage], next_stage: passed ? STAGES[at + 1] || "done" : stage };
  }
  const S = { type: "string" }, N = { type: "number" }, B = { type: "boolean" }, A = { type: "array" }, O = (properties, required) => ({ type: "object", properties, ...required ? { required } : {} });
  const tools = [
    { name: "modeling_pipeline", description: "Professional workflow gate. Call with stage = " + STAGES.join(" > ") + " plus components[] (planned part names). It checks that stage against the real scene and says what to do next. Start every non-trivial model here and do not skip a failed stage.", inputSchema: O({ stage: S, components: { type: "array", items: S }, organic: B }, ["stage"]) },
    { name: "add_surface", description: "Smooth curved mesh from spline control points. kind 'loft': curves=[cross-section,...], each [[x,y,z],...] (car bodies, hulls, heads; closed default true, caps default true; open sheets take thickness, flip). kind 'tube': path=[[x,y,z],...], radius number or array for tapering (tails, horns, cables). segments 4-64 around, rows 2-96 along.", inputSchema: O({ kind: { type: "string", enum: ["loft", "tube"] }, curves: A, path: A, radius: {}, segments: N, rows: N, closed: B, caps: B, thickness: N, flip: B, name: S, color: S, pos: A, rot: A, smooth: B }, ["kind"]) },
    { name: "check_fit", description: "Find floating parts and parts buried inside other parts.", inputSchema: O({ ids: A, tolerance: N, max_penetration: N }) },
    { name: "set_hinge", description: "Parent a child part to another with a pivot (doors, wheels, lids, limbs) so it can be animated. pivot=[x,y,z] world studs.", inputSchema: O({ parent: N, child: N, pivot: A, name: S }, ["parent", "child", "pivot"]) },
    { name: "mirror_components", description: "Enforce symmetry: mirror parts (geometry too) across a plane. Left/Right names swap and an existing counterpart is replaced.", inputSchema: O({ ids: A, axis: S, plane: N }, ["ids"]) },
    { name: "reference_model", description: "Turn a reference image into a proportioned 3D blockout. Look at the image, trace the silhouette as pixel points: views.front, views.side (and optional views.top). height = real height in studs. Traced views are intersected into one mesh.", inputSchema: O({ views: O({ front: A, side: A, top: A }), height: N, depth: N, width: N, name: S, color: S, pos: A }, ["views", "height"]) },
    { name: "compare_reference", description: "Measure your parts against boxes traced on the reference image. targets=[{name, box:[x0,y0,x1,y1]}] in pixels, view front|side, height = full height in studs. Returns how much to move/resize each part and a match score.", inputSchema: O({ targets: A, view: S, height: N }, ["targets", "height"]) },
    { name: "set_surface", description: "Advanced PBR: metalness, roughness, clearcoat, ambient_occlusion (0-1), procedural normal-map detail (" + KINDS2.join("|") + ") or your own normal_map url. preset: " + Object.keys(SURF).join("|") + ".", inputSchema: O({ id: N, ids: A, preset: S, metalness: N, roughness: N, clearcoat: N, ambient_occlusion: N, detail: S, detail_strength: N, detail_scale: N, normal_map: S }) }
  ];
  function run(t, e, n) {
    n.parts = n.parts || [];
    n.joints = n.joints || [];
    const out2 = (scene, dirty = true) => ({ scene, dirty });
    if (t === "modeling_pipeline") return out2(pipeline(n, e), false);
    if (t === "add_surface") {
      const m = surface(e);
      return out2(kn(n, e, Qt(m.v, m.f, e.smooth !== false), "Surface"));
    }
    if (t === "check_fit") return out2(checkFit(n, e), false);
    if (t === "set_hinge") {
      const r = Sr0("add_bone", { parent: e.parent, child: e.child, pos: e.pivot, pivot: e.pivot, name: e.name }, n);
      return out2(r.scene);
    }
    if (t === "mirror_components") return out2(mirror2(n, e));
    if (t === "reference_model") return out2(referenceModel(n, e));
    if (t === "compare_reference") return out2(compareReference(n, e), false);
    if (t === "set_surface") return out2(setSurface(n, e));
    return Sr0(t, e, n);
  }
  return { tools, run, SURF };
})();

// worker/tools4.ts
var V32 = { type: "array", items: { type: "number" } };
var ENGINE_GUIDE = `WORKFLOW (works for ANY object: cars, creatures, buildings, furniture, weapons, plants, robots...)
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
var FE_TOOLS = [
  { name: "engine_guide", description: "Read this FIRST for any modeling job. Explains the plan -> assemble -> validate -> refine workflow, the build_model component format, placement rules and materials.", inputSchema: { type: "object", properties: {} } },
  { name: "build_model", description: "Build a whole model from a plan. Components are generated (primitives, lathe, loft, sweep, extrude, sdf + modify_mesh ops), placed RELATIVE to each other (attach side/align/overlap), mirrored, repeated, boolean-cut, then the engine validates the result (floating parts, ground contact, symmetry, mesh health) and auto-fixes what it can. Returns ids, health score and remaining issues. Call engine_guide for the format. All-or-nothing: on error nothing is saved.", inputSchema: { type: "object", properties: { plan: { type: "object", description: "{name, ground, allow_air, symmetry_x, expect, components:[...]}" }, replace: { type: "boolean", description: "clear the scene first (default false: add to it)" }, autofix: { type: "boolean", description: "default true" } }, required: ["plan"] } },
  { name: "validate_scene", description: "Health check of the scene (or of ids): connected groups, floating parts and by how far, hovering/buried models, parts under the baseplate, zero/huge sizes, asymmetric left/right pairs, broken meshes (holes, inside-out, non-manifold), size vs expectation. Score 0-100.", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, allow_air: { type: "boolean", description: "true for flying things/space scenes: do not require ground contact" }, expect: { ...V32, description: "[length,width,height] expected overall size" }, tolerance: { type: "number", description: "contact tolerance in studs, default 0.12" } } } },
  { name: "auto_fix", description: "Repair the scene: fix broken meshes, glue floating groups onto the nearest part (moving the smaller group along as few axes as possible), restore left/right symmetry, and drop the model onto the baseplate. Returns what it changed and the new score.", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, allow_air: { type: "boolean" }, max_move: { type: "number", description: "largest move allowed to close a gap, studs" }, ground: { type: "boolean" }, repair_meshes: { type: "boolean" } } } },
  { name: "attach_parts", description: "Move an existing part so it attaches to another one (side/align/overlap like build_model). Use it to fix a single misplaced part.", inputSchema: { type: "object", properties: { id: {}, to: {}, side: { type: "string" }, align: { type: "object" }, overlap: { type: "number" }, gap: { type: "number" }, offset: V32 }, required: ["id", "to"] } },
  { name: "ground_model", description: "Lower/raise the given parts (default all) so the lowest point rests exactly on the baseplate (y=0).", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } } } } },
  { name: "repair_mesh", description: "Weld duplicate vertices, remove degenerate faces, unify face directions so all point outwards, close small holes. ids default = every mesh.", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, max_hole_edges: { type: "number" } } } },
  { name: "unwrap_uv", description: "UV WRAPPING (Mesh Engine 2.0). Generate UVs for meshes. mode: smart (angle-based islands packed into an atlas, least stretch), cube (6 box charts), cylinder, sphere, planar (axis x|y|z), lightmap (many small non-overlapping islands). Optional scale (number or [u,v]), rotate (deg), offset [u,v], flip 'u'|'v'|'uv', margin (island gap), angle (smart). The app keeps the wrap and uses it for textures, normal maps and every export format. Returns islands, atlas utilization and stretch.", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, mode: { type: "string", enum: ["smart", "auto", "cube", "box", "cylinder", "sphere", "planar", "lightmap"] }, angle: { type: "number", description: "max island angle in degrees (smart), default 52" }, axis: { type: "string", enum: ["x", "y", "z"] }, margin: { type: "number" }, scale: {}, rotate: { type: "number" }, offset: { type: "array", items: { type: "number" } }, flip: { type: "string" } }, required: ["ids"] } },
  { name: "apply_material", description: "Give parts a material. preset: " + MATERIAL_NAMES.join(", ") + ". Optional color override and/or a procedural texture {kind: " + TEXTURE_KINDS.join("|") + ", c1, c2, c3, scale, seed} (tileable, with bump). tr = transparency 0..1. Without preset/texture the material is guessed from each part's name (tire -> rubber, window -> glass, headlight -> emissive ...).", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, preset: { type: "string" }, color: { type: "string" }, texture: { type: "object" }, tr: { type: "number" }, pbr: { type: "object" } } } },
  { name: "auto_rig", description: "Create a skeleton from the model's real connections (parent/child from attachments or contact): joints at the contact centre, wheel/propeller spin axes from geometry, and ready animations (Drive for wheels, Walk for 2/4 legs, Idle, door Open). Works on any assembled model.", inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "number" } }, root: {}, kind: { type: "string", description: "auto|vehicle|biped|quadruped|generic" }, animations: { type: "boolean" } } } }
];
var FE_NAMES = new Set(FE_TOOLS.map((t) => t.name));
var pickIds = (S, ids) => Array.isArray(ids) && ids.length ? ids : void 0;
var summary = (rep) => ({ score: rep.score, ok: rep.ok, parts: rep.stats.parts, triangles: rep.stats.triangles, groups: rep.stats.components, bounds: rep.stats.bounds, issues: rep.issues.map((i) => ({ severity: i.severity, type: i.type, parts: i.parts, message: i.message, fix: i.fix })) });
function runEngine(name, a, S) {
  S.parts = S.parts || [];
  S.joints = S.joints || [];
  if (name === "engine_guide") return { scene: { guide: ENGINE_GUIDE, engine: FE_VERSION, materials: MATERIAL_NAMES, textures: TEXTURE_KINDS, primitives: PRIMITIVES }, dirty: false };
  if (name === "build_model") {
    if (a.replace) {
      S.parts = [];
      S.joints = [];
      S.anims = [];
      S.rig = null;
      S.nid = 1;
    }
    const work = JSON.parse(JSON.stringify(S));
    const r = buildModel(a.plan, work, { autofix: a.autofix !== false });
    Object.assign(S, work);
    for (const p of S.parts) if (p.shape === "mesh" && p.mesh) p.mesh.v = p.mesh.v.map((q) => q.map((x) => Math.round(x * 1e3) / 1e3));
    return { scene: { built: r.names.length, ids: Object.fromEntries(r.names.map((n, i) => [n, r.ids[i]])), fixed: r.fixes.map((f) => f.detail), unresolved: r.unresolved, health: summary(r.report), next: r.report.ok ? "Model is connected and grounded. Apply materials, then take_screenshot to check proportions." : "Fix the remaining issues (attach_parts / update_part), then validate_scene again." }, dirty: true };
  }
  if (name === "validate_scene") {
    const rep = analyze(S, { ids: pickIds(S, a.ids), allowAir: !!a.allow_air, expect: a.expect, tol: a.tolerance });
    return { scene: { ...summary(rep), text: formatReport(rep) }, dirty: false };
  }
  if (name === "auto_fix") {
    const fx = autoFix(S, { ids: pickIds(S, a.ids), allowAir: !!a.allow_air, maxMove: a.max_move, ground: a.ground, repair: a.repair_meshes });
    return { scene: { changed: fx.applied.map((x) => x.detail), unresolved: fx.unresolved, score_before: fx.before.score, score_after: fx.after.score, remaining: fx.after.issues.map((i) => i.message) }, dirty: fx.applied.length > 0 };
  }
  if (name === "attach_parts") {
    const pos2 = attachParts(S, a.id, a.to, { side: a.side, align: a.align, overlap: a.overlap, gap: a.gap, offset: a.offset });
    return { scene: { id: a.id, pos: pos2 }, dirty: true };
  }
  if (name === "ground_model") {
    const d = groundParts(S, pickIds(S, a.ids));
    return { scene: { moved_y: d }, dirty: d !== 0 };
  }
  if (name === "repair_mesh") {
    const out2 = [];
    for (const p of S.parts) {
      if (p.shape !== "mesh" || a.ids && a.ids.indexOf(p.id) < 0) continue;
      const r = repairMesh(p.mesh, { keepOpen: p.open, maxHoleEdges: a.max_hole_edges });
      if (r.log[0] !== "mesh was already clean") {
        p.mesh = r.mesh;
        out2.push({ id: p.id, name: p.name, log: r.log });
      }
    }
    return { scene: { repaired: out2 }, dirty: out2.length > 0 };
  }
  if (name === "unwrap_uv") {
    const out2 = [];
    for (const id of a.ids || []) {
      const p = S.parts.find((x) => x.id === id);
      if (!p || p.shape !== "mesh") throw new Error("part " + id + " is not a mesh (use to_mesh first)");
      const spec = { mode: a.mode || "smart", angle: a.angle || 52, axis: a.axis, margin: a.margin, scale: a.scale, rotate: a.rotate, offset: a.offset, flip: a.flip };
      Object.keys(spec).forEach((k) => spec[k] === void 0 && delete spec[k]);
      const u = unwrap(p.mesh, spec);
      p.uvmap = spec;
      out2.push({ id, name: p.name, ...u.uvInfo });
    }
    return { scene: { unwrapped: out2, note: "UVs are computed by the app from the mesh whenever it is drawn, so they stay valid after edits." }, dirty: true };
  }
  if (name === "apply_material") {
    const ids = a.ids && a.ids.length ? a.ids : S.parts.map((p) => p.id), n = [];
    for (const id of ids) {
      const p = S.parts.find((x) => x.id === id);
      if (!p) continue;
      applyMaterialSpec(p, a.preset || a.pbr || a.texture || a.tr !== void 0 || a.color ? { preset: a.preset, color: a.color, pbr: a.pbr, tr: a.tr, tex: a.texture ? { proc: a.texture, repeat: a.texture.repeat || 1 } : void 0 } : void 0, a.color, {});
      if (a.color && /^#[0-9a-f]{6}$/i.test(a.color)) p.color = a.color;
      n.push(p.name);
    }
    return { scene: { materials_applied: n.length, parts: n.slice(0, 40) }, dirty: n.length > 0 };
  }
  if (name === "auto_rig") {
    const r = autoRig(S, { ids: pickIds(S, a.ids), root: a.root, kind: a.kind, anims: a.animations !== false });
    return { scene: { ...r, next: "Use play_animation to preview (e.g. Drive / Walk)." }, dirty: true };
  }
  throw new Error("unknown tool: " + name);
}

// worker/meshio.js
var IMPORT_FORMATS = ["obj", "stl", "ply", "off", "glb", "gltf", "dae", "fbx", "3ds", "3mf", "x3d", "zip"];
var EXPORT_FORMATS = [
  { id: "glb", label: "glTF Binary (.glb)", ext: "glb", note: "Blender, Unity, Unreal, Godot, Three.js, web viewers. Colours, PBR, UVs." },
  { id: "gltf", label: "glTF (.gltf)", ext: "gltf", note: "Same as GLB with the data embedded in a text file." },
  { id: "obj", label: "Wavefront (.obj + .mtl)", ext: "obj", note: "Opens everywhere. Colours in the .mtl, UVs included." },
  { id: "fbx", label: "FBX binary (.fbx)", ext: "fbx", note: "Unity, Unreal, Maya, 3ds Max, Blender." },
  { id: "dae", label: "Collada (.dae)", ext: "dae", note: "Older tools, SketchUp, Blender." },
  { id: "stl", label: "STL binary (.stl)", ext: "stl", note: "3D printing. One solid, no colours." },
  { id: "stla", label: "STL text (.stl)", ext: "stl", note: "3D printing, readable text." },
  { id: "ply", label: "PLY (.ply)", ext: "ply", note: "Scans, MeshLab. Vertex colours." },
  { id: "off", label: "OFF (.off)", ext: "off", note: "Research meshes, MeshLab." },
  { id: "3mf", label: "3MF (.3mf)", ext: "3mf", note: "Modern 3D printing with colours." },
  { id: "x3d", label: "X3D (.x3d)", ext: "x3d", note: "Web 3D standard." },
  { id: "json", label: "KILN Studio mesh JSON (.json)", ext: "json", note: "Plain vertices + faces for scripts." }
];
var CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

// worker/studio_tools.ts
var STUDIO_TOOLS = [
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
  { name: "redo", description: "Redo the last undone edit using KILN Studio's own editor history. Requires the app open with MCP Live on.", inputSchema: { type: "object", properties: {} } }
];
function triCount3(p) {
  if (!p) return 0;
  if (p.shape === "mesh" && p.mesh && Array.isArray(p.mesh.f)) return p.mesh.f.reduce((s, f) => s + Math.max(0, (f && f.length || 0) - 2), 0);
  return p.shape === "ball" ? 480 : 12;
}
function partSummary(p) {
  return { id: p.id, name: p.name, shape: p.shape, pos: p.pos, rot: p.rot, size: p.size, color: p.color, mat: p.mat, tr: p.tr, lk: p.lk, hid: p.hid, triangles: triCount3(p), mesh: p.shape === "mesh" && p.mesh ? { vertices: p.mesh.v ? p.mesh.v.length : 0, faces: p.mesh.f ? p.mesh.f.length : 0 } : void 0 };
}
function findPart2(S, a) {
  if (a.id != null) return S.parts.find((p) => p.id === a.id);
  if (typeof a.name === "string") return S.parts.find((p) => p.name === a.name);
  return null;
}
function fullPart(p, includeMesh) {
  const o = { ...p };
  if (!includeMesh && o.mesh && o.shape === "mesh") {
    o.mesh = { vertices: o.mesh.v ? o.mesh.v.length : 0, faces: o.mesh.f ? o.mesh.f.length : 0, smooth: !!o.mesh.s };
  }
  return o;
}
function selectedIds(S) {
  return Array.isArray(S.sel) ? S.sel.filter((id) => S.parts.some((p) => p.id === id)) : [];
}
async function runStudioTool(tn, a, S, ctx) {
  a = a || {};
  S.sel = selectedIds(S);
  if (tn === "get_scene_summary") {
    const by = {};
    for (const p of S.parts) {
      const k = p.shape || "unknown";
      by[k] = (by[k] || 0) + 1;
    }
    return { scene: { name: S.name, parts: S.parts.length, joints: (S.joints || []).length, triangles: S.parts.reduce((s, p) => s + triCount3(p), 0), selected: S.sel, selected_count: S.sel.length, by_shape: by, nid: S.nid, uid: S.uid }, dirty: false };
  }
  if (tn === "get_part") {
    const p = findPart2(S, a);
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
    if (a.all) {
      for (const p of S.parts) ids.push(p.id);
    }
    if (Array.isArray(a.ids)) {
      for (const id of a.ids) if (S.parts.some((p) => p.id === id)) ids.push(id);
    }
    if (Array.isArray(a.names)) {
      for (const n of a.names) {
        for (const p of S.parts) if (p.name === n && !ids.includes(p.id)) ids.push(p.id);
      }
    }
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
      const pos2 = Array.isArray(p.pos) ? p.pos : [0, 0, 0];
      c.pos = [pos2[0] + 2, pos2[1], pos2[2]];
      c.u = 0;
      S.parts.push(c);
      made.push(c.id);
    }
    S.sel = made.slice(0, 50);
    return { scene: { ids: made, selected: S.sel }, dirty: true };
  }
  if (tn === "list_materials") return { scene: { pbr_presets: Object.keys(PBR), roblox_materials: ROBLOX_MATS }, dirty: false };
  if (tn === "list_animation_presets") return { scene: { presets: PRESET_NAMES }, dirty: false };
  if (tn === "list_export_formats") return { scene: { export_formats: EXPORT_FORMATS.map((f) => ({ id: f.id, label: f.label })), import_formats: IMPORT_FORMATS }, dirty: false };
  if (tn === "snapshot_scene") {
    const snap = { ...JSON.parse(JSON.stringify(S)), _snapshot: { name: String(a.name || "snapshot").slice(0, 80), at: (/* @__PURE__ */ new Date()).toISOString() } };
    await ctx.saveRow(ctx.key + "_snapshot", snap, "mcp");
    return { scene: { snapshot: true, name: snap._snapshot.name, at: snap._snapshot.at, parts: snap.parts.length, triangles: snap.parts.reduce((s, p) => s + triCount3(p), 0) }, dirty: false };
  }
  if (tn === "restore_snapshot") {
    const row = await ctx.getRow(ctx.key + "_snapshot");
    const snap = row && row.scene;
    if (!snap || !Array.isArray(snap.parts)) throw new Error("no snapshot saved for this key");
    S.name = snap.name || "Untitled";
    S.nid = snap.nid || S.nid;
    S.uid = snap.uid || S.uid;
    S.parts = JSON.parse(JSON.stringify(snap.parts));
    S.joints = Array.isArray(snap.joints) ? JSON.parse(JSON.stringify(snap.joints)) : [];
    S.sel = Array.isArray(snap.sel) ? snap.sel.filter((id) => S.parts.some((p) => p.id === id)) : [];
    return { scene: { restored: true, parts: S.parts.length, triangles: S.parts.reduce((s, p) => s + triCount3(p), 0), selected: S.sel, snapshot: snap._snapshot || null }, dirty: true };
  }
  if (tn === "clear_snapshot") {
    await ctx.deleteRow(ctx.key + "_snapshot");
    return { scene: { cleared: true }, dirty: false };
  }
  if (tn === "export_model") {
    const fmt = String(a.format || "");
    if (!EXPORT_FORMATS.some((f) => f.id === fmt)) throw new Error("unsupported export format; use list_export_formats");
    const r = await ctx.runCodeViaApp(ctx.key, { code: "forma.exportFile(" + JSON.stringify(fmt) + "," + (a.selected_only ? "true" : "false") + "); return true;", timeout_ms: 3e4 });
    if (r && r.ok === false) throw new Error(r.error || "export failed");
    return { scene: { ok: true, format: fmt, selected_only: !!a.selected_only, note: "The app saved the export file to Downloads." }, dirty: false };
  }
  if (tn === "export_rbxm") {
    const r = await ctx.runCodeViaApp(ctx.key, { code: "forma.exportRbxm(); return true;", timeout_ms: 3e4 });
    if (r && r.ok === false) throw new Error(r.error || "Roblox export failed");
    return { scene: { ok: true, format: "rbxm", note: "The app saved the .rbxm to Downloads." }, dirty: false };
  }
  if (tn === "undo" || tn === "redo") {
    if (!ctx.runCodeViaApp) throw new Error("editor history bridge unavailable");
    const r = await ctx.runCodeViaApp(ctx.key, { code: "forma." + tn + "(); return true;", timeout_ms: 5e3 });
    if (r && r.ok === false) throw new Error(r.error || tn + " failed");
    return { scene: { ok: true, action: tn, result: r && r.result }, dirty: false };
  }
  return null;
}

// worker/index.ts
var CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info, mcp-session-id, mcp-protocol-version, accept"
};
var out = (b, s = 200) => new Response(b === null ? null : JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
var DB = null;
var mem = /* @__PURE__ */ new Map();
async function getRow(key) {
  if (DB) {
    const r = await DB.prepare("SELECT scene, v, by FROM scenes WHERE key = ?").bind(key).first();
    if (r) return { scene: JSON.parse(r.scene), v: r.v, by: r.by };
    return null;
  }
  return mem.get(key) ?? null;
}
async function saveRow(key, scene, by) {
  const old = await getRow(key);
  const v = (old?.v ?? 0) + 1;
  const row = { scene, v, by, updated_at: (/* @__PURE__ */ new Date()).toISOString() };
  if (DB) {
    await DB.prepare("INSERT INTO scenes (key, scene, v, by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET scene = excluded.scene, v = excluded.v, by = excluded.by, updated_at = excluded.updated_at").bind(key, JSON.stringify(scene), v, by, row.updated_at).run();
  }
  mem.set(key, row);
  return v;
}
async function deleteRow(key) {
  if (DB) await DB.prepare("DELETE FROM scenes WHERE key = ?").bind(key).run();
  mem.delete(key);
}
var blank = () => ({ name: "Untitled", nid: 1, uid: 1, parts: [], joints: [] });
var num32 = (a, d) => Array.isArray(a) && a.length === 3 && a.every((x) => typeof x === "number" && isFinite(x)) ? a : d;
var SH = ["block", "ball", "cyl", "wedge"];
var V33 = { type: "array", items: { type: "number" } };
var MESH_COMMON2 = {
  name: { type: "string" },
  color: { type: "string", description: "#rrggbb" },
  pos: { ...V33, description: "[x,y,z] studs, where the mesh origin sits" },
  rot: { ...V33, description: "[x,y,z] degrees" },
  size: { ...V33, description: "scale multiplier [x,y,z], default [1,1,1]" },
  smooth: { type: "boolean", description: "smooth shading (shared vertex normals). Default false = flat/faceted" }
};
var RUN_CODE_TOOL = { name: "run_code", description: "WRITE YOUR OWN CODE AND RUN IT. Executes your JavaScript inside the user's KILN Studio app (it must be open with MCP Live on). The code is the body of an async function with a `forma` object: forma.addMesh({name,vertices,faces,color,pos,smooth}), forma.addShape(kind,params,opts), forma.addPart({shape,pos,size,color}), forma.update(id,fields), forma.remove(id), forma.clear(), forma.unwrap(id,{mode}), forma.exportModel(format), forma.scene (parts, joints), forma.BL (Blender-style mesh library: primMesh, runStack, boolean, join...), forma.FE (Mesh Engine 1.5: unwrap, analyze, meshStats, separateLoose, autoRig...), forma.FG (shapes: make, KINDS), forma.IO (import/export formats). Use `return` to send back a value and console.log for output. Returns {ok, result, logs, error}. Errors tell you the message so you can fix the code and run again.", inputSchema: { type: "object", properties: { code: { type: "string" }, timeout_ms: { type: "integer", description: "default 15000, max 60000" } }, required: ["code"] } };
var TOOLS = [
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
    inputSchema: { type: "object", properties: { ...MESH_COMMON2, vertices: { type: "array", items: V33 }, faces: { type: "array", items: { type: "array", items: { type: "integer" } } } }, required: ["vertices", "faces"] }
  },
  {
    name: "add_mesh_shape",
    description: "Create a ready-made mesh. kind: sphere(radius,segments,rings) | cylinder(radius,radius_top,radius_bottom,height,segments) | cone(radius,height,segments) | pyramid(base,height) | torus(radius,tube,segments,tube_segments) | grid(heights=2D array up to 64x64, width, depth) for terrain/heightmaps. All centered on the origin, Y up. For 49 more shapes use add_shape; for anything else add_mesh.",
    inputSchema: { type: "object", properties: { ...MESH_COMMON2, kind: { type: "string", enum: ["sphere", "cylinder", "cone", "pyramid", "torus", "grid"] }, radius: { type: "number" }, radius_top: { type: "number" }, radius_bottom: { type: "number" }, height: { type: "number" }, base: { type: "number" }, tube: { type: "number" }, segments: { type: "integer" }, rings: { type: "integer" }, tube_segments: { type: "integer" }, heights: { type: "array", items: { type: "array", items: { type: "number" } } }, width: { type: "number" }, depth: { type: "number" } }, required: ["kind"] }
  },
  {
    name: "add_lathe",
    description: "Create a mesh by spinning a 2D profile around the Y axis (vases, bottles, columns, wheels, bowls, hats). profile = [[radius, y], ...] from bottom to top (2 to 64 points, radius >= 0; radius 0 closes the end at a point). segments = sides around the axis (3-64, default 16).",
    inputSchema: { type: "object", properties: { ...MESH_COMMON2, profile: { type: "array", items: { type: "array", items: { type: "number" } } }, segments: { type: "integer" } }, required: ["profile"] }
  },
  {
    name: "add_extrude",
    description: "Create a mesh by extruding a flat outline up and down along Y (walls, logos, letters, floor plans). polygon = [[x,z],...] simple outline (3-64 points, concave is fine), height = total thickness in studs. Centered on the origin.",
    inputSchema: { type: "object", properties: { ...MESH_COMMON2, polygon: { type: "array", items: { type: "array", items: { type: "number" } } }, height: { type: "number" } }, required: ["polygon"] }
  },
  {
    name: "update_mesh",
    description: "Replace the geometry of an existing mesh (send vertices and/or faces; the missing one is kept) and/or change name, color, pos, rot, size, smooth.",
    inputSchema: { type: "object", properties: { ...MESH_COMMON2, id: { type: "number" }, vertices: { type: "array", items: V33 }, faces: { type: "array", items: { type: "array", items: { type: "integer" } } } }, required: ["id"] }
  },
  { name: "get_mesh", description: "Return the full vertices and faces of one mesh (get_scene also contains them, but this is smaller).", inputSchema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] } },
  ...EXT_TOOLS,
  ...BL_TOOLS,
  ...FE_TOOLS
];
function pushMesh(S, a, m, label) {
  if (S.parts.length >= 2e3) throw new Error("part limit reached");
  const p = {
    id: S.nid++,
    name: String(a.name || label + " " + (S.parts.length + 1)).slice(0, 60),
    shape: "mesh",
    color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : "#a3a2a5",
    pos: num32(a.pos, [0, 2, 0]),
    rot: num32(a.rot, [0, 0, 0]),
    size: num32(a.size, [1, 1, 1]),
    u: 0,
    mesh: typeof a.smooth === "boolean" ? { ...m, s: a.smooth } : m
  };
  S.parts.push(p);
  return { added: { id: p.id, name: p.name, vertices: p.mesh.v.length, faces: p.mesh.f.length } };
}
function runTool(name, a, S) {
  const P2 = (id) => S.parts.find((p) => p.id === id);
  if (name === "get_scene") return { scene: S, dirty: false };
  if (name === "add_part") {
    if (S.parts.length >= 2e3) throw new Error("part limit reached");
    const shape = SH.includes(a.shape) ? a.shape : "block";
    const p = { id: S.nid++, name: String(a.name || "Part " + (S.parts.length + 1)).slice(0, 60), shape, color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : "#a3a2a5", pos: num32(a.pos, [0, 2, 0]), rot: num32(a.rot, [0, 0, 0]), size: num32(a.size, shape === "ball" ? [4, 4, 4] : [4, 2, 4]), u: 0 };
    S.parts.push(p);
    return { scene: { added: p }, dirty: true };
  }
  if (name === "update_part") {
    const p = P2(a.id);
    if (!p) throw new Error("no part with that id");
    if (typeof a.name === "string") p.name = a.name.slice(0, 60);
    if (SH.includes(a.shape) && p.shape !== "mesh") p.shape = a.shape;
    if (/^#[0-9a-f]{6}$/i.test(a.color)) p.color = a.color;
    p.pos = num32(a.pos, p.pos);
    p.rot = num32(a.rot, p.rot);
    p.size = num32(a.size, p.size);
    return { scene: { updated: { id: p.id, name: p.name, shape: p.shape, color: p.color, pos: p.pos, rot: p.rot, size: p.size } }, dirty: true };
  }
  if (name === "paint_mesh" || name === "set_texture") {
    const p = S.parts.find((q) => q.id === a.id);
    if (!p) throw new Error("no part with that id");
    if (name === "paint_mesh") {
      const hex = (c) => /^#[0-9a-f]{6}$/i.test(c), g = a.gradient, rules = (Array.isArray(a.rules) ? a.rules : []).slice(0, 40).filter((r) => r && hex(r.color));
      const grad = g && hex(g.from) && hex(g.to) ? g : void 0;
      p.paint = grad || rules.length ? { gradient: grad, rules } : void 0;
    } else {
      const u = String(a.url || "");
      if (u && !/^(https:\/\/|data:image\/)/.test(u)) throw new Error("url must be https or data:image");
      if (u.length > 2e5) throw new Error("image too large");
      p.tex = u ? { url: u, repeat: Math.max(0.1, Math.min(64, +a.repeat || 1)) } : void 0;
      if (u) p.color = "#ffffff";
    }
    return { scene: { updated: p.id }, dirty: true };
  }
  if (name === "set_view") {
    S.view = { ...a, seq: Date.now() };
    return { scene: { view: S.view }, dirty: true };
  }
  if (name === "set_light") {
    const p = S.parts.find((q) => q.id === a.id);
    if (!p) throw new Error("no part with that id");
    const b = a.brightness ?? 2;
    p.light = b > 0 ? { color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : "#ffffff", range: Math.max(1, Math.min(60, +a.range || 16)), brightness: Math.min(10, +b), police: !!a.police } : void 0;
    return { scene: { updated: p.id }, dirty: true };
  }
  if (name === "delete_part") {
    S.parts = S.parts.filter((p) => p.id !== a.id);
    S.joints = S.joints.filter((j) => j.a !== a.id && j.b !== a.id);
    return { scene: { deleted: a.id }, dirty: true };
  }
  if (name === "add_joint") {
    const x = P2(a.a), y = P2(a.b);
    if (!x || !y) throw new Error("parts a and b must exist");
    const j = { id: S.nid++, a: a.a, b: a.b, p: num32(a.pos, x.pos.map((v, i) => (v + y.pos[i]) / 2)) };
    S.joints.push(j);
    return { scene: { added: j }, dirty: true };
  }
  if (name === "union_parts") {
    const u = S.uid++;
    (a.ids || []).forEach((id) => {
      const p = P2(id);
      if (p && p.shape !== "mesh") p.u = u;
    });
    return { scene: { union: u }, dirty: true };
  }
  if (name === "clear") {
    S.parts = [];
    S.joints = [];
    S.anims = [];
    S.rig = null;
    delete S.play;
    return { scene: { cleared: true }, dirty: true };
  }
  if (name === "set_scene") {
    const n = a.scene || {};
    if (!Array.isArray(n.parts) || n.parts.length > 2e3) throw new Error("scene.parts must be an array (max 2000)");
    n.parts.forEach((p) => {
      if (p && p.shape === "mesh") p.mesh = cleanMesh(p.mesh?.v, p.mesh?.f, p.mesh?.s);
    });
    S.parts = n.parts;
    S.joints = Array.isArray(n.joints) ? n.joints : [];
    S.name = n.name || S.name;
    if (Array.isArray(n.anims)) S.anims = n.anims;
    S.nid = n.nid || Math.max(100, ...S.parts.map((p) => p.id || 0)) + 1;
    S.uid = n.uid || 100;
    return { scene: { ok: true }, dirty: true };
  }
  if (name === "add_mesh") return { scene: pushMesh(S, a, cleanMesh(a.vertices, a.faces, a.smooth), "Mesh"), dirty: true };
  if (name === "add_mesh_shape") return { scene: pushMesh(S, a, primitive(String(a.kind), a), String(a.kind)), dirty: true };
  if (name === "add_lathe") return { scene: pushMesh(S, a, lathe(a.profile, a), "Lathe"), dirty: true };
  if (name === "add_extrude") return { scene: pushMesh(S, a, extrude(a.polygon, a.height), "Extrude"), dirty: true };
  if (name === "update_mesh") {
    const p = P2(a.id);
    if (!p || p.shape !== "mesh") throw new Error("no mesh with that id");
    if (a.vertices || a.faces) p.mesh = cleanMesh(a.vertices ?? p.mesh.v, a.faces ?? p.mesh.f, typeof a.smooth === "boolean" ? a.smooth : p.mesh.s);
    else if (typeof a.smooth === "boolean") p.mesh = { ...p.mesh, s: a.smooth };
    if (typeof a.name === "string") p.name = a.name.slice(0, 60);
    if (/^#[0-9a-f]{6}$/i.test(a.color)) p.color = a.color;
    p.pos = num32(a.pos, p.pos);
    p.rot = num32(a.rot, p.rot);
    p.size = num32(a.size, p.size);
    return { scene: { updated: { id: p.id, name: p.name, vertices: p.mesh.v.length, faces: p.mesh.f.length } }, dirty: true };
  }
  if (name === "get_mesh") {
    const p = P2(a.id);
    if (!p || p.shape !== "mesh") throw new Error("no mesh with that id");
    return { scene: { id: p.id, name: p.name, color: p.color, pos: p.pos, rot: p.rot, size: p.size, vertices: p.mesh.v, faces: p.mesh.f, smooth: p.mesh.s }, dirty: false };
  }
  if (FE_NAMES.has(name)) return runEngine(name, a, S);
  if (BL_NAMES.has(name)) return runBlender(name, a, S, runTool);
  if (EXT_NAMES.has(name)) return runExt(name, a, S);
  throw new Error("unknown tool: " + name);
}
async function takeShot(key, a) {
  const id = crypto.randomUUID(), sk = key + "_shot";
  const dim = (x, d) => Math.max(64, Math.min(1920, Math.round(+x || d)));
  const hasTarget = Array.isArray(a.target) && a.target.length === 3 && a.target.every((x) => typeof x === "number" && isFinite(x));
  const req = {
    view: a.view ?? (hasTarget ? void 0 : "iso"),
    target: hasTarget ? a.target : void 0,
    fit: typeof a.fit === "boolean" ? a.fit : !hasTarget,
    width: dim(a.width, 960),
    height: dim(a.height, 540),
    hide_ui: a.hide_ui !== false,
    anim: a.animation,
    time: typeof a.time === "number" ? a.time : void 0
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
async function runCodeViaApp(key, a) {
  const id = crypto.randomUUID(), ck = key + "_code", src = String(a.code || "").slice(0, 1e5), timeout = Math.max(1e3, Math.min(6e4, Math.round(+a.timeout_ms || 15e3)));
  if (!src.trim()) throw new Error("code is empty");
  await saveRow(ck, { id, src, timeout, status: "pending", t: Date.now() }, "mcp");
  for (let i = 0; i < 80; i++) {
    await new Promise((r) => setTimeout(r, 800));
    const s = (await getRow(ck))?.scene;
    if (s && s.id === id && s.status === "done") return s.result;
  }
  throw new Error("No answer from the KILN Studio app. Open KILN Studio with Connect AI > Live turned on and try again.");
}
async function handle(req) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  if (req.method === "GET" && !url.searchParams.get("key") && (url.pathname === "/" || url.pathname === "/health")) {
    return out({ ok: true, name: "kiln-studio-mcp", version: "1.0.0", tools: [...TOOLS, RUN_CODE_TOOL].length, transport: "http-jsonrpc", storage: DB ? "d1" : "memory" });
  }
  const key = url.searchParams.get("key") || "";
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(key) || key.endsWith("_shot") || key.endsWith("_code")) return out({ error: "Missing or invalid ?key= in the endpoint URL." }, 401);
  if (req.method === "GET") {
    if (url.searchParams.get("code")) {
      const cr2 = (await getRow(key + "_code"))?.scene;
      return out({ code: cr2 && cr2.status === "pending" && Date.now() - (cr2.t || 0) < 6e4 ? { id: cr2.id, src: cr2.src, timeout: cr2.timeout } : void 0 });
    }
    const [row, sh] = await Promise.all([getRow(key), getRow(key + "_shot")]);
    const since = Number(url.searchParams.get("since") || -1);
    const ss = sh?.scene, shot = ss && ss.status === "pending" && Date.now() - (ss.t || 0) < 45e3 ? { id: ss.id, req: ss.req } : void 0;
    if (!row) return out({ v: 0, unchanged: true, shot });
    if (row.v <= since) return out({ v: row.v, unchanged: true, shot });
    return out({ v: row.v, by: row.by, scene: row.scene, shot });
  }
  if (req.method !== "POST") return out({ error: "Use GET or POST" }, 405);
  let b;
  try {
    b = await req.json();
  } catch {
    return out({ error: "Body must be JSON" }, 400);
  }
  if (b && b.type === "scene") {
    if (!b.scene || !Array.isArray(b.scene.parts) || b.scene.parts.length > 2e3) return out({ error: "scene.parts must be an array (max 2000)" }, 400);
    const v = await saveRow(key, b.scene, b.by === "mcp" ? "mcp" : "app");
    return out({ ok: true, v });
  }
  if (b && b.type === "code") {
    const ck = key + "_code", row = await getRow(ck);
    if (!row?.scene || row.scene.id !== b.id || row.scene.status !== "pending") return out({ ok: false, error: "no pending code" }, 409);
    await saveRow(ck, { ...row.scene, status: "done", result: JSON.parse(JSON.stringify(b.result || {}).slice(0, 2e5)) }, "app");
    return out({ ok: true });
  }
  if (b && b.type === "shot") {
    const sk = key + "_shot", row = await getRow(sk);
    if (!row?.scene || row.scene.id !== b.id || row.scene.status !== "pending") return out({ ok: false, error: "no pending screenshot" }, 409);
    const img = typeof b.image === "string" ? b.image : "";
    if (img && (!/^data:image\/(jpeg|png);base64,/.test(img) || img.length > 6e6)) return out({ error: "bad image" }, 400);
    await saveRow(sk, { ...row.scene, status: "done", image: img, error: String(b.error || "").slice(0, 300) }, "app");
    return out({ ok: true });
  }
  if (b && b.jsonrpc === "2.0") {
    const id = b.id ?? null, m = b.method;
    const ok = (result) => out({ jsonrpc: "2.0", id, result });
    const bad = (code, message) => out({ jsonrpc: "2.0", id, error: { code, message } });
    if (m === "initialize") return ok({ protocolVersion: b.params?.protocolVersion || "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "kiln-studio-mcp", version: "1.0.0" }, instructions: "KILN Studio is a Blender-style 3D builder with a universal modeling engine. For ANY object: call engine_guide once, then build_model (components placed relative to each other, never by guessed coordinates; the engine validates and auto-fixes floating parts, ground contact and symmetry), read the health report, fix what remains, then apply_material, unwrap_uv, auto_rig, take_screenshot. Do NOT place parts one by one. Call blender_help once, then build whole models with batch (many calls in one request), add_sculpt (organic shapes), add_shape/add_loft/add_sweep and modify_mesh (extrude, inset, bevel, subdivide, catmull_clark, loop_cut {edge:[a,b],t}, bridge {faces:[i,j]}, circle {loop}, mirror, array, boolean, deform, decimate). Keep the whole scene under 10000 triangles. Quality: invent your own shapes. Use add_sculpt for creatures and organic forms (blend many shapes into one body), add_loft/add_lathe/add_sweep for custom profiles, bevel hard edges, set smooth for organic meshes, make parts overlap with no gaps, mirror symmetric parts, colour with paint_mesh, then take_screenshot and fix what looks wrong before finishing." });
    if (typeof m === "string" && m.startsWith("notifications/")) return new Response(null, { status: 202, headers: CORS });
    if (m === "ping") return ok({});
    if (m === "tools/list") return ok({ tools: [...TOOLS, RUN_CODE_TOOL] });
    if (m === "tools/call") {
      try {
        const tn = b.params?.name, args = b.params?.arguments || {};
        if (tn === "run_code") {
          const r2 = await runCodeViaApp(key, args);
          return ok({ isError: r2 && r2.ok === false, content: [{ type: "text", text: JSON.stringify(r2) }] });
        }
        if (ASYNC_TOOLS.has(tn)) {
          const s = await takeShot(key, args);
          return ok({ content: [{ type: "image", data: s.data, mimeType: s.mime }, { type: "text", text: JSON.stringify({ screenshot: { width: s.w, height: s.h } }) }] });
        }
        if (/boolean/.test(JSON.stringify(args))) await loadManifold();
        const row = await getRow(key);
        const S = { ...blank(), ...row?.scene || {} };
        const studioResult = await runStudioTool(tn, args, S, { key, getRow, saveRow, deleteRow, runCodeViaApp });
        if (studioResult) {
          if (studioResult.dirty) await saveRow(key, S, "mcp");
          return ok({ content: [{ type: "text", text: JSON.stringify(studioResult.scene) }] });
        }
        const r = runTool(tn, args, S);
        if (r.dirty) await saveRow(key, S, "mcp");
        return ok({ content: [{ type: "text", text: JSON.stringify(r.scene) }] });
      } catch (e) {
        return ok({ isError: true, content: [{ type: "text", text: String(e.message) }] });
      }
    }
    return bad(-32601, "Method not found");
  }
  return out({ error: "Unrecognised request" }, 400);
}
var index_default = {
  async fetch(req, env) {
    DB = env && env.DB ? env.DB : null;
    return handle(req);
  }
};
export {
  index_default as default
};
