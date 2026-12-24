#!/usr/bin/env node
import path from 'node:path';
import os from 'node:os';
import { check, failure, readJSON } from './io.mjs';
import { native } from './native.mjs';
import { commands, execute } from './workflow.mjs';
import { exclusive } from './install.mjs';

const [command,request] = process.argv.slice(2);
const store = path.resolve(process.env.LIVERY_STORE ||
  path.join(process.env.LOCALAPPDATA || os.homedir(),'LiveryStudio','cli'));
try {
  if (!command || command === '--help') {
    console.log(JSON.stringify({ schemaVersion: 1,commands,usage: 'node cli/livery.mjs COMMAND [request.json|-]' }));
  } else {
    const options = request ? readJSON(request === '-' ? 0 : request) : {};
    check(options.schemaVersion === undefined || options.schemaVersion === 1,'UNSUPPORTED_VERSION');
    const result = await exclusive(store,() => execute(command,options,store,native));
    console.log(JSON.stringify({ schemaVersion: 1,...result }));
    if (result.validation?.valid === false) process.exitCode = 2;
  }
} catch (error) {
  console.log(JSON.stringify({ schemaVersion: 1,error: failure(error) }));
  process.exitCode = 1;
}
