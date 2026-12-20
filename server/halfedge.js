// Half-edge adjacency over {v, f, s} meshes. h = {from, to, face, next, twin}
export function halfEdges(m) {
  const he = [], first = [], key = new Map();
  m.f.forEach((q, fi) => { const s = he.length; first[fi] = s;
    q.forEach((a, i) => { const b = q[(i + 1) % q.length], k = a + ">" + b;
      if (key.has(k)) throw new Error("non-manifold edge or flipped face; run fix_normals / merge_by_distance first");
      key.set(k, he.length); he.push({ from: a, to: b, face: fi, next: s + (i + 1) % q.length, twin: -1 }); }); });
  he.forEach((h) => { const t = key.get(h.to + ">" + h.from); if (t !== undefined) h.twin = t; });
  return { he, first, find: (a, b) => key.get(a + ">" + b) ?? key.get(b + ">" + a) };
}
// Blender-style loop cut: split the quad ring crossing the edge [a,b]
export function loopCut(m, o) {
  const e = o && o.edge; if (!Array.isArray(e)) throw new Error("loop_cut needs edge:[vertexA,vertexB]");
  const H = halfEdges(m), he = H.he, start = H.find(e[0], e[1]); if (start === undefined) throw new Error("no such edge");
  const t = Math.max(0.01, Math.min(0.99, Number.isFinite(o.t) ? o.t : 0.5)), v = m.v.map((p) => p.slice()), mid = new Map(), cut = new Map();
  const point = (a, b) => { const k = Math.min(a, b) + "_" + Math.max(a, b); if (!mid.has(k)) { mid.set(k, v.length); v.push(v[a].map((x, i) => x + (v[b][i] - x) * t)); } return mid.get(k); };
  const walk = (h) => { while (h >= 0) { const x = he[h]; if (m.f[x.face].length !== 4 || cut.has(x.face)) return;
    const opp = he[he[x.next].next]; cut.set(x.face, [x, opp, point(x.from, x.to), point(opp.to, opp.from)]); h = opp.twin; } };
  walk(start); walk(he[start].twin);
  if (!cut.size) throw new Error("loop_cut only runs through quad faces");
  const f = [];
  m.f.forEach((q, fi) => { const c = cut.get(fi);
    if (c) { const [x, opp, p, r] = c; f.push([x.from, p, r, opp.to], [p, x.to, opp.from, r]); return; }
    const n = []; q.forEach((a, i) => { n.push(a); const b = q[(i + 1) % q.length], k = Math.min(a, b) + "_" + Math.max(a, b); if (mid.has(k)) n.push(mid.get(k)); }); f.push(n); });
  return { v, f, s: m.s };
}
// Bridge two faces with equal corner counts (removes them, connects their loops)
export function bridge(m, o) {
  const [i, j] = (o && o.faces) || [], A = m.f[i], B = m.f[j];
  if (!A || !B || i === j || A.length !== B.length || A.some((x) => B.includes(x))) throw new Error("bridge needs faces:[i,j], two separate faces with equal corner counts");
  const n = A.length, R = B.slice().reverse(), d = (a, b) => Math.hypot(...m.v[a].map((x, k) => x - m.v[b][k]));
  let best = 0, min = Infinity;
  for (let s = 0; s < n; s++) { const sum = A.reduce((q, a, k) => q + d(a, R[(k + s) % n]), 0); if (sum < min) { min = sum; best = s; } }
  const f = m.f.filter((_, k) => k !== i && k !== j).map((q) => q.slice());
  A.forEach((a, k) => f.push([a, A[(k + 1) % n], R[(k + 1 + best) % n], R[(k + best) % n]]));
  return { v: m.v.map((p) => p.slice()), f, s: m.s };
}
