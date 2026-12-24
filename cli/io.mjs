import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import png from 'pngjs';

export function check(ok, code, message = code, details = {}) {
  if (!ok) throw Object.assign(new Error(message), { code, details });
}

export function failure(error) {
  return { code: error.code || 'INVALID_INPUT', message: error.message, ...error.details };
}

export function save(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, data, { flag: 'wx', flush: true });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return path.resolve(file);
}

export const readJSON = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
export const writeJSON = (file, obj) => save(file, JSON.stringify(obj, null, 2) + '\n');
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const encode = image => png.PNG.sync.write(image);
export const writePNG = (file, image) => save(file, encode(image));

export function canvas(width, height) {
  check([width, height].every(n => Number.isInteger(n) && n > 0 && n <= 8192)
    && width * height <= 16777216, 'INVALID_SIZE', 'Use up to 16 megapixels, max side 8192');
  return { width, height, data: Buffer.alloc(width * height * 4) };
}

export function decode(bytes) {
  try {
    return png.PNG.sync.read(bytes);
  } catch (error) {
    check(false, 'PNG_DECODE', error.message);
  }
}
export const readPNG = file => decode(fs.readFileSync(file));
