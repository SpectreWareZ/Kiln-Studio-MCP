// SPDX-License-Identifier: GPL-2.0-or-later
// Simplified adaptation of "Circle" from Blender's LoopTools add-on (Bart Crouch, Vladimir Spivak and contributors).
// Changed for KILN Studio, December 2026: plain {v,f} meshes; Newell plane and mean radius instead of least-squares fit.
export function circle(m, o) {
  const L = o && o.loop;
  if (!Array.isArray(L) || L.length < 3 || new Set(L).size !== L.length || L.some((i) => !m.v[i])) throw new Error("circle needs loop:[vertex ids in order], at least 3");
  const P = L.map((i) => m.v[i]), c = [0, 1, 2].map((k) => P.reduce((s, p) => s + p[k], 0) / P.length), n = [0, 0, 0];
  P.forEach((a, i) => { const b = P[(i + 1) % P.length]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); });
  const unit = (a) => { const l = Math.hypot(...a); if (l < 1e-9) throw new Error("loop is degenerate"); return a.map((x) => x / l); };
  const N = unit(n), flat = P.map((p) => { const d = p.map((x, k) => x - c[k]), h = d[0] * N[0] + d[1] * N[1] + d[2] * N[2]; return d.map((x, k) => x - N[k] * h); });
  const r = Number.isFinite(o.radius) && o.radius > 0 ? o.radius : flat.reduce((s, d) => s + Math.hypot(...d), 0) / P.length;
  const X = unit(flat[0]), Y = [N[1] * X[2] - N[2] * X[1], N[2] * X[0] - N[0] * X[2], N[0] * X[1] - N[1] * X[0]];
  const v = m.v.map((p) => p.slice());
  L.forEach((id, i) => { const a = (i / L.length) * Math.PI * 2; v[id] = c.map((x, k) => x + r * (Math.cos(a) * X[k] + Math.sin(a) * Y[k])); });
  return { v, f: m.f.map((q) => q.slice()), s: m.s };
}
