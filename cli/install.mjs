import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { check, digest, readJSON, writeJSON } from './io.mjs';
import { selected } from './batch.mjs';

// OS ownership of the listener ends even if a process dies mid-install.
export async function exclusive(store, run) {
  fs.mkdirSync(store,{ recursive: true });
  const name = 'vice-livery-' + digest(Buffer.from(fs.realpathSync(store).toLowerCase())).slice(0,24);
  const address = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : '/tmp/'+name+'.sock';
  const server = net.createServer(socket => socket.destroy());
  await new Promise((resolve,reject) => server.once('error',reject).listen(address,resolve));
  try { return await run(); }
  finally { server.close(); }
}

const hash = file => fs.existsSync(file) ? digest(fs.readFileSync(file)) : null;
const journal = (store,id) => path.join(store,'operations',id+'.json');
const record = (store,op) => writeJSON(journal(store,op.operationId),op);
const conflict = (ok,file) => check(ok,'CONFLICT','Unexpected file state: '+file,{ path: file });

function load(store,id) {
  check(/^[0-9a-f-]{36}$/.test(id),'INVALID_OPERATION');
  return readJSON(journal(store,id));
}

// Like tex::scan_installed, identify overrides by their DGTX header, not file name.
function scan(root, keys) {
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir,{ withFileTypes: true })) {
      const file = path.join(dir,entry.name);
      if (entry.isDirectory()) walk(file);
      if (!entry.isFile() || !/\.dgtex$/i.test(entry.name)) continue;
      const header = Buffer.alloc(24), fd = fs.openSync(file,'r');
      try { fs.readSync(fd,header); } finally { fs.closeSync(fd); }
      if (header.toString('ascii',0,4) !== 'DGTX' || header.readUInt32LE(8) !== 1) continue;
      const key = header.readBigUInt64LE(16).toString(16).toUpperCase().padStart(16,'0');
      if (keys.includes(key)) files.push({ key,path: file,hash: hash(file) });
    }
  }
  if (fs.existsSync(root)) walk(root);
  return files;
}

function backup(file) {
  let name = file+'.off', n = 1;
  while (fs.existsSync(name)) name = file+'.off'+(++n);
  return name;
}

function history(store,root,keys) {
  const dir = path.join(store,'operations');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => readJSON(path.join(dir,f)))
    .filter(op => op.root === root && op.files.some(f => keys.includes(f.key)))
    .sort((a,b) => (b.sequence || 0)-(a.sequence || 0));
}

function matches(list, expected) {
  return list.length === expected.length && expected.every(f =>
    list.some(g => g.path === f.path && g.hash === f.hash && g.key === f.key));
}

export function plan(context, revisionId, build) {
  const { slot,store,root,dependencies } = context;
  const { resourceId,diffuseKey,maskKey } = slot;
  const bytes = selected(store,resourceId,revisionId);
  check(root && dependencies.vodka,'MISSING_PLUGIN','Set VODKA with vise-textures.asi');
  const keys = [diffuseKey,maskKey].filter(Boolean);
  const active = scan(root,keys);
  const prior = history(store,root,keys);
  const pending = prior.find(op => ['applying','undoing'].includes(op.state));
  check(!pending,'PENDING_OPERATION','Resume or roll back first',{ operationId: pending?.operationId });
  for (const key of keys) {
    const last = prior.find(op => op.state === 'applied' && op.files.some(f => f.key === key));
    if (last) conflict(matches(active.filter(f => f.key === key),last.files.filter(f => f.key === key)),key);
  }
  const previous = prior.find(op => op.state === 'applied');
  if (previous?.revisionId === revisionId && matches(active,previous.files)) return previous;
  const operationId = randomUUID();
  const stage = path.join(store,'stage',operationId);
  fs.mkdirSync(stage,{ recursive: true });
  build(bytes,stage);
  const staged = scan(stage,keys);
  const files = keys.map(key => {
    const found = staged.find(f => f.key === key);
    check(found,'BUILD_FAILED',key);
    const to = path.join(root,'livery_studio',key+'.dgtex');
    conflict(!fs.existsSync(to) || active.some(f => f.path === to),to);
    return { key,path: to,stage: found.path,hash: found.hash };
  });
  const moved = active.map(f => ({ ...f,backup: backup(f.path) }));
  const op = { schemaVersion: 1,operationId,revisionId,resourceId,root,dependencies,files,moved,
    state: 'planned',cursor: 0 };
  record(store,op);
  return op;
}

function current(op) {
  return scan(op.root,op.files.map(f => f.key));
}

function inspect(op) {
  const active = current(op);
  return { ...op,active,verified: op.state === 'applied' && matches(active,op.files),
    restored: op.state === 'rolledBack' && matches(active,op.moved) };
}

// Publish without replacing a file that appeared after the preflight check.
// A hard link followed by unlink also makes the two halves of a move recoverable.
function move(from,to,expected) {
  const source = hash(from), destination = hash(to);
  conflict(source === expected || (source === null && destination === expected),from);
  if (!source) return;
  if (!destination) fs.linkSync(from,to);
  const a = fs.statSync(from,{bigint:true}), b = fs.statSync(to,{bigint:true});
  conflict(a.ino === b.ino && a.dev === b.dev && hash(to) === expected,to);
  fs.unlinkSync(from);
}

function publish(file,id) {
  conflict(hash(file.stage) === file.hash,file.stage);
  fs.mkdirSync(path.dirname(file.path),{ recursive: true });
  const tmp = file.path+'.'+id+'.tmp';
  if (!fs.existsSync(file.path)) {
    fs.copyFileSync(file.stage,tmp);
    conflict(hash(tmp) === file.hash,tmp);
    fs.linkSync(tmp,file.path);
  }
  conflict(hash(file.path) === file.hash,file.path);
  fs.rmSync(tmp,{ force: true });
}

function checkSnapshot(op, cursor) {
  const active = op.moved.slice(cursor).concat(op.files.slice(0,Math.max(0,cursor-op.moved.length)));
  if (!matches(current(op),active)) return false;
  return op.moved.every((f,i) => hash(f.backup) === (i < cursor ? f.hash : null))
    && op.files.every(f => hash(f.path) === (active.find(g => g.path === f.path)?.hash ?? null));
}

export function operate(store, action, id, verifyDependencies) {
  const op = load(store,id);
  if (action === 'status') return inspect(op);
  const undo = action === 'rollback';
  check(undo || action === 'apply','UNKNOWN_ACTION');
  if ((!undo && op.state === 'applied') || (undo && op.state === 'rolledBack')) {
    const result = inspect(op);
    conflict(undo ? result.restored : result.verified,op.root);
    return result;
  }
  check(undo ? op.state !== 'planned' : ['planned','applying'].includes(op.state),'INVALID_STATE',op.state);
  if (!undo) verifyDependencies(op);
  const prior = history(store,op.root,op.files.map(f => f.key)).filter(p => p.operationId !== id);
  const busy = prior.find(p => ['applying','undoing'].includes(p.state));
  check(!busy,'PENDING_OPERATION','Resume or roll back first',{ operationId: busy?.operationId });
  const total = op.moved.length+op.files.length;
  if (op.state === 'planned') {
    conflict(checkSnapshot(op,0),op.root);
    op.sequence = (prior[0]?.sequence || 0)+1;
  } else if (op.state === 'applied') {
    conflict(!prior.some(p => p.state === 'applied' && p.sequence > op.sequence),op.root);
    conflict(checkSnapshot(op,total),op.root);
  } else if (op.inFlight) {
    // Journal may lag one filesystem step after a crash. Finish that step before changing direction.
    const next = op.cursor+(op.state === 'applying' ? 1 : -1);
    if (!checkSnapshot(op,next)) {
      const index = Math.min(op.cursor,next);
      const f = op.moved[index];
      if (f && hash(f.path) && hash(f.backup)) {
        if (op.state === 'applying') move(f.path,f.backup,f.hash);
        else move(f.backup,f.path,f.hash);
      } else conflict(checkSnapshot(op,op.cursor),op.root);
    }
    if (checkSnapshot(op,next)) op.cursor = next;
  }
  conflict(checkSnapshot(op,op.cursor),op.root);
  op.state = undo ? 'undoing' : 'applying';
  while (op.cursor !== (undo ? 0 : total)) {
    const index = undo ? op.cursor-1 : op.cursor;
    const old = op.moved[index], file = op.files[index-op.moved.length];
    op.inFlight = true;
    record(store,op);
    if (old) {
      if (undo) move(old.backup,old.path,old.hash);
      else move(old.path,old.backup,old.hash);
    } else if (undo) {
      conflict(hash(file.path) === file.hash,file.path);
      fs.unlinkSync(file.path);
    } else publish(file,id);
    op.cursor += undo ? -1 : 1;
    op.inFlight = false;
    record(store,op);
  }
  conflict(checkSnapshot(op,op.cursor),op.root);
  op.state = undo ? 'rolledBack' : 'applied';
  record(store,op);
  return inspect(op);
}
