import fs from 'node:fs';
import path from 'node:path';
import { canvas, check, digest, encode, failure, readPNG, save, writeJSON, writePNG } from './io.mjs';
import { flatten } from './project.mjs';
import { render } from './render.mjs';
import { validate, revision } from './validate.mjs';

function location(store, id) {
  check(/^[0-9a-f]{64}$/.test(id), 'INVALID_REVISION');
  return path.join(store,'revisions',id+'.png');
}

export function selected(store, resourceId, revisionId) {
  const bytes = fs.readFileSync(location(store,revisionId));
  check(revision(resourceId,bytes) === revisionId, 'REVISION_MISMATCH',
    'Revision changed or belongs to another resource');
  return bytes;
}

export function review(context, options, preview = true) {
  const { slot, model, store } = context;
  const project = options.project && flatten(slot,model,options.project,options.edit);
  const source = project ? encode(project.image) : fs.readFileSync(options.png);
  const bytes = context.convert ? context.convert(source) : source;
  const { report, image } = validate(slot,model,bytes,options);
  const { revisionId } = report;
  const result = { revisionId, validation: report, layers: project?.reports };
  if (context.convert) result.png = save(path.join(options.out,'zones.png'),bytes);
  else if (project && options.out) result.png = save(path.join(options.out,'flattened.png'),bytes);
  if (!preview || !report.valid) return result;
  let art = image;
  if (slot.kind === 'design' && slot.looks) {
    art = context.colorize(bytes,options.look);
    result.look = options.look ?? 0;
  } else if (slot.kind === 'design') {
    result.preview = render(null,image,revisionId,options);
    result.preview.rawZones = true;
  } else if (!slot.maskKey || slot.maskMatches === false) {
    for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
  }
  result.preview ??= render(model,art,revisionId,options);
  if (options.output) result.output = Object.values(result.preview.files)[0];
  result.revisionPath = save(location(store,revisionId),bytes);
  return result;
}

function contact(items, out) {
  const files = items.flatMap(item => item.preview ? [Object.values(item.preview.files)[0]] : []);
  if (!files.length) return;
  const columns = Math.min(4,files.length);
  const sheet = canvas(columns*320, Math.ceil(files.length/columns)*180);
  files.forEach((file,index) => {
    const { width,height,data } = readPNG(file);
    const ratio = Math.max(width/320,height/180);
    const left = index%columns*320+Math.floor((320-width/ratio)/2);
    const top = Math.floor(index/columns)*180+Math.floor((180-height/ratio)/2);
    for (let y = 0; y < height/ratio; y++) {
      for (let x = 0; x < width/ratio; x++) {
        const p = (Math.floor(y*ratio)*width+Math.floor(x*ratio))*4;
        sheet.data.writeUInt32BE(data.readUInt32BE(p), ((top+y)*sheet.width+left+x)*4);
      }
    }
  });
  return writePNG(path.join(out,'contact.png'),sheet);
}

export function batch(context, options) {
  const { candidates, out, paint, views, size, protected: regions } = options;
  check(Array.isArray(candidates) && candidates.length, 'NO_CANDIDATES');
  const seen = new Set();
  const items = candidates.map(({name,png,project}) => {
    try {
      check(typeof name === 'string' && name && !seen.has(name), 'INVALID_NAME');
      seen.add(name);
      check(Boolean(png) !== Boolean(project), 'ONE_INPUT_REQUIRED', 'Pass png or project');
      const dir = path.join(out,digest(Buffer.from(name)));
      const result = review(context,{ png,project,paint,views,size,protected: regions,out: dir,
        overlay: options.overlay && path.join(dir,'overlay.png') });
      return { name,...result };
    } catch (error) {
      return { name,error: failure(error) };
    }
  });
  const result = { schemaVersion: 1, resourceId: context.slot.resourceId, items,
    contactSheet: contact(items,out) };
  return { ...result, manifest: writeJSON(path.join(out,'manifest.json'),result) };
}
