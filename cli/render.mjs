import path from 'node:path';
import { canvas, check, writePNG } from './io.mjs';
import { raster } from './geometry.mjs';
import { camera, project, bounds, dot } from './projection.mjs';

const presets = ['left','right','front','rear','top','three-quarter','chase'];

// The game stores wheels separately. Approximate them as in Viewer.show().
function wheels(model) {
  const tyre = { pos: [], nor: [], idx: [], color: [29,30,31] };
  const rim = { pos: [], nor: [], idx: [], color: [176,179,181] };
  let minY = Infinity;
  for (const group of model.groups) {
    for (let i = 1; i < group.pos.length; i += 3) minY = Math.min(minY,group.pos[i]);
  }
  for (const [name,x,y,z] of model.wheels) {
    if (!/^wheel_[lr][fmr]\d?$/.test(name)) continue;
    const radius = Math.min(Math.max(y > .15 ? y : y-minY+.14,.24),.62);
    for (const group of [tyre,rim]) {
      const r = radius*(group === tyre ? 1 : .66), half = group === tyre ? .12 : .125;
      const base = group.pos.length/3;
      for (const sign of [-1,1]) {
        const center = [x,y,z].map((q,j) => q+sign*half*model.left[j]);
        const start = group.pos.length/3;
        group.pos.push(...center);
        group.nor.push(...model.left.map(v => sign*v));
        for (let i = 0; i < 40; i++) {
          const angle = i*Math.PI/20;
          const offset = model.front.map((v,j) => v*Math.cos(angle)+(j === 1 ? Math.sin(angle) : 0));
          group.pos.push(...center.map((v,j) => v+r*offset[j]));
          group.nor.push(...model.left.map(v => sign*v));
          const a = start+1+i, b = start+1+(i+1)%40;
          group.idx.push(start,a,b);
          if (start !== base) group.idx.push(a,b,a-41, b,b-41,a-41);
        }
      }
    }
  }
  return [tyre,rim];
}

function frame(groups, axes, art, paint, width, height) {
  const box = bounds(groups,axes);
  const scale = .91*Math.min(width/box.width,height/box.height);
  box.x -= (width/scale-box.width)/2;
  box.y -= (height/scale-box.height)/2;
  const result = canvas(width,height), depth = new Float64Array(width*height).fill(-Infinity);
  result.data.fill(Buffer.from([226,230,234,255]));
  const sun = [.36,.81,.46];
  for (const [index,g] of groups.entries()) {
    const { xy, z } = project(g,axes,box,scale);
    const base = g.color || [paint,[25,27,29],[46,64,77]][index];
    const light = z.map((_,i) => .69+.45*Math.max(0,dot(g.nor,sun,3*i))
      +.09*Math.max(0,dot(g.nor,axes.eye,3*i)));
    raster(g,xy,width,height,(pixel,t,a,b,c,i,j,k) => {
      const distance = i*z[a]+j*z[b]+k*z[c];
      if (distance <= depth[pixel]) return;
      depth[pixel] = distance;
      let texel = 0, alpha = 0;
      if (!index) {
        const u = i*g.uv[2*a]+j*g.uv[2*b]+k*g.uv[2*c];
        const v = i*g.uv[2*a+1]+j*g.uv[2*b+1]+k*g.uv[2*c+1];
        const col = Math.max(0,Math.min(art.width-1,Math.floor(u*art.width)));
        const row = Math.max(0,Math.min(art.height-1,Math.floor(v*art.height)));
        texel = 4*(row*art.width+col);
        alpha = art.data[texel+3]/255;
      }
      const shade = i*light[a]+j*light[b]+k*light[c];
      for (let channel = 0; channel < 3; channel++) {
        const color = base[channel]*(1-alpha)+art.data[texel+channel]*alpha;
        result.data[pixel*4+channel] = Math.min(255, Math.round(shade*color));
      }
    });
  }
  return result;
}

export function render(model, art, revisionId, options) {
  const { views = presets, paint = '#9aa3a6', size = [1280,720], out } = options;
  check(/^#[a-f0-9]{6}$/i.test(paint), 'INVALID_PAINT');
  check(Array.isArray(views) && views.length && views.every(v => presets.includes(v)), 'UNKNOWN_VIEW');
  check(Array.isArray(size) && size.length === 2, 'INVALID_SIZE');
  check(!options.output || !model || views.length === 1, 'ONE_VIEW_REQUIRED', 'Choose a single view for output');
  const rgb = Buffer.from(paint.slice(1),'hex'), files = {};
  if (!model) {
    files.flat = writePNG(options.output || path.join(out,'flat.png'), art);
  } else {
    const groups = [...model.groups, ...wheels(model)];
    for (const view of views) {
      const image = frame(groups, camera(model,view), art, rgb, ...size);
      files[view] = writePNG(options.output || path.join(out,view+'.png'), image);
    }
  }
  return { revisionId, paint, size: model ? size : [art.width,art.height], flatOnly: !model, files };
}
