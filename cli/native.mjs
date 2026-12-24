import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { geometry } from './geometry.mjs';
import { check, readJSON, readPNG, save, writeJSON } from './io.mjs';

const executable = process.env.LIVERY_EXE ||
  fileURLToPath(new URL('../target/release/livery-studio.exe',import.meta.url));

export function native(action, options, input, stage) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'vice-job-'));
  const { resourceId,vehicle,workshop,imagesOnly,offered,look } = options;
  try {
    writeJSON(path.join(dir,'job.json'),{ action,resourceId,vehicle,workshop,imagesOnly,offered,look,
      game: process.env.LIVERY_GAME, vodka: process.env.LIVERY_VODKA });
    if (input) save(path.join(dir,'input.png'),input);
    const child = spawnSync(executable,['--livery-job',dir],{ windowsHide: true });
    if (child.error) throw child.error;
    const file = path.join(dir,'reply.json');
    check(child.status === 0 && fs.existsSync(file),'STUDIO_FAILED',
      child.stderr.toString() || 'Use the Studio executable from this revision');
    const reply = readJSON(file);
    if (reply.error) {
      const code = /^[a-z_]+$/.test(reply.error) ? reply.error.toUpperCase() : 'STUDIO_ERROR';
      check(false,code,reply.error);
    }
    const mesh = path.join(dir,'model.bin');
    if (fs.existsSync(mesh)) reply.model = geometry(fs.readFileSync(mesh));
    if (action === 'extract') reply.stock = fs.readFileSync(path.join(dir,'stock.png'));
    if (action === 'convert') return fs.readFileSync(path.join(dir,'zones.png'));
    if (action === 'colorize') return readPNG(path.join(dir,'art.png'));
    if (action === 'build') {
      for (const file of fs.readdirSync(dir)) {
        if (/^[0-9A-F]{16}\.dgtex$/.test(file)) fs.copyFileSync(path.join(dir,file),path.join(stage,file));
      }
    }
    return reply;
  } finally {
    fs.rmSync(dir,{ recursive: true,force: true });
  }
}
