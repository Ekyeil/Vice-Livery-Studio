import path from 'node:path';
import { parse, panels } from '../ui/geometry.mjs';
import { canvas, writeJSON, writePNG } from './io.mjs';

export function geometry(bytes) {
  if (!bytes) return null;
  const m = parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  if (!m.groups[0].idx.length) return null;
  m.panels = panels(m);
  return m;
}

// Half-open edges assign samples on a common edge to exactly one triangle.
export function raster(group, xy, width, height, visit) {
  const edge = (x, y) => y > 0 || (y === 0 && x < 0);
  for (let i = 0; i < group.idx.length; i += 3) {
    const a = group.idx[i], b = group.idx[i + 1], c = group.idx[i + 2];
    const ax = xy[a*2], ay = xy[a*2+1], bx = xy[b*2], by = xy[b*2+1], cx = xy[c*2], cy = xy[c*2+1];
    const dx = bx-ax, dy = by-ay, ex = cx-ax, ey = cy-ay;
    const area = dx*ey - dy*ex;
    if (!area) continue;
    const sign = Math.sign(area);
    const ab = edge(dx*sign, dy*sign), ca = edge(-ex*sign, -ey*sign);
    const bc = edge((cx-bx)*sign, (cy-by)*sign);
    const left = Math.max(0, Math.floor(Math.min(ax,bx,cx)));
    const top = Math.max(0, Math.floor(Math.min(ay,by,cy)));
    const right = Math.min(width, Math.ceil(Math.max(ax,bx,cx)));
    const bottom = Math.min(height, Math.ceil(Math.max(ay,by,cy)));
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const u = x+.5-ax, v = y+.5-ay;
        const wB = (u*ey-v*ex)/area, wC = (v*dx-u*dy)/area;
        const wA = ((cx-bx)*(y+.5-by)-(cy-by)*(x+.5-bx))/area;
        if (wA < 0 || wB < 0 || wC < 0 || (!wA && !bc) || (!wB && !ca) || (!wC && !ab)) continue;
        visit(y*width+x, i/3, a,b,c, wA,wB,wC);
      }
    }
  }
}

export function uvRaster(model, width, height, visit) {
  const group = model.groups[0];
  const xy = group.uv.map((v,i) => v * (i%2 ? height : width));
  raster(group, xy, width, height, visit);
}

export function coverage(model, width, height) {
  const owner = new Int32Array(width * height).fill(-1);
  const shared = new Set();
  const ids = new Int32Array(model.groups[0].idx.length / 3);
  model.panels.forEach((panel,i) => {
    for (const triangle of panel.triangles) ids[triangle] = i;
  });
  let overlapPixels = 0;
  uvRaster(model, width, height, (pixel, triangle) => {
    const previous = owner[pixel];
    if (previous !== -1) {
      if (previous >= 0) {
        shared.add(model.panels[previous].id);
        overlapPixels++;
      }
      shared.add(model.panels[ids[triangle]].id);
      owner[pixel] = -2;
    } else owner[pixel] = ids[triangle];
  });
  return { owner, overlapPixels, shared };
}

export function guide(slot, model, dir) {
  const { width, height } = slot;
  const meta = { schemaVersion: 1, ...slot, flatOnly: !model, origin: 'top-left',
    axes: { u: 'right', v: 'down' }, units: 'normalized', panels: [] };
  let guidePath = null;
  if (model) {
    const image = canvas(width, height);
    const { shared, overlapPixels } = coverage(model, width, height);
    meta.overlapPixels = overlapPixels;
    for (const { id, k, bone, at, mirror, segments, triangles } of model.panels) {
      const uv = model.groups[0];
      const faces = triangles.map(t => [0,1,2].map(i => {
        const j = uv.idx[3*t+i]*2;
        return [uv.uv[j], uv.uv[j+1]];
      }));
      meta.panels.push({ id, label: k, bone, at, mirror, shared: shared.has(id), segments, faces });
      for (const [[u,v],[s,t]] of segments) {
        const dx = (s-u)*width, dy = (t-v)*height;
        const steps = Math.max(1, Math.ceil(Math.hypot(dx,dy)));
        for (let i = 0; i <= steps; i++) {
          const x = Math.min(width-1, Math.floor(u*width + dx*i/steps));
          const y = Math.min(height-1, Math.floor(v*height + dy*i/steps));
          if (x >= 0 && y >= 0) image.data.writeUInt32BE(0xff2d8eff, 4*(y*width+x));
        }
      }
    }
    guidePath = writePNG(path.join(dir, '_guide.png'), image);
  }
  const sidecar = writeJSON(path.join(dir, '_guide.json'), meta);
  return { guidePath, sidecar, flatOnly: !model };
}
