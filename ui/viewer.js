import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

import { T } from './i18n.js';
import { panels } from './geometry.mjs';
export { parse } from './geometry.mjs';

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

export function drawGuide(cv, m, t) {
  const x = cv.getContext('2d'), N = cv.width, H = cv.height;
  x.clearRect(0, 0, N, H);
  x.strokeStyle = '#ff2d8e'; x.lineWidth = N / 700; x.lineCap = 'round'; x.beginPath();
  const islands = panels(m);
  for (const panel of islands) {
    for (const [a, b] of panel.segments) {
      x.moveTo(a[0] * N, a[1] * H);
      x.lineTo(b[0] * N, b[1] * H);
    }
  }
  x.stroke();
  const out = islands.filter(o => o.w >= .0035);
  x.textAlign = 'center'; x.lineJoin = 'round';
  for (const o of out) { const s = Math.min(Math.max(Math.sqrt(o.w) * N * .1, 16), 60); x.save(); x.translate(o.at[0] * N, o.at[1] * H); x.rotate(o.angle); if (o.mirror) x.scale(-1, 1);
    const put = (a, y, z) => { x.font = `600 ${z}px Barlow, "Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", "Segoe UI", sans-serif`; x.lineWidth = z / 4; x.strokeStyle = '#10201dcc'; x.strokeText(a, 0, y); x.fillStyle = '#fff'; x.fillText(a, 0, y); };
    put(t.p[o.k] || T.en.p[o.k] || o.bone || o.id, s * .5, s); put('▲ ' + (o.flat ? t.front : t.up), -s * .85, s * .62); x.restore(); }
  return out;
}
