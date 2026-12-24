import path from 'node:path';
import { bounds, camera, dot, select } from './projection.mjs';
import { check, digest, failure, readJSON, readPNG, writeJSON } from './io.mjs';
import { coverage } from './geometry.mjs';

function place(model, layer) {
  const { view = 'left', panels, fromNose, center = [.5,.5], scale = 1 } = layer;
  const axes = camera(model,view);
  const chosen = select(model,panels);
  const body = [model.groups[0]];
  const whole = bounds(body,axes), box = chosen ? bounds(body,axes,chosen) : whole;
  let [x,y] = center;
  if (fromNose !== undefined) {
    check(['left','right'].includes(view) && Number.isFinite(fromNose), 'INVALID_FROM_NOSE');
    x = dot(model.front,axes.right) > 0 ? 1-fromNose : fromNose;
  }
  return { ...layer,view,scale: scale*box.width/whole.width,
    center: [(box.x+x*box.width-whole.x)/whole.width,(box.y+y*box.height-whole.y)/whole.height] };
}

function draft(context, theme, source, out) {
  const { model,slot } = context;
  const { resourceId,vehicleId,width,height } = slot;
  const folder = path.resolve(out,digest(Buffer.from(resourceId)));
  const warnings = [], layers = [];
  const { shared } = model ? coverage(model,width,height) : { shared: new Set() };
  for (const original of theme.layers) {
    const layer = { ...original,...theme.vehicles?.[vehicleId]?.[original.id],
      ...theme.resources?.[resourceId]?.[original.id], id: original.id };
    const asset = path.resolve(path.dirname(source),layer.path);
    layer.path = path.relative(folder,asset);
    try {
      check(model,'FLAT_ONLY');
      readPNG(asset);
      const mapped = place(model,layer);
      const relevant = select(model,layer.panels);
      for (const panel of model.panels) {
        if (relevant && !panel.triangles.some(t => relevant.has(t))) continue;
        if (panel.mirror || shared.has(panel.id)) warnings.push({ layerId: layer.id, panel: panel.id,
          code: shared.has(panel.id) ? 'SHARED_UV' : 'MIRRORED_UV' });
      }
      delete mapped.fromNose;
      layers.push(mapped);
    } catch (error) {
      warnings.push({ layerId: layer.id,...failure(error) });
      layers.push({ ...layer,visible: false });
    }
  }
  const project = writeJSON(path.join(folder,'draft.json'),{ schemaVersion: 1,resourceId,width,height,layers });
  return { resourceId,project,warnings };
}

export function applyTheme(load, { theme,targets,out }) {
  const preset = readJSON(theme);
  check(preset.schemaVersion === 1 && Array.isArray(preset.layers), 'INVALID_THEME');
  return { drafts: targets.map(resourceId => {
    try {
      return draft(load(resourceId),preset,theme,out);
    } catch (error) {
      return { resourceId,error: failure(error) };
    }
  }) };
}
