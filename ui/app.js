import { Viewer, parse, drawGuide } from './viewer.js';
import { T, language, displayName, chineseError } from './i18n.js';
import { availability, destinations, sharedKeys, shopType, mysteryShop, colorCount } from './shops.mjs';
const { invoke } = window.__TAURI__.core, { listen } = window.__TAURI__.event, { open } = window.__TAURI__.dialog;
const $ = s => document.getElementById(s), el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k.filter(x => x != null && x !== false)); return e; };
const S = { st: null, cat: [], q: '', scope: 'all', car: null, kind: 'color', liv: null, view: '3d', lines: false, pend: null, model: null, rev: 1, color: '#9aa3a6', hold: false, only: localStorage.only === '1' };
const shops = JSON.parse(localStorage.workshopEditions || '{}');
const standard = () => localStorage.edition !== 'allEditions';
const access = l => availability(l.offer, shops);
const exclusive = l => access(l) === 'ultimate';
const gated = l => standard() && exclusive(l);
const offered = l => l.offer.state > 0 && !gated(l);
const shopName = bit => (L.shops[bit] || t('unknownShop')) + ' (#' + bit + ')';
let L = T.en, lang = 'en', viewer, use = new Map(), token = 0;
const t = (k, v = {}) => (L[k] ?? T.en[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x]);
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ---- names
const nameless = v => !v.id || v.id.startsWith('hash_'), carName = v => !v.id ? t('unknownCar') : nameless(v) ? `${t('unknownVeh')} ${S.cat.filter(nameless).indexOf(v) + 1}` : displayName(v.name, lang) || v.id;
const livName = l => displayName(l.names[0], lang);
function livTitle(l, v = S.car) { if (livName(l)) return livName(l); const same = v.liveries.filter(x => !livName(x) && !x.diffuse === !l.diffuse); return t(l.diffuse ? 'unnamed' : 'unnamedP') + ' ' + (same.indexOf(l) + 1); }
const main = l => l.diffuse || l.mask;
const inst = l => S.st.installed.find(i => i.key === main(l));
const errText = e => { const s = String(e), k = s.match(/err_\w+/); return k && L[k[0]] ? t(k[0]) : lang === 'zh' ? chineseError(s) : s; };
// a design is one mask with several menu entries: each entry becomes a tile with its own starting colours
const spread = l => l.looks.length ? l.looks.map(k => ({ diffuse: '', mask: l.mask, names: k.names, offer: k.offer, colors: k.colors, all: l.looks, edit: {} })) : [l];
const spec = l => l.colors ? l.colors.replace(/[0-9A-F]{6}/g, c => l.edit[c] || c) : '-';
const url = (l, level, stock) => `http://tex.localhost/art/${l.diffuse || '-'}/${l.mask || '-'}/${level}/${stock ? 'stock' : 'now'}/${spec(l)}?v=${stock ? 0 : S.rev}`;

let tt; function toast(msg, bad, act) { const e = $('toast'); e.className = bad ? 'bad' : ''; e.replaceChildren(el('span', { textContent: msg })); if (act) e.append(el('button', { textContent: act[0], onclick: act[1] })); e.hidden = false; clearTimeout(tt); tt = setTimeout(() => e.hidden = true, bad ? 9000 : 6000); }
const guard = f => async (...a) => { try { return await f(...a); } catch (e) { console.error(e); toast(errText(e), true); } };

// ---- list of cars
function matches() {
  const words = fold(S.q).split(/\s+/).filter(Boolean), out = [];
  for (const v of S.cat) {
    if (S.scope === 'mod' && !v.liveries.some(inst)) continue;
    if (!words.length) { out.push({ v }); continue; }
    const name = fold([carName(v), v.name.en, v.name.fr, v.name.zh, v.id].join(' ')), rest = words.filter(w => !name.includes(w));
    if (!rest.length) { out.push({ v, r: 0 }); continue; }
    const hit = v.liveries.filter(l => kept(l) && l.names.some(n => { const s = fold([n.en, n.fr, n.zh].join(' ')); return rest.every(w => s.includes(w)); }));
    if (hit.length) out.push({ v, hit, r: 1 });
  }
  const key = v => carName(v).replace(/^[^\p{L}]+/u, '');
  return out.sort((a, b) => (a.r || 0) - (b.r || 0) || nameless(a.v) - nameless(b.v) || !a.v.id - !b.v.id || key(a.v).localeCompare(key(b.v), lang));
}
function drawCars() {
  const m = matches(), box = $('list');
  box.replaceChildren(...m.map(({ v, hit }) => { const c = v.liveries.filter(l => l.diffuse).length;
    const e = el('div', { className: 'car' + (v.liveries.some(inst) ? ' mod' : ''), title: v.id, onclick: () => pickCar(v, hit?.[0]) }, el('b', { textContent: carName(v) }), el('span', { textContent: c || '' }), hit && el('small', { textContent: hit.map(livName).join(', ') }));
    e.setAttribute('role', 'option'); e.setAttribute('aria-selected', v === S.car); e._v = v; e._h = hit; return e; }));
  if (!m.length) box.append(el('p', { className: 'none', textContent: t(S.scope === 'mod' && !S.q ? 'noMod' : 'noCar') }));
  const n = S.cat.filter(v => v.liveries.some(inst)).length; label('scope', 'all', S.cat.length); label('scope', 'mod', n);
}
function label(seg, k, n) { const b = $(seg).querySelector(`[data-${seg === 'scope' ? 's' : 'k'}="${k}"]`); b.replaceChildren(t({ color: 'images', pattern: 'patterns' }[k] || k), el('i', { textContent: n })); }
const select = (box, a, v) => box.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset[a] === v));

async function pickCar(v, liv) {
  if (S.pend) await drop();
  S.car = v; const has = k => v.liveries.some(l => !l.diffuse === (k === 'pattern'));
  if (liv) S.kind = liv.diffuse ? 'color' : 'pattern'; else if (!has(S.kind)) S.kind = has('color') ? 'color' : 'pattern';
  S.liv = liv || shown()[0];
  $('list').querySelectorAll('.car').forEach(e => e.setAttribute('aria-selected', e._v === v));
  $('car').textContent = carName(v); $('carid').textContent = v.id;
  drawStrip(); drawSide(); showArt(); loadModel(v);
}
async function loadModel(v) {
  const k = ++token; S.model = null; viewer.clear(); viewer.guide(null, false); $('guide').getContext('2d').clearRect(0, 0, 2048, 2048); $('hint').textContent = '';
  S.loadingModel = true; $('busy').hidden = false; $('busy').textContent = t('loadingCar');
  try { const b = await invoke('model', { id: v.id }); if (k !== token) return; const m = parse(b instanceof ArrayBuffer ? b : new Uint8Array(b).buffer);
    if (!m.groups[0].idx.length) throw 'err_model';
    S.loadingModel = false; S.model = m; viewer.show(m); $('busy').hidden = true; await new Promise(r => setTimeout(r, 30)); if (k !== token) return;
    S.labels = drawGuide($('guide'), m, L); viewer.guide($('guide'), S.lines); $('guide').hidden = !S.lines; hint();
  } catch (e) { if (k !== token) return; if (!String(e).includes('err_model')) console.error(e); S.loadingModel = false; $('busy').textContent = t('noModel'); if (S.view === 'flat') $('busy').hidden = true; }
}
const hint = () => { $('hint').textContent = S.view === '3d' ? (S.model ? t('hint3d') : '') : t('hintFlat'); if (!S.model && $('busy').textContent === t('noModel')) $('busy').hidden = S.view === 'flat'; };

// ---- liveries of the car
const eye = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { const i = e.target; eye.unobserve(i); i.onload = () => i.classList.add('on'); i.src = i.dataset.src; } }), { rootMargin: '0px 300px' });
const kept = l => !S.only || offered(l) || inst(l) || (S.pend && l === S.liv);
const shown = () => S.car.liveries.filter(l => !l.diffuse === (S.kind === 'pattern') && kept(l));
function drawStrip() {
  select($('kind'), 'k', S.kind); const all = S.car.liveries.filter(kept), c = all.filter(l => l.diffuse).length; label('kind', 'color', c); label('kind', 'pattern', all.length - c);
  const box = $('strip'), keep = box.scrollLeft;
  box.replaceChildren(...shown().map(l => { const img = el('img', { alt: '' }); img.dataset.src = url(l, 3); eye.observe(img);
    const pic = el('div', { className: 'pic' }, img, inst(l) && el('span', { className: 'tag', textContent: t('mod').replace(/s$/, '') }), (exclusive(l) || l.offer.state < 2) && el('span', { className: 'offer', textContent: t(exclusive(l) ? 'ultimateOnly' : 'tag' + l.offer.state) }));
    const e = el('div', { className: 'liv' + (offered(l) ? '' : ' off'), title: livTitle(l), onclick: () => pickLiv(l) }, pic, el('p', { textContent: livTitle(l) })); e._l = l; e.setAttribute('role', 'option'); e.setAttribute('aria-selected', l === S.liv); return e; }));
  if (!shown().length) box.append(el('p', { className: 'none', textContent: t('noLiv') }));
  box.scrollLeft = keep; box.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
async function pickLiv(l) { if (!l || l === S.liv) return; if (S.pend) await drop(); S.liv = l; $('strip').querySelectorAll('.liv').forEach(e => { e.setAttribute('aria-selected', e._l === l); if (e._l === l) e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }); drawSide(); showArt(); }

// ---- picture on the car and on the flat sheet
let artN = 0;
async function showArt() {
  const l = S.liv, k = ++artN; if (!l) { viewer.livery(null); $('art').removeAttribute('src'); return; }
  const src = S.pend && !S.hold ? `http://tex.localhost/pending/${spec(l)}?v=${S.pend.n}` : url(l, 0, S.hold);
  try { const b = await (await fetch(src)).blob(); if (!b.type.startsWith('image')) throw await b.text(); const im = await createImageBitmap(b, { premultiplyAlpha: 'none' }); if (k !== artN) return;
    viewer.livery(im); const o = $('art').src; $('art').src = URL.createObjectURL(b); if (o.startsWith('blob:')) URL.revokeObjectURL(o);
  } catch (e) { if (k === artN) { viewer.livery(null); toast(errText(e), true); } }
}

// ---- right side
const PAINT = ['#9aa3a6', '#f2f2ee', '#17191b', '#b3171f', '#1c4fa1', '#e8b21c'];
function setPaint(c) { S.color = c; viewer.color(c); $('sheet').style.background = c; localStorage.paint = c; }
function drawSide() {
  const l = S.liv, box = $('side'); if (!l) { box.replaceChildren(); return; }
  const i = inst(l), p = S.pend, k = [el('h2', { textContent: livTitle(l) })], btn = (key, cls, f, off) => el('button', { textContent: t(key), className: cls, onclick: f, disabled: !!off }), acts = el('div', { className: 'acts' });
  if (p) {
    if (p.source) {
      k.push(el('p', { textContent: t('redirected', { from: livTitle(p.source), to: livTitle(l) }) }));
      k.push(destinationNote(l));
    }
    k.push(el('p', { className: 'state on', textContent: t('pending') }), el('p', { textContent: p.file }));
    const v = { w: p.w, h: p.h, W: p.needW, H: p.needH };
    if (Math.abs(p.w / p.h - p.needW / p.needH) > .01) k.push(el('p', { className: 'warn', textContent: t('ratio', v) })); else if (p.w !== p.needW) k.push(el('p', { textContent: t('resized', v) }));
    if (p.clear > .001 && l.diffuse) k.push(el('p', { textContent: t(l.mask ? 'clear' : 'clearNo') }));
    const hold = btn('hold', 'hold', null), set = h => () => { if (S.hold !== h) { S.hold = h; showArt(); } };
    hold.onpointerdown = e => { hold.setPointerCapture(e.pointerId); set(true)(); }; hold.onpointerup = hold.onpointercancel = hold.onblur = set(false); hold.onkeydown = e => { if (e.key === ' ' && !e.repeat) set(true)(); }; hold.onkeyup = set(false);
    if (!gated(l)) acts.append(btn('install', 'cut', install, !S.st.vodkaOk));
    acts.append(hold, btn('cancel', 'quiet', drop));
    k.push(acts);
    if (!S.st.vodkaOk) k.push(el('p', { className: 'warn', textContent: t('noVodka') }));
    if (!gated(l)) k.push(el('p', { textContent: t('live') }));
  } else {
    k.push(el('p', { className: 'state' + (i ? ' on' : ''), textContent: t(i ? (i.own ? 'yours' : 'other') : 'orig'), title: i ? i.path : '' }));
    acts.append(btn('extract', 'film', () => extract(false)), btn('replace', 'film', choose)); if (i) acts.append(btn('extractOrig', '', () => extract(true)), btn('restore', '', restore)); k.push(acts);
  }
  if (l.colors && !p?.source) k.push(el('hr'), el('h3', { textContent: t('zones') }), drawZones(l), el('p', { textContent: t('zonesNote') }), el('p', { className: 'warn', textContent: t('patNote') }));
  k.push(el('hr'));
  if (gated(l)) {
    k.push(el('h3', { textContent: t('ultimateOnly') }), el('p', { className: 'warn', textContent: t('unreachable') }));
  } else {
    k.push(el('h3', { textContent: t('offer' + l.offer.state) }), el('p', { textContent: t('offerNote' + l.offer.state) }));
    if (access(l) === 'unknown') k.push(el('p', { className: 'warn', textContent: t('unknownEdition') }));
  }
  if (l.offer.shops.length) k.push(el('p', { textContent: t('shop', { s: l.offer.shops.map(shopName).join(', ') }) }));
  if ((!p || gated(l)) && l.diffuse) {
    const options = redirectOptions(l);
    if (options) k.push(options);
  }
  const twins = (l.all || []).filter(x => x.names.length && x.colors !== l.colors).map(livName);
  if (twins.length) k.push(el('h3', { textContent: t('twins') }), el('ul', {}, ...[...new Set(twins)].map(n => el('li', { textContent: n }))));
  if (l.names.length > 1) k.push(el('h3', { textContent: t('used1') }), el('ul', {}, ...l.names.map(n => el('li', { textContent: displayName(n, lang) || livTitle(l) }))));
  const others = (use.get(main(l)) || []).filter(v => v !== S.car);
  if (others.length) { const n = [...new Set(others.map(carName))]; k.push(el('h3', { textContent: t('also') }), el('p', { textContent: n.slice(0, 5).join(', ') + (n.length > 5 ? ' ' + t('more', { n: n.length - 5 }) : '') })); }
  const pal = el('div', { className: 'paint' }), pick = c => { setPaint(c); mark(); }, free = el('input', { type: 'color', value: S.color, title: t('paint'), oninput: e => pick(e.target.value) });
  for (const c of PAINT) { const b = el('button', { title: c, onclick: () => pick(c) }); b.style.background = c; b.dataset.c = c; pal.append(b); } pal.append(free);
  const mark = () => pal.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === S.color)); mark();
  k.push(el('div', { className: 'push' }), el('h3', { textContent: t('paint') }), pal, el('p', { textContent: t('paintNote') }));
  box.replaceChildren(...k);
}

// the colours a design shows, each one editable in the preview
function drawZones(l) {
  const box = el('div', { className: 'paint zones' });
  const fill = () => { box.replaceChildren(...l.areas.map(([c, share]) => el('input', { type: 'color', value: '#' + (l.edit[c] || c).toLowerCase(), title: t('share', { n: share < .01 ? '< 1' : Math.round(share * 100) }), oninput: e => { l.edit[c] = e.target.value.slice(1).toUpperCase(); recolor(l); reset.hidden = false; } })), reset); reset.hidden = !Object.keys(l.edit).length; };
  const reset = el('button', { className: 'quiet', textContent: t('reset'), onclick: () => { l.edit = {}; fill(); recolor(l); } });
  if (l.areas) fill(); else invoke('design_colors', { m: l.mask, colors: l.colors }).then(a => { l.areas = a; fill(); }).catch(e => toast(errText(e), true));
  return box;
}
let rt; function recolor(l) { clearTimeout(rt); rt = setTimeout(() => { if (l !== S.liv) return; showArt(); const i = [...$('strip').querySelectorAll('.liv')].find(e => e._l === l)?.querySelector('img'); if (i) i.src = url(l, 3); }, 120); }

function destinationNote(target) {
  const shared = sharedKeys(S.cat, target);
  const notes = [target.offer.shops.map(shopName).join(', ')];
  if (target.colors) notes.push(t('limitedPalette', { n: colorCount(target) }));
  if (target.offer.state === 1) notes.push(t('offer1'));
  if (inst(target)) notes.push(t('alreadyModified'));
  if (shared.length) notes.push(t('sharedWarning', { keys: shared.join(', ') }));
  return el('p', { className: notes.length > 1 ? 'warn' : '', textContent: notes.join(' · ') });
}

function redirectOptions(source) {
  const targets = destinations(S.car, source, S.textures, shops);
  if (!targets.length) {
    return access(source) === 'standard' ? null : el('p', { textContent: t('noDestination') });
  }
  const details = el('details', { className: 'redirect', open: gated(source) });
  const picker = el('select', { ariaLabel: t('destination') }, ...targets.map(l =>
    el('option', { textContent: livTitle(l) + ' · ' + main(l).slice(-6) })));
  const note = el('div');
  picker.onchange = () => note.replaceChildren(destinationNote(targets[picker.selectedIndex]));
  picker.onchange();
  details.append(el('summary', { textContent: t('destination') }), picker, note);
  const action = (key, stock) => el('button', {
    textContent: t(key), onclick: () => redirect(source, targets[picker.selectedIndex], stock)
  });
  if (S.pend) details.append(action('movePreview', false));
  else {
    if (inst(source)) details.append(action('moveInstalled', false));
    details.append(action('previewOn', true));
  }
  return details;
}

const withSelection = async f => {
  if (S.busy) return;
  S.busy = true;
  document.body.inert = true;
  try {
    await f();
  } finally {
    document.body.inert = false;
    S.busy = false;
  }
};
const redirect = guard((source, target, stock) => withSelection(async () => {
  const car = S.car;
  if (S.liv !== source || !target) return;
  const path = S.pend?.path || await invoke('extract', {
    d: source.diffuse, m: source.mask, car: carName(car), name: livTitle(source), stock
  });
  const info = await invoke('load_image', {
    path, d: target.diffuse, m: target.mask, palette: target.colors || null
  });
  if (target.colors) target.edit = {};
  S.kind = target.diffuse ? 'color' : 'pattern';
  S.liv = target;
  S.hold = false;
  S.pend = { ...info, path, source, n: Date.now() };
  drawStrip(); drawSide(); showArt();
  $('side').scrollTop = 0;
}));

const extract = guard(async stock => {
  const l = S.liv, f = await invoke('extract', { d: l.diffuse, m: l.mask, car: carName(S.car), name: livTitle(l) + (stock && inst(l) ? ' (' + t('originalSuffix') + ')' : ''), stock });
  if (S.model) { const b = await new Promise(r => $('guide').toBlob(r, 'image/png')); await invoke('save_guide', new Uint8Array(await b.arrayBuffer())); }
  toast(t('extracted', { f: f.split('\\').pop() }), false, [t('open'), () => invoke('reveal', { path: f })]);
});
const choose = guard(async () => { const f = await open({ multiple: false, filters: [{ name: t('imgs'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'tga'] }] }); if (f) await load(f); });
const load = guard(path => withSelection(async () => {
  const l = S.liv, source = S.pend?.source;
  if (!l) return;
  const info = await invoke('load_image', {
    path, d: l.diffuse, m: l.mask, palette: source && l.colors ? l.colors : null
  });
  S.pend = { ...info, path, source, n: Date.now() };
  drawSide();
  showArt();
  $('side').scrollTop = 0;
}));
async function drop() { S.pend = null; S.hold = false; await invoke('cancel_pending'); if (S.liv && !kept(S.liv)) { S.liv = shown()[0]; drawStrip(); } drawSide(); showArt(); }
const changed = st => { S.st = st; S.rev = Date.now(); drawCars(); drawStrip(); drawSide(); showArt(); };
const install = guard(() => withSelection(async () => {
  const l = S.liv;
  if (!l || gated(l)) throw 'err_edition';
  const message = S.pend.source ? t('equip', { name: livTitle(l) }) : t('installed');
  const st = await invoke('install', { vehicle: S.car.id, d: l.diffuse, m: l.mask, standard: standard() });
  S.pend = null;
  S.hold = false;
  changed(st);
  toast(message);
}));
const restore = guard(() => withSelection(async () => { const l = S.liv; changed(await invoke('restore', { d: l.diffuse, m: l.mask })); toast(t('restored')); }));
setInterval(async () => { const before = S.pend; if (!before || S.hold || S.busy) return; try { const p = await invoke('refresh_pending'); if (p && S.pend === before) { S.pend = { ...before, ...p, n: Date.now() }; drawSide(); showArt(); } } catch { /* the editor is still writing */ } }, 1000);

// ---- flat sheet: pan and zoom
const F = { x: 0, y: 0, k: .3 }, place = () => $('sheet').style.transform = `translate(${F.x}px,${F.y}px) scale(${F.k})`;
function fitFlat() { const r = $('mat').getBoundingClientRect(); F.k = Math.min(r.width, r.height) / 2048 * .94; F.x = (r.width - 2048 * F.k) / 2; F.y = (r.height - 2048 * F.k) / 2; place(); }
$('flat').onwheel = e => { e.preventDefault(); const r = $('mat').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, k = Math.min(Math.max(F.k * Math.exp(-e.deltaY * .0015), .08), 6); F.x = x - (x - F.x) * k / F.k; F.y = y - (y - F.y) * k / F.k; F.k = k; place(); };
$('flat').onpointerdown = e => { $('flat').setPointerCapture(e.pointerId); $('flat').classList.add('drag'); }; $('flat').onpointermove = e => { if (e.buttons) { F.x += e.movementX; F.y += e.movementY; place(); } }; $('flat').onpointerup = () => $('flat').classList.remove('drag'); $('flat').ondblclick = fitFlat;
$('art').draggable = false; new ResizeObserver(fitFlat).observe($('mat'));
function setView(v) { S.view = v; select($('view'), 'v', v); $('flat').hidden = v !== 'flat'; $('gl').style.visibility = v === '3d' ? '' : 'hidden'; viewer.off = v !== '3d'; viewer.dirty = true; hint(); }

// ---- wiring
$('q').oninput = e => { S.q = e.target.value; drawCars(); };
$('q').onkeydown = e => { if (e.key === 'Enter') { const f = $('list').querySelector('.car'); f?.click(); } if (e.key === 'Escape') { e.target.value = S.q = ''; drawCars(); } };
$('scope').onclick = e => { const s = e.target.closest('button')?.dataset.s; if (s) { S.scope = s; select($('scope'), 's', s); drawCars(); } };
$('view').onclick = e => { const v = e.target.dataset.v; if (v) setView(v); };
$('kind').onclick = async e => { const k = e.target.closest('button')?.dataset.k; if (!k || k === S.kind) return; if (S.pend) await drop(); S.kind = k; S.liv = shown()[0]; drawStrip(); drawSide(); showArt(); };
$('only').checked = S.only; $('only').onchange = async e => { S.only = e.target.checked; localStorage.only = S.only ? '1' : '0'; if (!S.car) return; if (S.only && S.liv && !kept(S.liv)) { S.liv = null; S.liv = shown()[0]; drawSide(); showArt(); } drawStrip(); };
$('lines').onchange = e => { S.lines = e.target.checked; $('guide').hidden = !S.lines; viewer.guide(null, S.lines); };
$('list').onkeydown = e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const a = [...$('list').querySelectorAll('.car')], n = a[a.findIndex(x => x._v === S.car) + d]; if (n) { n.click(); n.scrollIntoView({ block: 'nearest' }); } };
$('strip').onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); const a = shown(); pickLiv(a[a.indexOf(S.liv) + d]); } };
$('strip').onwheel = e => { if (!e.deltaX) $('strip').scrollLeft += e.deltaY; };
addEventListener('keydown', e => { if (e.ctrlKey && e.key === 'f') { e.preventDefault(); $('q').select(); } }); addEventListener('contextmenu', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
listen('tauri://drag-enter', () => $('drop').hidden = !S.liv); listen('tauri://drag-leave', () => $('drop').hidden = true); listen('tauri://drag-drop', e => { $('drop').hidden = true; const f = e.payload.paths[0]; if (f && !S.busy) load(f); });
addEventListener('focus', guard(async () => { if (!S.car || S.pend) return; const st = await invoke('rescan'); if (JSON.stringify(st.installed) !== JSON.stringify(S.st.installed)) changed(st); }));

// ---- settings
$('openset').onclick = () => { drawSet(); $('set').showModal(); };
const pickDir = async (key, title) => { const f = await open({ directory: true, title }); if (!f) return false; S.st = await invoke('set_setting', { key, value: f }); return true; };
function workshopSettings() {
  const menu = (label, keys, current, change) => {
    const select = el('select', { onchange: e => {
      change(e.target.value);
      drawCars();
      if (!S.car) return;
      if (S.liv && !kept(S.liv)) { S.liv = shown()[0]; showArt(); }
      drawStrip(); drawSide();
    } }, ...keys.map(key => el('option', { value: key, textContent: t(key), selected: current === key })));
    return el('label', { className: 'row' }, el('b', { textContent: label }), select);
  };
  const edition = menu(t('edition'), ['allEditions', 'standard'], standard() ? 'standard' : 'allEditions',
    value => localStorage.edition = value);
  const bits = new Set(S.cat.flatMap(v => v.liveries.flatMap(l => l.offer.shops)));
  const settings = el('details', { className: 'workshops' },
    el('summary', { textContent: t('workshops') }), el('p', { className: 'note', textContent: t('shopHelp') }));
  for (const bit of [...bits].sort((a, b) => a - b)) {
    if (bit === mysteryShop) {
      settings.append(el('div', { className: 'row' }, el('b', { textContent: shopName(bit) }),
        el('div', { textContent: t('ultimateOnly') })));
      continue;
    }
    settings.append(menu(shopName(bit), ['standard', 'ultimate', 'unknown'], shopType(bit, shops), value => {
      shops[bit] = value;
      localStorage.workshopEditions = JSON.stringify(shops);
    }));
  }
  return [edition, settings];
}

function drawSet() {
  const s = S.st.settings, row = (n, k, title) => el('div', { className: 'row' }, el('b', { textContent: t(n) }), el('span', { textContent: s[k] || t('notset') }), el('button', { textContent: t('change'), onclick: guard(async () => { if (await pickDir(k, title)) { drawSet(); if (k === 'game') { $('set').close(); await boot(); } else if (S.car) changed(S.st); } }) }));
  const seg = el('div', { className: 'seg' }, ...[['fr', 'Français'], ['en', 'English'], ['zh', '简体中文']].map(([k, n]) => { const b = el('button', { textContent: n, onclick: guard(async () => { S.st = await invoke('set_setting', { key: 'lang', value: k }); setLang(k); drawSet(); if (S.car) refreshLanguage(); }) }); b.setAttribute('aria-selected', lang === k); return b; }));
  const lr = el('div', { className: 'row' }, el('b', { textContent: t('language') }), seg); seg.style.gridColumn = 2;
  $('set').replaceChildren(el('h2', { textContent: t('setTitle') }), row('fGame', 'game', t('pickGame')), row('fVodka', 'vodka', t('pickVodka')), row('fOut', 'out', t('fOut')), lr, ...workshopSettings(),
    el('div', { className: 'end' }, el('button', { className: 'quiet', textContent: t('rebuild'), onclick: () => { $('set').close(); boot(true); } }), el('button', { className: 'film', textContent: t('close'), onclick: () => $('set').close() })));
}
function setLang(k) { lang = k; L = T[k]; document.documentElement.lang = k === 'zh' ? 'zh-CN' : k; document.querySelectorAll('[data-t]').forEach(e => e.textContent = t(e.dataset.t)); $('q').placeholder = t('search'); $('openset').textContent = t('settings'); }

// Relabel the existing preview so a language switch keeps the camera and pending image.
function refreshLanguage() {
  $('toast').hidden = true;
  $('car').textContent = carName(S.car);
  drawCars();
  drawStrip();
  drawSide();
  if (S.model) {
    S.labels = drawGuide($('guide'), S.model, L);
    viewer.guide($('guide'), S.lines);
  } else {
    $('busy').textContent = t(S.loadingModel ? 'loadingCar' : 'noModel');
  }
  hint();
}

// ---- start
async function boot(force = false) {
  const act = $('bootact'), msg = $('bootmsg'), steps = $('steps'); $('boot').hidden = false; act.replaceChildren(); steps.replaceChildren(); msg.textContent = t('boot0');
  const ask = (text, ...b) => new Promise(r => { msg.textContent = text; act.replaceChildren(...b.map(([n, c, f]) => el('button', { textContent: t(n), className: c, onclick: guard(async () => { if (await f()) { act.replaceChildren(); r(); } }) }))); });
  try {
    S.st = await invoke('start'); setLang(language(S.st.settings.lang, navigator.language)); msg.textContent = t('boot0');
    while (!S.st.gameOk) await ask(t('needGame'), ['pickGame', 'film', () => pickDir('game', t('pickGame'))]);
    if (!S.st.vodkaOk && !localStorage.noVodka) await ask(t('needVodka'), ['pickVodka', 'film', () => pickDir('vodka', t('pickVodka'))], ['skip', 'quiet', () => { localStorage.noVodka = 1; return true; }]);
    const off = await listen('progress', e => { if (!steps.children.length) { msg.textContent = t('bootFirst'); steps.append(...[1, 2, 3, 4].map(i => el('li', { textContent: t('s' + i) }))); } [...steps.children].forEach((x, i) => x.className = i + 1 < e.payload ? 'done' : i + 1 === e.payload ? 'now' : ''); });
    const c = await invoke('get_catalog', { force }); off(); S.textures = c.textures; S.cat = c.vehicles; for (const v of S.cat) v.liveries = v.liveries.flatMap(spread).sort((a, b) => !a.diffuse - !b.diffuse || b.offer.state - a.offer.state);
    use = new Map(); for (const v of S.cat) for (const l of v.liveries) { const k = main(l), u = use.get(k); if (!u) use.set(k, [v]); else if (u.at(-1) !== v) u.push(v); }
    viewer ??= new Viewer($('gl')); setPaint(localStorage.paint || S.color); setView(S.view); drawCars(); $('boot').hidden = true;
    const first = S.cat.find(v => v.liveries.some(inst)) || S.cat.find(v => v.id === 'elegy') || S.cat[0]; await pickCar(first, first.liveries.find(inst)); $('list').querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'center' });
  } catch (e) { console.error(e); msg.textContent = errText(e); act.replaceChildren(el('button', { className: 'film', textContent: t('retry'), onclick: () => boot(force) }), el('button', { textContent: t('pickGame'), onclick: guard(async () => { if (await pickDir('game', t('pickGame'))) boot(force); }) })); }
}
setLang(language(null, navigator.language)); boot();
