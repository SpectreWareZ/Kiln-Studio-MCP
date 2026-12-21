/* =====================================================================
 *  KILN Studio Mesh Engine 1.5 - mesh import / export (no DOM, no dependencies)
 *
 *  A mesh is { v:[[x,y,z],...], f:[[i,j,k,...],...], uv?:[ [[u,v],...] per face ], s?:smooth }.
 *  Importers return { meshes:[{name, mesh, color?}], warnings:[] } with node transforms already applied.
 *  Exporters take parts [{name, v, f, uv?, s?, color:'#rrggbb', pbr?}] (world space) and return files [{name, data, mime}].
 *  Compression (FBX arrays, ZIP, 3MF) goes through setZlib({inflate, inflateRaw}) so it works in browsers
 *  (DecompressionStream) and in Node (zlib).
 * ===================================================================== */
export const MESH_IO_VERSION = "2.0.0";
export const IMPORT_KILN StudioTS = ["obj", "stl", "ply", "off", "glb", "gltf", "dae", "fbx", "3ds", "3mf", "x3d", "zip"];
export const EXPORT_KILN StudioTS = [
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
  { id: "json", label: "KILN Studio mesh JSON (.json)", ext: "json", note: "Plain vertices + faces for scripts." },
];

/* ---------------------------------------------------------------- zlib hook */
let ZL = { inflate: null, inflateRaw: null };
export function setZlib(z) { ZL = Object.assign(ZL, z || {}); }
async function webInflate(bytes, fmt) {
  if (typeof DecompressionStream === "undefined") throw new Error("This device cannot unpack compressed model data (DecompressionStream missing)");
  const ds = new DecompressionStream(fmt), w = ds.writable.getWriter(); w.write(bytes); w.close();
  const r = ds.readable.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); n += value.length; }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
const inflate = (b) => (ZL.inflate ? Promise.resolve(ZL.inflate(b)) : webInflate(b, "deflate"));
const inflateRaw = (b) => (ZL.inflateRaw ? Promise.resolve(ZL.inflateRaw(b)) : webInflate(b, "deflate-raw"));

/* ---------------------------------------------------------------- helpers */
const td = (b) => new TextDecoder("utf-8").decode(b);
const te = (s) => new TextEncoder().encode(s);
const fin = (x) => typeof x === "number" && isFinite(x);
const r5 = (x) => Math.round(x * 100000) / 100000;
const toBytes = (d) => (typeof d === "string" ? te(d) : d instanceof Uint8Array ? d : new Uint8Array(d));
const baseName = (n) => String(n || "").replace(/\\/g, "/").split("/").pop();
const extOf = (n) => { const m = /\.([A-Za-z0-9]+)$/.exec(baseName(n)); return m ? m[1].toLowerCase() : ""; };
const stem = (n) => baseName(n).replace(/\.[^.]+$/, "");
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
const rgbHex = (r, g, b) => "#" + hex2(r) + hex2(g) + hex2(b);
const hexRgb = (h) => { h = String(h || "#b0b0b0").replace("#", ""); if (h.length === 3) h = h.split("").map((c) => c + c).join(""); const n = parseInt(h, 16); return isNaN(n) ? [176, 176, 176] : [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lin2srgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const f01hex = (r, g, b) => rgbHex(r * 255, g * 255, b * 255);

function mat4Id() { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; } // row-major: p' = M * [x y z 1]
function mat4Mul(a, b) { const r = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[i * 4 + k] * b[k * 4 + j]; r[i * 4 + j] = s; } return r; }
function mat4Apply(m, p) { return [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]]; }
function mat4TRS(t, q, s) { // quaternion xyzw
  const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return [(1 - (yy + zz)) * s[0], (xy - wz) * s[1], (xz + wy) * s[2], t[0], (xy + wz) * s[0], (1 - (xx + zz)) * s[1], (yz - wx) * s[2], t[1], (xz - wy) * s[0], (yz + wx) * s[1], (1 - (xx + yy)) * s[2], t[2], 0, 0, 0, 1];
}
function mat4Euler(rx, ry, rz) { // degrees, applies X then Y then Z (R = Rz*Ry*Rx)
  const d = Math.PI / 180, cx = Math.cos(rx * d), sx = Math.sin(rx * d), cy = Math.cos(ry * d), sy = Math.sin(ry * d), cz = Math.cos(rz * d), sz = Math.sin(rz * d);
  const X = [1, 0, 0, 0, 0, cx, -sx, 0, 0, sx, cx, 0, 0, 0, 0, 1], Y = [cy, 0, sy, 0, 0, 1, 0, 0, -sy, 0, cy, 0, 0, 0, 0, 1], Z = [cz, -sz, 0, 0, sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  return mat4Mul(Z, mat4Mul(Y, X));
}
const mat4T = (t) => [1, 0, 0, t[0], 0, 1, 0, t[1], 0, 0, 1, t[2], 0, 0, 0, 1];
const mat4S = (s) => [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1];
const mat4Det3 = (m) => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);

/** apply a 4x4 (row-major) to a mesh, keeps winding correct when the matrix mirrors */
function transformMesh(m, M) {
  const v = m.v.map((p) => mat4Apply(M, p)); let f = m.f;
  if (mat4Det3(M) < 0) f = f.map((q) => q.slice().reverse()), m = Object.assign({}, m, { uv: m.uv ? m.uv.map((q) => q.slice().reverse()) : m.uv });
  return Object.assign({}, m, { v, f });
}
/** keep only the vertices a mesh uses, drop broken faces */
function tidy(m) {
  const n = m.v.length, map = new Int32Array(n).fill(-1), v = [], f = [], uv = m.uv ? [] : null;
  m.f.forEach((q, fi) => {
    if (!q || q.length < 3) return; for (const i of q) if (!(i >= 0 && i < n)) return;
    const u = []; const seen = new Set(); for (const i of q) { if (!seen.has(i)) { seen.add(i); u.push(i); } } if (u.length < 3) return;
    const nf = q.map((i) => { if (map[i] < 0) { map[i] = v.length; v.push(m.v[i]); } return map[i]; });
    f.push(nf); if (uv) uv.push(m.uv[fi] || nf.map(() => [0, 0]));
  });
  const R = { v, f, s: !!m.s }; if (uv) R.uv = uv; return R;
}
function weldByPosition(m, eps) {
  const key = (p) => Math.round(p[0] / eps) + "," + Math.round(p[1] / eps) + "," + Math.round(p[2] / eps), idx = new Map(), v = [], map = new Array(m.v.length);
  m.v.forEach((p, i) => { const k = key(p); let j = idx.get(k); if (j === undefined) { j = v.length; idx.set(k, j); v.push(p); } map[i] = j; });
  return Object.assign({}, m, { v, f: m.f.map((q) => q.map((i) => map[i])) });
}
function triangulateFace(v, q) { // fan for convex, ear clipping fallback for concave n-gons
  if (q.length === 3) return [q];
  if (q.length === 4) { const d1 = dist2(v[q[0]], v[q[2]]), d2 = dist2(v[q[1]], v[q[3]]); return d1 <= d2 ? [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] : [[q[0], q[1], q[3]], [q[1], q[2], q[3]]]; }
  const n = [0, 0, 0]; for (let i = 0; i < q.length; i++) { const a = v[q[i]], b = v[q[(i + 1) % q.length]]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
  const ax = Math.abs(n[0]) > Math.abs(n[1]) && Math.abs(n[0]) > Math.abs(n[2]) ? 0 : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2, u = (ax + 1) % 3, w = (ax + 2) % 3, sg = n[ax] >= 0 ? 1 : -1;
  const idx = q.map((_, i) => i), out = [], P = (i) => [v[q[i]][u], v[q[i]][w] * sg];
  let guard = idx.length * idx.length;
  while (idx.length > 3 && guard-- > 0) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length], b = idx[k], c = idx[(k + 1) % idx.length], A = P(a), B = P(b), C = P(c);
      if ((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) <= 1e-12) continue;
      let inside = false; for (const o of idx) { if (o === a || o === b || o === c) continue; const Pp = P(o), s1 = (B[0] - A[0]) * (Pp[1] - A[1]) - (B[1] - A[1]) * (Pp[0] - A[0]), s2 = (C[0] - B[0]) * (Pp[1] - B[1]) - (C[1] - B[1]) * (Pp[0] - B[0]), s3 = (A[0] - C[0]) * (Pp[1] - C[1]) - (A[1] - C[1]) * (Pp[0] - C[0]); if (s1 >= 0 && s2 >= 0 && s3 >= 0) { inside = true; break; } }
      if (inside) continue; out.push([q[a], q[b], q[c]]); idx.splice(k, 1); cut = true; break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) out.push([q[idx[0]], q[idx[1]], q[idx[2]]]); else for (let i = 1; i + 1 < idx.length; i++) out.push([q[idx[0]], q[idx[i]], q[idx[i + 1]]]);
  return out;
}
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
export function triangulate(m) { const f = [], uv = m.uv ? [] : null; m.f.forEach((q, fi) => { for (const t of triangulateFace(m.v, q)) { f.push(t); if (uv) { const src = m.uv[fi] || []; uv.push(t.map((i) => src[q.indexOf(i)] || [0, 0])); } } }); const R = { v: m.v, f, s: !!m.s }; if (uv) R.uv = uv; return R; }
export const triCountOf = (m) => m.f.reduce((s, q) => s + Math.max(0, q.length - 2), 0);

/** vertex-clustering simplifier: shrinks a huge scan to about `target` triangles */
export function simplify(m, target) {
  let T = triangulate(m); if (T.f.length <= target) return m;
  let lo = 1, hi = 600, best = null;
  const bb = bounds(T), ext = Math.max(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]) || 1;
  const run = (g) => { const cell = ext / g, key = (p) => Math.floor((p[0] - bb.min[0]) / cell) + "," + Math.floor((p[1] - bb.min[1]) / cell) + "," + Math.floor((p[2] - bb.min[2]) / cell), sum = new Map(), map = new Int32Array(T.v.length);
    T.v.forEach((p, i) => { const k = key(p); let s = sum.get(k); if (!s) sum.set(k, (s = { n: 0, x: 0, y: 0, z: 0, i: sum.size })); s.n++; s.x += p[0]; s.y += p[1]; s.z += p[2]; map[i] = s.i; });
    const v = new Array(sum.size); for (const s of sum.values()) v[s.i] = [s.x / s.n, s.y / s.n, s.z / s.n];
    const f = []; const seen = new Set(); for (const q of T.f) { const a = map[q[0]], b = map[q[1]], c = map[q[2]]; if (a === b || b === c || a === c) continue; const k = [a, b, c].sort((x, y) => x - y).join(","); if (seen.has(k)) continue; seen.add(k); f.push([a, b, c]); }
    return { v, f, s: false }; };
  while (lo < hi - 1) { const mid = (lo + hi) >> 1, r = run(mid); if (r.f.length > target) hi = mid; else { lo = mid; best = r; } }
  return tidy(best || run(lo));
}
function bounds(m) { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (const p of m.v) for (let k = 0; k < 3; k++) { if (p[k] < mn[k]) mn[k] = p[k]; if (p[k] > mx[k]) mx[k] = p[k]; } if (!m.v.length) return { min: [0, 0, 0], max: [0, 0, 0] }; return { min: mn, max: mx }; }
export { bounds as boundsOf };
function faceNormal(v, q) { let x = 0, y = 0, z = 0; for (let i = 0; i < q.length; i++) { const a = v[q[i]], b = v[q[(i + 1) % q.length]]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); } const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }

/** unwelded "corner" arrays for exporters: positions, normals, uvs, triangle indices per part */
export function cornerData(p) {
  const T = triangulate({ v: p.v, f: p.f, uv: p.uv }), pos = [], nor = [], uvs = [], idx = []; const hasUV = !!T.uv;
  let vn = null;
  if (p.s) { vn = p.v.map(() => [0, 0, 0]); for (const q of p.f) { const n = faceNormal(p.v, q); let a = 0; for (let i = 0; i < q.length; i++) { const A = p.v[q[i]], B = p.v[q[(i + 1) % q.length]]; a += Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); } for (const i of q) { vn[i][0] += n[0] * a; vn[i][1] += n[1] * a; vn[i][2] += n[2] * a; } } vn = vn.map((n) => { const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; }); }
  T.f.forEach((t, ti) => { const fn = faceNormal(p.v, t); for (let k = 0; k < 3; k++) { const i = t[k]; pos.push(p.v[i]); nor.push(vn ? vn[i] : fn); uvs.push(hasUV ? T.uv[ti][k] : [0, 0]); idx.push(idx.length); } });
  return { pos, nor, uv: uvs, idx, hasUV, tris: T.f.length };
}

/* ======================================================================= XML */
export function parseXML(s) {
  const root = { name: "#root", attrs: {}, children: [], text: "" }, st = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([^\s>\/!?]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g; let m;
  const dec = (t) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  while ((m = re.exec(s))) {
    if (m[1] !== undefined) { st[st.length - 1].text += m[1]; continue; }
    if (m[3]) {
      if (m[2]) { if (st.length > 1) st.pop(); continue; }
      const el = { name: m[3].replace(/^[\w.-]+:/, ""), attrs: {}, children: [], text: "" }, ar = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g; let a;
      while ((a = ar.exec(m[4]))) el.attrs[a[1].replace(/^[\w.-]+:/, "")] = dec(a[2] !== undefined ? a[2] : a[3]);
      st[st.length - 1].children.push(el); if (!m[5]) st.push(el); continue;
    }
    if (m[6] !== undefined) st[st.length - 1].text += dec(m[6]);
  }
  return root;
}
const xKids = (n, name) => n.children.filter((c) => c.name === name);
const xKid = (n, name) => n.children.find((c) => c.name === name);
const xFind = (n, name, out = []) => { for (const c of n.children) { if (c.name === name) out.push(c); xFind(c, name, out); } return out; };
const nums = (t) => (t.trim() ? t.trim().split(/\s+/).map(Number) : []);

/* ======================================================================= OBJ */
export function parseOBJ(text, o) {
  o = o || {}; const V = [], VT = [], VC = [], objs = []; const warnings = []; let cur = null, mtl = {}, curMtl = null;
  if (o.mtl) mtl = parseMTL(o.mtl);
  const start = (name) => { cur = { name: name || "Object", f: [], uvf: [], color: null, vmap: new Map() }; objs.push(cur); };
  const lines = text.split(/\r?\n/); let pendingName = null;
  for (let li = 0; li < lines.length; li++) {
    let ln = lines[li]; if (ln.length === 0) continue; if (ln.charCodeAt(0) === 35) continue;
    while (ln.endsWith("\\") && li + 1 < lines.length) ln = ln.slice(0, -1) + " " + lines[++li];
    const t = ln.trim().split(/\s+/), c = t[0];
    if (c === "v") { V.push([+t[1], +t[2], +t[3]]); if (t.length >= 7) VC.push([+t[4], +t[5], +t[6]]); else VC.push(null); }
    else if (c === "vt") VT.push([+t[1], +t[2] || 0]);
    else if (c === "o" || c === "g") { const nm = t.slice(1).join(" ") || "Object"; if (cur && cur.f.length === 0) cur.name = nm; else start(nm); pendingName = nm; }
    else if (c === "usemtl") { curMtl = t.slice(1).join(" "); if (!cur) start("Object"); if (!cur.color && mtl[curMtl]) cur.color = mtl[curMtl]; }
    else if (c === "mtllib" && !o.mtl) warnings.push("The .mtl file (" + t.slice(1).join(" ") + ") was not provided, colours come from the vertex data only");
    else if (c === "f") {
      if (!cur) start("Object"); const q = [], uq = [];
      for (let k = 1; k < t.length; k++) { const p = t[k].split("/"); let a = parseInt(p[0], 10); if (isNaN(a)) continue; a = a < 0 ? V.length + a : a - 1; q.push(a); if (p[1]) { let b = parseInt(p[1], 10); b = b < 0 ? VT.length + b : b - 1; uq.push(VT[b] || [0, 0]); } else uq.push(null); }
      if (q.length >= 3) { cur.f.push(q); cur.uvf.push(uq); }
    }
  }
  const meshes = [];
  for (const ob of objs) {
    if (!ob.f.length) continue; const m = tidy({ v: V, f: ob.f }); // tidy keeps face order, so uv stays parallel as long as no face is dropped
    const keep = []; ob.f.forEach((q, i) => { if (q.every((x) => x >= 0 && x < V.length) && new Set(q).size >= 3) keep.push(i); });
    const hasUV = keep.some((i) => ob.uvf[i].every((u) => u));
    if (hasUV && keep.length === m.f.length) m.uv = keep.map((i) => ob.uvf[i].map((u) => (u ? [u[0], u[1]] : [0, 0])));
    let col = ob.color;
    if (!col) { const used = new Set(); ob.f.forEach((q) => q.forEach((i) => used.add(i))); let r = 0, g = 0, b = 0, n = 0; for (const i of used) { const c = VC[i]; if (c) { r += c[0]; g += c[1]; b += c[2]; n++; } } if (n) { const sc = r / n > 1 || g / n > 1 || b / n > 1 ? 1 : 255; col = rgbHex(r / n * sc, g / n * sc, b / n * sc); } }
    meshes.push({ name: ob.name, mesh: m, color: col || undefined });
  }
  return { meshes, warnings };
}
function parseMTL(txt) { const out = {}; let cur = null; for (const ln of String(txt).split(/\r?\n/)) { const t = ln.trim().split(/\s+/); if (t[0] === "newmtl") cur = t.slice(1).join(" "); else if (t[0] === "Kd" && cur) out[cur] = f01hex(+t[1], +t[2], +t[3]); } return out; }

/* ======================================================================= STL */
export function parseSTL(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = bytes.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  const isBin = bytes.byteLength === 84 + n * 50 || !/^\s*solid/i.test(td(bytes.subarray(0, 5)));
  const key = new Map(), v = [], f = []; const add = (x, y, z) => { const k = x.toFixed(5) + "," + y.toFixed(5) + "," + z.toFixed(5); let i = key.get(k); if (i === undefined) { i = v.length; key.set(k, i); v.push([x, y, z]); } return i; };
  if (isBin) { for (let i = 0; i < n; i++) { const o = 84 + i * 50 + 12, a = add(dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)), b = add(dv.getFloat32(o + 12, true), dv.getFloat32(o + 16, true), dv.getFloat32(o + 20, true)), c = add(dv.getFloat32(o + 24, true), dv.getFloat32(o + 28, true), dv.getFloat32(o + 32, true)); if (a !== b && b !== c && a !== c) f.push([a, b, c]); } }
  else { const txt = td(bytes), re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g; let m, tri = []; while ((m = re.exec(txt))) { tri.push(add(+m[1], +m[2], +m[3])); if (tri.length === 3) { if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[0] !== tri[2]) f.push(tri); tri = []; } } }
  return { meshes: [{ name: "STL", mesh: { v, f, s: false } }], warnings: [] };
}

/* ======================================================================= PLY */
export function parsePLY(bytes) {
  let hdrEnd = -1; const head = td(bytes.subarray(0, Math.min(bytes.length, 20000))); const e = head.indexOf("end_header"); if (e < 0) throw new Error("PLY: end_header not found"); hdrEnd = e + "end_header".length; while (bytes[hdrEnd] === 13) hdrEnd++; if (bytes[hdrEnd] === 10) hdrEnd++;
  const lines = head.slice(0, e).split(/\r?\n/), els = []; let fmt = "ascii", cur = null;
  for (const ln of lines) { const t = ln.trim().split(/\s+/); if (t[0] === "format") fmt = t[1]; else if (t[0] === "element") { cur = { name: t[1], n: +t[2], props: [] }; els.push(cur); } else if (t[0] === "property" && cur) { if (t[1] === "list") cur.props.push({ list: true, ct: t[2], it: t[3], name: t[4] }); else cur.props.push({ t: t[1], name: t[2] }); } }
  const SZ = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
  const rd = (dv, o, t, le) => { switch (t) { case "char": case "int8": return dv.getInt8(o); case "uchar": case "uint8": return dv.getUint8(o); case "short": case "int16": return dv.getInt16(o, le); case "ushort": case "uint16": return dv.getUint16(o, le); case "int": case "int32": return dv.getInt32(o, le); case "uint": case "uint32": return dv.getUint32(o, le); case "float": case "float32": return dv.getFloat32(o, le); default: return dv.getFloat64(o, le); } };
  const V = [], C = [], U = [], F = [], dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), le = fmt !== "binary_big_endian";
  let off = hdrEnd, tok = null, ti = 0; if (fmt === "ascii") tok = td(bytes.subarray(hdrEnd)).trim().split(/\s+/);
  const next = (p) => { if (tok) return +tok[ti++]; const v = rd(dv, off, p.t || p.ct, le); off += SZ[p.t || p.ct]; return v; };
  for (const el of els) for (let i = 0; i < el.n; i++) {
    const row = {};
    for (const p of el.props) {
      if (p.list) { const c = next({ ct: p.ct }); const l = []; for (let k = 0; k < c; k++) { if (tok) l.push(+tok[ti++]); else { l.push(rd(dv, off, p.it, le)); off += SZ[p.it]; } } row[p.name] = l; }
      else row[p.name] = next(p);
    }
    if (el.name === "vertex") { V.push([row.x, row.y, row.z]); if (row.red !== undefined) C.push([row.red, row.green, row.blue]); if (row.s !== undefined) U.push([row.s, row.t]); else if (row.u !== undefined) U.push([row.u, row.v]); }
    else if (el.name === "face") { const q = row.vertex_indices || row.vertex_index; if (q && q.length >= 3) F.push(q); }
  }
  let color; if (C.length) { let r = 0, g = 0, b = 0; for (const c of C) { r += c[0]; g += c[1]; b += c[2]; } r /= C.length; g /= C.length; b /= C.length; const sc = Math.max(r, g, b) <= 1 ? 255 : 1; color = rgbHex(r * sc, g * sc, b * sc); }
  const m = tidy({ v: V, f: F }); return { meshes: [{ name: "PLY", mesh: m, color }], warnings: C.length > 1 ? ["Per-vertex colours are averaged into one part colour"] : [] };
}

/* ======================================================================= OFF */
export function parseOFF(text) {
  const t = text.replace(/#.*$/gm, "").trim().split(/\s+/); let i = 0; if (/^[A-Za-z]*OFF$/.test(t[0])) i++; else throw new Error("Not an OFF file");
  const nv = +t[i++], nf = +t[i++]; i++; const v = [], f = [];
  for (let k = 0; k < nv; k++) { v.push([+t[i++], +t[i++], +t[i++]]); }
  for (let k = 0; k < nf; k++) { const c = +t[i++]; const q = []; for (let j = 0; j < c; j++) q.push(+t[i++]); if (c >= 3) f.push(q); }
  return { meshes: [{ name: "OFF", mesh: tidy({ v, f }) }], warnings: [] };
}

/* ======================================================================= glTF / GLB */
function b64bytes(s) { if (typeof atob === "function") { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; } return new Uint8Array(Buffer.from(s, "base64")); }
function bytesB64(u) { if (typeof btoa === "function") { let s = ""; const C = 0x8000; for (let i = 0; i < u.length; i += C) s += String.fromCharCode.apply(null, u.subarray(i, i + C)); return btoa(s); } return Buffer.from(u).toString("base64"); }
export function parseGLTF(bytes, files, o) {
  let json, bin = null; const warnings = [];
  if (bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let p = 12;
    while (p + 8 <= bytes.length) { const len = dv.getUint32(p, true), ty = dv.getUint32(p + 4, true); const body = bytes.subarray(p + 8, p + 8 + len); if (ty === 0x4e4f534a) json = JSON.parse(td(body)); else if (ty === 0x004e4942 && !bin) bin = body; p += 8 + len; }
  } else json = JSON.parse(td(bytes));
  if (!json) throw new Error("glTF: no JSON chunk");
  const used = json.extensionsRequired || []; if (used.includes("KHR_draco_mesh_compression")) throw new Error("This glTF uses Draco compression. Re-export it without Draco (Blender: untick Compression).");
  if (used.includes("EXT_meshopt_compression")) throw new Error("This glTF uses meshopt compression. Re-export it without compression.");
  const bufs = (json.buffers || []).map((b, i) => { if (b.uri === undefined) return bin; if (/^data:/.test(b.uri)) return b64bytes(b.uri.split(",")[1]); const f = files && (files[decodeURIComponent(b.uri)] || files[baseName(decodeURIComponent(b.uri))]); if (!f) throw new Error("glTF needs the external file " + b.uri + " (select it together with the .gltf, or import a ZIP)"); return toBytes(f); });
  const CT = { 5120: [1, "getInt8"], 5121: [1, "getUint8"], 5122: [2, "getInt16"], 5123: [2, "getUint16"], 5125: [4, "getUint32"], 5126: [4, "getFloat32"] }, NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const acc = (ai) => { const a = json.accessors[ai], n = a.count, nc = NC[a.type], [sz, fn] = CT[a.componentType], out = new Array(n); const norm = a.normalized;
    const nrm = (x) => { if (!norm) return x; switch (a.componentType) { case 5120: return Math.max(x / 127, -1); case 5121: return x / 255; case 5122: return Math.max(x / 32767, -1); case 5123: return x / 65535; default: return x; } };
    if (a.bufferView === undefined) { for (let i = 0; i < n; i++) out[i] = new Array(nc).fill(0); return out; }
    const bv = json.bufferViews[a.bufferView], b = bufs[bv.buffer]; if (!b) throw new Error("glTF buffer missing"); const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), stride = bv.byteStride || sz * nc, base = (bv.byteOffset || 0) + (a.byteOffset || 0);
    for (let i = 0; i < n; i++) { const r = new Array(nc); for (let k = 0; k < nc; k++) r[k] = nrm(dv[fn](base + i * stride + k * sz, true)); out[i] = r; }
    return out; };
  const matColor = (mi) => { const m = json.materials && json.materials[mi]; const c = m && m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorFactor; if (c) return f01hex(lin2srgb(c[0]), lin2srgb(c[1]), lin2srgb(c[2])); return undefined; };
  const meshes = [];
  const walk = (ni, parent) => {
    const nd = json.nodes[ni]; let M = nd.matrix ? [nd.matrix[0], nd.matrix[4], nd.matrix[8], nd.matrix[12], nd.matrix[1], nd.matrix[5], nd.matrix[9], nd.matrix[13], nd.matrix[2], nd.matrix[6], nd.matrix[10], nd.matrix[14], 0, 0, 0, 1] : mat4TRS(nd.translation || [0, 0, 0], nd.rotation || [0, 0, 0, 1], nd.scale || [1, 1, 1]);
    M = mat4Mul(parent, M);
    if (nd.mesh !== undefined) {
      const me = json.meshes[nd.mesh]; (me.primitives || []).forEach((pr, pi) => {
        const mode = pr.mode === undefined ? 4 : pr.mode; if (mode < 4) return; if (pr.attributes.POSITION === undefined) return;
        const P = acc(pr.attributes.POSITION), UV = pr.attributes.TEXCOORD_0 !== undefined ? acc(pr.attributes.TEXCOORD_0) : null; let idx = pr.indices !== undefined ? acc(pr.indices).map((x) => x[0]) : P.map((_, i) => i), tri = [];
        if (mode === 4) for (let i = 0; i + 2 < idx.length; i += 3) tri.push([idx[i], idx[i + 1], idx[i + 2]]); else if (mode === 5) for (let i = 0; i + 2 < idx.length; i++) tri.push(i % 2 ? [idx[i + 1], idx[i], idx[i + 2]] : [idx[i], idx[i + 1], idx[i + 2]]); else for (let i = 1; i + 1 < idx.length; i++) tri.push([idx[0], idx[i], idx[i + 1]]);
        let m = { v: P.map((p) => [p[0], p[1], p[2]]), f: tri.filter((t) => t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]), s: true }; if (UV) m.uv = m.f.map((t) => t.map((i) => [UV[i][0], 1 - UV[i][1]]));
        m = transformMesh(m, M); const name = (nd.name || me.name || "Mesh") + (me.primitives.length > 1 ? "." + pi : ""); meshes.push({ name, mesh: tidy(m), color: matColor(pr.material) });
      });
    }
    (nd.children || []).forEach((c) => walk(c, M));
  };
  const sc = json.scenes && json.scenes[json.scene || 0], roots = sc ? sc.nodes : (json.nodes || []).map((_, i) => i).filter((i) => !json.nodes.some((n) => (n.children || []).includes(i)));
  (roots || []).forEach((r) => walk(r, mat4Id()));
  if ((json.skins || []).length || (json.animations || []).length) warnings.push("Skeletons and animations in the file are ignored (the mesh is imported in its bind pose)");
  return { meshes, warnings };
}

/* ======================================================================= Collada */
export function parseDAE(text) {
  const root = parseXML(text), col = xKid(root, "COLLADA"); if (!col) throw new Error("Not a Collada file"); const warnings = [];
  const up = ((xKid(xKid(col, "asset") || { children: [] }, "up_axis") || {}).text || "Y_UP").trim(), unit = +(((xKid(xKid(col, "asset") || { children: [] }, "unit") || { attrs: {} }).attrs.meter) || 1);
  const effects = {}; for (const ef of xFind(col, "effect")) { const d = xFind(ef, "diffuse")[0]; const c = d && xFind(d, "color")[0]; if (c) { const n = nums(c.text); effects[ef.attrs.id] = f01hex(n[0], n[1], n[2]); } }
  const mats = {}; for (const mt of xFind(col, "material")) { const ie = xKid(mt, "instance_effect"); if (ie) mats[mt.attrs.id] = effects[(ie.attrs.url || "").replace("#", "")]; }
  const geoms = {};
  for (const g of xFind(col, "geometry")) {
    const me = xKid(g, "mesh"); if (!me) continue; const src = {}; for (const s of xKids(me, "source")) { const fa = xKid(s, "float_array"); if (!fa) continue; const acc = xFind(s, "accessor")[0], stride = acc ? +acc.attrs.stride || 3 : 3; src[s.attrs.id] = { d: nums(fa.text), st: stride }; }
    const vtx = xKid(me, "vertices"), vtxId = vtx && vtx.attrs.id, vtxSrc = vtx && xKids(vtx, "input").find((i) => i.attrs.semantic === "POSITION"); const posSrc = vtxSrc && src[vtxSrc.attrs.source.replace("#", "")]; if (!posSrc) continue;
    const V = []; for (let i = 0; i + 2 < posSrc.d.length; i += posSrc.st) V.push([posSrc.d[i], posSrc.d[i + 1], posSrc.d[i + 2]]);
    const prims = [];
    for (const pr of me.children.filter((c) => /^(triangles|polylist|polygons|tristrips|trifans)$/.test(c.name))) {
      const inputs = xKids(pr, "input"), maxOff = Math.max(0, ...inputs.map((i) => +i.attrs.offset || 0)) + 1; const vi = inputs.find((i) => i.attrs.semantic === "VERTEX" || (i.attrs.source || "").replace("#", "") === vtxId), ti = inputs.find((i) => i.attrs.semantic === "TEXCOORD"); const vo = vi ? +vi.attrs.offset || 0 : 0, to = ti ? +ti.attrs.offset || 0 : 0, tsrc = ti ? src[ti.attrs.source.replace("#", "")] : null;
      const faces = [], uvf = []; const readFace = (idx) => { const q = [], u = []; for (let i = 0; i < idx.length; i += maxOff) { q.push(idx[i + vo]); if (tsrc) { const t = idx[i + to]; u.push([tsrc.d[t * tsrc.st], tsrc.d[t * tsrc.st + 1]]); } } faces.push(q); uvf.push(u); };
      if (pr.name === "triangles") { const p = nums(xKid(pr, "p") ? xKid(pr, "p").text : ""); for (let i = 0; i + 3 * maxOff <= p.length; i += 3 * maxOff) readFace(p.slice(i, i + 3 * maxOff)); }
      else if (pr.name === "polylist") { const vc = nums(xKid(pr, "vcount").text), p = nums(xKid(pr, "p").text); let o = 0; for (const c of vc) { readFace(p.slice(o, o + c * maxOff)); o += c * maxOff; } }
      else if (pr.name === "polygons") { for (const pp of xKids(pr, "p")) readFace(nums(pp.text)); }
      else continue;
      prims.push({ faces, uvf, color: mats[(pr.attrs.material || "")] });
    }
    geoms[g.attrs.id] = { name: g.attrs.name || g.attrs.id, V, prims };
  }
  const meshes = []; const sceneUp = up === "Z_UP" ? [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1] : up === "X_UP" ? [0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : mat4Id();
  const matOf = (nd) => { let M = mat4Id(); for (const c of nd.children) { if (c.name === "matrix") { const n = nums(c.text); if (n.length === 16) M = mat4Mul(M, n); } else if (c.name === "translate") { const n = nums(c.text); M = mat4Mul(M, mat4T(n)); } else if (c.name === "scale") { const n = nums(c.text); M = mat4Mul(M, mat4S(n)); } else if (c.name === "rotate") { const n = nums(c.text), l = Math.hypot(n[0], n[1], n[2]) || 1, a = n[3] * Math.PI / 180, x = n[0] / l, y = n[1] / l, z = n[2] / l, cs = Math.cos(a), sn = Math.sin(a), t = 1 - cs; M = mat4Mul(M, [t * x * x + cs, t * x * y - sn * z, t * x * z + sn * y, 0, t * x * y + sn * z, t * y * y + cs, t * y * z - sn * x, 0, t * x * z - sn * y, t * y * z + sn * x, t * z * z + cs, 0, 0, 0, 0, 1]); } } return M; };
  const emit = (gid, M, mapMat) => { const g = geoms[gid]; if (!g) return; g.prims.forEach((p, i) => { let m = { v: g.V, f: p.faces }; if (p.uvf.length && p.uvf.every((u) => u.length)) m.uv = p.uvf; m = transformMesh(tidy(m), M); meshes.push({ name: g.name + (g.prims.length > 1 ? "." + i : ""), mesh: m, color: (mapMat && p.color) || p.color }); }); };
  const visit = (nd, parent) => { const M = mat4Mul(parent, matOf(nd)); for (const c of nd.children) { if (c.name === "instance_geometry") emit((c.attrs.url || "").replace("#", ""), M); else if (c.name === "node") visit(c, M); } };
  const vs = xFind(col, "visual_scene")[0]; if (vs) for (const nd of xKids(vs, "node")) visit(nd, sceneUp); else for (const id of Object.keys(geoms)) emit(id, sceneUp);
  const sc = unit !== 1 ? unit : 1; if (sc !== 1) meshes.forEach((m) => { m.mesh = { ...m.mesh, v: m.mesh.v.map((p) => [p[0] * sc, p[1] * sc, p[2] * sc]) }; });
  return { meshes, warnings };
}

/* ======================================================================= FBX */
async function fbxBinary(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), ver = dv.getUint32(23, true), wide = ver >= 7500; let p = 27;
  const u32 = () => { const v = dv.getUint32(p, true); p += 4; return v; }, u64 = () => { const v = Number(dv.getBigUint64(p, true)); p += 8; return v; };
  async function prop() {
    const t = String.fromCharCode(bytes[p++]);
    switch (t) {
      case "Y": { const v = dv.getInt16(p, true); p += 2; return v; } case "C": return bytes[p++] !== 0;
      case "I": { const v = dv.getInt32(p, true); p += 4; return v; } case "F": { const v = dv.getFloat32(p, true); p += 4; return v; } case "D": { const v = dv.getFloat64(p, true); p += 8; return v; }
      case "L": { const v = Number(dv.getBigInt64(p, true)); p += 8; return v; }
      case "S": { const n = u32(); const s = td(bytes.subarray(p, p + n)); p += n; return s; } case "R": { const n = u32(); const r = bytes.slice(p, p + n); p += n; return r; }
      case "f": case "d": case "l": case "i": case "b": {
        const n = u32(), enc = u32(), clen = u32(); let raw = bytes.subarray(p, p + clen); p += clen; if (enc === 1) raw = await inflate(raw);
        const sz = t === "d" || t === "l" ? 8 : t === "b" ? 1 : 4, d2 = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), out = new Array(n);
        for (let i = 0; i < n; i++) out[i] = t === "f" ? d2.getFloat32(i * 4, true) : t === "d" ? d2.getFloat64(i * 8, true) : t === "i" ? d2.getInt32(i * 4, true) : t === "l" ? Number(d2.getBigInt64(i * 8, true)) : raw[i];
        return out;
      }
      default: throw new Error("FBX: unknown property type " + t);
    }
  }
  async function node(end) {
    const eo = wide ? u64() : u32(), np = wide ? u64() : u32(), pl = wide ? u64() : u32(), nl = bytes[p++]; if (eo === 0) return null;
    const name = td(bytes.subarray(p, p + nl)); p += nl; const props = []; const pend = p + pl; for (let i = 0; i < np; i++) props.push(await prop()); p = pend; const children = [];
    while (p < eo) { const c = await node(eo); if (!c) break; children.push(c); } p = eo; return { name, props, children };
  }
  const root = { name: "", props: [], children: [] }; while (p < bytes.length - 40) { const n = await node(); if (!n) break; root.children.push(n); } return root;
}
function fbxAscii(text) {
  const root = { name: "", props: [], children: [] }, st = [root]; const s = text.replace(/^;.*$/gm, ""); let i = 0; const L = s.length;
  const skipWs = () => { while (i < L && /\s/.test(s[i])) i++; };
  while (i < L) {
    skipWs(); if (i >= L) break; if (s[i] === "}") { i++; if (st.length > 1) st.pop(); continue; }
    let j = i; while (j < L && s[j] !== ":" && s[j] !== "\n") j++; if (s[j] !== ":") { i = j + 1; continue; } const name = s.slice(i, j).trim(); i = j + 1;
    const nd = { name, props: [], children: [] }; st[st.length - 1].children.push(nd);
    if (name === "a") { let k = i, depth = 0; while (k < L && s[k] !== "}") k++; nd.props = [s.slice(i, k).split(",").map((x) => parseFloat(x)).filter((x) => !isNaN(x))]; i = k; continue; }
    let k = i, inStr = false; while (k < L) { const ch = s[k]; if (ch === '"') inStr = !inStr; if (!inStr && (ch === "\n" || ch === "{")) break; k++; }
    const raw = s.slice(i, k); const parts = raw.match(/"[^"]*"|[^,\s][^,]*/g) || []; for (const ptxt of parts) { const t = ptxt.trim(); if (t[0] === '"') nd.props.push(t.slice(1, -1)); else if (t[0] === "*") nd.props.push(t); else { const n = Number(t); nd.props.push(isNaN(n) ? t : n); } }
    i = k; if (s[i] === "{") { st.push(nd); i++; }
  }
  return root;
}
export async function parseFBX(bytes, o) {
  const isBin = td(bytes.subarray(0, 18)).startsWith("Kaydara FBX Binary"); const root = isBin ? await fbxBinary(bytes) : fbxAscii(td(bytes)); const warnings = [];
  const objs = (root.children.find((c) => c.name === "Objects") || { children: [] }).children, conns = (root.children.find((c) => c.name === "Connections") || { children: [] }).children;
  const byId = new Map(); for (const ob of objs) if (typeof ob.props[0] === "number") byId.set(ob.props[0], ob);
  const get = (n, nm) => n.children.find((c) => c.name === nm); const arr = (n, nm) => { const c = get(n, nm); if (!c) return null; if (Array.isArray(c.props[0])) return c.props[0]; const a = c.children.find((x) => x.name === "a"); return a && Array.isArray(a.props[0]) ? a.props[0] : null; };
  const toParent = new Map(), toKids = new Map(); for (const c of conns) { if (c.name !== "C") continue; const ch = c.props[1], pa = c.props[2]; if (!toParent.has(ch)) toParent.set(ch, []); toParent.get(ch).push(pa); if (!toKids.has(pa)) toKids.set(pa, []); toKids.get(pa).push(ch); }
  const gs = root.children.find((c) => c.name === "GlobalSettings"), gp = gs && get(gs, "Properties70"); let upAxis = 1, upSign = 1, unit = 1;
  if (gp) for (const pn of gp.children) { if (pn.props[0] === "UpAxis") upAxis = pn.props[4]; else if (pn.props[0] === "UpAxisSign") upSign = pn.props[4]; else if (pn.props[0] === "UnitScaleFactor") unit = pn.props[4]; }
  const P70 = (n) => { const o2 = {}; const p = get(n, "Properties70"); if (p) for (const c of p.children) if (c.name === "P") o2[c.props[0]] = c.props.slice(4); return o2; };
  const localM = (mn) => { const pr = P70(mn), T = pr["Lcl Translation"] || [0, 0, 0], R = pr["Lcl Rotation"] || [0, 0, 0], S = pr["Lcl Scaling"] || [1, 1, 1], PR = pr["PreRotation"] || [0, 0, 0]; return mat4Mul(mat4T(T), mat4Mul(mat4Euler(PR[0], PR[1], PR[2]), mat4Mul(mat4Euler(R[0], R[1], R[2]), mat4S(S)))); };
  const worldM = (id, depth) => { const n = byId.get(id); if (!n || n.name !== "Model" || depth > 64) return mat4Id(); const pars = (toParent.get(id) || []).filter((x) => byId.get(x) && byId.get(x).name === "Model"); return mat4Mul(pars.length ? worldM(pars[0], depth + 1) : mat4Id(), localM(n)); };
  const meshes = []; let axisFix = mat4Id(); if (upAxis === 2) axisFix = [1, 0, 0, 0, 0, 0, upSign, 0, 0, -upSign, 0, 0, 0, 0, 0, 1]; else if (upAxis === 0) axisFix = [0, -upSign, 0, 0, upSign, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const ob of objs) {
    if (ob.name !== "Geometry") continue; const gid = ob.props[0]; const V = arr(ob, "Vertices"), PI = arr(ob, "PolygonVertexIndex"); if (!V || !PI) continue;
    const verts = []; for (let i = 0; i + 2 < V.length; i += 3) verts.push([V[i], V[i + 1], V[i + 2]]);
    const faces = [], corner = []; let cur = []; for (let i = 0; i < PI.length; i++) { let x = PI[i]; const last = x < 0; if (last) x = -x - 1; cur.push(x); corner.push(i); if (last) { faces.push(cur); cur = []; } }
    let m = { v: verts, f: faces }; const luv = get(ob, "LayerElementUV");
    if (luv) { const U = arr(luv, "UV"), UI = arr(luv, "UVIndex"), map = (get(luv, "MappingInformationType") || { props: [""] }).props[0], ref = (get(luv, "ReferenceInformationType") || { props: [""] }).props[0]; if (U) { const uvOf = (k) => { const i = ref === "IndexToDirect" && UI ? UI[k] : k; return [U[i * 2], U[i * 2 + 1]]; }; let ci = 0; m.uv = faces.map((q) => q.map((vi) => (map === "ByVertice" || map === "ByVertex" ? uvOf(vi) : uvOf(ci++)))); } }
    let M = mat4Mul(axisFix, mat4Id()), name = (ob.props[1] || "Mesh").split("\0")[0].split("::").pop(), color;
    const models = (toParent.get(gid) || []).filter((x) => byId.get(x) && byId.get(x).name === "Model"); if (models.length) { M = mat4Mul(axisFix, worldM(models[0], 0)); const mn = byId.get(models[0]); name = String(mn.props[1] || name).split("\0")[0].split("::").pop();
      for (const k of toKids.get(models[0]) || []) { const mt = byId.get(k); if (mt && mt.name === "Material") { const pr = P70(mt), d = pr.DiffuseColor || pr.Diffuse; if (d) color = f01hex(d[0], d[1], d[2]); } } }
    meshes.push({ name, mesh: tidy(transformMesh(m, M)), color });
  }
  if (!meshes.length) warnings.push("No polygon geometry found in this FBX");
  if (unit && unit !== 1 && Math.abs(unit - 100) < 1e-6) warnings.push("FBX units are centimetres; use Auto-fit scale to size it");
  return { meshes, warnings };
}

/* ======================================================================= 3DS */
export function parse3DS(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), meshes = []; if (dv.getUint16(0, true) !== 0x4d4d) throw new Error("Not a 3DS file");
  const str = (p) => { let s = ""; while (bytes[p]) s += String.fromCharCode(bytes[p++]); return [s, p + 1]; };
  function walk(p, end, ctx) {
    while (p + 6 <= end) {
      const id = dv.getUint16(p, true), len = dv.getUint32(p + 2, true); if (len < 6) break; const e = p + len, body = p + 6;
      if (id === 0x4d4d || id === 0x3d3d) walk(body, e, ctx);
      else if (id === 0x4000) { const [nm, q] = str(body); walk(q, e, { name: nm }); }
      else if (id === 0x4100) { const c = { name: ctx.name, v: [], f: [], uv: null }; walk(body, e, c); if (c.v.length && c.f.length) { const m = { v: c.v.map((a) => [a[0], a[2], -a[1]]), f: c.f }; if (c.uv && c.uv.length === c.v.length) m.uv = c.f.map((q) => q.map((i) => c.uv[i])); meshes.push({ name: c.name, mesh: tidy(m) }); } }
      else if (id === 0x4110) { const n = dv.getUint16(body, true); for (let i = 0; i < n; i++) ctx.v.push([dv.getFloat32(body + 2 + i * 12, true), dv.getFloat32(body + 6 + i * 12, true), dv.getFloat32(body + 10 + i * 12, true)]); }
      else if (id === 0x4120) { const n = dv.getUint16(body, true); for (let i = 0; i < n; i++) ctx.f.push([dv.getUint16(body + 2 + i * 8, true), dv.getUint16(body + 4 + i * 8, true), dv.getUint16(body + 6 + i * 8, true)]); }
      else if (id === 0x4140) { const n = dv.getUint16(body, true); ctx.uv = []; for (let i = 0; i < n; i++) ctx.uv.push([dv.getFloat32(body + 2 + i * 8, true), dv.getFloat32(body + 6 + i * 8, true)]); }
      p = e;
    }
  }
  walk(0, bytes.length, {}); return { meshes, warnings: [] };
}

/* ======================================================================= ZIP */
export async function readZip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let e = bytes.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error("Not a ZIP file");
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = {};
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break; const meth = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true), name = td(bytes.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl; if (name.endsWith("/")) continue;
    const lnl = dv.getUint16(lo + 26, true), lxl = dv.getUint16(lo + 28, true), data = bytes.subarray(lo + 30 + lnl + lxl, lo + 30 + lnl + lxl + csz);
    out[name] = meth === 0 ? data.slice() : await inflateRaw(data);
  }
  return out;
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u) => { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function writeZip(files) { // stored (no compression)
  const parts = [], cd = []; let off = 0;
  for (const f of files) { const nm = te(f.name), d = toBytes(f.data), crc = crc32(d), h = new Uint8Array(30 + nm.length), dv = new DataView(h.buffer); dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(8, 0, true); dv.setUint32(14, crc, true); dv.setUint32(18, d.length, true); dv.setUint32(22, d.length, true); dv.setUint16(26, nm.length, true); h.set(nm, 30); parts.push(h, d);
    const c = new Uint8Array(46 + nm.length), cv = new DataView(c.buffer); cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint32(16, crc, true); cv.setUint32(20, d.length, true); cv.setUint32(24, d.length, true); cv.setUint16(28, nm.length, true); cv.setUint32(42, off, true); c.set(nm, 46); cd.push(c); off += h.length + d.length; }
  const cdLen = cd.reduce((s, c) => s + c.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer); ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, cdLen, true); ev.setUint32(16, off, true);
  return concat([...parts, ...cd, end]);
}
function concat(list) { let n = 0; for (const l of list) n += l.length; const o = new Uint8Array(n); let p = 0; for (const l of list) { o.set(l, p); p += l.length; } return o; }

/* ======================================================================= 3MF / X3D */
export function parse3MF(files) {
  const mf = Object.keys(files).find((k) => /3dmodel\.model$/i.test(k)); if (!mf) throw new Error("3MF: 3dmodel.model not found"); const root = parseXML(td(files[mf])), model = xKid(root, "model"); const warnings = [];
  const objects = {}; for (const ob of xFind(model, "object")) { const me = xKid(ob, "mesh"), co = xKid(ob, "components"); objects[ob.attrs.id] = { name: ob.attrs.name || "Object " + ob.attrs.id, mesh: me, comps: co ? xKids(co, "component") : [] }; }
  const meshes = []; const tM = (s) => { if (!s) return mat4Id(); const n = nums(s); if (n.length !== 12) return mat4Id(); return [n[0], n[3], n[6], n[9], n[1], n[4], n[7], n[10], n[2], n[5], n[8], n[11], 0, 0, 0, 1]; };
  const emit = (id, M, depth) => { const ob = objects[id]; if (!ob || depth > 16) return; if (ob.mesh) { const vs = xKid(ob.mesh, "vertices"), ts = xKid(ob.mesh, "triangles"); const v = xKids(vs, "vertex").map((x) => [+x.attrs.x, +x.attrs.y, +x.attrs.z]), f = xKids(ts, "triangle").map((x) => [+x.attrs.v1, +x.attrs.v2, +x.attrs.v3]); meshes.push({ name: ob.name, mesh: tidy(transformMesh({ v, f }, M)) }); } for (const c of ob.comps) emit(c.attrs.objectid, mat4Mul(M, tM(c.attrs.transform)), depth + 1); };
  const items = xFind(model, "item"); if (items.length) for (const it of items) emit(it.attrs.objectid, [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1].length ? mat4Mul([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1], tM(it.attrs.transform)) : mat4Id(), 0); else for (const id of Object.keys(objects)) emit(id, [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1], 0);
  return { meshes, warnings };
}
export function parseX3D(text) {
  const root = parseXML(text), meshes = []; const visit = (n, M) => { let L = M; if (n.name === "Transform") { const t = nums((n.attrs.translation || "0 0 0").replace(/,/g, " ")), s = nums((n.attrs.scale || "1 1 1").replace(/,/g, " ")), r = nums((n.attrs.rotation || "0 0 1 0").replace(/,/g, " ")), l = Math.hypot(r[0], r[1], r[2]) || 1, h = Math.sin(r[3] / 2); L = mat4Mul(M, mat4TRS(t, [r[0] / l * h, r[1] / l * h, r[2] / l * h, Math.cos(r[3] / 2)], s)); }
    if (n.name === "Shape") { const ifs = xFind(n, "IndexedFaceSet")[0], co = ifs && xFind(ifs, "Coordinate")[0]; if (ifs && co) { const p = nums((co.attrs.point || "").replace(/,/g, " ")), v = []; for (let i = 0; i + 2 < p.length; i += 3) v.push([p[i], p[i + 1], p[i + 2]]); const f = [], idx = nums((ifs.attrs.coordIndex || "").replace(/,/g, " ")); let cur = []; for (const x of idx) { if (x < 0) { if (cur.length >= 3) f.push(cur); cur = []; } else cur.push(x); } if (cur.length >= 3) f.push(cur); const dc = xFind(n, "Material")[0], c = dc && dc.attrs.diffuseColor ? nums(dc.attrs.diffuseColor.replace(/,/g, " ")) : null; meshes.push({ name: n.attrs.DEF || "Shape", mesh: tidy(transformMesh({ v, f }, L)), color: c ? f01hex(c[0], c[1], c[2]) : undefined }); } }
    for (const c of n.children) visit(c, L); };
  visit(root, mat4Id()); return { meshes, warnings: [] };
}

/* ======================================================================= import entry */
/** files: [{name, data:Uint8Array}] (a model + maybe its .mtl/.bin/textures, or one ZIP). Returns {meshes, warnings, formats}. */
export async function importFiles(files) {
  const map = {}; const warnings = []; const meshes = [];
  for (const f of files) { const d = toBytes(f.data); if (extOf(f.name) === "zip") { const z = await readZip(d); for (const k of Object.keys(z)) { map[k] = z[k]; map[baseName(k)] = z[k]; } } else { map[f.name] = d; map[baseName(f.name)] = d; } }
  const names = [...new Set(Object.keys(map).filter((k) => k === baseName(k) || true))]; const mains = []; const seen = new Set();
  for (const k of names) { const e = extOf(k); if (!["obj", "stl", "ply", "off", "glb", "gltf", "dae", "fbx", "3ds", "3mf", "x3d"].includes(e)) continue; if (map[k] && seen.has(map[k])) continue; seen.add(map[k]); mains.push([k, e]); }
  if (!mains.length) { const bad = files.map((f) => baseName(f.name)).join(", "); const ex = extOf(files[0] && files[0].name); throw new Error(ex === "blend" ? "Blender .blend files cannot be read here. In Blender use File > Export > glTF 2.0 (.glb), then import that." : ex === "rbxm" || ex === "rbxl" || ex === "rbxmx" ? "Roblox files are opened with the project Open menu, not Import model." : "Unsupported file: " + bad + ". Supported: OBJ, STL, PLY, OFF, GLB/glTF, DAE, FBX, 3DS, 3MF, X3D, ZIP."); }
  const formats = [];
  for (const [k, e] of mains) {
    const d = map[k]; let r;
    if (e === "obj") { const mtlName = (/^\s*mtllib\s+(.+)$/m.exec(td(d.subarray(0, Math.min(d.length, 4000)))) || [])[1]; const mt = mtlName && (map[mtlName.trim()] || map[baseName(mtlName.trim())]); r = parseOBJ(td(d), { mtl: mt ? td(mt) : null }); }
    else if (e === "stl") r = parseSTL(d); else if (e === "ply") r = parsePLY(d); else if (e === "off") r = parseOFF(td(d)); else if (e === "glb" || e === "gltf") r = parseGLTF(d, map); else if (e === "dae") r = parseDAE(td(d)); else if (e === "fbx") r = await parseFBX(d); else if (e === "3ds") r = parse3DS(d); else if (e === "3mf") r = parse3MF(await readZip(d)); else if (e === "x3d") r = parseX3D(td(d));
    formats.push(e); for (const m of r.meshes) { if (m.mesh.f.length) { m.source = baseName(k); if (mains.length > 1 && !m.name) m.name = stem(k); meshes.push(m); } } warnings.push(...r.warnings);
  }
  const ok = meshes.filter((m) => m.mesh.f.length && m.mesh.v.length); if (!ok.length) throw new Error("The file was read but it holds no polygon mesh.");
  return { meshes: ok, warnings: [...new Set(warnings)], formats: [...new Set(formats)] };
}

/** Place imported meshes: returns {parts:[{name, mesh, color, pos}], scale, notes}. opts: {fit:12|0, scale:1, up:'y'|'z', ground:true, maxTris:60000} */
export function placeImported(res, opts) {
  opts = opts || {}; const notes = []; let ms = res.meshes.map((m) => ({ ...m, mesh: m.mesh }));
  if (opts.up === "z") ms = ms.map((m) => ({ ...m, mesh: { ...m.mesh, v: m.mesh.v.map((p) => [p[0], p[2], -p[1]]) } }));
  let tris = ms.reduce((s, m) => s + triCountOf(m.mesh), 0); const max = opts.maxTris || 60000;
  if (tris > max) { const k = max / tris; ms = ms.map((m) => { const t = triCountOf(m.mesh); return { ...m, mesh: t > 200 ? simplify(m.mesh, Math.max(60, Math.floor(t * k))) : m.mesh }; }); notes.push("Simplified from " + tris + " to about " + ms.reduce((s, m) => s + triCountOf(m.mesh), 0) + " triangles"); }
  const all = { v: [].concat(...ms.map((m) => m.mesh.v)), f: [] }; const bb = bounds(all), ext = Math.max(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]) || 1;
  let sc = opts.scale && opts.scale > 0 ? opts.scale : 1; if (opts.fit && opts.fit > 0) sc = opts.fit / ext;
  const cx = (bb.min[0] + bb.max[0]) / 2, cz = (bb.min[2] + bb.max[2]) / 2, y0 = opts.ground === false ? (bb.min[1] + bb.max[1]) / 2 : bb.min[1];
  const parts = ms.map((m) => { const v = m.mesh.v.map((p) => [r5((p[0] - cx) * sc), r5((p[1] - y0) * sc), r5((p[2] - cz) * sc)]); return { name: m.name || "Mesh", mesh: { ...m.mesh, v, s: m.mesh.s }, color: m.color }; });
  // each part keeps world coordinates in its vertices and sits at pos [0,0,0]; the app recentres each part around its own bounding box
  return { parts, scale: sc, size: ext * sc, triangles: parts.reduce((s, p) => s + triCountOf(p.mesh), 0), notes };
}

/* ======================================================================= export */
const f3 = (x) => (Math.round(x * 100000) / 100000).toString();
const safe = (s) => String(s || "Part").replace(/[^\w.-]+/g, "_");
const fileBase = (n) => safe(n || "forma");

export function writeOBJ(parts, name) {
  const mtl = ["# KILN Studio Mesh Engine 1.5"], out = ["# KILN Studio Mesh Engine 1.5 export", "mtllib " + fileBase(name) + ".mtl"]; let vo = 1, uo = 1;
  parts.forEach((p, i) => {
    const mn = "mat_" + i; const c = hexRgb(p.color); mtl.push("newmtl " + mn, "Kd " + f3(c[0] / 255) + " " + f3(c[1] / 255) + " " + f3(c[2] / 255), "Ka 0 0 0", "d " + (p.pbr && p.pbr.opacity != null ? p.pbr.opacity : 1), "");
    out.push("o " + safe(p.name) + "_" + i, "usemtl " + mn); for (const v of p.v) out.push("v " + f3(v[0]) + " " + f3(v[1]) + " " + f3(v[2]));
    if (p.uv) { for (const q of p.uv) for (const u of q) out.push("vt " + f3(u[0]) + " " + f3(u[1])); }
    if (p.s) out.push("s 1"); else out.push("s off");
    let ui = uo; p.f.forEach((q, fi) => { out.push("f " + q.map((x, k) => (p.uv ? (x + vo) + "/" + (ui + k) : String(x + vo))).join(" ")); ui += q.length; });
    vo += p.v.length; if (p.uv) uo = ui;
  });
  return [{ name: fileBase(name) + ".obj", data: out.join("\n") + "\n", mime: "text/plain" }, { name: fileBase(name) + ".mtl", data: mtl.join("\n") + "\n", mime: "text/plain" }];
}
export function writeSTL(parts, name, ascii) {
  const tris = []; for (const p of parts) { const T = triangulate({ v: p.v, f: p.f }); for (const t of T.f) tris.push([p.v[t[0]], p.v[t[1]], p.v[t[2]]]); }
  const nrm = (a, b, c) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  if (ascii) { const o = ["solid " + fileBase(name)]; for (const t of tris) { const n = nrm(t[0], t[1], t[2]); o.push(" facet normal " + n.map(f3).join(" "), "  outer loop", ...t.map((v) => "   vertex " + v.map(f3).join(" ")), "  endloop", " endfacet"); } o.push("endsolid " + fileBase(name)); return [{ name: fileBase(name) + ".stl", data: o.join("\n") + "\n", mime: "model/stl" }]; }
  const b = new Uint8Array(84 + tris.length * 50), dv = new DataView(b.buffer); b.set(te("KILN Studio Mesh Engine 1.5 binary STL"), 0); dv.setUint32(80, tris.length, true);
  tris.forEach((t, i) => { const o = 84 + i * 50, n = nrm(t[0], t[1], t[2]); [n, t[0], t[1], t[2]].forEach((v, k) => { for (let j = 0; j < 3; j++) dv.setFloat32(o + k * 12 + j * 4, v[j], true); }); });
  return [{ name: fileBase(name) + ".stl", data: b, mime: "model/stl" }];
}
export function writePLY(parts, name) {
  let nv = 0, nf = 0; for (const p of parts) { nv += p.v.length; nf += triCountOf(p); }
  const head = "ply\nformat binary_little_endian 1.0\ncomment KILN Studio Mesh Engine 1.5\nelement vertex " + nv + "\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face " + nf + "\nproperty list uchar int vertex_indices\nend_header\n";
  const h = te(head), vb = new Uint8Array(nv * 15), fb = new Uint8Array(nf * 13), vd = new DataView(vb.buffer), fd = new DataView(fb.buffer); let vi = 0, fi = 0, base = 0;
  for (const p of parts) { const c = hexRgb(p.color); for (const v of p.v) { vd.setFloat32(vi, v[0], true); vd.setFloat32(vi + 4, v[1], true); vd.setFloat32(vi + 8, v[2], true); vb[vi + 12] = c[0]; vb[vi + 13] = c[1]; vb[vi + 14] = c[2]; vi += 15; } for (const t of triangulate({ v: p.v, f: p.f }).f) { fb[fi] = 3; fd.setInt32(fi + 1, t[0] + base, true); fd.setInt32(fi + 5, t[1] + base, true); fd.setInt32(fi + 9, t[2] + base, true); fi += 13; } base += p.v.length; }
  return [{ name: fileBase(name) + ".ply", data: concat([h, vb, fb]), mime: "application/octet-stream" }];
}
export function writeOFF(parts, name) { const v = [], f = []; let base = 0; for (const p of parts) { v.push(...p.v.map((x) => x.map(f3).join(" "))); for (const q of p.f) f.push(q.length + " " + q.map((i) => i + base).join(" ")); base += p.v.length; } return [{ name: fileBase(name) + ".off", data: "OFF\n" + v.length + " " + f.length + " 0\n" + v.join("\n") + "\n" + f.join("\n") + "\n", mime: "text/plain" }]; }
export function writeJSON(parts, name) { return [{ name: fileBase(name) + ".json", data: JSON.stringify({ format: "forma-mesh", version: 2, parts: parts.map((p) => ({ name: p.name, color: p.color, vertices: p.v.map((v) => v.map(r5)), faces: p.f, uv: p.uv || undefined, smooth: !!p.s })) }), mime: "application/json" }]; }

export function buildGLTF(parts, name, embed) {
  const bufs = [], views = [], accs = [], meshes = [], nodes = [], mats = []; let off = 0;
  const push = (arr, target) => { const b = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (off % 4)) % 4; if (pad) { bufs.push(new Uint8Array(pad)); off += pad; } views.push({ buffer: 0, byteOffset: off, byteLength: b.length, target }); bufs.push(b); off += b.length; return views.length - 1; };
  parts.forEach((p, i) => {
    const cd = cornerData(p), n = cd.pos.length; if (!n) return; const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), I = new Uint32Array(n), mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < n; k++) { for (let j = 0; j < 3; j++) { P[k * 3 + j] = cd.pos[k][j]; N[k * 3 + j] = cd.nor[k][j]; if (cd.pos[k][j] < mn[j]) mn[j] = cd.pos[k][j]; if (cd.pos[k][j] > mx[j]) mx[j] = cd.pos[k][j]; } U[k * 2] = cd.uv[k][0]; U[k * 2 + 1] = 1 - cd.uv[k][1]; I[k] = k; }
    const attrs = {}; accs.push({ bufferView: push(P, 34962), componentType: 5126, count: n, type: "VEC3", min: mn.map(r5), max: mx.map(r5) }); attrs.POSITION = accs.length - 1;
    accs.push({ bufferView: push(N, 34962), componentType: 5126, count: n, type: "VEC3" }); attrs.NORMAL = accs.length - 1;
    if (cd.hasUV) { accs.push({ bufferView: push(U, 34962), componentType: 5126, count: n, type: "VEC2" }); attrs.TEXCOORD_0 = accs.length - 1; }
    accs.push({ bufferView: push(I, 34963), componentType: 5125, count: n, type: "SCALAR" });
    const c = hexRgb(p.color), s2l = (x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }, pb = p.pbr || {}, op = pb.opacity != null ? pb.opacity : 1;
    const mat = { name: "mat_" + safe(p.name) + "_" + i, pbrMetallicRoughness: { baseColorFactor: [r5(s2l(c[0])), r5(s2l(c[1])), r5(s2l(c[2])), op], metallicFactor: pb.metalness != null ? pb.metalness : 0, roughnessFactor: pb.roughness != null ? pb.roughness : 0.7 }, doubleSided: false }; if (op < 1) mat.alphaMode = "BLEND"; if (pb.emissive) { const e = hexRgb(pb.emissive); mat.emissiveFactor = [e[0] / 255, e[1] / 255, e[2] / 255]; }
    mats.push(mat); meshes.push({ name: safe(p.name), primitives: [{ attributes: attrs, indices: accs.length - 1, material: mats.length - 1, mode: 4 }] }); nodes.push({ name: safe(p.name), mesh: meshes.length - 1 });
  });
  const bin = concat(bufs), padN = (4 - (bin.length % 4)) % 4, binP = padN ? concat([bin, new Uint8Array(padN)]) : bin;
  const json = { asset: { version: "2.0", generator: "KILN Studio Mesh Engine 1.5" }, scene: 0, scenes: [{ name: name || "KILN Studio", nodes: nodes.map((_, i) => i) }], nodes, meshes, materials: mats, accessors: accs, bufferViews: views, buffers: [{ byteLength: binP.length }] };
  return { json, bin: binP };
}
export function writeGLB(parts, name) {
  const { json, bin } = buildGLTF(parts, name), js = te(JSON.stringify(json)), jp = (4 - (js.length % 4)) % 4, jb = new Uint8Array(js.length + jp).fill(0x20); jb.set(js);
  const total = 12 + 8 + jb.length + 8 + bin.length, out = new Uint8Array(total), dv = new DataView(out.buffer); dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true); dv.setUint32(12, jb.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(jb, 20); const o = 20 + jb.length; dv.setUint32(o, bin.length, true); dv.setUint32(o + 4, 0x004e4942, true); out.set(bin, o + 8);
  return [{ name: fileBase(name) + ".glb", data: out, mime: "model/gltf-binary" }];
}
export function writeGLTF(parts, name) { const { json, bin } = buildGLTF(parts, name); json.buffers[0].uri = "data:application/octet-stream;base64," + bytesB64(bin); return [{ name: fileBase(name) + ".gltf", data: JSON.stringify(json), mime: "model/gltf+json" }]; }

export function writeDAE(parts, name) {
  const fx = [], mt = [], ge = [], nd = []; const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  parts.forEach((p, i) => {
    const cd = cornerData(p), id = "g" + i, c = hexRgb(p.color), n = cd.pos.length; if (!n) return;
    fx.push(`<effect id="e${i}"><profile_COMMON><technique sid="common"><phong><diffuse><color>${f3(c[0] / 255)} ${f3(c[1] / 255)} ${f3(c[2] / 255)} 1</color></diffuse></phong></technique></profile_COMMON></effect>`);
    mt.push(`<material id="m${i}" name="mat_${i}"><instance_effect url="#e${i}"/></material>`);
    const tri = []; for (let k = 0; k < n; k++) tri.push(k + (cd.hasUV ? " " + k : "") + " " + k); // position, normal, uv share the corner index
    ge.push(`<geometry id="${id}" name="${esc(p.name)}"><mesh><source id="${id}-pos"><float_array id="${id}-pos-a" count="${n * 3}">${cd.pos.map((v) => v.map(f3).join(" ")).join(" ")}</float_array><technique_common><accessor source="#${id}-pos-a" count="${n}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>` +
      `<source id="${id}-nor"><float_array id="${id}-nor-a" count="${n * 3}">${cd.nor.map((v) => v.map(f3).join(" ")).join(" ")}</float_array><technique_common><accessor source="#${id}-nor-a" count="${n}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>` +
      (cd.hasUV ? `<source id="${id}-uv"><float_array id="${id}-uv-a" count="${n * 2}">${cd.uv.map((u) => f3(u[0]) + " " + f3(u[1])).join(" ")}</float_array><technique_common><accessor source="#${id}-uv-a" count="${n}" stride="2"><param name="S" type="float"/><param name="T" type="float"/></accessor></technique_common></source>` : "") +
      `<vertices id="${id}-v"><input semantic="POSITION" source="#${id}-pos"/></vertices><triangles material="m${i}" count="${cd.tris}"><input semantic="VERTEX" source="#${id}-v" offset="0"/><input semantic="NORMAL" source="#${id}-nor" offset="0"/>${cd.hasUV ? `<input semantic="TEXCOORD" source="#${id}-uv" offset="0" set="0"/>` : ""}<p>${cd.idx.join(" ")}</p></triangles></mesh></geometry>`);
    nd.push(`<node id="n${i}" name="${esc(p.name)}" type="NODE"><instance_geometry url="#${id}"><bind_material><technique_common><instance_material symbol="m${i}" target="#m${i}"/></technique_common></bind_material></instance_geometry></node>`);
  });
  const xml = `<?xml version="1.0" encoding="utf-8"?>\n<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1"><asset><contributor><authoring_tool>KILN Studio Mesh Engine 1.5</authoring_tool></contributor><unit name="meter" meter="1"/><up_axis>Y_UP</up_axis></asset><library_effects>${fx.join("")}</library_effects><library_materials>${mt.join("")}</library_materials><library_geometries>${ge.join("")}</library_geometries><library_visual_scenes><visual_scene id="Scene" name="Scene">${nd.join("")}</visual_scene></library_visual_scenes><scene><instance_visual_scene url="#Scene"/></scene></COLLADA>\n`;
  return [{ name: fileBase(name) + ".dae", data: xml, mime: "model/vnd.collada+xml" }];
}
export function writeX3D(parts, name) {
  const sh = parts.map((p) => { const c = hexRgb(p.color); return `<Shape DEF="${safe(p.name)}"><Appearance><Material diffuseColor="${f3(c[0] / 255)} ${f3(c[1] / 255)} ${f3(c[2] / 255)}"/></Appearance><IndexedFaceSet solid="true" coordIndex="${p.f.map((q) => q.join(" ") + " -1").join(" ")}"><Coordinate point="${p.v.map((v) => v.map(f3).join(" ")).join(" ")}"/></IndexedFaceSet></Shape>`; });
  return [{ name: fileBase(name) + ".x3d", data: `<?xml version="1.0" encoding="UTF-8"?>\n<X3D profile="Interchange" version="3.3"><Scene>${sh.join("")}</Scene></X3D>\n`, mime: "model/x3d+xml" }];
}
export function write3MF(parts, name) {
  let res = "", build = "", mats = ""; parts.forEach((p, i) => { mats += `<base name="m${i}" displaycolor="${(p.color || "#b0b0b0").toUpperCase()}FF"/>`; });
  parts.forEach((p, i) => { const T = triangulate({ v: p.v, f: p.f }); res += `<object id="${i + 2}" type="model" name="${safe(p.name)}" pid="1" pindex="${i}"><mesh><vertices>${p.v.map((v) => `<vertex x="${f3(v[0])}" y="${f3(-v[2])}" z="${f3(v[1])}"/>`).join("")}</vertices><triangles>${T.f.map((t) => `<triangle v1="${t[0]}" v2="${t[2]}" v3="${t[1]}"/>`).join("")}</triangles></mesh></object>`; build += `<item objectid="${i + 2}"/>`; });
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">${mats}</basematerials>${res}</resources><build>${build}</build></model>`;
  const ct = `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
  return [{ name: fileBase(name) + ".3mf", data: writeZip([{ name: "[Content_Types].xml", data: ct }, { name: "_rels/.rels", data: rels }, { name: "3D/3dmodel.model", data: model }]), mime: "model/3mf" }];
}

/* ---- FBX 7.4 binary writer ---- */
function fbxProp(v) {
  if (typeof v === "string") { const b = te(v), o = new Uint8Array(5 + b.length), dv = new DataView(o.buffer); o[0] = 83; dv.setUint32(1, b.length, true); o.set(b, 5); return o; }
  if (typeof v === "number" && Number.isInteger(v) && Math.abs(v) < 2147483647) { const o = new Uint8Array(5), dv = new DataView(o.buffer); o[0] = 73; dv.setInt32(1, v, true); return o; }
  if (typeof v === "number") { const o = new Uint8Array(9), dv = new DataView(o.buffer); o[0] = 68; dv.setFloat64(1, v, true); return o; }
  if (v && v.t === "D") { const o = new Uint8Array(9), dv = new DataView(o.buffer); o[0] = 68; dv.setFloat64(1, v.v, true); return o; }
  if (typeof v === "bigint") { const o = new Uint8Array(9), dv = new DataView(o.buffer); o[0] = 76; dv.setBigInt64(1, v, true); return o; }
  if (v && v.t === "d") { const o = new Uint8Array(13 + v.a.length * 8), dv = new DataView(o.buffer); o[0] = 100; dv.setUint32(1, v.a.length, true); dv.setUint32(5, 0, true); dv.setUint32(9, v.a.length * 8, true); v.a.forEach((x, i) => dv.setFloat64(13 + i * 8, x, true)); return o; }
  if (v && v.t === "i") { const o = new Uint8Array(13 + v.a.length * 4), dv = new DataView(o.buffer); o[0] = 105; dv.setUint32(1, v.a.length, true); dv.setUint32(5, 0, true); dv.setUint32(9, v.a.length * 4, true); v.a.forEach((x, i) => dv.setInt32(13 + i * 4, x, true)); return o; }
  throw new Error("fbx prop");
}
function fbxNode(name, props, kids, start) {
  const pb = props.map(fbxProp), pl = pb.reduce((s, b) => s + b.length, 0), nb = te(name), hdr = 13 + nb.length; let p = start + hdr + pl; const kb = [];
  for (const k of kids || []) { const b = fbxNode(k.name, k.props || [], k.kids, p); kb.push(b); p += b.length; } if (kids && kids.length) { kb.push(new Uint8Array(13)); p += 13; }
  const o = new Uint8Array(p - start), dv = new DataView(o.buffer); dv.setUint32(0, p, true); dv.setUint32(4, props.length, true); dv.setUint32(8, pl, true); o[12] = nb.length; o.set(nb, 13); let q = hdr; for (const b of pb) { o.set(b, q); q += b.length; } for (const b of kb) { o.set(b, q); q += b.length; } return o;
}
export function writeFBX(parts, name) {
  const N = (n, props, kids) => ({ name: n, props, kids }), P = (a, b, c, d, ...v) => N("P", [a, b, c, d, ...v.map((x) => (typeof x === "number" && b !== "int" ? { t: "D", v: x } : x))]); const geomObjs = [], modelObjs = [], matObjs = [], conns = []; let id = 1000;
  parts.forEach((p, i) => {
    const T = p.uv ? { v: p.v, f: p.f, uv: p.uv } : { v: p.v, f: p.f }, gid = id++, mid = id++, mtid = id++; const V = [], PI = [], UVa = [], UIa = []; p.v.forEach((v) => V.push(v[0], v[1], v[2])); let ci = 0;
    p.f.forEach((q, fi) => { q.forEach((x, k) => { PI.push(k === q.length - 1 ? -x - 1 : x); if (p.uv) { const u = p.uv[fi][k]; UVa.push(u[0], u[1]); UIa.push(ci++); } }); });
    const gk = [N("GeometryVersion", [124]), N("Vertices", [{ t: "d", a: V }]), N("PolygonVertexIndex", [{ t: "i", a: PI }])];
    gk.push(N("LayerElementMaterial", [0], [N("Version", [101]), N("Name", [""]), N("MappingInformationType", ["AllSame"]), N("ReferenceInformationType", ["IndexToDirect"]), N("Materials", [{ t: "i", a: [0] }])]));
    if (p.uv) gk.push(N("LayerElementUV", [0], [N("Version", [101]), N("Name", ["UVMap"]), N("MappingInformationType", ["ByPolygonVertex"]), N("ReferenceInformationType", ["IndexToDirect"]), N("UV", [{ t: "d", a: UVa }]), N("UVIndex", [{ t: "i", a: UIa }])]));
    gk.push(N("Layer", [0], [N("Version", [100]), N("LayerElement", [], [N("Type", ["LayerElementMaterial"]), N("TypedIndex", [0])]), ...(p.uv ? [N("LayerElement", [], [N("Type", ["LayerElementUV"]), N("TypedIndex", [0])])] : [])]));
    const nm = safe(p.name) + "_" + i; geomObjs.push(N("Geometry", [BigInt(gid), nm + "\0\x01Geometry", "Mesh"], gk));
    modelObjs.push(N("Model", [BigInt(mid), nm + "\0\x01Model", "Mesh"], [N("Version", [232]), N("Properties70", [], [P("Lcl Translation", "Lcl Translation", "", "A", 0, 0, 0), P("Lcl Rotation", "Lcl Rotation", "", "A", 0, 0, 0), P("Lcl Scaling", "Lcl Scaling", "", "A", 1, 1, 1)]), N("Shading", ["T"]), N("Culling", ["CullingOff"])]));
    const c = hexRgb(p.color); matObjs.push(N("Material", [BigInt(mtid), "mat_" + nm + "\0\x01Material", ""], [N("Version", [102]), N("ShadingModel", ["phong"]), N("Properties70", [], [P("DiffuseColor", "Color", "", "A", c[0] / 255, c[1] / 255, c[2] / 255)])]));
    conns.push(N("C", ["OO", BigInt(mid), BigInt(0)]), N("C", ["OO", BigInt(gid), BigInt(mid)]), N("C", ["OO", BigInt(mtid), BigInt(mid)]));
  });
  const nodes = [
    N("FBXHeaderExtension", [], [N("FBXHeaderVersion", [1003]), N("FBXVersion", [7400]), N("Creator", ["KILN Studio Mesh Engine 1.5"])]),
    N("GlobalSettings", [], [N("Version", [1000]), N("Properties70", [], [P("UpAxis", "int", "Integer", "", 1), P("UpAxisSign", "int", "Integer", "", 1), P("FrontAxis", "int", "Integer", "", 2), P("FrontAxisSign", "int", "Integer", "", 1), P("CoordAxis", "int", "Integer", "", 0), P("CoordAxisSign", "int", "Integer", "", 1), P("UnitScaleFactor", "double", "Number", "", 1)])]),
    N("Definitions", [], [N("Version", [100]), N("Count", [1 + geomObjs.length * 3]), N("ObjectType", ["GlobalSettings"], [N("Count", [1])]), N("ObjectType", ["Model"], [N("Count", [modelObjs.length])]), N("ObjectType", ["Geometry"], [N("Count", [geomObjs.length])]), N("ObjectType", ["Material"], [N("Count", [matObjs.length])])]),
    N("Objects", [], [...geomObjs, ...modelObjs, ...matObjs]), N("Connections", [], conns),
  ];
  const head = new Uint8Array(27), hv = new DataView(head.buffer); head.set(te("Kaydara FBX Binary  \0"), 0); head[21] = 0x1a; head[22] = 0; hv.setUint32(23, 7400, true);
  const out = [head]; let p = 27; for (const n of nodes) { const b = fbxNode(n.name, n.props || [], n.kids, p); out.push(b); p += b.length; }
  out.push(new Uint8Array(13)); const tail = new Uint8Array(160 + 16); tail.set([0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e], 0); new DataView(tail.buffer).setUint32(16 + 4 + 120 - 120 + 0, 0, true); tail.set([0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b], 160);
  return [{ name: fileBase(name) + ".fbx", data: concat(out), mime: "application/octet-stream" }];
}

/** parts must already be in world space. Returns [{name, data, mime}] */
export function exportParts(format, parts, name) {
  const ps = parts.filter((p) => p.v && p.f && p.f.length);
  if (!ps.length) throw new Error("Nothing to export");
  switch (format) {
    case "obj": return writeOBJ(ps, name); case "stl": return writeSTL(ps, name, false); case "stla": return writeSTL(ps, name, true); case "ply": return writePLY(ps, name); case "off": return writeOFF(ps, name);
    case "glb": return writeGLB(ps, name); case "gltf": return writeGLTF(ps, name); case "dae": return writeDAE(ps, name); case "fbx": return writeFBX(ps, name); case "3mf": return write3MF(ps, name); case "x3d": return writeX3D(ps, name); case "json": return writeJSON(ps, name);
    default: throw new Error("Unknown export format " + format);
  }
}
