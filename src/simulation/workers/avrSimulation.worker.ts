/// <reference lib="webworker" />

import '../microcontrollers/arduino/boards/ArduinoUno';
import '../microcontrollers/arduino/avr/AVRRuntime';
import { attachMcuWorkerHandler } from './workerMessageHandler';

attachMcuWorkerHandler();
