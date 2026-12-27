import assert from 'node:assert/strict';
const url = new URL(process.env.CIRKIT_AUDIT_COMPILER_URL || 'http://127.0.0.1:33400/v1/compile');
assert.equal(url.hostname, '127.0.0.1', 'This test only targets a local audit runner');
const token = process.env.MCU_COMPILER_AUTH_TOKEN;
assert.ok(token && token.length >= 32);
const body = { boardId: 'arduino-uno', toolchainId: 'arduino-cli-avr', fqbn: 'arduino:avr:uno', files: [{ name: 'sketch.ino', content: 'void setup(){pinMode(13,OUTPUT);} void loop(){digitalWrite(13,HIGH);}' }], libraries: [] };
const request = (payload, authorized = true) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(authorized ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(payload), signal: AbortSignal.timeout(payload.toolchainId === "arduino-cli-esp32" ? 330000 : 125000), redirect: 'error' });
assert.equal((await request(body, false)).status, 401);
const response = await request(body);
assert.equal(response.status, 200, 'Compiler runner request');
const result = await response.json();
assert.equal(result.ok, true, 'Real AVR compilation failed');
assert.match(result.hex ?? '', /:00000001FF/);
const denied = await request({ ...body, libraries: ['AuditUninstalledLibrary'] });
assert.equal(denied.status, 200);
assert.equal((await denied.json()).ok, false);
console.log('Runner authorization, real firmware compilation and uninstalled library denial passed.');

if (process.env.CIRKIT_AUDIT_ESP32 === "true") {
  const esp32 = { ...body, boardId: "esp32-devkit-v1", toolchainId: "arduino-cli-esp32", fqbn: "esp32:esp32:esp32",
    files: [{ name: "sketch.ino", content: 'void setup(){pinMode(2,OUTPUT);} void loop(){digitalWrite(2,HIGH); delay(50); digitalWrite(2,LOW); delay(50);}' }] };
  const response = await request(esp32);
  assert.equal(response.status, 200, "ESP32 runner request");
  const result = await response.json();
  assert.equal(result.ok, true, result.stderr);
  assert.equal(result.artifact.format, "bin");
  const bytes = Buffer.from(result.artifact.payload, "base64");
  assert.equal(bytes[0x1000], 0xe9);
  assert.equal(bytes.readUInt16LE(0x8000), 0x50aa);
  console.log("ESP32 isolated compiler produced a merged flash image.");
}
