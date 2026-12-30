export interface ArduinoLibraryEntry {
  name: string;
  include: string;
  description: string;
  /** Libraries shipped with the board core do not need a Library Manager install. */
  bundled?: boolean;
}

export const COMMON_ARDUINO_LIBRARIES: readonly ArduinoLibraryEntry[] = [
  { name: 'Adafruit LED Backpack Library', include: 'Adafruit_LEDBackpack.h', description: 'Drive LED matrices and seven segment displays.' },
  { name: 'Adafruit LiquidCrystal', include: 'Adafruit_LiquidCrystal.h', description: 'Control character LCD displays.' },
  { name: 'EEPROM', include: 'EEPROM.h', description: 'Read and write data stored in EEPROM.', bundled: true },
  { name: 'IRremote', include: 'IRremote.hpp', description: 'Send and receive infrared remote control signals.' },
  { name: 'LiquidCrystal', include: 'LiquidCrystal.h', description: 'Control HD44780 character LCD displays.', bundled: true },
  { name: 'LiquidCrystal I2C', include: 'LiquidCrystal_I2C.h', description: 'Control I2C character LCD displays.' },
  { name: 'Keypad', include: 'Keypad.h', description: 'Read button presses from a matrix keypad.' },
  { name: 'Adafruit NeoPixel', include: 'Adafruit_NeoPixel.h', description: 'Control addressable NeoPixel LEDs.' },
  { name: 'Servo', include: 'Servo.h', description: 'Control hobby servo motors.' },
  { name: 'SoftwareSerial', include: 'SoftwareSerial.h', description: 'Create a serial port on other digital pins.', bundled: true },
  { name: 'Wire', include: 'Wire.h', description: 'Communicate with I2C devices.', bundled: true },
  { name: 'SD', include: 'SD.h', description: 'Read and write files on SD cards.', bundled: true },
  { name: 'SPI', include: 'SPI.h', description: 'Communicate with SPI devices.', bundled: true },
  { name: 'Stepper', include: 'Stepper.h', description: 'Control stepper motors.', bundled: true },
  { name: 'OneWire', include: 'OneWire.h', description: 'Communicate with OneWire sensors.' },
  { name: 'DHT sensor library', include: 'DHT.h', description: 'Read DHT11 and DHT22 temperature and humidity sensors.' },
  { name: 'Adafruit GFX Library', include: 'Adafruit_GFX.h', description: 'Graphics primitives for supported displays.' },
  { name: 'Adafruit SSD1306', include: 'Adafruit_SSD1306.h', description: 'Drive SSD1306 monochrome OLED displays over I2C or SPI.' },
];

// ESP32-compatible inventory in the combined compiler-job image, plus its core libraries.
export const ESP32_ONLY_ARDUINO_LIBRARIES: readonly ArduinoLibraryEntry[] = [
  { name: 'WiFi', include: 'WiFi.h', description: 'Connect to the simulated access point.', bundled: true },
  { name: 'HTTPClient', include: 'HTTPClient.h', description: 'Send HTTP requests via the configured relay.', bundled: true },
  { name: 'Preferences', include: 'Preferences.h', description: 'Use ESP32 nonvolatile settings (persistence not independently verified).', bundled: true },
  { name: 'ESP32Servo', include: 'ESP32Servo.h', description: 'Drive servos with ESP32 PWM.' },
  { name: 'EspSoftwareSerial', include: 'SoftwareSerial.h', description: 'Software UART on ESP32; circuit timing support is limited.' },
];

export const ESP32_ARDUINO_LIBRARY_NAMES = new Set([
  'EEPROM', 'Wire', 'SD', 'SPI', 'WiFi', 'HTTPClient', 'Preferences',
  'Adafruit LiquidCrystal', 'IRremote', 'LiquidCrystal I2C', 'LiquidCrystal',
  'Keypad', 'Adafruit NeoPixel', 'OneWire', 'DHT sensor library', 'Adafruit GFX Library',
  'Adafruit SSD1306', 'Stepper', 'EspSoftwareSerial', 'ESP32Servo',
].map((name) => name.toLowerCase()));

export const BUNDLED_ARDUINO_LIBRARY_NAMES = new Set(
  COMMON_ARDUINO_LIBRARIES.filter((library) => library.bundled).map((library) => library.name.toLowerCase())
);
