// Mesh helpers for the KILN Studio / BloxBlender MCP endpoint.
// A mesh part stores: part.mesh = { v: [[x,y,z],...], f: [[i,j,k,...],...], s: smooth(bool) }
// Vertices are in studs, local to the part (part.pos / part.rot move it, part.size scales it, default [1,1,1]).

export const MAXV = 5000;
export const MAXF = 10000;
const TAU = Math.PI * 2;

const isNum = (x: any) => typeof x === "number" && isFinite(x);
const num = (x: any, d: number) => (isNum(x) && x > 0 ? x : d);
const clampInt = (x: any, d: number, lo: number, hi: number) => {
  const n = isNum(x) ? Math.floor(x) : d;
  return Math.max(lo, Math.min(hi, n));
};
const r3 = (x: number) => Math.round(x * 1000) / 1000;

export function cleanMesh(vertices: any, faces: any, smooth: any) {
  if (!Array.isArray(vertices) || !Array.isArray(faces)) throw new Error("vertices and faces must be arrays");
  if (vertices.length < 3 || vertices.length > MAXV) throw new Error(`need 3 to ${MAXV} vertices`);
  if (faces.length < 1 || faces.length > MAXF) throw new Error(`need 1 to ${MAXF} faces`);
  const v = vertices.map((p: any) => {
    if (!Array.isArray(p) || p.length !== 3 || !p.every((x: any) => isNum(x) && Math.abs(x) <= 10000)) {
      throw new Error("every vertex must be [x,y,z] numbers (max 10000 studs)");
    }
    return p.map(r3);
  });
  const f = faces.map((q: any) => {
    if (!Array.isArray(q) || q.length < 3 || q.length > 16 || !q.every((i: any) => Number.isInteger(i) && i >= 0 && i < v.length)) {
      throw new Error("every face must be 3 to 16 valid vertex indices (0-based)");
    }
    return q;
  });
  return { v, f, s: !!smooth };
}

/** Ear clipping for a simple polygon in 2D. Returns triangles as index triples (counter-clockwise). */
export function earClip(p: number[][]): number[][] {
  const n = p.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const idx = [...Array(n).keys()];
  if (area < 0) idx.reverse();
  const cross = (a: number[], b: number[], c: number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (q: number[], a: number[], b: number[], c: number[]) => cross(a, b, q) >= 0 && cross(b, c, q) >= 0 && cross(c, a, q) >= 0;
  const out: number[][] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 2000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cross(p[a], p[b], p[c]) <= 1e-12) continue;
      let ok = true;
      for (const q of idx) {
        if (q === a || q === b || q === c) continue;
        if (inTri(p[q], p[a], p[b], p[c])) { ok = false; break; }
      }
      if (ok) { out.push([a, b, c]); idx.splice(i, 1); cut = true; break; }
    }
    if (!cut) break;
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

type M = { v: number[][]; f: number[][]; s: boolean };

/** Frustum family: cylinder, cone, pyramid. Centered on the origin, axis = Y. */
function frustum(n: number, rb: number, rt: number, h: number, phase: number, smooth: boolean): M {
  const v: number[][] = [], f: number[][] = [];
  const ring = (r: number, y: number) => {
    const s = v.length;
    for (let j = 0; j < n; j++) { const t = phase + (TAU * j) / n; v.push([r * Math.cos(t), y, r * Math.sin(t)]); }
    return s;
  };
  const b = ring(rb, -h / 2);
  if (rt > 1e-6) {
    const t = ring(rt, h / 2);
    for (let j = 0; j < n; j++) f.push([b + j, b + ((j + 1) % n), t + ((j + 1) % n), t + j]);
    f.push([...Array(n).keys()].map((j) => t + j).reverse());
  } else {
    const apex = v.length; v.push([0, h / 2, 0]);
    for (let j = 0; j < n; j++) f.push([b + j, b + ((j + 1) % n), apex]);
  }
  f.push([...Array(n).keys()].map((j) => b + j));
  return { v: v.map((p) => p.map(r3)), f, s: smooth };
}

export function primitive(kind: string, a: any): M {
  const n = clampInt(a.segments, 16, 3, 64);
  if (kind === "sphere") {
    const R = num(a.radius, 1), rings = clampInt(a.rings, Math.max(2, Math.round(n / 2)), 2, 32);
    const v: number[][] = [[0, R, 0]], f: number[][] = [];
    for (let i = 1; i < rings; i++) {
      const ph = (Math.PI * i) / rings;
      for (let j = 0; j < n; j++) { const t = (TAU * j) / n; v.push([R * Math.sin(ph) * Math.cos(t), R * Math.cos(ph), R * Math.sin(ph) * Math.sin(t)]); }
    }
    v.push([0, -R, 0]);
    const bot = v.length - 1;
    for (let j = 0; j < n; j++) f.push([0, 1 + j, 1 + ((j + 1) % n)]);
    for (let i = 0; i < rings - 2; i++) for (let j = 0; j < n; j++) {
      const a0 = 1 + i * n + j, b0 = 1 + i * n + ((j + 1) % n), c0 = 1 + (i + 1) * n + j, d0 = 1 + (i + 1) * n + ((j + 1) % n);
      f.push([a0, c0, d0, b0]);
    }
    const last = 1 + (rings - 2) * n;
    for (let j = 0; j < n; j++) f.push([bot, last + ((j + 1) % n), last + j]);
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
    const v: number[][] = [], f: number[][] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const t = (TAU * i) / n, p = (TAU * j) / m;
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
    if (!H.every((r: any) => Array.isArray(r) && r.length === cols && r.every(isNum))) throw new Error("heights rows must all have the same length and be numbers");
    const sx = num(a.width, 10), sz = num(a.depth, 10);
    const v: number[][] = [], f: number[][] = [];
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) v.push([r3((j / (cols - 1) - 0.5) * sx), r3(H[i][j]), r3((i / (rows - 1) - 0.5) * sz)]);
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) f.push([i * cols + j, (i + 1) * cols + j, (i + 1) * cols + j + 1, i * cols + j + 1]);
    return { v, f, s: a.smooth !== false };
  }
  throw new Error("unknown kind: " + kind);
}

/** Surface of revolution. profile = [[radius, y], ...] bottom to top, radius 0 makes a pole. */
export function lathe(profile: any, a: any): M {
  if (!Array.isArray(profile) || profile.length < 2 || profile.length > 64) throw new Error("profile needs 2 to 64 points [radius, y]");
  if (!profile.every((p: any) => Array.isArray(p) && p.length === 2 && isNum(p[0]) && isNum(p[1]) && p[0] >= 0)) throw new Error("profile points must be [radius>=0, y]");
  const n = clampInt(a.segments, 16, 3, 64);
  const v: number[][] = [], f: number[][] = [], rows: number[][] = [];
  for (const [r, y] of profile) {
    if (r < 1e-6) { rows.push([v.length]); v.push([0, r3(y), 0]); }
    else {
      const row: number[] = [];
      for (let j = 0; j < n; j++) { const t = (TAU * j) / n; row.push(v.length); v.push([r3(r * Math.cos(t)), r3(y), r3(r * Math.sin(t))]); }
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

/** Prism from a 2D outline on the XZ plane, extruded along Y (centered). Concave outlines are fine. */
export function extrude(polygon: any, height: any): M {
  if (!Array.isArray(polygon) || polygon.length < 3 || polygon.length > 64) throw new Error("polygon needs 3 to 64 points [x,z]");
  if (!polygon.every((p: any) => Array.isArray(p) && p.length === 2 && isNum(p[0]) && isNum(p[1]))) throw new Error("polygon points must be [x,z]");
  const h = num(height, 2), n = polygon.length;
  const v: number[][] = [], f: number[][] = [];
  polygon.forEach((p: number[]) => v.push([r3(p[0]), -h / 2, r3(p[1])]));
  polygon.forEach((p: number[]) => v.push([r3(p[0]), h / 2, r3(p[1])]));
  for (let i = 0; i < n; i++) f.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]);
  const tris = earClip(polygon);
  if (!tris.length) throw new Error("polygon must be a simple (non self-crossing) outline");
  tris.forEach((t) => { f.push([t[0], t[2], t[1]]); f.push([n + t[0], n + t[1], n + t[2]]); });
  return { v, f, s: false };
}
