import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

const serviceMode = process.argv[2] === '--service-pid';
let url = new URL(process.env.CIRKIT_AUDIT_COMPILER_URL || 'http://127.0.0.1:33400/v1/compile');
let token = process.env.MCU_COMPILER_AUTH_TOKEN;
if (serviceMode) {
  const [pid, expectedImage] = process.argv.slice(3);
  assert.match(pid ?? '', /^[1-9]\d*$/);
  // Read the running service's own environment without logging the token or sourcing shell code.
  const entries = readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').filter(entry => entry.includes('='));
  const env = Object.fromEntries(entries.map(entry => [entry.slice(0, entry.indexOf('=')), entry.slice(entry.indexOf('=') + 1)]));
  assert.ok(env.MCU_COMPILER_IMAGE === expectedImage, 'Compiler service is not using the requested image');
  assert.equal(env.NODE_ENV, 'production');
  const bound = env.MCU_COMPILER_BIND || '127.0.0.1';
  assert.ok(isIPv4(bound) && bound !== '0.0.0.0', 'Compiler service requires a specific local IPv4 address');
  let local = Object.values(networkInterfaces()).flat().some(entry => entry?.family === 'IPv4' && entry.address === bound);
  // libuv can omit a Docker bridge with no active attachment (NO-CARRIER),
  // even when Linux has assigned the gateway IP. Verify against kernel addresses
  // instead of accepting arbitrary or wildcard addresses.
  if (!local && process.platform === 'linux') {
    try {
      const interfaces = JSON.parse(execFileSync('ip', ['-j', '-4', 'address', 'show'], { encoding: 'utf8', timeout: 5000 }));
      local = interfaces.some(iface => iface.addr_info?.some(entry => entry.family === 'inet' && entry.local === bound));
    } catch { /* Fail closed when the local address cannot be confirmed. */ }
  }
  assert.ok(local, 'Compiler bind address is not assigned to a local IPv4 interface; check ip -4 address show');
  const port = Number(env.MCU_COMPILER_PORT || 3400);
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  url = new URL(`http://${bound}:${port}/v1/compile`);
  token = env.MCU_COMPILER_AUTH_TOKEN;
} else {
  assert.equal(url.hostname, '127.0.0.1', 'This test only targets a local audit runner');
}
assert.equal(url.protocol, 'http:');
assert.ok(token && token.length >= 32);
const body = { boardId: 'arduino-uno', toolchainId: 'arduino-cli-avr', fqbn: 'arduino:avr:uno', files: [{ name: 'sketch.ino', content: 'void setup(){pinMode(13,OUTPUT);} void loop(){digitalWrite(13,HIGH);}' }], libraries: [] };
const scope = randomBytes(32).toString('hex');
const request = (payload, authorized = true) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Compiler-Scope': scope, ...(authorized ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(payload), signal: AbortSignal.timeout(payload.toolchainId === "arduino-cli-esp32" ? 330000 : 125000), redirect: 'error' });
async function benchmark(payload) {
  const start = performance.now();
  const first = await request(payload);
  assert.equal(first.status, 200);
  const result = await first.json();
  assert.equal(result.ok, true, result.stderr);
  assert.equal(result.cached, false);
  if (!serviceMode && process.env.ALLOW_LIBRARY_INSTALL !== 'false') return result;
  const warmStart = performance.now();
  const repeat = await request(payload);
  assert.equal(repeat.status, 200);
  const cached = await repeat.json();
  const elapsed = performance.now() - warmStart;
  assert.equal(cached.artifact?.payload === result.artifact.payload, true, 'Repeated firmware changed');
  assert.equal(cached.cached, true);
  console.log(payload.boardId, { firstMs: Math.round(warmStart - start), repeatMs: Math.round(elapsed), cached: cached.cached });
  return result;
}
if (serviceMode) {
  let ready = false;
  for (let attempt = 0; attempt < 15 && !ready; attempt++) {
    try {
      const response = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(2000), redirect: 'error' });
      ready = response.status === 401;
    } catch { /* Service may still be starting. */ }
    if (!ready) await delay(1000);
  }
  assert.ok(ready, 'Compiler service did not become ready');
}
assert.equal((await request(body, false)).status, 401);
const pico = await request({ ...body, boardId: 'rpi-pico', toolchainId: 'arduino-cli-rp2040', fqbn: 'rp2040:rp2040:rpipico' });
assert.equal(pico.status, 400, 'Disabled Pico toolchain must be rejected before launching a compiler job');
const result = await benchmark(body);
assert.equal(result.ok, true, 'Real AVR compilation failed');
assert.match(result.hex ?? '', /:00000001FF/);
const denied = await request({ ...body, libraries: ['AuditUninstalledLibrary'] });
assert.equal(denied.status, 200);
assert.equal((await denied.json()).ok, false);
console.log('Runner authorization, real firmware compilation and uninstalled library denial passed.');

if (serviceMode || process.env.CIRKIT_AUDIT_ESP32 === "true") {
  const esp32 = { ...body, boardId: "esp32-devkit-v1", toolchainId: "arduino-cli-esp32", fqbn: "esp32:esp32:esp32",
    files: [{ name: "sketch.ino", content: 'void setup(){pinMode(2,OUTPUT);} void loop(){digitalWrite(2,HIGH); delay(50); digitalWrite(2,LOW); delay(50);}' }] };
  const result = await benchmark(esp32);
  assert.equal(result.ok, true, result.stderr);
  assert.equal(result.artifact.format, "bin");
  const bytes = Buffer.from(result.artifact.payload, "base64");
  assert.equal(bytes[0x1000], 0xe9);
  assert.equal(bytes.readUInt16LE(0x8000), 0x50aa);
  console.log("ESP32 isolated compiler produced a merged flash image.");
}
