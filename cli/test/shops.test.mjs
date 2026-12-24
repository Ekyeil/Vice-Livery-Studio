import test from 'node:test';
import assert from 'node:assert/strict';
import { availability, destinations, sharedKeys } from '../../ui/shops.mjs';

test('a confirmed exclusive shop does not exclude mixed or unclassified offers', () => {
  const classify = (...shops) => availability({ state: 2, shops }, { 40: 'ultimate' });
  assert.equal(availability({ state: 2, shops: [40] }, {}), 'unknown');
  assert.equal(classify(40), 'ultimate');
  assert.equal(classify(40, 41), 'unknown');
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
