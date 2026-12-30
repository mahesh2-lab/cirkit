import assert from 'node:assert/strict';
import { test } from 'node:test';
import { syncBuiltinESMExports } from 'node:module';
import http from 'node:http';
import os from 'node:os';
import childProcess from 'node:child_process';
import { PassThrough } from 'node:stream';
import { EventEmitter, once } from 'node:events';
import { randomBytes } from 'node:crypto';

test('isolated runner reuses only successful, identical, account-scoped firmware', async t => {
  const token = randomBytes(32).toString('hex');
  Object.assign(process.env, { MCU_COMPILER_AUTH_TOKEN: token, MCU_COMPILER_PORT: '0', NODE_ENV: 'test', ALLOW_LIBRARY_INSTALL: 'false' });
  process.argv.push('--dev-docker');
  let server;
  let jobs = 0;
  let unblock;
  const createServer = http.createServer;
  t.mock.method(http, 'createServer', (...args) => (server = createServer(...args)));
  t.mock.method(os, 'availableParallelism', () => 1);
  t.mock.method(childProcess, 'spawn', (engine, args) => {
    assert.equal(engine, 'docker');
    for (const flag of ['--network=none', '--read-only', '--cpus=1', '--env=MCU_COMPILER_JOBS=1']) assert.ok(args.includes(flag));
    jobs++;
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
    child.stdin.once('data', data => {
      const { source } = JSON.parse(data);
      const finish = () => {
        child.stdout.write(JSON.stringify({ ok: source !== 'bad', artifact: { payload: source }, cached: false }));
        child.emit('close', 0);
      };
      if (source === 'slow') unblock = finish;
      else setImmediate(finish);
    });
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => { server?.close(); t.mock.restoreAll(); syncBuiltinESMExports(); });
  await import('./compiler-runner.mjs');
  if (!server.listening) await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/v1/compile';
  const request = (source, scope = 'a', auth = token) => fetch(url, {
    method: 'POST', headers: { Authorization: 'Bearer ' + auth, 'X-Compiler-Scope': scope.repeat(64) },
    body: JSON.stringify({ toolchainId: 'arduino-cli-esp32', source }),
  });
  const compile = async (...args) => (await request(...args)).json();
  assert.equal((await compile('blink')).cached, false);
  assert.equal((await compile('blink')).cached, true);
  assert.equal((await request('blink', 'a', 'wrong')).status, 401);
  assert.equal((await compile('blink', 'b')).cached, false);
  assert.equal((await compile('changed')).cached, false);
  for (let i = 0; i < 2; i++) {
    assert.equal((await compile('bad')).ok, false);
    assert.equal((await compile('blink', '')).cached, false);
  }
  assert.equal(jobs, 7);
  const slow = compile('slow');
  for (let i = 0; !unblock && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(unblock);
  assert.equal((await request('another')).status, 429);
  assert.equal((await compile('blink')).cached, true);
  unblock();
  assert.equal((await slow).ok, true);
  assert.equal(jobs, 8);
});
