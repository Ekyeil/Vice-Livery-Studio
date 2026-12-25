import { check } from './io.mjs';
import { raster, uvRaster, coverage } from './geometry.mjs';

const up = [0,1,0];
const unit = v => v.map(x => x / Math.hypot(...v));
const cross = ([a,b,c],[x,y,z]) => [b*z-c*y, c*x-a*z, a*y-b*x];
export const dot = (v, axis, i = 0) => v[i]*axis[0]+v[i+1]*axis[1]+v[i+2]*axis[2];

export function camera({ front, left }, view) {
  const directions = {
    left, right: left.map(x => -x), front, rear: front.map(x => -x), top: up,
    'three-quarter': front.map((x,i) => .75*x + .95*left[i] + .5*up[i]),
    chase: front.map((x,i) => -x + .32*up[i])
  };
  check(Object.hasOwn(directions, view), 'UNKNOWN_VIEW', String(view));
  const eye = unit(directions[view]);
  const right = unit(cross(view === 'top' ? front : up, eye));
  return { eye, right, down: cross(right, eye) };
}

export function bounds(groups, { right, down }, triangles) {
  let x = Infinity, y = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const g of groups) {
    for (let i = 0; i < g.idx.length; i++) {
      if (triangles && !triangles.has(Math.floor(i/3))) continue;
      const offset = 3*g.idx[i];
      const u = dot(g.pos,right,offset), v = dot(g.pos,down,offset);
      x = Math.min(x,u); maxX = Math.max(maxX,u);
      y = Math.min(y,v); maxY = Math.max(maxY,v);
    }
  }
  check(maxX > x && maxY > y, 'EMPTY_VIEW', 'No projected area in this view');
  return { x, y, width: maxX-x, height: maxY-y };
}

export function project(g, { right, down, eye }, { x, y }, scale) {
  const z = new Float64Array(g.pos.length/3), xy = new Float64Array(2*z.length);
  for (let i = 0; i < z.length; i++) {
    xy[2*i] = (dot(g.pos,right,3*i)-x)*scale;
    xy[2*i+1] = (dot(g.pos,down,3*i)-y)*scale;
    z[i] = dot(g.pos,eye,3*i);
  }
  return { xy, z };
}

export function select(model, names) {
  if (!names?.length) return null;
  check(model, 'FLAT_ONLY');
  const triangles = new Set();
  for (const name of names) {
    const matches = model.panels.filter(p => p.id === name || p.k === name || (name && p.bone === name));
    check(matches.length, 'MISSING_PANEL', String(name));
    for (const panel of matches) for (const t of panel.triangles) triangles.add(t);
  }
  return triangles;
}

// Inverse-map a destination sample to the artwork and composite straight RGBA.
export function stamp(target, image, { center = [.5,.5], scale = 1, rotation = 0, opacity = 1 }, box) {
  check(Array.isArray(center) && center.length === 2 && [...center,scale,rotation,opacity].every(Number.isFinite)
    && scale > 0 && opacity >= 0 && opacity <= 1, 'BAD_TRANSFORM');
  const angle = rotation*Math.PI/180, ratio = image.width/(scale*box.width);
  const cos = Math.cos(angle)*ratio, sin = Math.sin(angle)*ratio;
  const cx = box.x+center[0]*box.width, cy = box.y+center[1]*box.height;
  const dst = target.data, src = image.data;
  return (pixel, x, y) => {
    const u = Math.floor((x-cx)*cos+(y-cy)*sin+image.width/2);
    const v = Math.floor((y-cy)*cos-(x-cx)*sin+image.height/2);
    if (u < 0 || u >= image.width || v < 0 || v >= image.height) return false;
    const i = (v*image.width+u)*4, j = pixel*4, alpha = opacity*src[i+3]/255;
    if (!alpha) return false;
    const base = (1-alpha)*dst[j+3]/255, combined = alpha+base;
    for (let c = 0; c < 3; c++) dst[j+c] = Math.round((src[i+c]*alpha+dst[j+c]*base)/combined);
    dst[j+3] = Math.round(combined*255);
    return true;
  };
}

export function bake(target, model, image, options) {
  check(model, 'FLAT_ONLY');
  const body = model.groups[0], axes = camera(model, options.view || 'left');
  const box = bounds([body], axes), chosen = select(model, options.panels);
  const draw = stamp(target, image, options, box);
  const scale = 2048 / Math.max(box.width, box.height);
  const w = Math.ceil(box.width*scale), h = Math.ceil(box.height*scale);
  const depth = new Float32Array(w*h).fill(-Infinity);
  // Include windows and trim in the visibility pass, even with a panel filter.
  for (const group of model.groups) {
    const { xy, z } = project(group, axes, box, scale);
    raster(group, xy, w, h, (p,t,a,b,c,i,j,k) => {
      depth[p] = Math.max(depth[p], i*z[a]+j*z[b]+k*z[c]);
    });
  }
  const { width, height } = target;
  const { owner, shared, overlapPixels } = coverage(model, width, height);
  const { eye, right, down } = axes;
  const painted = new Uint8Array(width*height);
  let pixels = 0, visible = 0, sharedPixels = 0;
  uvRaster(model,width,height,(p,t,a,b,c,i,j,k) => {
    if (painted[p] || (chosen && !chosen.has(t))) return;
    const sample = (v,axis) => i*dot(v,axis,3*a)+j*dot(v,axis,3*b)+k*dot(v,axis,3*c);
    if (sample(body.nor,eye) <= 0) return;
    const x = sample(body.pos,right), y = sample(body.pos,down);
    const col = Math.min(w-1,Math.max(0,Math.floor((x-box.x)*scale)));
    const row = Math.min(h-1,Math.max(0,Math.floor((y-box.y)*scale)));
    if (sample(body.pos,eye) < depth[row*w+col]-2/scale) return;
    visible++;
    if (draw(p,x,y)) {
      painted[p] = 1;
      pixels++;
      if (owner[p] === -2) sharedPixels++;
    }
  });
  const warnings = [];
  if (!pixels) warnings.push({ code: 'NO_COVERAGE' });
  if (overlapPixels) warnings.push({ code: 'SHARED_UV', panels: [...shared], sharedPixels });
  const mirrored = model.panels.filter(p => p.mirror && (!chosen || p.triangles.some(t => chosen.has(t))));
  if (mirrored.length) warnings.push({ code: 'MIRRORED_UV', panels: mirrored.map(p => p.id) });
  return { pixels, visible, overlapPixels, sharedPixels, warnings };
}
