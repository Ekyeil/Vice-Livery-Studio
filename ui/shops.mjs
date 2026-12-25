// The catalogue identifies workshop types. It does not store edition entitlements.
// One-Eyed Willie's Mystery Paint Job is Ultimate-only, even with stale saved overrides.
export const mysteryShop = 41;
const regular = new Set([2, 3, 6, 7, 10, 11, 12, 13, 14, 16]);

export function shopType(bit, overrides = {}) {
  if (bit === mysteryShop) return 'ultimate';
  return overrides[bit] ?? (regular.has(bit) ? 'standard' : 'unknown');
}

export function availability(offer, overrides) {
  if (!offer.state) return 'none';
  const types = offer.shops.map(bit => shopType(bit, overrides));
  if (types.includes('standard')) return 'standard';
  return types.length && types.every(type => type === 'ultimate') ? 'ultimate' : 'unknown';
}

export function destinations(car, source, textures, overrides) {
  const original = textures[source.diffuse];
  if (!car.id || !original) return [];
  const keys = new Set([source.diffuse, source.mask].filter(Boolean));
  const fits = key => {
    const t = textures[key];
    return t?.writable && t.w === original.w && t.h === original.h && !keys.has(key);
  };
  const images = car.liveries.filter(target =>
    target.diffuse && fits(target.diffuse) && (target.mask ? fits(target.mask) : !source.mask) &&
    availability(target.offer, overrides) === 'standard'
  ).sort((a, b) => b.offer.state - a.offer.state ||
    Number(!!b.mask === !!source.mask) - Number(!!a.mask === !!source.mask));
  if (images.length || !source.offer.shops.includes(mysteryShop)) return images;

  // A zone mask has a limited palette. Only offer conversion when no image fits.
  return car.liveries.filter(target =>
    !target.diffuse && fits(target.mask) && colorCount(target) > 0 &&
    availability(target.offer, overrides) === 'standard'
  ).sort((a, b) => b.offer.state - a.offer.state || colorCount(b) - colorCount(a));
}

export function colorCount(target) {
  return new Set(target.colors?.match(/[0-9A-F]{6}/g)).size;
}

export function sharedKeys(catalogue, target) {
  const keys = [target.diffuse, target.mask].filter(Boolean);
  return keys.filter(key => target.entries > 1 || catalogue.some(car => car.liveries.some(other =>
    other !== target && (other.diffuse === key || other.mask === key))));
}
