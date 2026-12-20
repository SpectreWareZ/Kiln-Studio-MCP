// Manifold (Apache-2.0) robust booleans; loaded once, only when a boolean is requested
let M = null;
export async function loadManifold() {
  if (M) return;
  try {
    const mod = await import("npm:manifold-3d@3.0.1");
    const r = await fetch("https://cdn.jsdelivr.net/npm/manifold-3d@3.0.1/manifold.wasm");
    if (!r.ok) return;
    const w = await mod.default({ wasmBinary: await r.arrayBuffer() }); w.setup(); M = w;
  } catch (e) { console.error("manifold unavailable", e); }
}
// triangle meshes {v, f} in, {v, f} out; null means use the fallback
export function manifoldBool(a, b, op) {
  const fn = { difference: "difference", union: "union", intersect: "intersection", intersection: "intersection" }[op];
  if (!M || !fn) return null;
  const made = [];
  try {
    const solid = (m) => { const g = new M.Mesh({ numProp: 3, vertProperties: new Float32Array(m.v.flat()), triVerts: new Uint32Array(m.f.flat()) }); g.merge(); const s = new M.Manifold(g); made.push(s); return s; };
    const out = M.Manifold[fn](solid(a), solid(b)); made.push(out);
    const g = out.getMesh(), v = [], f = [];
    for (let i = 0; i < g.vertProperties.length; i += g.numProp) v.push([g.vertProperties[i], g.vertProperties[i + 1], g.vertProperties[i + 2]]);
    for (let i = 0; i < g.triVerts.length; i += 3) f.push([g.triVerts[i], g.triVerts[i + 1], g.triVerts[i + 2]]);
    return f.length ? { v, f, s: false } : null;
  } catch { return null; } finally { made.forEach((s) => s.delete()); }
}
