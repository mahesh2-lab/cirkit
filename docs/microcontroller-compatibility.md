# Microcontroller compatibility status

## Deployment availability

The AVR-only Docker image defaults to `ENABLE_ESP32=false` and `ENABLE_RP2040=false`.
Both options remain visible in Beta features but cannot be selected while disabled.
Existing projects retain their boards and sketches; simulation and compilation are
blocked until the deployment supports the board. To enable ESP32, configure the optional isolated ESP32 compiler image as described in
[production compiler isolation](production-compiler-isolation.md), run the acceptance tests,
then set its flag to `true` and recreate the container. Arduino AVR boards are unaffected.

Status reviewed 2026-12-16 against the repository and the emulator maintainers' current documentation. “Experimental” and “Partial” mean a board is not complete by the end-to-end criteria in the Cirkit integration request.

## Board matrix

| Board | Component art / symbol | Firmware compile | CPU runtime | Electrical bridge | Status / current limit |
|---|---|---|---|---|---|
| Arduino Uno R3 | Present | Arduino AVR CLI route | `avr8js` | GPIO, ADC, PWM, serial, timers | Partial: AVR core 1.8.6 is installed in the ignored local toolchain cache and real firmware integration compiles; broader hardware and peripheral coverage remains incomplete. |
| Arduino Nano | Added | AVR CLI target registered | Shared ATmega328P `avr8js` runtime | Nano pin map, ADC6/7, duplicate reset pad | Experimental: exact Nano FQBN compiled and ran firmware through GPIO, ADC, PWM, UART TX/RX and reset tests; board-level power and remaining peripherals need more validation. |
| Arduino Pro Mini 5 V / 16 MHz | Added | AVR CLI Pro Mini target registered | Shared ATmega328P `avr8js` runtime | 5 V profile, ADC6/7, RAW input | Experimental: exact 16 MHz Pro Mini FQBN compiled and passed GPIO, ADC, PWM, UART TX/RX and reset tests; physical RAW/VCC behavior and remaining peripherals need more validation. |
| Arduino Pro Mini 3.3 V / 8 MHz | Added | AVR CLI 8 MHz target registered | Shared ATmega328P `avr8js` runtime | 3.3 V profile, ADC6/7, RAW input | Experimental: exact 8 MHz Pro Mini FQBN compiled and passed GPIO, ADC, PWM, UART TX/RX and reset tests; physical RAW/VCC behavior and remaining peripherals need more validation. |
| Arduino Mega 2560 | Not present | Not registered | Not configured | AVR adapters are ATmega328P-oriented | Blocked: `avr8js` documents a configurable CPU core that can be used for ATmega2560, but Cirkit has not implemented the Mega memory/peripheral map or verified integration. Do not reuse the Uno runtime configuration as Mega support. |
| Raspberry Pi Pico | Present | Arduino RP2040 target registered | `rp2040js` | GPIO, ADC, PWM, serial; other peripherals limited | Partial: RP2040 core 6.5.0 is installed in the ignored local cache and real UF2 firmware compiles and executes. A real-firmware Uno/Pico co-simulation currently exposes an unresolved GP15 function-select/output issue. `rp2040js` does not currently emulate writable SSI flash/filesystem behavior. |
| Raspberry Pi Pico W | Not present | Not registered | No board registration | CYW43439 absent | Unsupported: wireless and board-specific integration have not been implemented. |
| Raspberry Pi Pico 2 / RP2350 | Not present | Not registered | No RP2350 backend | Not present | Unsupported: do not load RP2350 firmware through the RP2040 runtime. |
| ESP32 DevKit V1 | Added | Arduino ESP32 3.3.12 FQBN registered | Espressif `esp-emulator` in a browser worker | GPIO, ADC, PWM, UART, timers, interrupts, I²C LCD write/port-latch readback, per-controller SPI master loopback, configurable Wi-Fi soft AP and DHCP | Experimental: only the LCD I²C target and wired SPI loopback are modeled. BLE peers and DAC/touch electrical outputs are not integrated. Internet needs a reachable `esp-emu-relay` URL configured on the board. |
| ESP32-C3 DevKit | Not present | Not registered | No Cirkit backend | Not present | Not implemented. Same integration gap as above; RISC-V family must be validated independently. |
| ESP32-S3 DevKit | Not present | Not registered | No Cirkit backend | Not present | Not implemented. Same integration gap as above; the Xtensa LX7 target needs independent validation. |
| ESP32-C6 DevKit | Not present | Not registered | No Cirkit backend | Not present | Not implemented. Same integration gap as above; the dual-core/low-power architecture and peripherals need independent validation. |
| STM32 Blue Pill / STM32F103C8T6 | Not present | Not registered | No Cirkit backend | Not present | Blocked on native runner integration. Renode lists an STM32F103 Blue Pill platform, but Cirkit does not yet provide a Renode process/container service or hardware bridge. |
| STM32 Nucleo F401RE | Not present | Not registered | No Cirkit backend | Not present | Not implemented: exact board support was not found in Renode's current supported-board list; verify the model before registering it. |
| STM32 Nucleo F446RE | Not present | Not registered | No Cirkit backend | Not present | Not implemented: exact board support was not found in Renode's current supported-board list; verify the model before registering it. |

## Runtime and license evidence

- [avr8js](https://github.com/wokwi/avr8js) is a browser/Node JavaScript AVR CPU core, focuses on ATmega328P, and is MIT licensed. Its own documentation says integrations must provide precompiled machine code and functional external-hardware glue. This is why Mega cannot be enabled by changing only a board ID.
- [rp2040js](https://github.com/wokwi/rp2040js) is a JavaScript RP2040/Pico emulator and is MIT licensed. Its README notes that SSI-dependent writable flash/filesystem behavior is not implemented.
- [Espressif's esp-emulator](https://github.com/espressif/esp-emulator) documents ESP32, C3, C6, S3 and other chips, real ROM/boot flow, and a browser build. Cirkit currently integrates only the ESP32-WROOM-32 DevKit V1; other chips require independent validation.
- [Renode's supported-board list](https://renode.readthedocs.io/en/latest/introduction/supported-boards.html) includes STM32F103 Blue Pill and STM32F4 models, but board-family presence alone does not verify the exact F401RE or F446RE board configuration.

## Environment blockers

The local ignored `.mcu-toolchain-cache` contains Arduino AVR Boards 1.8.6 and Earle Philhower Arduino-Pico 6.5.0. Uno, Nano, both Pro Mini variants, and Pico integration tests compile actual firmware; AVR child compiler binaries require running the tests outside the restricted sandbox on this Windows host. The compile endpoint requires the isolated compiler service. ESP32 has an optional pinned compiler image; actual compile-to-WASM and browser verification remain release gates.

### ESP32 Arduino SPI loopback

Connect GPIO23 (MOSI) to GPIO19 (MISO) for VSPI. Use hardware CS on GPIO5
and explicitly disable the two unused CS slots after `SPI.setHwCs(true)`:

```cpp
#include <soc/spi_reg.h>
#include <soc/soc.h>
// In setup(), after SPI.begin(18, 19, 23, 5) and SPI.setHwCs(true):
REG_SET_BIT(SPI_PIN_REG(3), SPI_CS1_DIS | SPI_CS2_DIS);
```

Arduino ESP32 3.3.12 initializes `SPI_PIN_REG` to zero, leaving all three CS
slots enabled. The vendored emulator treats multiple enabled slots as no
selected device and returns `0xFF` without emitting a bus request. The
single-CS setup has been verified with a real compiled sketch in Cirkit's
browser worker: a transfer of `0xA5` returns `0xA5` with the jumper. The
firmware workaround remains necessary until the emulator resolves only
physically routed chip selects. Cirkit does not rewrite firmware or fake UART
output. See the upstream [SPI co-simulation contract](https://github.com/espressif/esp-emulator/blob/main/proto/esp_cosim.proto).

### ESP32 peripheral integration

- **UART:** UART0 remains the text Serial Monitor. The hardware UART routed to GPIO17 (TX) and GPIO16 (RX) carries raw bytes through actual circuit nets, including a same-board jumper or crossed connections between two ESP32 boards. Configure e.g. `Serial2.begin(115200, SERIAL_8N1, 16, 17)`. Wire-level timing, UART0 physical binary routing, other pin mappings and cross-architecture UART are not covered.
- **I2C:** Powered LCD targets are registered by their actual SDA/SCL pads, so either controller and custom output-capable GPIO pairs can be used with `Wire.begin(sda, scl)` or `Wire1.begin(sda, scl)`. Targets at the same address on separate buses have independent state and display updates. The default bus no longer silently exposes the emulator's built-in test EEPROM; a real device or an addressed model is required. Custom empty buses may still expose that upstream fallback. Only the PCF8574 LCD target model is implemented.
- **SPI:** Hardware transfer requests carry the actual MOSI/MISO pads. A jumper on those nets can echo the transmitted bytes on either SPI controller, including remapped data/CS pads; an unrelated jumper is not an answer. The upstream single-CS requirement still applies. Three-wire/quad transfers and real SPI slave devices are not modeled.
- **Wi-Fi:** The emulator's local NAT is enabled for association, DHCP and gateway networking. Without an explicitly configured relay, outgoing TCP is refused and outbound UDP is discarded. With a relay, the vendor's networking implementation owns the external flows. This avoids silently accumulating traffic and does not bypass the browser's network sandbox.

Regression coverage includes real WASM registration, independent I2C peers, actual SPI data-pad matching, raw UART bytes and offline networking. The opt-in `CIRKIT_TEST_ESP32_FIRMWARE=true` test additionally exercises compiled Arduino firmware on custom I2C pins, hardware UART and Wi-Fi association; run it in a compiler-capable environment before advertising those features as fully validated.

## Remaining acceptance work

1. Install/pin Arduino AVR and RP2040 cores in a network-enabled build environment; verify real firmware compile, cache, memory reports and runtime integration for all AVR boards and Pico.
2. Complete actual Pro Mini RAW/VCC/power modeling and verify board pin graphics against an identified hardware revision.
3. Extend AVR peripherals and validate Nano/Pro Mini peripherals; implement Mega only after the ATmega2560 register/peripheral configuration is independently covered.
4. Build an isolated, resource-limited compiler and native-emulator runner before enabling server-side non-browser backends in production.
5. Implement Pico W, RP2350 and STM32 one exact board at a time after backend, firmware and peripheral compatibility checks. Add ESP32 I²C/SPI target models, BLE peers, DAC/touch circuit bridges and end-to-end Wi-Fi relay tests before advertising full board-level compatibility.

For ESP32 internet access, enable **Internet via relay** in the board properties and paste the tokenized WebSocket URL shown by the matching `esp-emu-relay` program. Wi-Fi association and DHCP are local to the emulator and work without the relay; outbound network traffic does not.
6. Add browser end-to-end, multi-MCU communication, persistence, security and measured performance coverage.
