import path from 'node:path';
import { canvas, check, readJSON, readPNG, writeJSON } from './io.mjs';
import { uvRaster } from './geometry.mjs';
import { bake, select, stamp } from './projection.mjs';

export function openProject(file) {
  const project = readJSON(file);
  check(project.schemaVersion === 1 && project.resourceId && Array.isArray(project.layers),
    'INVALID_PROJECT', 'Expected a version 1 project with a resourceId and layers');
  const ids = new Set();
  for (const { id } of project.layers) {
    check(typeof id === 'string' && id && !ids.has(id), 'INVALID_LAYER_ID', String(id));
    ids.add(id);
  }
  return project;
}

function composite(target, model, source, layer) {
  if (layer.view) return bake(target, model, source, layer);
  const { width, height } = target;
  const draw = stamp(target, source, layer, { x: 0, y: 0, width, height });
  const triangles = select(model, layer.panels);
  let mask;
  if (triangles) {
    mask = new Uint8Array(width*height);
    uvRaster(model, width, height, (pixel,t) => {
      if (triangles.has(t)) mask[pixel] = 1;
    });
  }
  let pixels = 0;
  for (let p = 0; p < width*height; p++) {
    if (mask && !mask[p]) continue;
    if (draw(p, p%width+.5, Math.floor(p/width)+.5)) pixels++;
  }
  return { pixels, warnings: pixels ? [] : [{ code: 'NO_COVERAGE' }] };
}

export function flatten(slot, model, file, edit) {
  const project = openProject(file);
  check(project.resourceId === slot.resourceId, 'RESOURCE_MISMATCH', project.resourceId);
  check(project.width === slot.width && project.height === slot.height, 'CANVAS_MISMATCH',
    'Expected ' + slot.width + 'x' + slot.height);
  if (edit) {
    const layer = project.layers.find(item => item.id === edit.id);
    check(layer && edit.patch && !Object.hasOwn(edit.patch, 'id'), 'INVALID_EDIT', String(edit.id));
    Object.assign(layer, edit.patch);
  }
  const image = canvas(project.width, project.height), reports = [];
  for (const layer of project.layers) {
    if (layer.visible === false) continue;
    try {
      check(typeof layer.path === 'string' && layer.path, 'MISSING_ASSET');
      const source = readPNG(path.resolve(path.dirname(file),layer.path));
      reports.push({ id: layer.id, ...composite(image, model, source, layer) });
    } catch (error) {
      check(false, error.code || 'LAYER_ERROR', layer.id + ' (' + layer.path + '): ' + error.message,
        { layerId: layer.id, path: layer.path });
    }
  }
  if (edit) writeJSON(file, project);
  return { image, reports };
}
