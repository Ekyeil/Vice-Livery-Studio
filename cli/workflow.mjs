import path from 'node:path';
import { availability, mysteryShop } from '../ui/shops.mjs';
import { check, encode, readPNG, save } from './io.mjs';
import { guide } from './geometry.mjs';
import { bake } from './projection.mjs';
import { openProject } from './project.mjs';
import { batch, review } from './batch.mjs';
import { applyTheme } from './theme.mjs';
import { operate, plan } from './install.mjs';
import { revision } from './validate.mjs';

export const commands = ['list','extract','bake','flatten','render','validate','batch','theme',
  'plan','apply','status','rollback'];

function checkEdition(slot, edition, native) {
  const catalogue = () => native('list', { vehicle: slot.vehicleId }).results;
  const offer = slot.offer ?? catalogue().find(item => item.resourceId === slot.resourceId)?.offer;
  check(offer, 'UNKNOWN_RESOURCE');
  if (edition === 'ultimate' || availability(offer) !== 'ultimate') return;
  const alternatives = catalogue().filter(row => row.vehicleId && row.vehicleId === slot.vehicleId &&
    availability(row.offer) === 'standard' && row.diffuseKey !== slot.diffuseKey);
  check(false, 'ULTIMATE_ONLY', 'Render the artwork on a Standard slot of this vehicle before planning.',
    { resourceId: slot.resourceId, alternatives: alternatives.map(({ resourceId, kind, names }) =>
      ({ resourceId, kind, names })) });
}

export function execute(command, options, store, native) {
  const edition = options.edition ?? 'standard';
  check(['standard','ultimate'].includes(edition),'INVALID_EDITION');
  check(commands.includes(command),'UNKNOWN_COMMAND',commands.join(', '));
  if (command === 'render' && options.output && !options.out) {
    options.out = path.dirname(options.output);
  }
  if (['extract','bake','flatten','render','batch','theme'].includes(command)) {
    check(typeof options.out === 'string' && options.out, 'MISSING_OUTPUT', 'Set out to the output folder');
  }
  if (command === 'list') {
    const list = native('list',options);
    const results = list.results.map(row => ({ ...row, editionAccess: availability(row.offer) }));
    if (edition === 'standard' && options.offered) {
      list.results = results.filter(row => row.editionAccess !== 'ultimate' && options.workshop !== mysteryShop);
    } else list.results = results;
    return list;
  }
  if (['apply','status','rollback'].includes(command)) {
    return operate(store,command,options.operationId,op => {
      const current = native('plan',{ resourceId: op.resourceId });
      checkEdition(current.slot, options.edition ?? op.dependencies.edition ?? 'standard', native);
      check(current.root === op.root && current.dependencies.vodka &&
        current.dependencies.game === op.dependencies.game &&
        current.dependencies.gameBuild === op.dependencies.gameBuild,
        'DEPENDENCIES_CHANGED','Recheck game and VODKA folders and game build');
    });
  }
  if (command === 'theme') {
    return applyTheme(resourceId => native('preview',{ resourceId }),options);
  }
  if (['render','validate'].includes(command)) {
    check(Boolean(options.png) !== Boolean(options.project), 'ONE_INPUT_REQUIRED', 'Pass png or project');
  }
  const resourceId = options.resourceId || (options.project && openProject(options.project).resourceId);
  check(resourceId,'MISSING_RESOURCE','Pass resourceId from list or a project');
  const action = ['extract','plan'].includes(command) ? command : 'preview';
  const context = native(action,{ resourceId });
  context.store = store;
  context.colorize = (input,look) => native('colorize',{ resourceId,look },input);
  const { slot,model,stock,warnings } = context;
  const meta = { resourceId,warnings,flatOnly: !model };
  if (command === 'plan') {
    checkEdition(slot, edition, native);
    context.dependencies.edition = edition;
    return plan(context,options.revisionId,(bytes,stage) => {
      const built = native('build',{ resourceId },bytes,stage);
      check(built.slot.gameBuild === slot.gameBuild,'DEPENDENCIES_CHANGED');
    });
  }
  if (command === 'extract') {
    const png = save(path.join(options.out,'stock.png'),stock);
    return { ...meta,slot,png,...guide(slot,model,options.out) };
  }
  if (command === 'bake') {
    check(slot.kind === 'image','IMAGE_SLOT_REQUIRED');
    const image = readPNG(options.png);
    check(image.width === slot.width && image.height === slot.height,'SIZE_MISMATCH');
    const coverage = bake(image,model,readPNG(options.decal),options);
    const bytes = encode(image);
    const png = save(path.join(options.out,'baked.png'),bytes);
    return { ...meta,coverage,png,revisionId: revision(resourceId,bytes) };
  }
  if (command === 'render' && options.convertToDesign) {
    check(slot.kind === 'design' && slot.looks, 'DESIGN_SLOT_REQUIRED');
    context.convert = bytes => native('convert',{ resourceId,look: options.look },bytes);
    warnings.push({ code: 'LIMITED_PALETTE', look: options.look ?? 0 });
  }
  if (command === 'batch') return { ...meta,...batch(context,options) };
  if (command === 'flatten') check(options.project,'MISSING_PROJECT');
  return { ...meta,...review(context,options,command === 'render') };
}
