import { describe, expect, it } from 'vitest';
import type { WasmEmulator } from '../vendor/esp_emu.js';
import { ESP32_DEVKIT_V1_BOARD } from '../ESP32DevKitV1';
import { ESP32Runtime, setESP32EmulatorConstructor } from '../ESP32Runtime';
import { espCosimMessages } from '../esp32Cosim';
import { mergedFixture } from './mergedFixture';

type Inbound = { peer: string; data: Uint8Array };

class FakeEmulator {
  static instances: FakeEmulator[] = [];
  readonly inbound: Inbound[] = [];
  readonly outbound: Uint8Array[] = [];
  private cycleCount = 0;
  wifiConfig: [string, string] | null = null;
  relayUrl: string | null = null;
  networkEnabled = false;
  networkEvents = new Uint8Array();
  networkReplies: Array<[number, boolean]> = [];
  bleEvents = new Uint8Array();
  phoneWrites: number[][] = [];
  load_app_elf() {}
  set_panic_intercept() {}
  ble_scan() {}
  ble_connect() {}
  ble_disconnect() {}
  ble_att_send(_id: number, data: Uint8Array) { this.phoneWrites.push(Array.from(data)); }
  ble_event_drain() { const data = this.bleEvents; this.bleEvents = new Uint8Array(); return data; }
  net_tcp_connect() { return 42; }
  net_tcp_send(_id: number, data: Uint8Array) { this.phoneWrites.push(Array.from(data)); }
  net_tcp_close() {}

  constructor() { FakeEmulator.instances.push(this); }
  free() {}
  load_default_rom() {}
  load_firmware() {}
  set_wifi_config(ssid: string, password: string) { this.wifiConfig = [ssid, password]; }
  net_enable(on: boolean) { this.networkEnabled = on; }
  net_event_drain() { const events = this.networkEvents; this.networkEvents = new Uint8Array(); return events; }
  net_tcp_opened(id: number, ok: boolean) { this.networkReplies.push([id, ok]); }
  net_set_relay(url: string) { this.relayUrl = url; }
  cosim_attach() {}
  cosim_has_consumer() { return true; }
  cosim_awaiting_device() { return false; }
  cosim_links() {}
  cosim_push_inbound(peer: string, data: Uint8Array) { this.inbound.push({ peer, data }); }
  cosim_service() {}
  cosim_take_outbound() { return this.outbound.shift() ?? new Uint8Array(); }
  cosim_unplug() {}
  run_until(cycles: number) { this.cycleCount += cycles; return ''; }
  cycles() { return this.cycleCount; }
  emulated_us() { return this.cycleCount / 240; }
  pc() { return this.cycleCount; }
  gpio_set_input(pin: number, high: boolean) { this.inputs.push([pin, high]); }
  gpio_state() { return new Uint32Array(4); }
  pullUp = false;
  inputs: Array<[number, boolean]> = [];
  read_memory(address: number, length: number) {
    const bytes = new Uint8Array(length);
    if (address === 0x3ff49000 && this.pullUp) bytes[0x7d] = 1; // GPIO21 PU
    return bytes;
  }
  uart_input() {}
  restarting = false;
  needs_restart() { return this.restarting; }
  restart() { this.cycleCount = 0; this.restarting = false; }
  faulted() { return false; }
  fault_report() { return ''; }
}

function varint(value: number | bigint): number[] {
  let remaining = BigInt(value);
  const bytes: number[] = [];
  while (remaining > 0x7fn) {
    bytes.push(Number(remaining & 0x7fn) | 0x80);
    remaining >>= 7n;
  }
  bytes.push(Number(remaining));
  return bytes;
}

function varintField(number: number, value: number | bigint): number[] {
  return [...varint(number << 3), ...varint(value)];
}

function bytesField(number: number, value: number[]): number[] {
  return [...varint((number << 3) | 2), ...varint(value.length), ...value];
}

function spiRequestFrame(bus = 3, dataPins?: number[]): Uint8Array {
  const transfer = [
    ...varintField(1, bus),
    ...varintField(2, 0), // default VSPI select slot
    ...bytesField(3, [0xa5]),
    ...varintField(4, 1),
    ...(dataPins ? bytesField(13, dataPins) : []),
  ];
  const request = [...varintField(1, 7), ...bytesField(3, transfer)];
  const payload = bytesField(7, request);
  const topic = new TextEncoder().encode('@cirkit');
  return new Uint8Array([topic.length, 0, ...topic, ...payload]);
}

function i2cRequestFrame(read = false, peer = 'cirkit'): Uint8Array {
  const transaction = [
    ...varintField(2, 0x27),
    ...(read ? [] : bytesField(3, [0x44])),
    ...varintField(4, read ? 1 : 0),
  ];
  const request = [...varintField(1, 3), ...bytesField(2, transaction)];
  const payload = bytesField(7, request);
  const topic = new TextEncoder().encode(`@${peer}`);
  return new Uint8Array([topic.length, 0, ...topic, ...payload]);
}

describe('ESP32 runtime bus bridge', () => {
  it('enables local networking but rejects outbound TCP when no relay is configured', () => {
    setESP32EmulatorConstructor(FakeEmulator as unknown as new (chip: string) => WasmEmulator);
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    runtime.loadFirmware(Buffer.from(mergedFixture()).toString('base64'));
    const emulator = FakeEmulator.instances[FakeEmulator.instances.length - 1]!;
    expect(emulator.networkEnabled).toBe(true);
    expect(emulator.relayUrl).toBeNull();
    // TCP_OPEN: length 11, type 1, flow 7, destination IPv4 and port.
    emulator.networkEvents = Uint8Array.from([11, 0, 0, 0, 1, 7, 0, 0, 0, 1, 1, 1, 1, 80, 0]);
    runtime.executeCycles(100);
    expect(emulator.networkReplies).toEqual([[7, false]]);
    runtime.dispose();
  });
  it('routes equal I2C addresses on distinct pin pairs to independent targets', () => {
    setESP32EmulatorConstructor(FakeEmulator as unknown as new (chip: string) => WasmEmulator);
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    runtime.loadFirmware(Buffer.from(mergedFixture()).toString('base64'));
    runtime.setPinInputVoltages({}, {}, 3.3, undefined, [0x27], [], {
      gpioNets: {}, uartRxBytes: [], i2cTargets: [
        { partId: 'lcd-a', address: 0x27, sda: 21, scl: 22 },
        { partId: 'lcd-b', address: 0x27, sda: 25, scl: 26 },
      ],
    });
    const emulator = FakeEmulator.instances[FakeEmulator.instances.length - 1]!;
    emulator.inbound.length = 0;
    emulator.outbound.push(i2cRequestFrame(false, 'cirkit-i2c-0'), i2cRequestFrame(true, 'cirkit-i2c-1'));
    const result = runtime.executeCycles(100);
    expect(result.i2cWriteEvents).toEqual([{ address: 0x27, bytes: [0x44], targetId: 'lcd-a' }]);
    expect(emulator.inbound).toEqual([
      {peer: 'cirkit-i2c-0', data: espCosimMessages.i2cReply(3n, 0, 0n, true)},
      {peer: 'cirkit-i2c-1', data: espCosimMessages.i2cReply(3n, 1, 0n, true, 0xff)},
    ]);
    runtime.dispose();
  });

  it('uses reported SPI pads instead of trusting the default controller jumper', () => {
    setESP32EmulatorConstructor(FakeEmulator as unknown as new (chip: string) => WasmEmulator);
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    runtime.loadFirmware(Buffer.from(mergedFixture()).toString('base64'));
    runtime.setPinInputVoltages({}, {}, 3.3, undefined, [], [3], {
      gpioNets: { 25: 'joined', 26: 'joined', 23: 'a', 19: 'b' }, i2cTargets: [], uartRxBytes: [],
    });
    const emulator = FakeEmulator.instances[FakeEmulator.instances.length - 1]!;
    emulator.inbound.length = 0;
    emulator.outbound.push(spiRequestFrame(3, [25, 26]), spiRequestFrame(3, [23, 19]));
    runtime.executeCycles(100);
    expect(emulator.inbound).toEqual([
      {peer: 'cirkit', data: espCosimMessages.spiReply(7n, [0xa5], 0n, true)},
      {peer: 'cirkit', data: espCosimMessages.spiReply(7n, [0xff], 0n, false)},
    ]);
    runtime.dispose();
  });

  it('forwards raw UART bytes without UTF-8 decoding', () => {
    setESP32EmulatorConstructor(FakeEmulator as unknown as new (chip: string) => WasmEmulator);
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    runtime.loadFirmware(Buffer.from(mergedFixture()).toString('base64'));
    const bytes = [0, 0xa5, 0xff];
    runtime.setPinInputVoltages({}, {}, 3.3, undefined, [], [], { gpioNets: {}, i2cTargets: [], uartRxBytes: bytes });
    const emulator = FakeEmulator.instances[FakeEmulator.instances.length - 1]!;
    expect(emulator.inbound[emulator.inbound.length - 1]).toEqual({ peer: 'cirkit', data: espCosimMessages.uartRx(bytes, 0n) });
    const topic = new TextEncoder().encode('@cirkit');
    const payload = bytesField(10, [...varintField(1, 2), ...bytesField(2, bytes)]);
    emulator.outbound.push(new Uint8Array([topic.length, 0, ...topic, ...payload]));
    expect(runtime.executeCycles(100).uartTxBytes).toEqual(bytes);
    expect(runtime.executeCycles(100).uartTxBytes).toEqual([]);
    runtime.dispose();
  });
  it('exposes GPIO pull-up and serial RX to the circuit bridge', () => {
    setESP32EmulatorConstructor(FakeEmulator as unknown as new (chip: string) => WasmEmulator);
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    runtime.loadFirmware(Buffer.from(mergedFixture()).toString('base64'));
    const emulator = FakeEmulator.instances[FakeEmulator.instances.length - 1]!;
    emulator.pullUp = true;
    runtime.sendSerialBytes([65]);
    const result = runtime.executeCycles(20);
    expect(result.pinStates.d21.mode).toBe('input_pullup');
    expect(result.pinStates.d21.floating).toBe(false);
    expect(emulator.inputs).toContainEqual([21, true]);
    expect(result.rxActive).toBe(true);
    expect(runtime.executeCycles(20).rxActive).toBe(false);
    emulator.restarting = true;
    expect(runtime.executeCycles(100).cyclesExecuted).toBe(100);
    runtime.dispose();
  });

  it('uses per-board Wi-Fi credentials and connects the configured internet relay', () => {
    FakeEmulator.instances = [];
    setESP32EmulatorConstructor(FakeEmulator as unknown as new (chip: string) => WasmEmulator);
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    runtime.configureWifiSimulation({
      ssid: 'Lab Network',
      password: 'test-pass-123',
      internetAccess: true,
      relayUrl: 'ws://127.0.0.1:8787',
    });
    runtime.initialize();
    const emulator = FakeEmulator.instances[FakeEmulator.instances.length - 1]!;
    expect(emulator.wifiConfig).toEqual(['Lab Network', 'test-pass-123']);
    expect(emulator.relayUrl).toBe('ws://127.0.0.1:8787');
    runtime.dispose();
  });

  it('rejects symbol-less BLE firmware at startup instead of failing on scan', () => {
    setESP32EmulatorConstructor(FakeEmulator as unknown as new (chip: string) => WasmEmulator);
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    runtime.configureWifiSimulation({ ssid: 'Cirkit', password: '', internetAccess: false, bleEnabled: true });
    const firmware = Buffer.from(mergedFixture()).toString('base64');
    expect(() => runtime.loadFirmware(firmware)).toThrow(/missing BLE application symbols/);
    runtime.dispose();
  });

  it('bridges virtual phone TCP and BLE to emulator events without synthesizing traffic', () => {
    setESP32EmulatorConstructor(FakeEmulator as unknown as new (chip: string) => WasmEmulator);
    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    runtime.configureWifiSimulation({ ssid: 'Cirkit', password: '', internetAccess: false, bleEnabled: true });
    runtime.loadFirmware({ format: 'bin', boardId: ESP32_DEVKIT_V1_BOARD.id, toolchainId: 'custom',
      payload: Buffer.from(mergedFixture()).toString('base64'), encoding: 'base64', metadata: { esp32Elf: 'AA==' } });
    const emulator = FakeEmulator.instances[FakeEmulator.instances.length - 1]!;
    runtime.phoneCommand({ type: 'tcpConnect', port: 80 });
    runtime.phoneCommand({ type: 'tcpSend', bytes: [65] });
    emulator.networkEvents = Uint8Array.from([6,0,0,0,2,42,0,0,0,66]);
    runtime.phoneCommand({ type: 'scan', enabled: true });
    runtime.phoneCommand({ type: 'bleConnect', address: [1,2,3,4,5,6] });
    emulator.bleEvents = Uint8Array.from([10,0,0,0,2,1,0,1,2,3,4,5,6,0]);
    runtime.executeCycles(100);
    expect(runtime.phoneCommand({ type: 'poll' }).events).toEqual([
      {type: 'tcpData', bytes: [66]}, {type: 'bleConnected', connection: 1, status: 0},
    ]);
    runtime.phoneCommand({ type: 'att', connection: 1, bytes: [0x0a,1,0] });
    expect(emulator.phoneWrites).toEqual([[65], [0x0a,1,0]]);
    runtime.phoneCommand({ type: 'close' });
    expect(() => runtime.phoneCommand({ type: 'tcpSend', bytes: [1] })).toThrow(/Open a TCP/);
    runtime.dispose();
  });

  it('acknowledges an attached I2C LCD and echoes a wired SPI loopback', () => {
    FakeEmulator.instances = [];
    setESP32EmulatorConstructor(FakeEmulator as unknown as new (chip: string) => WasmEmulator);

    const runtime = new ESP32Runtime(ESP32_DEVKIT_V1_BOARD);
    runtime.loadFirmware({
      format: 'bin',
      boardId: ESP32_DEVKIT_V1_BOARD.id,
      toolchainId: 'custom',
      payload: Buffer.from(mergedFixture()).toString('base64'),
      encoding: 'base64',
    });
    runtime.setPinInputVoltages({}, {}, 3.3, undefined, [0x27], [3]);

    const emulator = FakeEmulator.instances[FakeEmulator.instances.length - 1]!;
    emulator.inbound.length = 0;
    emulator.outbound.push(i2cRequestFrame(), i2cRequestFrame(true));
    emulator.outbound.push(spiRequestFrame(), spiRequestFrame(2));
    const result = runtime.executeCycles(100);

    expect(result.i2cWriteEvents).toEqual([{ address: 0x27, bytes: [0x44] }]);
    expect(result.spiTransferEvents).toEqual([{
      bus: 3,
      chipSelectSlot: 0,
      write: [0xa5],
      readLength: 1,
    }, { bus: 2, chipSelectSlot: 0, write: [0xa5], readLength: 1 }]);
    expect(emulator.inbound.slice(-4)).toEqual([
      { peer: 'cirkit', data: espCosimMessages.i2cReply(3n, 0, 0n, true) },
      { peer: 'cirkit', data: espCosimMessages.i2cReply(3n, 1, 0n, true, 0x44) },
      { peer: 'cirkit', data: espCosimMessages.spiReply(7n, [0xa5], 0n, true) },
      { peer: 'cirkit', data: espCosimMessages.spiReply(7n, [0xff], 0n, false) },
    ]);
    runtime.dispose();
  });
});
