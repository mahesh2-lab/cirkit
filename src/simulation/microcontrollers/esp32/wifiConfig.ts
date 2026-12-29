import type { BoardDefinition } from '../core/types';

export type Esp32WifiConfig = NonNullable<BoardDefinition['wifiSimulation']>;

export function normalizeEsp32WifiConfig(config: Esp32WifiConfig): Esp32WifiConfig {
  const ssid = config.ssid.trim();
  const password = config.password;
  if (!ssid || new TextEncoder().encode(ssid).length > 32) {
    throw new Error('Wi-Fi SSID must contain 1–32 UTF-8 bytes.');
  }
  if (password && (password.length < 8 || password.length > 63)) {
    throw new Error('Wi-Fi password must be empty or 8–63 characters.');
  }
  const relayUrl = config.relayUrl?.trim() ?? '';
  if (config.internetAccess && !relayUrl) {
    throw new Error('Enter the esp-emu-relay WebSocket URL to enable internet access.');
  }
  if (config.internetAccess) {
    let parsed: URL;
    try { parsed = new URL(relayUrl); } catch { throw new Error('Enter a valid Wi-Fi relay URL.'); }
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
      throw new Error('Wi-Fi relay URL must use ws:// or wss://.');
    }
    const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]';
    if (parsed.protocol === 'ws:' && process.env.NODE_ENV === 'production' && !isLoopback) {
      throw new Error('Wi-Fi relay URL must use wss:// in production.');
    }
  }
  return { ...config, ssid, password, internetAccess: config.internetAccess, relayUrl };
}
