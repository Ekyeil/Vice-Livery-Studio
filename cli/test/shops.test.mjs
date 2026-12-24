import test from 'node:test';
import { execute } from '../workflow.mjs';
import assert from 'node:assert/strict';
import { availability, destinations, sharedKeys } from '../../ui/shops.mjs';

test('a confirmed exclusive shop does not exclude mixed or unclassified offers', () => {
  const classify = (...shops) => availability({ state: 2, shops }, { 40: 'ultimate' });
  assert.equal(availability({ state: 2, shops: [40] }, {}), 'unknown');
  assert.equal(classify(40), 'ultimate');
  assert.equal(classify(40, 41), 'ultimate');
  assert.equal(classify(41, 63), 'unknown');
  assert.equal(classify(41, 11), 'standard');
  assert.equal(availability({ state: 2, shops: [41] }, { 41: 'standard' }), 'ultimate');
  assert.equal(classify(63), 'unknown');
  assert.equal(classify(40, 11), 'standard');
  assert.equal(availability({ state: 0, shops: [11] }, {}), 'none');
});

test('redirect uses compatible same-car image keys and reports other mask users', () => {
  const slot = (diffuse, mask, bit = 7) => ({ diffuse, mask, offer: { state: 2, shops: [bit] } });
  const source = slot('a', 'b', 40), dest = slot('c', 'd');
  const car = { id: 'test', liveries: [
    source, dest, slot('a', 'd'), slot('c', 'b'), slot('', 'c'), slot('c', ''),
    slot('e', 'f'), slot('g', 'f'), slot('h', 'f', 41)
  ] };
  const descriptors = Object.fromEntries([...'abcdefgh'].map(key =>
    [key, { w: 2048, h: 2048, writable: true }]));
  descriptors.e.h = 512;
  descriptors.g.writable = false;
  assert.deepEqual(destinations(car, source, descriptors, {}), [dest]);
  assert.deepEqual(destinations({ ...car, id: '' }, source, descriptors, {}), []);
  assert.deepEqual(sharedKeys([{ liveries: [dest] }, { liveries: [slot('z','d')] }], dest), ['d']);
});

test('Mystery Paint prefers a full image, then a writable, coloured Standard design', () => {
  const offer = bit => ({ state: 2, shops: [bit] });
  const source = { offer: offer(41), diffuse: 'mystery', mask: '' };
  const design = { offer: offer(11), diffuse: '', mask: 'mask', colors: 'x.FFFFFF' };
  const image = { offer: offer(7), diffuse: 'regular', mask: '' };
  const textures = Object.fromEntries(['mystery','mask','regular'].map(k =>
    [k, { w: 2048, h: 2048, writable: true }]));
  const car = { id: 'test', liveries: [source, design, image, { ...design, colors: 'x.x' }] };
  assert.deepEqual(destinations(car, source, textures, {}), [image]);
  textures.regular.writable = false;
  assert.deepEqual(destinations(car, source, textures, {}), [design]);
  textures.mask.writable = false;
  assert.deepEqual(destinations(car, source, textures, {}), []);
});

test('Standard CLI filters shop 41, reports alternative slots and stops before encoding', () => {
  const rows = [[41], [6,41], [7]].map((shops,i) => ({
    vehicleId: 'test', resourceId: String(i), diffuseKey: String(i), offer: { state: 2, shops }
  }));
  const native = action => {
    if (action === 'list') return { results: rows };
    assert.equal(action, 'plan');
    return { slot: rows[0] };
  };
  const list = options => execute('list', options, null, native).results;
  assert.equal(list({})[0].editionAccess, 'ultimate');
  assert.deepEqual(list({ offered: true }).map(r => r.resourceId), ['1','2']);
  assert.equal(list({ offered: true, edition: 'ultimate' }).length, 3);
  assert.throws(() => execute('plan', { resourceId: '0' }, null, native), error =>
    error.code === 'ULTIMATE_ONLY' && error.details.alternatives.length === 2);
});
