// KILN Studio shared rig definitions (plain JS, no deps). Used by the MCP edge function and the app.
const M_NECK = [-1, 0, 0, 0, 0, 1, 0, 1, 0];
const M_RSH = [0, 0, 1, 0, 1, 0, -1, 0, 0];
const M_LSH = [0, 0, -1, 0, 1, 0, 1, 0, 0];
const M_HIP_R = M_RSH, M_HIP_L = M_LSH, M_ROOT = M_NECK;

/** Build the Roblox R6 default rig into scene object S (parts + joints). Returns { parts:{name:id}, joints:{name:id} }. */
export function makeR6(S, o) {
  o = o || {};
  const bp = Array.isArray(o.pos) && o.pos.length === 3 ? o.pos : [0, 0, 0];
  const at = (x, y, z) => [Math.round((bp[0] + x) * 1000) / 1000, Math.round((bp[1] + y) * 1000) / 1000, Math.round((bp[2] + z) * 1000) / 1000];
  S.parts = S.parts || []; S.joints = S.joints || []; S.nid = S.nid || 1;
  const spec = [
    ["HumanoidRootPart", [0, 3, 0], [2, 2, 1], "#a3a2a5", 1],
    ["Torso", [0, 3, 0], [2, 2, 1], o.torso_color || "#0d69ac", 0],
    ["Head", [0, 4.5, 0], [2, 1, 1], o.head_color || "#f5cd30", 0],
    ["Left Arm", [-1.5, 3, 0], [1, 2, 1], o.skin_color || "#f5cd30", 0],
    ["Right Arm", [1.5, 3, 0], [1, 2, 1], o.skin_color || "#f5cd30", 0],
    ["Left Leg", [-0.5, 1, 0], [1, 2, 1], o.legs_color || "#a4bd47", 0],
    ["Right Leg", [0.5, 1, 0], [1, 2, 1], o.legs_color || "#a4bd47", 0],
  ];
  const ids = {};
  for (const [name, pos, size, color, ghost] of spec) {
    const p = { id: S.nid++, name, shape: "block", color, pos: at(...pos), rot: [0, 0, 0], size, u: 0, rig: 1 };
    if (ghost) { p.tr = 1; p.lk = true; }
    S.parts.push(p); ids[name] = p.id;
  }
  const J = (n, a, b, pv, c) => { const j = { id: (S.joints.reduce((m, x) => Math.max(m, x.id || 0), 0) || 0) + 1, a: ids[a], b: ids[b], p: at(...pv), n, c }; S.joints.push(j); return j.id; };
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

const L = (t, r, e) => ({ t, r, e: e || "s" });
/** Animation presets for the default R6 rig, keyed by joint name. Angles are degrees (x,y,z) in world axes at rest pose.
 *  +X swings a hanging limb forward (-Z); +Z lifts the right arm outward. */
export const PRESETS = {
  idle: { len: 2, loop: true, keys: {
    "Right Shoulder": [L(0, [0, 0, 3]), L(1, [0, 0, 5]), L(2, [0, 0, 3])], "Left Shoulder": [L(0, [0, 0, -3]), L(1, [0, 0, -5]), L(2, [0, 0, -3])],
    "Neck": [L(0, [0, 0, 0]), L(1, [3, 0, 0]), L(2, [0, 0, 0])], "RootJoint": [L(0, [0, 0, 0]), L(1, [-1.5, 0, 0]), L(2, [0, 0, 0])] } },
  walk: { len: 0.8, loop: true, keys: {
    "Right Hip": [L(0, [-32, 0, 0]), L(0.4, [32, 0, 0]), L(0.8, [-32, 0, 0])], "Left Hip": [L(0, [32, 0, 0]), L(0.4, [-32, 0, 0]), L(0.8, [32, 0, 0])],
    "Right Shoulder": [L(0, [28, 0, 2]), L(0.4, [-28, 0, 2]), L(0.8, [28, 0, 2])], "Left Shoulder": [L(0, [-28, 0, -2]), L(0.4, [28, 0, -2]), L(0.8, [-28, 0, -2])],
    "RootJoint": [L(0, [0, 4, 0]), L(0.4, [0, -4, 0]), L(0.8, [0, 4, 0])] } },
  run: { len: 0.55, loop: true, keys: {
    "Right Hip": [L(0, [-58, 0, 0]), L(0.275, [58, 0, 0]), L(0.55, [-58, 0, 0])], "Left Hip": [L(0, [58, 0, 0]), L(0.275, [-58, 0, 0]), L(0.55, [58, 0, 0])],
    "Right Shoulder": [L(0, [55, 0, 4]), L(0.275, [-55, 0, 4]), L(0.55, [55, 0, 4])], "Left Shoulder": [L(0, [-55, 0, -4]), L(0.275, [55, 0, -4]), L(0.55, [-55, 0, -4])],
    "RootJoint": [L(0, [-12, 6, 0]), L(0.275, [-12, -6, 0]), L(0.55, [-12, 6, 0])] } },
  wave: { len: 2, loop: true, keys: {
    "Right Shoulder": [L(0, [0, 0, 3]), L(0.4, [0, 0, 140]), L(0.8, [0, 0, 168]), L(1.2, [0, 0, 132]), L(1.6, [0, 0, 168]), L(2, [0, 0, 3])],
    "Neck": [L(0, [0, 0, 0]), L(0.4, [0, 0, -6]), L(1.6, [0, 0, -6]), L(2, [0, 0, 0])] } },
  jump: { len: 1, loop: false, keys: {
    "Right Hip": [L(0, [0, 0, 0]), L(0.2, [-28, 0, 0]), L(0.45, [12, 0, 0]), L(1, [0, 0, 0])], "Left Hip": [L(0, [0, 0, 0]), L(0.2, [-28, 0, 0]), L(0.45, [12, 0, 0]), L(1, [0, 0, 0])],
    "Right Shoulder": [L(0, [0, 0, 3]), L(0.2, [-20, 0, 30]), L(0.45, [0, 0, 150]), L(1, [0, 0, 3])], "Left Shoulder": [L(0, [0, 0, -3]), L(0.2, [-20, 0, -30]), L(0.45, [0, 0, -150]), L(1, [0, 0, -3])],
    "RootJoint": [L(0, [0, 0, 0], "s"), L(0.2, [-8, 0, 0]), L(0.45, [4, 0, 0]), L(1, [0, 0, 0])] } },
};
export const PRESET_NAMES = Object.keys(PRESETS);

/** Resolve a bone reference (joint id, joint name, child part id or child part name) to a joint. */
export function findBone(S, ref) {
  const js = S.joints || []; if (ref === undefined || ref === null) return null;
  const byId = js.find((j) => j.id === ref || String(j.id) === String(ref)); if (byId) return byId;
  const nm = String(ref).toLowerCase();
  return js.find((j) => (j.n || "").toLowerCase() === nm) ||
    js.find((j) => { const b = (S.parts || []).find((p) => p.id === j.b); return b && (b.name || "").toLowerCase() === nm; }) || null;
}
export function nextAnimId(S) { return ((S.anims || []).reduce((m, a) => Math.max(m, a.id || 0), 0) || 0) + 1; }
export function findAnim(S, ref) {
  const as = S.anims || []; if (ref === undefined || ref === null) return as[as.length - 1] || null;
  return as.find((a) => a.id === ref || String(a.id) === String(ref)) || as.find((a) => (a.name || "").toLowerCase() === String(ref).toLowerCase()) || null;
}
export function addPreset(S, preset, name) {
  const pr = PRESETS[preset]; if (!pr) throw new Error("unknown preset: " + preset);
  const a = { id: nextAnimId(S), name: name || preset[0].toUpperCase() + preset.slice(1), len: pr.len, loop: pr.loop, keys: {} };
  for (const bn of Object.keys(pr.keys)) { const j = findBone(S, bn); if (!j) continue; a.keys[j.id] = pr.keys[bn].map((k) => ({ t: k.t, r: k.r.slice(), e: k.e })); }
  S.anims = S.anims || []; S.anims.push(a); return a;
}
export function cleanKey(k) {
  const t = Math.max(0, Math.min(600, +k.t || 0)), r = Array.isArray(k.r || k.rot) ? (k.r || k.rot).slice(0, 3).map((x) => Math.max(-3600, Math.min(3600, +x || 0))) : [0, 0, 0];
  while (r.length < 3) r.push(0);
  const o = { t: Math.round(t * 1000) / 1000, r: r.map((x) => Math.round(x * 100) / 100), e: ["l", "s", "c"].includes(k.e || k.ease) ? (k.e || k.ease) : (k.ease === "linear" ? "l" : k.ease === "step" ? "c" : "s") };
  const p = k.p || k.pos; if (Array.isArray(p) && p.length >= 3) o.p = p.slice(0, 3).map((x) => Math.round(Math.max(-1000, Math.min(1000, +x || 0)) * 1000) / 1000);
  return o;
}
export function setKeys(anim, jointId, keys) {
  const cur = (anim.keys[jointId] = anim.keys[jointId] || []);
  for (const k0 of keys) { const k = cleanKey(k0); const i = cur.findIndex((x) => Math.abs(x.t - k.t) < 0.0005); if (i >= 0) cur[i] = k; else cur.push(k); }
  cur.sort((a, b) => a.t - b.t); if (cur.length > 600) cur.length = 600;
  anim.len = Math.max(anim.len || 1, cur[cur.length - 1].t);
}
