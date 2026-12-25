import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { plan, operate, exclusive } from '../install.mjs';
import { revision } from '../validate.mjs';
import { save } from '../io.mjs';

function fixture(t) {
  const store = fs.mkdtempSync(path.join(os.tmpdir(),'livery-'));
  t.after(() => fs.rmSync(store,{ recursive: true,force: true }));
  const root = path.join(store,'mods','textures');
  const slot = { diffuseKey: '000000000000000A', maskKey: '000000000000000B', resourceId: 'car' };
  const context = { store,root,slot,dependencies: { vodka: true } };
  function texture(key,bytes) {
    const header = Buffer.alloc(24);
    header.write('DGTX');
    header.writeUInt32LE(1,8);
    header.writeBigUInt64LE(BigInt('0x'+key),16);
    return Buffer.concat([header,bytes]);
  }
  const original = texture(slot.diffuseKey,Buffer.from('other'));
  const third = save(path.join(root,'third','other.dgtex'),original);
  save(third+'.off','older');
  const prepare = text => {
    const bytes = Buffer.from(text);
    const id = revision('car',bytes);
    save(path.join(store,'revisions',id+'.png'),bytes);
    return plan(context,id,(input,stage) => {
      for (const key of [slot.diffuseKey,slot.maskKey]) save(path.join(stage,key+'.dgtex'),texture(key,input));
    });
  };
  const run = (action,op) => operate(store,action,op.operationId,() => {});
  return { prepare,run,store,root,third,original };
}

test('third party -> A -> A -> B -> A -> third party, across journal reloads',async t => {
  const { prepare,run,store,root,third,original } = fixture(t);
  await exclusive(store,() => {
    const a = prepare('A');
    assert.equal(a.moved[0].backup,third+'.off2');
    assert.deepEqual(fs.readFileSync(third),original);
    assert.ok(run('apply',a).verified);
    assert.ok(run('apply',a).verified);
    assert.equal(prepare('A').operationId,a.operationId);
    const b = prepare('B');
    assert.ok(run('apply',b).verified);
    assert.equal(run('status',a).verified,false);
    assert.throws(() => run('rollback',a),{code:'CONFLICT'});
    assert.ok(run('rollback',b).restored);
    assert.ok(run('status',a).verified);
    assert.ok(run('rollback',a).restored);
    assert.deepEqual(fs.readFileSync(third),original);
    assert.equal(fs.readFileSync(third+'.off','utf8'),'older');
    assert.deepEqual(fs.readdirSync(path.join(root,'livery_studio')),[]);
  });
});

test('independent edits prevent apply and rollback',t => {
  const { prepare,run,third,original } = fixture(t);
  const a = prepare('A');
  fs.appendFileSync(third,'changed');
  assert.throws(() => run('apply',a),{code:'CONFLICT'});
  fs.writeFileSync(third,original);
  run('apply',a);
  fs.appendFileSync(a.files[0].path,'changed');
  assert.throws(() => run('rollback',a),{code:'CONFLICT'});
  assert.throws(() => prepare('B'),{code:'CONFLICT'});
});

for (const action of ['apply','rollback']) {
  test('interrupted publish can '+action,t => {
    const { prepare,run,third,original } = fixture(t);
    const a = prepare('A'), file = a.files[1].stage;
    fs.renameSync(file,file+'.missing');
    assert.throws(() => run('apply',a),{code:'CONFLICT'});
    assert.equal(run('status',a).state,'applying');
    fs.renameSync(file+'.missing',file);
    const result = run(action,a);
    if (action === 'apply') assert.ok(result.verified);
    else assert.deepEqual(fs.readFileSync(third),original);
  });
}

test('CLI status and rollback reopen the journal in separate processes',t => {
  const { prepare,run,store,third,original } = fixture(t);
  const op = prepare('A');
  run('apply',op);
  function cli(action) {
    const script = fileURLToPath(new URL('../livery.mjs',import.meta.url));
    const result = spawnSync(process.execPath,[script,action,'-'],{
      input: JSON.stringify({operationId: op.operationId}),encoding:'utf8',
      env: {...process.env,LIVERY_STORE:store}
    });
    assert.equal(result.status,0,result.stdout+result.stderr);
    return JSON.parse(result.stdout);
  }
  assert.ok(cli('status').verified);
  assert.ok(cli('rollback').restored);
  assert.equal(cli('status').state,'rolledBack');
  assert.deepEqual(fs.readFileSync(third),original);
});
