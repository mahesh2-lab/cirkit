import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import init, { WasmEmulator } from '../vendor/esp_emu.js';
import { ESP32Runtime, setESP32EmulatorConstructor } from '../ESP32Runtime';
import { ESP32_DEVKIT_V1_BOARD } from '../ESP32DevKitV1';
import { defaultEsp32ArduinoCompiler } from '../../arduino/compiler/ArduinoCompiler';

describe('real ESP32 WASM integration', () => {
  beforeAll(async () => {
    const wasm = readFileSync(new URL('../vendor/esp_emu_bg.wasm', import.meta.url));
    await init({ module_or_path: new Uint8Array(wasm) });
    setESP32EmulatorConstructor(WasmEmulator);
  });

  it('loads the real ROM, attaches co-simulation and disposes the runtime', () => {
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    try {
      runtime.initialize();
      expect(runtime.getState().initialized).toBe(true);
      expect(runtime.getState().pinStates.d34.mode).toMatch(/^input/);
      expect(runtime.getDiagnostics().lastError).toBeNull();
      // Exercise the actual WASM registration, including multiple peers at
      // the same address, remappable SPI pads and the hardware UART claim.
      runtime.setPinInputVoltages({}, {}, 3.3, undefined, [], [], {
        gpioNets: { 25: 'loop', 26: 'loop' }, uartRxBytes: [],
        i2cTargets: [
          { partId: 'lcd-a', address: 0x27, sda: 21, scl: 22 },
          { partId: 'lcd-b', address: 0x27, sda: 32, scl: 33 },
        ],
      });
    } finally {
      runtime.dispose();
    }
  });

  // Run in the compiler-capable Linux verification environment.
  it.runIf(process.env.CIRKIT_TEST_ESP32_FIRMWARE === 'true')('compiles and runs real Arduino firmware through WASM', async () => {
    const compiled = await defaultEsp32ArduinoCompiler.compile({
      boardId: ESP32_DEVKIT_V1_BOARD.id,
      toolchainId: 'arduino-cli-esp32',
      targetId: ESP32_DEVKIT_V1_BOARD.fqbn,
      files: [{ name: 'sketch.ino', content: 'void setup(){ Serial.begin(115200); pinMode(2, OUTPUT); } void loop(){ digitalWrite(2, HIGH); Serial.println("CIRKIT_ESP32_OK"); delay(30); digitalWrite(2, LOW); delay(30); }' }],
      libraries: [],
    });
    expect(compiled.ok, compiled.stderr).toBe(true);
    expect(compiled.artifact).not.toBeNull();
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    try {
      runtime.loadFirmware(compiled.artifact!);
      const decoder = new TextDecoder();
      let serial = '';
      const outputs = new Set<string>();
      for (let i = 0; i < 3000; i++) {
        const slice = runtime.executeCycles(250_000);
        expect(slice.runtimeError).toBeUndefined();
        serial += decoder.decode(Uint8Array.from(slice.serialTxBytes), { stream: true });
        outputs.add(slice.pinStates.d2.mode);
        if (serial.includes('CIRKIT_ESP32_OK') && outputs.has('output_high') && outputs.has('output_low')) break;
      }
      expect(serial).toContain('CIRKIT_ESP32_OK');
      expect(outputs).toContain('output_high');
      expect(outputs).toContain('output_low');
    } finally { runtime.dispose(); }
  }, 360_000);

  it.runIf(process.env.CIRKIT_TEST_ESP32_FIRMWARE === 'true')('runs remapped I2C, binary UART loopback and local Wi-Fi in firmware', async () => {
    const compiled = await defaultEsp32ArduinoCompiler.compile({
      boardId: ESP32_DEVKIT_V1_BOARD.id,
      toolchainId: 'arduino-cli-esp32',
      targetId: ESP32_DEVKIT_V1_BOARD.fqbn,
      files: [{ name: 'sketch.ino', content: `#include <Wire.h>
#include <WiFi.h>
void setup() {
  Serial.begin(115200);
  Wire.begin(25, 26);
  Wire1.begin(21, 22);
  Wire.beginTransmission(0x27); Wire.write(0x15); Wire.endTransmission();
  Wire1.beginTransmission(0x27); Wire1.write(0x29); Wire1.endTransmission();
  Wire.requestFrom(0x27, 1);
  Wire1.requestFrom(0x27, 1);
  if (Wire.read() == 0x15 && Wire1.read() == 0x29) Serial.println("I2C_PASS");
  Serial2.begin(115200, SERIAL_8N1, 16, 17);
  Serial2.write(0xA5);
  WiFi.mode(WIFI_STA);
  WiFi.begin("Cirkit-ESP32");
}
void loop() {
  if (Serial2.available() && Serial2.read() == 0xA5) Serial.println("UART_PASS");
  if (WiFi.status() == WL_CONNECTED && WiFi.localIP() != IPAddress(0,0,0,0)) Serial.println("WIFI_PASS");
  delay(50);
}` }],
      libraries: [],
    });
    expect(compiled.ok, compiled.stderr).toBe(true);
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    try {
      runtime.loadFirmware(compiled.artifact!);
      const wiring = { gpioNets: { 16: 'uart', 17: 'uart' }, uartRxBytes: [] as number[], i2cTargets: [
        { partId: 'lcd-a', address: 0x27, sda: 25, scl: 26 },
        { partId: 'lcd-b', address: 0x27, sda: 21, scl: 22 },
      ] };
      let serial = '';
      const decoder = new TextDecoder();
      for (let i = 0; i < 20_000; i++) {
        runtime.setPinInputVoltages({}, {}, 3.3, undefined, [], [], wiring);
        const slice = runtime.executeCycles(250_000);
        expect(slice.runtimeError).toBeUndefined();
        wiring.uartRxBytes = slice.uartTxBytes ?? [];
        serial += decoder.decode(Uint8Array.from(slice.serialTxBytes), { stream: true });
        if (['I2C_PASS', 'UART_PASS', 'WIFI_PASS'].every((marker) => serial.includes(marker))) break;
      }
      expect(serial).toContain('I2C_PASS');
      expect(serial).toContain('UART_PASS');
      expect(serial).toContain('WIFI_PASS');
    } finally { runtime.dispose(); }
  }, 360_000);

  it.runIf(process.env.CIRKIT_TEST_ESP32_FIRMWARE === 'true')('reads open SPI as 0xff and echoes only with a loopback jumper', async () => {
    const compiled = await defaultEsp32ArduinoCompiler.compile({
      boardId: ESP32_DEVKIT_V1_BOARD.id,
      toolchainId: 'arduino-cli-esp32',
      targetId: ESP32_DEVKIT_V1_BOARD.fqbn,
      files: [{ name: 'sketch.ino', content: `#include <SPI.h>
#include <soc/spi_reg.h>
#include <soc/soc.h>
void setup() {
  Serial.begin(115200);
  SPI.begin(18, 19, 23, 5);
  SPI.setHwCs(true);
  // The emulator requires exactly one hardware chip-select slot enabled.
  REG_SET_BIT(SPI_PIN_REG(3), SPI_CS1_DIS | SPI_CS2_DIS);
}
void loop() {
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
  Serial.printf("SPI_RX:%02X\\n", SPI.transfer(0xA5));
  SPI.endTransaction();
  delay(30);
}` }],
      libraries: [],
    });
    expect(compiled.ok, compiled.stderr).toBe(true);
    expect(compiled.artifact).not.toBeNull();
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    try {
      runtime.loadFirmware(compiled.artifact!);
      const readUntil = (expected: string) => {
        const decoder = new TextDecoder();
        let serial = '';
        let sawTransfer = false;
        for (let i = 0; i < 3000; i++) {
          const slice = runtime.executeCycles(250_000);
          expect(slice.runtimeError).toBeUndefined();
          sawTransfer ||= Boolean(slice.spiTransferEvents?.some((event) =>
            event.bus === 3 && event.chipSelectSlot === 0 && event.write[0] === 0xa5));
          serial += decoder.decode(Uint8Array.from(slice.serialTxBytes), { stream: true });
          if (serial.includes(expected) && sawTransfer) break;
        }
        expect(serial).toContain(expected);
        expect(sawTransfer).toBe(true);
      };
      readUntil('SPI_RX:FF');
      runtime.setPinInputVoltages({}, { d23: true, d19: true }, 3.3, undefined, [], [3]);
      readUntil('SPI_RX:A5');
      runtime.setPinInputVoltages({}, {}, 3.3, undefined, [], []);
      readUntil('SPI_RX:FF');
    } finally { runtime.dispose(); }
  }, 360_000);
  it.runIf(process.env.CIRKIT_TEST_ESP32_FIRMWARE === 'true')('virtual phone discovers and connects to real BLE firmware', async () => {
    const compiled = await defaultEsp32ArduinoCompiler.compile({
      boardId: ESP32_DEVKIT_V1_BOARD.id, toolchainId: 'arduino-cli-esp32',
      targetId: ESP32_DEVKIT_V1_BOARD.fqbn, libraries: [],
      files: [{ name: 'sketch.ino', content: `#include <BLEDevice.h>
#include <BLEServer.h>
void setup() {
  BLEDevice::init("Cirkit BLE");
  auto server = BLEDevice::createServer();
  auto service = server->createService("1234");
  auto characteristic = service->createCharacteristic("5678", BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_WRITE);
  characteristic->setValue("hello");
  service->start();
  BLEDevice::getAdvertising()->addServiceUUID("1234");
  BLEDevice::startAdvertising();
}
void loop() { delay(20); }` }],
    });
    expect(compiled.ok, compiled.stderr).toBe(true);
    expect(compiled.artifact?.metadata?.esp32Elf).toBeTruthy();
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    try {
      runtime.configureWifiSimulation({ ssid: 'Cirkit-ESP32', password: '', internetAccess: false, bleEnabled: true });
      runtime.loadFirmware(compiled.artifact!);
      runtime.phoneCommand({ type: 'scan', enabled: true });
      let device: number[] | undefined;
      for (let i = 0; i < 10000 && !device; i++) {
        expect(runtime.executeCycles(250000).runtimeError).toBeUndefined();
        for (const event of runtime.phoneCommand({ type: 'poll' }).events) {
          if (event.type === 'advertisement' && event.connectable) device = event.address;
        }
      }
      expect(device).toBeDefined();
      runtime.phoneCommand({ type: 'bleConnect', address: device! });
      let connection: number | undefined;
      for (let i = 0; i < 3000 && connection === undefined; i++) {
        expect(runtime.executeCycles(250000).runtimeError).toBeUndefined();
        for (const event of runtime.phoneCommand({ type: 'poll' }).events) {
          if (event.type === 'bleConnected' && event.status === 0) connection = event.connection;
        }
      }
      expect(connection).toBeDefined();
    } finally { runtime.dispose(); }
  }, 360000);
});
