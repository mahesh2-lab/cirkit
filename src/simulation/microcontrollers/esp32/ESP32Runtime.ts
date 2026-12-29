import { runtimeBackendRegistry } from '../core/RuntimeBackendRegistry';
import type {
  BoardDefinition,
  Esp32BusWiring,
  FirmwareArtifact,
  McuExecutionSliceResult,
  McuPinElectricalState,
  McuRuntimeDiagnostics,
  McuRuntimeSnapshot,
  MicrocontrollerRuntime,
  RuntimeBackend,
  RuntimeCapabilities,
  SimulationClockDomain,
} from '../core/types';
import type { WasmEmulator } from './vendor/esp_emu.js';
import { espCosimMessages } from './esp32Cosim';
import { validateEsp32MergedFirmware } from './validateEsp32Firmware';
import { checkedBytes, decodeBleEvent, wirelessFrames, type PhoneCommand, type PhoneEvent, type PhoneResult } from './phoneProtocol';
import { normalizeEsp32WifiConfig } from './wifiConfig';

const MAX_CYCLES_PER_SLICE = 2_000_000;
const WIFI_SSID = 'myssid';
const WIFI_PASSWORD = '';
const OUTPUT_OHMS = 40;
const INPUT_OHMS = 1e8;
// ESP32 IO_MUX pad offsets (Arduino ESP32 core soc/io_mux_reg.h).
const IO_MUX_OFFSETS = [0x44, 0x88, 0x40, 0x84, 0x48, 0x6c, 0x60, 0x64, 0x68, 0x54, 0x58, 0x5c,
  0x34, 0x38, 0x30, 0x3c, 0x4c, 0x50, 0x70, 0x74, 0x78, 0x7c, 0x80, 0x8c, 0x90, 0x24, 0x28, 0x2c,
  0, 0, 0, 0, 0x1c, 0x20];
const COSIM_PEER = 'cirkit';
const MAX_COSIM_MESSAGES_PER_SLICE = 256;

export const ESP32_RUNTIME_CAPABILITIES: RuntimeCapabilities = {
  executionMode: 'browser-worker',
  supportedFirmwareFormats: ['bin'],
  canStepInstruction: false,
  canStepCycles: true,
  canPauseResume: true,
  hasSerialMonitor: true,
  supportsPullUp: true,
  supportsPullDown: true,
  supportedPeripherals: {
    gpio: 'emulated',
    // ADC inputs, PWM waveforms and bus transactions use co-simulation.
    adc: 'emulated',
    pwm: 'emulated',
    uart: 'partial', // UART0 console plus raw hardware UART on GPIO17/16.
    // Powered LCD targets route by their wired pads, including both controllers.
    i2c: 'partial',
    // Wired MOSI/MISO loopback requires one selected hardware CS slot.
    // Arduino ESP32's unused CS slots must be disabled; see compatibility docs.
    // Device-specific slave models are not yet available.
    spi: 'partial',
    timers: 'emulated',
    interrupts: 'emulated',
    // Virtual phone BLE central and local TCP; internet requires an external relay.
    wifi: 'partial',
    ble: 'partial',
    // No analog DAC output or capacitive touch bridge is exposed to circuits.
    dac: 'unsupported',
    touch: 'unsupported',
  },
};

type EmulatorConstructor = new (chip: string) => WasmEmulator;
let Emulator: EmulatorConstructor | null = null;

/** Called by the dedicated browser worker after loading Espressif's WASM module. */
export function setESP32EmulatorConstructor(ctor: EmulatorConstructor): void {
  Emulator = ctor;
}

export class ESP32Runtime implements MicrocontrollerRuntime {
  readonly boardId: string;
  readonly backendId = 'esp32-wasm';
  readonly capabilities = ESP32_RUNTIME_CAPABILITIES;
  readonly clockDomain: SimulationClockDomain;

  private emulator: WasmEmulator | null = null;
  private firmwareLoaded = false;
  private firmwareFormat: FirmwareArtifact['format'] | undefined;
  private initialized = false;
  private paused = true;
  private disposed = false;
  private currentVcc: number;
  private externalVoltages: Record<string, number> = {};
  private externalConnected: Record<string, boolean> = {};
  private releasedPins = new Set<string>();
  private pinStates: Record<string, McuPinElectricalState> = {};
  private lastError: string | null = null;
  private serialBaudRate = 115200;
  private i2cSlaveAddresses: number[] = [];
  private i2cPortValues = new Map<number, number>();
  private i2cTargetValues = new Map<string, number>();
  private esp32BusWiring?: Esp32BusWiring;
  private i2cPeers = new Map<string, Esp32BusWiring['i2cTargets'][number]>();
  private pendingUartTxBytes: number[] = [];
  private spiLoopbackBuses: number[] = [];
  private serialRxActive = false;
  private cosimRegistrationKey = '';
  private pendingI2cWriteEvents: NonNullable<McuExecutionSliceResult['i2cWriteEvents']> = [];
  private pendingSpiTransferEvents: Array<{ bus: number; chipSelectSlot: number; write: number[]; readLength: number }> = [];
  private pwmByGpio: Record<number, { periodNs: bigint; highNs: bigint }> = {};
  private bleReady = false;
  private bleConnection: number | undefined;
  private bleConnecting = false;
  private tcpFlow: number | undefined;
  private phoneEvents: PhoneEvent[] = [];
  private wifiConfig: NonNullable<BoardDefinition['wifiSimulation']>;

  constructor(readonly board: BoardDefinition) {
    this.boardId = board.id;
    this.currentVcc = board.vcc;
    this.wifiConfig = {
      ssid: board.wifiSimulation?.ssid ?? WIFI_SSID,
      password: board.wifiSimulation?.password ?? WIFI_PASSWORD,
      internetAccess: board.wifiSimulation?.internetAccess ?? false,
      relayUrl: board.wifiSimulation?.relayUrl ?? '',
      bleEnabled: board.wifiSimulation?.bleEnabled ?? false,
    };
    this.clockDomain = {
      boardId: board.id,
      clockHz: board.clockHz,
      maxCyclesPerSlice: MAX_CYCLES_PER_SLICE,
      timeScale: 1,
    };
  }

  configureWifiSimulation(config: NonNullable<BoardDefinition['wifiSimulation']>): void {
    this.wifiConfig = normalizeEsp32WifiConfig(config);
  }

  initialize(): void {
    this.assertUsable();
    if (!Emulator) {
      throw new Error('ESP32 browser emulator has not finished loading.');
    }
    this.emulator?.free();
    this.emulator = null;
    this.initialized = false;
    this.firmwareLoaded = false;
    this.bleReady = false;
    this.bleConnection = undefined;
    this.bleConnecting = false;
    this.tcpFlow = undefined;
    this.phoneEvents = [];
    this.paused = true;
    const emulator = new Emulator('esp32');
    this.emulator = emulator;
    emulator.load_default_rom();
    emulator.set_wifi_config(this.wifiConfig.ssid, this.wifiConfig.password);
    // Local NAT enables gateway/ICMP without granting host Internet access.
    emulator.net_enable(true);
    // The emulator's built-in soft AP/DHCP works offline. Internet traffic is
    // bridged only when the user opts in and provides a running esp-emu-relay.
    if (this.wifiConfig.internetAccess && this.wifiConfig.relayUrl) {
      emulator.net_set_relay(this.wifiConfig.relayUrl);
    }
    emulator.cosim_attach(1_000);
    this.initialized = true;
    this.serialRxActive = false;
    this.lastError = null;
    this.firmwareFormat = undefined;
    this.cosimRegistrationKey = '';
    this.i2cPeers.clear();
    this.i2cTargetValues.clear();
    this.pendingUartTxBytes = [];
    this.pendingI2cWriteEvents = [];
    this.i2cPortValues.clear();
    this.pendingSpiTransferEvents = [];
    this.pwmByGpio = {};
    this.syncCosimRegistration();
    this.pinStates = this.buildPinStates();
  }

  loadFirmware(firmware: FirmwareArtifact | string): void {
    this.assertUsable();
    const payload = typeof firmware === 'string' ? firmware : firmware.payload;
    const format = typeof firmware === 'string' ? 'bin' : firmware.format;
    if (format !== 'bin') {
      throw new Error(`ESP32 browser runtime expects a merged flash .bin image, got "${format}".`);
    }
    if (typeof firmware !== 'string' && firmware.encoding !== 'base64') {
      throw new Error('ESP32 flash firmware must be base64 encoded.');
    }
    if (!payload.trim()) throw new Error('ESP32 firmware image is empty.');

    // Espressif's browser runner creates a fresh chip for each firmware load.
    // This also makes recompiling and reloading a sketch deterministic.
    if (typeof firmware !== 'string' && firmware.boardId !== this.boardId) {
      throw new Error('Firmware targets a different microcontroller board.');
    }
    if (payload.length > Math.ceil(this.board.flashBytes / 3) * 4) {
      throw new Error('ESP32 firmware exceeds the board flash capacity.');
    }
    const bytes = decodeBase64(payload);
    validateEsp32MergedFirmware(bytes, this.board.flashBytes);
    this.initialize();
    this.emulator!.load_firmware(bytes);
    const elf = typeof firmware === 'string' ? undefined : firmware.metadata?.esp32Elf;
    if (this.wifiConfig.bleEnabled) {
      if (typeof elf !== 'string' || !elf.length || elf.length > 4 * 1024 * 1024) {
        throw new Error('ESP32 firmware is missing BLE application symbols. Refresh the compiler image and recompile.');
      }
      try {
        this.emulator!.set_panic_intercept(false);
        this.emulator!.load_app_elf(decodeBase64(elf));
        this.bleReady = true;
      } catch (error) {
        throw new Error('ESP32 BLE application symbols could not be loaded: ' + (error instanceof Error ? error.message : String(error)));
      }
    }
    this.firmwareLoaded = true;
    this.firmwareFormat = 'bin';
    this.paused = false;
    this.lastError = null;
    this.pinStates = this.buildPinStates();
  }

  start(): void { this.paused = false; }
  stop(): void { this.paused = true; }

  setPinInputVoltages(
    voltages: Record<string, number>,
    connectedPins: Record<string, boolean> = {},
    vcc = this.board.vcc,
    _aref?: number,
    i2cSlaveAddresses: readonly number[] = [],
    spiLoopbackBuses: number[] = [],
    esp32BusWiring?: Esp32BusWiring,
  ): void {
    for (const pin of this.board.pins) {
      if (this.externalConnected[pin.pinId] && !connectedPins[pin.pinId]) this.releasedPins.add(pin.pinId);
    }
    this.externalVoltages = { ...voltages };
    this.externalConnected = { ...connectedPins };
    this.currentVcc = vcc;
    this.i2cSlaveAddresses = [...new Set(i2cSlaveAddresses)].filter(
      (address) => Number.isInteger(address) && address >= 0 && address <= 0x7f,
    );
    for (const address of this.i2cPortValues.keys()) {
      if (!this.i2cSlaveAddresses.includes(address)) this.i2cPortValues.delete(address);
    }
    this.spiLoopbackBuses = spiLoopbackBuses;
    this.esp32BusWiring = esp32BusWiring;
    this.syncCosimRegistration();
    if (esp32BusWiring?.uartRxBytes.length && this.emulator) {
      this.emulator.cosim_push_inbound(COSIM_PEER, espCosimMessages.uartRx(esp32BusWiring.uartRxBytes, this.cosimTimeNs()));
      this.emulator.cosim_service();
    }
    this.driveAnalogInputs();
  }

  sendSerialBytes(bytes: readonly number[]): void {
    if (!this.emulator || this.disposed || bytes.length === 0) return;
    this.emulator.uart_input(new Uint8Array(bytes));
    this.serialRxActive = true;
  }

  executeCycles(maxCycles: number): McuExecutionSliceResult {
    this.assertUsable();
    if (!this.emulator) this.initialize();
    const emulator = this.emulator!;
    let cyclesExecuted = 0;
    let output = '';

    if (this.firmwareLoaded && !this.paused) {
      try {
        this.applyDigitalInputs();
        this.pumpCosim();
        let remaining = Math.max(0, Math.min(MAX_CYCLES_PER_SLICE, Math.floor(maxCycles)));
        let safety = 0;
        while (remaining > 0 && safety < MAX_COSIM_MESSAGES_PER_SLICE) {
          const before = emulator.cycles();
          output += emulator.run_until(remaining);
          const progressed = Math.max(0, emulator.cycles() - before);
          remaining -= progressed;
          cyclesExecuted += progressed;
          this.pumpCosim();
          this.drainNetworkEvents();
          if (this.bleReady) this.drainBleEvents();
          safety += 1;
          if (progressed === 0 && !emulator.cosim_awaiting_device()) break;
        }
        if (emulator.needs_restart()) {
          this.pwmByGpio = {};
          this.resetPhoneLinks();
          emulator.restart();
        }
        if (emulator.faulted()) {
          this.lastError = emulator.fault_report() || 'ESP32 firmware faulted.';
          this.paused = true;
        }
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error);
        this.paused = true;
      }
    }

    this.pinStates = this.buildPinStates();
    const uart = emulator.read_memory(0x3ff40014, 16);
    if (uart.length === 16) {
      const registers = new DataView(uart.buffer, uart.byteOffset, uart.byteLength);
      const divider = registers.getUint32(0, true);
      const divisor = (divider & 0xfffff) + ((divider >>> 20) & 15) / 16;
      const clock = registers.getUint32(12, true) & (1 << 27) ? 80_000_000 : 1_000_000;
      if (divisor > 0) this.serialBaudRate = Math.round(clock / divisor);
    }
    const serialTxBytes = output ? Array.from(new TextEncoder().encode(output)) : [];
    const i2cWriteEvents = this.pendingI2cWriteEvents;
    this.pendingI2cWriteEvents = [];
    const spiTransferEvents = this.pendingSpiTransferEvents;
    this.pendingSpiTransferEvents = [];
    const uartTxBytes = this.pendingUartTxBytes;
    this.pendingUartTxBytes = [];
    const led = this.pinStates[this.board.electrical.builtInLedPinId ?? 'd2'];
    const builtInLedDuty = led?.dutyCycle ?? (led?.mode === 'output_high' ? 1 : 0);
    const totalCycles = emulator.cycles();
    const rxActive = this.serialRxActive;
    this.serialRxActive = false;

    return {
      cyclesExecuted,
      totalCycles,
      simTimeMs: emulator.emulated_us() / 1000,
      pinStates: { ...this.pinStates },
      serialTxBytes,
      i2cWriteEvents,
      spiTransferEvents,
      uartTxBytes,
      txActive: serialTxBytes.length > 0,
      rxActive,
      baudRate: this.serialBaudRate,
      builtInLedHigh: builtInLedDuty >= 0.5,
      builtInLedDuty,
      pc: emulator.pc(),
      wifiRelay: this.getWifiRelayStatus(),
      ...(this.lastError ? { runtimeError: this.lastError } : {}),
    };
  }

  stepInstruction(): McuExecutionSliceResult {
    throw new Error('The ESP32 emulator advances in cycle slices; instruction stepping is not supported.');
  }

  pause(): void { this.paused = true; }
  resume(): void { if (!this.disposed) this.paused = false; }
  reset(): void {
    this.assertUsable();
    this.pwmByGpio = {};
    this.serialRxActive = false;
    this.pendingI2cWriteEvents = [];
    this.i2cPortValues.clear();
    this.i2cTargetValues.clear();
    this.pendingUartTxBytes = [];
    this.pendingSpiTransferEvents = [];
    this.resetPhoneLinks();
    if (this.firmwareLoaded) this.emulator?.restart();
    else this.initialize();
    this.paused = false;
    this.lastError = null;
    this.pinStates = this.buildPinStates();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.paused = true;
    this.emulator?.free();
    this.emulator = null;
  }

  getState(): McuRuntimeSnapshot {
    const emulator = this.emulator;
    return {
      boardId: this.boardId,
      backendId: this.backendId,
      initialized: this.initialized,
      running: this.firmwareLoaded && !this.paused && !this.disposed,
      paused: this.paused,
      firmwareLoaded: this.firmwareLoaded,
      firmwareFormat: this.firmwareFormat,
      totalCycles: emulator?.cycles() ?? 0,
      simTimeMs: emulator ? emulator.emulated_us() / 1000 : 0,
      pc: emulator?.pc() ?? 0,
      baudRate: this.serialBaudRate,
      pinStates: { ...this.pinStates },
      capabilities: this.capabilities,
    };
  }

  getDiagnostics(): McuRuntimeDiagnostics {
    const emulator = this.emulator;
    return {
      boardId: this.boardId,
      backendId: this.backendId,
      mcu: this.board.mcu,
      architecture: this.board.architecture,
      clockHz: this.board.clockHz,
      totalCycles: emulator?.cycles() ?? 0,
      simTimeMs: emulator ? emulator.emulated_us() / 1000 : 0,
      pc: emulator?.pc() ?? 0,
      sp: 0,
      sreg: 0,
      baudRate: this.serialBaudRate,
      floatingInputPins: this.board.pins
        .filter((pin) => this.pinStates[pin.pinId]?.floating)
        .map((pin) => pin.pinId),
      adcVoltages: Object.fromEntries(
        this.board.pins
          .filter((pin) => pin.gpioNumber !== undefined && pin.capabilities.includes('analog') && this.externalConnected[pin.pinId])
          .map((pin) => [pin.pinId, this.externalVoltages[pin.pinId] ?? 0]),
      ),
      lastError: this.lastError,
    };
  }

  private readPullModes(): Map<number, 'input_pullup' | 'input_pulldown'> {
    const modes = new Map<number, 'input_pullup' | 'input_pulldown'>();
    const mux = this.emulator?.read_memory(0x3ff49000, 0x94);
    const rtc = this.emulator?.read_memory(0x3ff48484, 0x30);
    if (!mux || mux.length !== 0x94) return modes;
    const digital = new DataView(mux.buffer, mux.byteOffset, mux.byteLength);
    const rtcIo = rtc?.length === 0x30 ? new DataView(rtc.buffer, rtc.byteOffset, rtc.byteLength) : null;
    // RTC_IO pull-up bit offsets for DAC, crystal and touch pads.
    const rtcPads: Record<number, [number, number]> = {
      25: [0, 27], 26: [4, 27], 32: [8, 22], 33: [8, 27],
      4: [16, 27], 0: [20, 27], 2: [24, 27], 15: [28, 27],
      13: [32, 27], 12: [36, 27], 14: [40, 27], 27: [44, 27],
    };
    for (const pin of this.board.pins) {
      const gpio = pin.gpioNumber;
      if (gpio === undefined || !IO_MUX_OFFSETS[gpio]) continue;
      const value = digital.getUint32(IO_MUX_OFFSETS[gpio], true);
      const pad = rtcPads[gpio];
      const rtcPull = pad && rtcIo ? (rtcIo.getUint32(pad[0], true) >>> pad[1]) & 3 : 0;
      if ((value & (1 << 8)) || (rtcPull & 1)) modes.set(gpio, 'input_pullup');
      else if ((value & (1 << 7)) || (rtcPull & 2)) modes.set(gpio, 'input_pulldown');
    }
    return modes;
  }

  private applyDigitalInputs(): void {
    const state = this.emulator!.gpio_state();
    const mux = this.readPullModes();
    for (const pin of this.board.pins) {
      const gpio = pin.gpioNumber;
      if (gpio === undefined) continue;
      const mask = 1 << (gpio & 31);
      const outputEnable = gpio < 32 ? state[2] : state[3];
      if ((outputEnable & mask) !== 0) continue;
      const pull = (mux.get(gpio) ?? "input");
      if (this.externalConnected[pin.pinId]) {
        this.emulator!.gpio_set_input(gpio, (this.externalVoltages[pin.pinId] ?? 0) >= this.board.electrical.logicHighMinV);
      } else if (pull !== 'input' || this.releasedPins.has(pin.pinId)) {
        this.emulator!.gpio_set_input(gpio, pull === 'input_pullup');
      }
      this.releasedPins.delete(pin.pinId);
    }
  }

  private getI2cGpios(): { scl: number; sda: number } | null {
    const scl = this.board.pins.find((pin) => pin.capabilities.includes('i2c') && pin.gpioNumber === 22)?.gpioNumber;
    const sda = this.board.pins.find((pin) => pin.capabilities.includes('i2c') && pin.gpioNumber === 21)?.gpioNumber;
    return scl === undefined || sda === undefined ? null : { scl, sda };
  }

  private getAnalogGpios(): number[] {
    return this.board.pins
      .filter((pin) => pin.capabilities.includes('analog') && pin.gpioNumber !== undefined)
      .map((pin) => pin.gpioNumber!);
  }

  private getPwmGpios(): number[] {
    return this.board.pins
      .filter((pin) => pin.gpioNumber !== undefined && pin.capabilities.includes('pwm'))
      .map((pin) => pin.gpioNumber!);
  }

  private getConnectedSpiChipSelectGpios(): number[] {
    // Register the DevKit's default VSPI/HSPI select pads. Other SPI pins are
    // data/clock lines; treating every connected SPI-capable pad as CS shifts
    // the emulator's chip-select slot mapping and causes transfers to miss.
    const defaultSelectGpios = new Set([5, 15]);
    const nets = Object.values(this.esp32BusWiring?.gpioNets ?? {});
    if (new Set(nets).size < nets.length) {
      // The hardware CS may be remapped. The actual data pads in SpiTransfer
      // determine whether a physical jumper answers, not the selected CS pad.
      return this.board.pins.flatMap((pin) => pin.gpioNumber !== undefined && pin.gpioNumber < 34 ? [pin.gpioNumber] : []);
    }
    return this.board.pins
      .filter((pin) => pin.gpioNumber !== undefined && defaultSelectGpios.has(pin.gpioNumber))
      .map((pin) => pin.gpioNumber!)
      .filter((gpio, index, all) => all.indexOf(gpio) === index)
      .sort((a, b) => a - b);
  }

  private syncCosimRegistration(): void {
    const emulator = this.emulator;
    const i2c = this.getI2cGpios();
    if (!emulator || !i2c) return;
    const wiring = this.esp32BusWiring;
    // The vendor falls back to a built-in test EEPROM on an unclaimed I2C
    // port. Claim its address on the default pads and NACK it if no real part is there.
    const addresses = wiring
      ? (wiring.i2cTargets.some((target) => target.scl === i2c.scl && target.sda === i2c.sda) ? [] : [0x50])
      : [...this.i2cSlaveAddresses].sort((a, b) => a - b);
    const pwmGpios = this.getPwmGpios();
    const spiChipSelectGpios = this.getConnectedSpiChipSelectGpios();
    const targets = wiring?.i2cTargets ?? [];
    const key = `${addresses.join(',')}|${this.getAnalogGpios().join(',')}|${pwmGpios.join(',')}|${spiChipSelectGpios.join(',')}|${JSON.stringify(targets)}|${Boolean(wiring)}`;
    if (key === this.cosimRegistrationKey) return;
    if (this.cosimRegistrationKey) emulator.cosim_unplug(COSIM_PEER);
    for (const peer of this.i2cPeers.keys()) emulator.cosim_unplug(peer);
    this.i2cPeers.clear();
    for (const id of this.i2cTargetValues.keys()) {
      if (!targets.some((target) => target.partId === id)) this.i2cTargetValues.delete(id);
    }
    this.cosimRegistrationKey = key;
    emulator.cosim_push_inbound(
      COSIM_PEER,
      espCosimMessages.registration(addresses, this.getAnalogGpios(), i2c.scl, i2c.sda, pwmGpios, spiChipSelectGpios, wiring ? { tx: 17, rx: 16 } : undefined),
    );
    for (const [index, target] of targets.entries()) {
      const peer = `${COSIM_PEER}-i2c-${index}`;
      this.i2cPeers.set(peer, target);
      emulator.cosim_push_inbound(peer, espCosimMessages.registration([target.address], [], target.scl, target.sda));
    }
    emulator.cosim_service();
    this.pumpCosim();
  }

  private cosimTimeNs(): bigint {
    return BigInt(Math.max(0, Math.floor(this.emulator?.emulated_us() ?? 0))) * 1_000n;
  }

  phoneCommand(command: PhoneCommand): PhoneResult {
    if (!this.emulator || !this.firmwareLoaded) throw new Error('Compile and start ESP32 firmware first.');
    const emulator = this.emulator;
    if (command.type === 'close') {
      if (this.bleReady) {
        emulator.ble_scan(false);
        if (this.bleConnection !== undefined) emulator.ble_disconnect(this.bleConnection);
      }
      if (this.tcpFlow !== undefined) emulator.net_tcp_close(this.tcpFlow, true);
      this.tcpFlow = undefined;
      this.bleConnection = undefined;
      this.bleConnecting = false;
      this.phoneEvents = [];
    } else if (command.type !== 'poll') {
      if (command.type.startsWith('tcp')) {
        if (this.wifiConfig.internetAccess) throw new Error('Local phone Wi-Fi requires internet relay to be off.');
        if (command.type === 'tcpConnect') {
          if (!Number.isInteger(command.port) || command.port < 1 || command.port > 65535) throw new Error('Enter a port from 1 to 65535.');
          if (this.tcpFlow !== undefined) throw new Error('Close the existing connection first.');
          this.tcpFlow = emulator.net_tcp_connect(command.port);
        } else if (this.tcpFlow !== undefined) {
          if (command.type === 'tcpSend') emulator.net_tcp_send(this.tcpFlow, checkedBytes(command.bytes));
          if (command.type === 'tcpClose') {
            emulator.net_tcp_close(this.tcpFlow, false);
            this.tcpFlow = undefined;
          }
        } else throw new Error('Open a TCP connection first.');
      } else {
        if (!this.wifiConfig.bleEnabled) throw new Error('Enable Bluetooth LE in ESP32 Settings and restart simulation.');
        if (!this.bleReady) throw new Error('BLE symbols unavailable. Recompile with the updated compiler.');
        if (command.type === 'scan') emulator.ble_scan(command.enabled);
        if (command.type === 'bleConnect') {
          if (command.address.length !== 6) throw new Error('Invalid BLE address.');
          if (this.bleConnecting || this.bleConnection !== undefined) throw new Error('A BLE connection is already active or pending.');
          emulator.ble_connect(checkedBytes(command.address, 6));
          this.bleConnecting = true;
        }
        if (command.type === 'bleDisconnect' || command.type === 'att') {
          if (this.bleConnection === undefined || command.connection !== this.bleConnection) throw new Error('No active BLE connection.');
          if (command.type === 'bleDisconnect') emulator.ble_disconnect(command.connection);
          else emulator.ble_att_send(command.connection, checkedBytes(command.bytes, 512));
        }
      }
    }
    const events = this.phoneEvents.splice(0);
    return { events };
  }

  private resetPhoneLinks(): void {
    if (this.bleConnection !== undefined) this.addPhoneEvent({ type: 'bleDisconnected', connection: this.bleConnection });
    if (this.tcpFlow !== undefined) this.addPhoneEvent({ type: 'tcpClosed' });
    this.bleConnection = undefined;
    this.bleConnecting = false;
    this.tcpFlow = undefined;
  }

  private addPhoneEvent(event: PhoneEvent): void {
    if (this.phoneEvents.length >= 128) this.phoneEvents.shift();
    this.phoneEvents.push(event);
  }

  private drainBleEvents(): void {
    for (const frame of wirelessFrames(this.emulator!.ble_event_drain())) {
      const event = decodeBleEvent(frame.type, frame.body);
      if (!event) continue;
      if (event.type === 'bleConnected') {
        if (!this.bleConnecting) {
          if (event.status === 0) this.emulator!.ble_disconnect(event.connection);
          continue;
        }
        this.bleConnecting = false;
        if (event.status === 0) this.bleConnection = event.connection;
      }
      if (event.type === 'bleDisconnected') this.bleConnection = undefined;
      this.addPhoneEvent(event);
    }
  }

  private drainNetworkEvents(): void {
    const emulator = this.emulator!;
    const events = emulator.net_event_drain();
    if (this.wifiConfig.internetAccess) return; // The relay owns external flows.
    const view = new DataView(events.buffer, events.byteOffset, events.byteLength);
    for (let offset = 0; offset + 5 <= events.length;) {
      const length = view.getUint32(offset, true);
      const end = offset + 4 + length;
      if (!length || end > events.length) throw new Error('Malformed ESP32 network event.');
      // Without the opted-in relay, explicitly refuse outgoing TCP connections
      // rather than accumulating indefinitely buffered firmware traffic.
      if (events[offset + 4] === 1 && length >= 5) emulator.net_tcp_opened(view.getUint32(offset + 5, true), false);
      if (length >= 5 && this.tcpFlow !== undefined && view.getUint32(offset + 5, true) === this.tcpFlow) {
        const type = events[offset + 4];
        if (type === 2) this.addPhoneEvent({ type: 'tcpData', bytes: Array.from(events.subarray(offset + 9, Math.min(end, offset + 9 + 4096))) });
        if (type === 3) {
          this.tcpFlow = undefined;
          this.addPhoneEvent({ type: 'tcpClosed' });
        }
      }
      offset = end;
    }
  }

  private driveAnalogInputs(): void {
    const emulator = this.emulator;
    if (!emulator) return;
    const timeNs = BigInt(Math.max(0, Math.floor(emulator.emulated_us()))) * 1_000n;
    for (const pin of this.board.pins) {
      if (
        pin.gpioNumber === undefined || !pin.capabilities.includes('analog') ||
        (!this.externalConnected[pin.pinId] && !this.releasedPins.has(pin.pinId))
      ) continue;
      const millivolts = Math.round(Math.max(0, Math.min(this.currentVcc, this.externalConnected[pin.pinId] ? (this.externalVoltages[pin.pinId] ?? 0) : 0)) * 1000);
      emulator.cosim_push_inbound(
        COSIM_PEER,
        espCosimMessages.analogDrive(pin.gpioNumber, millivolts, timeNs),
      );
    }
    emulator.cosim_service();
    this.pumpCosim();
  }

  private pumpCosim(): void {
    const emulator = this.emulator;
    if (!emulator) return;
    for (let count = 0; count < MAX_COSIM_MESSAGES_PER_SLICE; count += 1) {
      const frame = emulator.cosim_take_outbound();
      if (frame.length === 0) break;
      const decoded = espCosimMessages.decodeFrame(frame);
      if (!decoded) continue;
      // The emulator also emits broadcast lifecycle messages; only consume
      // requests addressed to Cirkit's virtual hardware bridge.
      const peer = decoded.topic.slice(1);
      if (decoded.topic[0] !== '@' || (peer !== COSIM_PEER && !this.i2cPeers.has(peer))) continue;
      const registrationError = espCosimMessages.registrationError(decoded.payload);
      if (registrationError) throw new Error(`ESP32 co-simulation (${peer}): ${registrationError}`);
      const uart = espCosimMessages.decodeUartTx(decoded.payload);
      if (uart) {
        this.pendingUartTxBytes.push(...uart);
        continue;
      }
      const request = espCosimMessages.decodeI2cRequest(decoded.payload);
      if (request) {
        if (request.readLength > 65_536) throw new Error("ESP32 I2C transfer exceeds limit.");
        const target = this.i2cPeers.get(peer);
        const acknowledged = target ? target.address === request.address : !this.esp32BusWiring && this.i2cSlaveAddresses.includes(request.address);
        if (acknowledged && request.write.length > 0) {
          this.pendingI2cWriteEvents.push({ address: request.address, bytes: request.write, ...(target ? { targetId: target.partId } : {}) });
          if (target) this.i2cTargetValues.set(target.partId, request.write[request.write.length - 1]);
          else this.i2cPortValues.set(request.address, request.write[request.write.length - 1]);
        }
        const timeNs = this.cosimTimeNs();
        emulator.cosim_push_inbound(
          peer,
          espCosimMessages.i2cReply(request.correlationId, request.readLength, timeNs, acknowledged, target ? this.i2cTargetValues.get(target.partId) : this.i2cPortValues.get(request.address)),
        );
        emulator.cosim_service();
        continue;
      }

      const spiRequest = espCosimMessages.decodeSpiRequest(decoded.payload);
      if (spiRequest) {
        if (spiRequest.readLength > 65_536) throw new Error("ESP32 SPI transfer exceeds limit.");
        this.pendingSpiTransferEvents.push({
          bus: spiRequest.bus,
          chipSelectSlot: spiRequest.chipSelectSlot,
          write: spiRequest.write,
          readLength: spiRequest.readLength,
        });
        const timeNs = BigInt(Math.max(0, Math.floor(emulator.emulated_us()))) * 1_000n;
        const [mosi, miso] = spiRequest.dataPins ?? [];
        const gpioNets = this.esp32BusWiring?.gpioNets;
        const acknowledged = gpioNets && mosi !== undefined && miso !== undefined
          ? Boolean(!spiRequest.threeWire && spiRequest.dataPins?.length === 2 && mosi !== miso && gpioNets[mosi] && gpioNets[mosi] === gpioNets[miso])
          : this.spiLoopbackBuses.includes(spiRequest.bus);
        const response = Array.from({ length: spiRequest.readLength }, (_, index) =>
          acknowledged ? (spiRequest.write[index] ?? 0xff) : 0xff,
        );
        // The co-simulation bus expects a reply even for write-only transfers;
        // omitting it leaves firmware blocked awaiting the virtual SPI target.
        emulator.cosim_push_inbound(
          COSIM_PEER,
          espCosimMessages.spiReply(spiRequest.correlationId, response, timeNs, acknowledged),
        );
        emulator.cosim_service();
        continue;
      }

      const pwm = espCosimMessages.decodePwmState(decoded.payload);
      if (pwm) {
        if (pwm.periodNs === 0n) delete this.pwmByGpio[pwm.gpio];
        else this.pwmByGpio[pwm.gpio] = { periodNs: pwm.periodNs, highNs: pwm.highNs };
      }
    }
  }

  private getWifiRelayStatus(): NonNullable<McuExecutionSliceResult['wifiRelay']> {
    if (!this.wifiConfig.internetAccess) {
      return { configured: false, connected: null, unreachable: false, activeFlows: 0, refusedFlows: 0 };
    }
    const state = this.emulator?.net_relay_state?.();
    if (!state || typeof state !== 'object') {
      return { configured: true, connected: null, unreachable: false, activeFlows: 0, refusedFlows: 0 };
    }
    const relay = state as {
      connected?: unknown;
      unreachable?: unknown;
      flows?: unknown;
      refused?: unknown;
    };
    return {
      configured: true,
      connected: typeof relay.connected === 'boolean' ? relay.connected : null,
      unreachable: relay.unreachable === true,
      activeFlows: typeof relay.flows === 'number' && Number.isFinite(relay.flows) ? relay.flows : 0,
      refusedFlows: Array.isArray(relay.refused) ? relay.refused.length : 0,
    };
  }

  private buildPinStates(): Record<string, McuPinElectricalState> {
    const state = this.emulator?.gpio_state() ?? new Uint32Array(4);
    const mux = this.readPullModes();
    const states: Record<string, McuPinElectricalState> = {};
    for (const pin of this.board.pins) {
      const gpio = pin.gpioNumber;
      if (gpio !== undefined) {
        const mask = 1 << (gpio & 31);
        const output = gpio < 32 ? state[0] : state[1];
        const enabled = gpio < 32 ? state[2] : state[3];
        const isOutput = gpio < 34 && (enabled & mask) !== 0;
        const high = (output & mask) !== 0;
        const pull = (mux.get(gpio) ?? "input");
        states[pin.pinId] = {
          pinId: pin.pinId,
          mode: isOutput ? (high ? 'output_high' : 'output_low') : pull,
          drivenVoltage: isOutput && high ? this.currentVcc : 0,
          driverVoltageNominal: isOutput ? this.currentVcc : undefined,
          dutyCycle: isOutput && high ? 1 : 0,
          impedanceOhms: isOutput ? OUTPUT_OHMS : pull === "input" ? INPUT_OHMS : this.board.electrical.pullUpImpedanceOhms,
          floating: !isOutput && pull === "input" && !this.externalConnected[pin.pinId],
          sampledHigh: !isOutput && this.externalConnected[pin.pinId]
            ? (this.externalVoltages[pin.pinId] ?? 0) >= this.board.electrical.logicHighMinV
            : !isOutput && pull !== "input" ? pull === "input_pullup" : undefined,
        };
        const pwm = this.pwmByGpio[gpio];
        if (pwm && gpio < 34 && pwm.periodNs > 0n) {
          const dutyCycle = Math.max(0, Math.min(1, Number(pwm.highNs) / Number(pwm.periodNs)));
          states[pin.pinId] = {
            ...states[pin.pinId],
            mode: dutyCycle >= 0.5 ? 'output_high' : 'output_low',
            drivenVoltage: dutyCycle * this.currentVcc,
            driverVoltageNominal: this.currentVcc,
            dutyCycle,
            pwmFrequencyHz: 1e9 / Number(pwm.periodNs),
            impedanceOhms: OUTPUT_OHMS,
            floating: false,
          };
        }
        continue;
      }

      const rail = this.board.electrical.powerRails?.find((item) => item.pinId === pin.pinId);
      const railVoltage = pin.pinId === this.board.electrical.primaryVccPinId
        ? this.currentVcc
        : rail?.nominalVoltage;
      states[pin.pinId] = pin.capabilities.includes('ground')
        ? { pinId: pin.pinId, mode: 'ground', drivenVoltage: 0, dutyCycle: 0, impedanceOhms: 0.01 }
        : rail
          ? { pinId: pin.pinId, mode: 'power', drivenVoltage: railVoltage ?? rail.nominalVoltage, dutyCycle: 1, impedanceOhms: rail.impedanceOhms }
          : { pinId: pin.pinId, mode: 'input', drivenVoltage: 0, dutyCycle: 0, impedanceOhms: INPUT_OHMS };
    }
    return states;
  }

  private assertUsable(): void {
    if (this.disposed) throw new Error('ESP32 runtime has been disposed.');
  }
}

function decodeBase64(payload: string): Uint8Array {
  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const ESP32RuntimeBackend: RuntimeBackend = {
  id: 'esp32-wasm',
  displayName: 'Espressif ESP32 WebAssembly emulator',
  executionMode: 'browser-worker',
  supportedArchitectures: ['xtensa-lx6'],
  supportedMcus: ['ESP32-WROOM-32'],
  capabilities: ESP32_RUNTIME_CAPABILITIES,
  supportsBoard: (board) => board.architecture === 'xtensa-lx6' && board.mcu === 'ESP32-WROOM-32',
  createRuntime: (board) => new ESP32Runtime(board),
};

runtimeBackendRegistry.registerBackend(ESP32RuntimeBackend);
