import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { geometry, coverage } from '../geometry.mjs';
import { canvas, encode, readJSON, readPNG, save, writeJSON, writePNG } from '../io.mjs';
import { execute } from '../workflow.mjs';
import { selected } from '../batch.mjs';

// Two neighbouring side panels in the same binary layout as mesh::export.
// The second panel's texture coordinates run backwards, with a gap between islands.
function mesh(length, overlap = false, occluded = false) {
  const chunks = [];
  let offset = 0;
  function put(array) {
    const start = offset;
    const bytes = Buffer.from(array.buffer);
    offset += bytes.length;
    chunks.push(bytes);
    return [start,array.length];
  }
  function group(pos,uv,idx) {
    return { pos: put(new Float32Array(pos)),
      nor: put(new Float32Array(pos.map((_,i) => i%3 ? 0 : -1))),
      uv: put(new Float32Array(uv)), bone: put(new Uint16Array(uv.length/2)),
      idx: put(new Uint32Array(idx)) };
  }
  const face = (x,a,b) => [x,a,1, x,b,1, x,a,0, x,b,0];
  const left = [0,0,.375,0,0,1,.375,1];
  const right = overlap ? left : [1,0,.625,0,1,1,.625,1];
  const body = group([...face(-1,length,0),...face(-1,0,-length)],
    [...left,...right],[0,1,2,1,2,3,4,5,6,5,6,7]);
  const trim = occluded ? group(face(-1.2,length,0),[],[0,1,2,1,2,3]) :
    group([-1,0,0, 1,0,0, 1,0,1],[],[0,1,2]);
  const header = JSON.stringify({ groups: [body,trim,group([],[],[])],bones: [''],wheels: [] });
  const padded = Buffer.from(header.padEnd(Math.ceil(header.length/4)*4));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(padded.length);
  return geometry(Buffer.concat([size,padded,...chunks]));
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'vice-test-'));
  t.after(() => fs.rmSync(dir,{ recursive: true,force: true }));
  const file = name => path.join(dir,name);
  const stock = encode(canvas(32,16));
  const native = (action,{resourceId}) => ({
    slot: { resourceId,vehicleId: resourceId[0],kind: 'image',diffuseKey: 'A',maskKey: 'B',width: 32,height: 16 },
    model: resourceId === 'flat' ? null : mesh(resourceId === 'a' ? 1 : 2,false,resourceId === 'occluded'),
    warnings: [],stock
  });
  const run = (action,options = {}) => execute(action,{ resourceId: 'a',out: dir,...options },dir,native);
  const stripe = canvas(16,8);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) {
    stripe.data.writeUInt32BE(x < 8 ? 0xff0000ff : 0x0000ffff,4*(16*y+x));
  }
  const decal = writePNG(file('decal.png'),stripe);
  return { file,run,dir,decal };
}

test('export, bake across reversed islands, occlusion and stable camera capture',t => {
  const { run,decal,file } = fixture(t);
  const stock = run('extract');
  const meta = readJSON(stock.sidecar);
  assert.equal(meta.panels.length,2);
  assert.equal(meta.panels[0].segments.length,4);
  assert.equal(meta.panels[0].faces.length,2);
  assert.equal(readPNG(stock.guidePath).data[12*4+3],255);
  assert.equal(coverage(mesh(1,true),32,16).overlapPixels,192);
  const baked = run('bake',{ png: stock.png,decal,view: 'left' });
  assert.equal(baked.coverage.pixels,384);
  const pixels = readPNG(baked.png).data;
  assert.equal(pixels.readUInt32BE(4*4),0xff0000ff);
  assert.equal(pixels.readUInt32BE(16*4),0);
  assert.equal(pixels.readUInt32BE(27*4),0x0000ffff);
  const options = { png: baked.png,size: [128,64],views: ['left','right'] };
  const a = run('render',options);
  assert.equal(a.revisionId,baked.revisionId);
  const frame = readPNG(a.preview.files.left);
  const red = 4*(32*128+34), blue = 4*(32*128+95);
  assert.ok(frame.data[red] === 199 && frame.data[red+2] === 0);
  assert.ok(frame.data[blue] === 0 && frame.data[blue+2] === 199);
  const b = run('render',{ ...options,out: file('retry'),views:['left'],output:file('chosen.png') });
  assert.deepEqual(fs.readFileSync(b.output),fs.readFileSync(a.preview.files.left));
  assert.deepEqual(fs.readFileSync(a.preview.files.left),fs.readFileSync(b.preview.files.left));
  const views = run('render',{ png: baked.png, size: [96,64], out: file('all') }).preview.files;
  assert.deepEqual(Object.keys(views),['left','right','front','rear','top','three-quarter','chase']);
  for (const view of Object.values(views)) assert.equal(readPNG(view).height,64);
  const blocked = run('bake',{ png: stock.png,decal,resourceId: 'occluded' });
  assert.equal(blocked.coverage.pixels,192);
  assert.equal(run('extract',{ resourceId: 'flat' }).flatOnly,true);
});

test('structured findings, protected artwork and isolated batch failures',t => {
  const { run,file,dir,decal } = fixture(t);
  const empty = run('extract').png;
  const solid = canvas(32,16);
  solid.data.fill(255);
  const png = writePNG(file('white.png'),solid);
  const codes = options => run('validate',options).validation.findings.map(f => f.code);
  assert.ok(codes({ png: empty }).includes('FULLY_TRANSPARENT'));
  assert.ok(codes({ png: decal }).includes('SIZE_MISMATCH'));
  assert.deepEqual(codes({ png,protected: [[10,0,8,16]],overlay: file('marked.png') }),
    ['OUTSIDE_UV','PROTECTED_CLIPPED']);
  assert.equal(readPNG(file('marked.png')).data.readUInt32BE(16*4),0xff194aff);
  const broken = save(file('broken.png'),'invalid');
  const baked = run('bake',{ png: empty,decal });
  const result = run('batch',{ views: ['left'],size: [80,60],
    candidates: [{ name: 'a',png },{ name: 'bad',png: broken },{ name: 'b',png: baked.png }] });
  const [a,bad,b] = result.items;
  assert.equal(bad.validation.findings[0].code,'PNG_DECODE');
  assert.ok(a.preview && b.preview && a.revisionId !== b.revisionId);
  assert.ok(fs.existsSync(result.contactSheet));
  assert.deepEqual(selected(dir,'a',a.revisionId),fs.readFileSync(png));
  assert.throws(() => selected(dir,'b',a.revisionId),{code:'REVISION_MISMATCH'});
  assert.equal(fs.existsSync(file('mods')),false);
});

test('theme drafts stay independent and layer errors retain the asset identity',t => {
  const { run,file } = fixture(t);
  const theme = writeJSON(file('preset.json'),{schemaVersion: 1,
    layers: [{id:'badge',path:'decal.png',fromNose:.55,scale:.6},
      {id:'number',path:'decal.png',panels:['missing']}],
    vehicles: { b:{badge:{scale:.4}} }});
  const { drafts: [a,b] } = run('theme',{theme,targets:['a','b']});
  assert.ok(a.warnings.some(w => w.code === 'MISSING_PANEL'));
  assert.equal(readJSON(a.project).layers[0].center[0],.55);
  const original = fs.readFileSync(b.project);
  const first = run('render',{project:a.project,views:['left'],size:[96,64]});
  const edit = {id:'badge',patch:{center:[.75,.5]}};
  const second = run('flatten',{project:a.project,edit});
  assert.notEqual(first.revisionId,second.revisionId);
  assert.equal(run('flatten',{project:a.project}).revisionId,second.revisionId);
  assert.deepEqual(fs.readFileSync(b.project),original);
  assert.equal(readJSON(theme).layers[0].fromNose,.55);
  assert.ok(run('render',{resourceId:'b',project:b.project,views:['left'],size:[96,64]}).preview);
  assert.throws(() => run('flatten',{project:a.project,edit:{id:'badge',patch:{path:'oops.png'}}}),
    /badge.*oops.png/);
});

test('design transfer stores the converted mask and previews it with the chosen look', t => {
  const { dir,file } = fixture(t);
  const source = canvas(32,16);
  source.data.fill(255);
  const png = writePNG(file('source.png'),source);
  const mask = canvas(32,16);
  mask.data.fill(Buffer.from([255,128,24,255]));
  const bytes = encode(mask);
  const native = (action, options, input) => {
    if (action === 'preview') return {
      slot: { resourceId: 'design', kind: 'design', looks: 2, width: 32, height: 16 },
      warnings: [],model: null
    };
    assert.equal(options.look,1);
    if (action === 'convert') {
      assert.deepEqual(input,fs.readFileSync(png));
      return bytes;
    }
    assert.equal(action,'colorize');
    assert.deepEqual(input,bytes);
    return source;
  };
  const result = execute('render',{ png,out: dir,resourceId: 'design',look: 1,convertToDesign: true },dir,native);
  assert.equal(result.warnings[0].code,'LIMITED_PALETTE');
  assert.deepEqual(selected(dir,'design',result.revisionId),bytes);
  assert.deepEqual(readPNG(result.preview.files.flat).data,source.data);
});
