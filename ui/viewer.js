import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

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

export class Viewer {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.05;
    const s = this.scene = new THREE.Scene(), pm = new THREE.PMREMGenerator(r);
    s.environment = pm.fromScene(new RoomEnvironment(), .04).texture; s.environmentIntensity = .75;
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(4, 8, 5); s.add(sun);
    this.cam = new THREE.PerspectiveCamera(32, 1, .05, 200);
    const c = this.ctl = new OrbitControls(this.cam, canvas); c.enableDamping = true; c.dampingFactor = .12; c.enablePan = false; c.maxPolarAngle = 3.0;
    c.addEventListener('change', () => this.dirty = true);
    this.car = new THREE.Group(); s.add(this.car);
    const blank = this.blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
    this.uni = { guide: { value: blank }, showGuide: { value: 0 } };
    this.paint = new THREE.MeshPhysicalMaterial({ color: 0x9aa3a6, metalness: .1, roughness: .42, clearcoat: .8, clearcoatRoughness: .12, map: blank, side: THREE.DoubleSide });
    this.paint.onBeforeCompile = p => { Object.assign(p.uniforms, this.uni);
      p.fragmentShader = 'uniform sampler2D guide;uniform float showGuide;\n' + p.fragmentShader.replace('#include <map_fragment>',
        'vec4 lv=texture2D(map,vMapUv);diffuseColor.rgb=mix(diffuseColor.rgb,lv.rgb,lv.a);vec4 gd=texture2D(guide,vMapUv);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.026,.27),gd.a*showGuide);'); };
    this.trim = new THREE.MeshStandardMaterial({ color: 0x15181a, roughness: .7, side: THREE.DoubleSide });
    this.glass = new THREE.MeshPhysicalMaterial({ color: 0x0d1416, roughness: .08, transparent: true, opacity: .72, side: THREE.DoubleSide });
    this.tyre = new THREE.MeshStandardMaterial({ color: 0x17191a, roughness: .9 }); this.rim = new THREE.MeshStandardMaterial({ color: 0xb9bdbd, roughness: .3, metalness: .8 });
    new ResizeObserver(() => this.size()).observe(canvas.parentElement); this.size();
    const loop = () => { requestAnimationFrame(loop); if (this.off) return; c.update(); if (this.dirty) { this.dirty = false; r.render(s, this.cam); } }; loop();
  }
  size() { const e = this.r.domElement.parentElement, w = e.clientWidth, h = e.clientHeight; if (!w || !h) return; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.dirty = true; if (this.R) this.fit(true); }
  clear() { this.car.traverse(o => o.geometry?.dispose()); this.car.clear(); this.dirty = true; }
  show(m) {
    this.clear();
    m.groups.forEach((g, i) => { if (!g.idx.length) return; const b = new THREE.BufferGeometry();
      b.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); b.setAttribute('normal', new THREE.BufferAttribute(g.nor, 3)); if (g.uv.length) b.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2));
      b.setIndex(new THREE.BufferAttribute(g.idx, 1)); this.car.add(new THREE.Mesh(b, [this.paint, this.trim, this.glass][i])); });
    const box = new THREE.Box3().setFromObject(this.car), side = new THREE.Vector3(...m.left);
    // simple wheels: the real ones are separate parts the player chooses
    const ws = m.wheels.filter(w => /^wheel_[lr][fmr]\d?$/.test(w[0]));
    for (const [, x, y, z] of ws) { const rad = Math.min(Math.max(y > .15 ? y : y - box.min.y + .14, .24), .62);
      const t = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, .24, 40), this.tyre), k = new THREE.Mesh(new THREE.CylinderGeometry(rad * .66, rad * .66, .25, 24), this.rim);
      t.add(k); t.position.set(x, y, z); t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), side); this.car.add(t); }
    this.c = box.getCenter(new THREE.Vector3()); this.R = box.getSize(new THREE.Vector3()).length() / 2 * .82; this.m = m; this.fit();
  }
  fit(keep) {
    const f = Math.tan(this.cam.fov * Math.PI / 360) * Math.min(1, this.cam.aspect * .78), d = this.R / f * .84;
    this.ctl.minDistance = this.R * .7; this.ctl.maxDistance = d * 2.4; this.ctl.target.copy(this.c);
    const v = keep ? this.cam.position.clone().sub(this.c).normalize() : new THREE.Vector3(...this.m.front).multiplyScalar(.75).add(new THREE.Vector3(...this.m.left).multiplyScalar(.95)).add(new THREE.Vector3(0, .5, 0)).normalize();
    this.cam.position.copy(this.c).addScaledVector(v, d); this.dirty = true;
  }
  tex(img) { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; }
  livery(img) { const o = this.paint.map; this.paint.map = img ? this.tex(img) : this.blank; if (o !== this.blank) o.dispose(); this.dirty = true; }
  guide(cv, on) { if (cv) { if (this.uni.guide.value !== this.blank) this.uni.guide.value.dispose(); this.uni.guide.value = this.tex(cv); } this.uni.showGuide.value = on ? 1 : 0; this.dirty = true; }
  color(c) { this.paint.color.set(c); this.dirty = true; }
}

const Q = 4096;
/** Draws the edges of every panel, with its name turned the way it reads on the car. */
export function drawGuide(cv, m, t) {
  const x = cv.getContext('2d'), N = cv.width, g = m.groups[0], n = g.uv.length / 2, tri = g.idx.length / 3; x.clearRect(0, 0, N, N);
  const id = new Uint32Array(n), seen = new Map(), P = [];
  for (let i = 0; i < n; i++) { const u = Math.round(g.uv[i * 2] * Q), v = Math.round(g.uv[i * 2 + 1] * Q), k = u * 8192 + v; let q = seen.get(k); if (q === undefined) { q = P.length / 2; seen.set(k, q); P.push(u, v); } id[i] = q; }
  const K = P.length / 2, up = new Uint32Array(K).map((_, i) => i), find = a => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; }, E = new Map();
  for (let i = 0; i < g.idx.length; i += 3) { const a = id[g.idx[i]], b = id[g.idx[i + 1]], c = id[g.idx[i + 2]]; if (a === b || b === c || a === c) continue;
    up[find(b)] = find(a); up[find(c)] = find(a);
    for (const [p, q] of [[a, b], [b, c], [c, a]]) { const k = p < q ? p * K + q : q * K + p; E.set(k, (E.get(k) || 0) + 1); } }
  x.strokeStyle = '#ff2d8e'; x.lineWidth = N / 700; x.lineCap = 'round'; x.beginPath(); const z = N / Q;
  for (const [k, c] of E) if (c === 1) { const a = Math.floor(k / K), b = k % K; x.moveTo(P[a * 2] * z, P[a * 2 + 1] * z); x.lineTo(P[b * 2] * z, P[b * 2 + 1] * z); }
  x.stroke();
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
  for (const o of I.values()) { if (o.w < .0035) continue; for (const k of ['c', 'u', 'v', 'n', 'p']) o[k] = o[k].map(q => q / o.w);
    const l = Math.hypot(...o.n) || 1, nn = o.n.map(q => q / l), bone = [...o.b].sort((a, b) => b[1] - a[1])[0][0], flat = Math.abs(nn[1]) > .6, D = flat ? m.front : [0, 1, 0];
    const gx = dot(o.u, D), gy = dot(o.v, D), cr = [o.u[1] * o.v[2] - o.u[2] * o.v[1], o.u[2] * o.v[0] - o.u[0] * o.v[2], o.u[0] * o.v[1] - o.u[1] * o.v[0]];
    // put the label on the panel: centre of the triangle nearest the island's centre
    let best = 9, at = o.c; for (const i of o.t) { const q = [0, 1].map(j => (g.uv[g.idx[i * 3] * 2 + j] + g.uv[g.idx[i * 3 + 1] * 2 + j] + g.uv[g.idx[i * 3 + 2] * 2 + j]) / 3), d = (q[0] - o.c[0]) ** 2 + (q[1] - o.c[1]) ** 2; if (d < best) { best = d; at = q; } }
    const f = dot(nn, m.front), s = dot(nn, m.left), left = dot(o.p, m.left) > 0; let k;
    if (/^bonnet/.test(bone)) k = 'bonnet'; else if (/^boot/.test(bone)) k = 'boot'; else if (/^bumper_f/.test(bone)) k = 'bumper_f'; else if (/^bumper_r/.test(bone)) k = 'bumper_r';
    else if (/^door_(d|p)side_(f|r)/.test(bone)) k = 'door_' + (left ? 'l' : 'r') + (/_r/.test(bone.slice(10)) ? 'r' : '');
    else if (nn[1] > .75) k = Math.abs(dot(o.p, m.front)) < 1.1 && o.p[1] > .9 ? 'roof' : 'top'; else if (nn[1] < -.7) k = 'under'; else if (Math.abs(f) > Math.abs(s)) k = f > 0 ? 'frontp' : 'rear'; else k = s > 0 ? 'left' : 'right';
    out.push({ k, w: o.w, bone, at, angle: Math.atan2(gx, -gy), mirror: dot(cr, nn) > 0, flat }); }
  x.textAlign = 'center'; x.lineJoin = 'round';
  for (const o of out) { const s = Math.min(Math.max(Math.sqrt(o.w) * N * .1, 16), 60); x.save(); x.translate(o.at[0] * N, o.at[1] * N); x.rotate(o.angle); if (o.mirror) x.scale(-1, 1);
    const put = (a, y, z) => { x.font = `600 ${z}px Barlow, "Segoe UI", sans-serif`; x.lineWidth = z / 4; x.strokeStyle = '#10201dcc'; x.strokeText(a, 0, y); x.fillStyle = '#fff'; x.fillText(a, 0, y); };
    put(t.p[o.k], s * .5, s); put('▲ ' + (o.flat ? t.front : t.up), -s * .85, s * .62); x.restore(); }
  return out;
}
