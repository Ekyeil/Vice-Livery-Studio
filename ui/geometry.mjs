/** Reads the buffer made by mesh.rs. */
export function parse(buf) {
  const n = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), o = 4 + n;
  const F = ([a, c]) => new Float32Array(buf, o + a, c);
  const groups = h.groups.map(g => ({ pos: F(g.pos), nor: F(g.nor), uv: F(g.uv), bone: new Uint16Array(buf, o + g.bone[0], g.bone[1]), idx: new Uint32Array(buf, o + g.idx[0], g.idx[1]) }));
  // mesh data is Z-up like the game, the view and the bones are Y-up
  const turn = a => { for (let i = 0; i < a.length; i += 3) { const y = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = -y; } };
  for (const g of groups) { turn(g.pos); turn(g.nor); }  const avg = t => { const w = h.wheels.filter(x => t.test(x[0])); return w.length ? [1, 2, 3].map(i => w.reduce((s, x) => s + x[i], 0) / w.length) : null; };
  const f = avg(/^wheel_[lr]f$/), r = avg(/^wheel_[lr]r$/), L = avg(/^wheel_l/), R = avg(/^wheel_r/);
  const dir = (a, b, d) => { if (!a || !b) return d; const v = a.map((x, i) => x - b[i]); v[1] = 0; const l = Math.hypot(...v); return l > .1 ? v.map(x => x / l) : d; };
  return { groups, bones: h.bones, wheels: h.wheels, front: dir(f, r, [0, 0, -1]), left: dir(L, R, [-1, 0, 0]) };
}

const Q = 4096;
/** Quantise once so the editor and scripted guide share the same seams. */
export function panels(m) {
  const g = m.groups[0], n = g.uv.length / 2, tri = g.idx.length / 3;
  const id = new Uint32Array(n), seen = new Map(), P = [];
  for (let i = 0; i < n; i++) { const u = Math.round(g.uv[i * 2] * Q), v = Math.round(g.uv[i * 2 + 1] * Q), k = u * 8192 + v; let q = seen.get(k); if (q === undefined) { q = P.length / 2; seen.set(k, q); P.push(u, v); } id[i] = q; }
  const K = P.length / 2, up = new Uint32Array(K).map((_, i) => i), find = a => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; }, E = new Map();
  for (let i = 0; i < g.idx.length; i += 3) { const a = id[g.idx[i]], b = id[g.idx[i + 1]], c = id[g.idx[i + 2]]; if (a === b || b === c || a === c) continue;
    up[find(b)] = find(a); up[find(c)] = find(a);
    // Stacked islands may repeat an outer edge on the same side.
    for (const [p, q, r] of [[a,b,c], [b,c,a], [c,a,b]]) {
      const lo = Math.min(p,q), hi = Math.max(p,q), key = lo*K + hi;
      const dx = P[2*hi]-P[2*lo], dy = P[2*hi+1]-P[2*lo+1];
      const cross = dx*(P[2*r+1]-P[2*lo+1]) - dy*(P[2*r]-P[2*lo]);
      if (cross) E.set(key, (E.get(key) || 0) | (cross > 0 ? 1 : 2));
    }
  }
  const outlines = new Map();
  const point = i => [P[i * 2] / Q, P[i * 2 + 1] / Q];
  for (const [key, sides] of E) {
    const a = Math.floor(key / K), b = key % K, root = find(a);
    if (!outlines.has(root)) outlines.set(root, []);
    if (sides !== 3) outlines.get(root).push([point(a), point(b)]);
  }
  // one record per island: area, centre, 3D directions of the image axes, normal, bones
  const I = new Map();
  for (let i = 0; i < tri; i++) { const [a, b, c] = [g.idx[i * 3], g.idx[i * 3 + 1], g.idx[i * 3 + 2]], U = k => [g.uv[k * 2], g.uv[k * 2 + 1]], V = k => [g.pos[k * 3], g.pos[k * 3 + 1], g.pos[k * 3 + 2]];
    const A = U(a), B = U(b), C = U(c), d1 = [B[0] - A[0], B[1] - A[1]], d2 = [C[0] - A[0], C[1] - A[1]], det = d1[0] * d2[1] - d2[0] * d1[1], w = Math.abs(det) / 2; if (w < 1e-10) continue;
    const p = V(a), e1 = V(b).map((v, j) => v - p[j]), e2 = V(c).map((v, j) => v - p[j]), r = find(id[a]); let o = I.get(r);
    if (!o) I.set(r, o = { w: 0, c: [0, 0], u: [0, 0, 0], v: [0, 0, 0], n: [0, 0, 0], p: [0, 0, 0], b: new Map(), t: [] });
    o.w += w; o.t.push(i); for (let j = 0; j < 2; j++) o.c[j] += w * (A[j] + B[j] + C[j]) / 3;
    for (let j = 0; j < 3; j++) { o.u[j] += w * (e1[j] * d2[1] - e2[j] * d1[1]) / det; o.v[j] += w * (e2[j] * d1[0] - e1[j] * d2[0]) / det; o.n[j] += w * g.nor[a * 3 + j]; o.p[j] += w * p[j]; }
    const bn = m.bones[g.bone[a]]; o.b.set(bn, (o.b.get(bn) || 0) + w); }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], out = [];
  for (const [root, o] of I) { for (const k of ['c', 'u', 'v', 'n', 'p']) o[k] = o[k].map(q => q / o.w);
    const l = Math.hypot(...o.n) || 1, nn = o.n.map(q => q / l), bone = [...o.b].sort((a, b) => b[1] - a[1])[0][0], flat = Math.abs(nn[1]) > .6, D = flat ? m.front : [0, 1, 0];
    const gx = dot(o.u, D), gy = dot(o.v, D), cr = [o.u[1] * o.v[2] - o.u[2] * o.v[1], o.u[2] * o.v[0] - o.u[0] * o.v[2], o.u[0] * o.v[1] - o.u[1] * o.v[0]];
    // put the label on the panel: centre of the triangle nearest the island's centre
    let best = 9, at = o.c; for (const i of o.t) { const q = [0, 1].map(j => (g.uv[g.idx[i * 3] * 2 + j] + g.uv[g.idx[i * 3 + 1] * 2 + j] + g.uv[g.idx[i * 3 + 2] * 2 + j]) / 3), d = (q[0] - o.c[0]) ** 2 + (q[1] - o.c[1]) ** 2; if (d < best) { best = d; at = q; } }
    const f = dot(nn, m.front), s = dot(nn, m.left), left = dot(o.p, m.left) > 0; let k;
    if (/^bonnet/.test(bone)) k = 'bonnet'; else if (/^boot/.test(bone)) k = 'boot'; else if (/^bumper_f/.test(bone)) k = 'bumper_f'; else if (/^bumper_r/.test(bone)) k = 'bumper_r';
    else if (/^door_(d|p)side_(f|r)/.test(bone)) k = 'door_' + (left ? 'l' : 'r') + (/_r/.test(bone.slice(10)) ? 'r' : '');
    else if (nn[1] > .75) k = Math.abs(dot(o.p, m.front)) < 1.1 && o.p[1] > .9 ? 'roof' : 'top'; else if (nn[1] < -.7) k = 'under'; else if (Math.abs(f) > Math.abs(s)) k = f > 0 ? 'frontp' : 'rear'; else k = s > 0 ? 'left' : 'right';
    out.push({ id: 'island-' + o.t[0], triangles: o.t, segments: outlines.get(root) || [],
      k, w: o.w, bone, at, angle: Math.atan2(gx, -gy), mirror: dot(cr, nn) > 0, flat }); }
  return out;
}
