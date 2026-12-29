"use client";

import { useState } from "react";
import { Settings2, X } from "lucide-react";
import type { PlacedPart } from "../types/circuit";
import { useCircuitStore } from "../store/useCircuitStore";
import { normalizeEsp32WifiConfig, type Esp32WifiConfig } from "../simulation/microcontrollers/esp32/wifiConfig";
import { ESP32_DEVKIT_V1_BOARD } from "../simulation/microcontrollers/esp32/ESP32DevKitV1";
import { Modal } from "./ui/modal";
import { Button } from "./ui/button";

export function Esp32SettingsButton({ part, disabled }: { part: PlacedPart; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="cb-file-btn cb-esp32-settings-button" disabled={disabled}
        onClick={() => setOpen(true)}>
        <Settings2 size={14} /> <span>ESP32 Settings</span>
      </button>
      {open && <Esp32SettingsDialog part={part} onClose={() => setOpen(false)} />}
    </>
  );
}

export function Esp32SettingsDialog({ part, onClose }: { part: PlacedPart; onClose: () => void }) {
  const defaults = ESP32_DEVKIT_V1_BOARD.wifiSimulation;
  const [draft, setDraft] = useState<Esp32WifiConfig>(() => ({
    ssid: String(part.properties.wifiSsid ?? defaults?.ssid ?? ""),
    password: String(part.properties.wifiPassword ?? defaults?.password ?? ""),
    internetAccess: part.properties.wifiInternetAccess === true,
    bleEnabled: part.properties.bleEnabled === true,
    relayUrl: String(part.properties.wifiRelayUrl ?? defaults?.relayUrl ?? ""),
  }));
  const [error, setError] = useState("");

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const store = useCircuitStore.getState();
    if (store.isSimulating) {
      setError("Stop simulation before changing ESP32 settings.");
      return;
    }
    try {
      const config = normalizeEsp32WifiConfig(draft);
      const values = {
        bleEnabled: config.bleEnabled === true,
        wifiSsid: config.ssid,
        wifiPassword: config.password,
        wifiInternetAccess: config.internetAccess,
        wifiRelayUrl: config.relayUrl ?? "",
      };
      const current = store.parts.find(item => item.id === part.id);
      if (!current) { onClose(); return; }
      const changes = Object.entries(values).filter(([key, value]) => current.properties[key] !== value);
      changes.forEach(([key, value], index) => store.updatePartProperty(part.id, key, value, index === 0));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid ESP32 settings.");
    }
  }

  return (
    <Modal open onClose={onClose} labelledBy="esp32-settings-title" className="cb-modal cb-esp32-settings-dialog">
      <div className="cb-modal-header">
        <h2 id="esp32-settings-title" className="cb-modal-title">ESP32 Settings</h2>
        <button type="button" className="cb-tool-btn" aria-label="Close ESP32 settings" onClick={onClose}><X size={16} /></button>
      </div>
      <form className="cb-modal-body cb-esp32-settings-form" onSubmit={save}>
        <div className="cb-prop-field">
          <label className="cb-prop-label" htmlFor="esp32-ssid">Wi-Fi SSID</label>
          <input className="cb-prop-input" id="esp32-ssid" data-initial-focus value={draft.ssid}
            onChange={event => setDraft({ ...draft, ssid: event.target.value })} required />
          <small className="cb-prop-help">Virtual network name, up to 32 UTF-8 bytes.</small>
        </div>
        <div className="cb-prop-field">
          <label className="cb-prop-label" htmlFor="esp32-password">Wi-Fi password</label>
          <input className="cb-prop-input" id="esp32-password" type="password" autoComplete="new-password"
            value={draft.password} onChange={event => setDraft({ ...draft, password: event.target.value })} />
          <small className="cb-prop-help">Leave blank for an open network, or use 8–63 characters.</small>
        </div>
        <div className="cb-esp32-network-option">
          <label className="cb-prop-check">
            <span>Internet access</span>
            <input type="checkbox" checked={draft.internetAccess}
              onChange={event => setDraft({ ...draft, internetAccess: event.target.checked })} />
          </label>
          <small className="cb-prop-help">Optional. Requires a running WebSocket relay.</small>
          {draft.internetAccess && (
            <div className="cb-prop-field">
              <label className="cb-prop-label" htmlFor="esp32-relay">Relay WebSocket URL</label>
              <input className="cb-prop-input" id="esp32-relay" type="password" autoComplete="off"
                value={draft.relayUrl} placeholder="wss://relay.example/..." required
                onChange={event => setDraft({ ...draft, relayUrl: event.target.value })} />
              <small className="cb-prop-help">Use the URL provided by your ESP32 relay, including its access token.</small>
            </div>
          )}
        </div>
        <div className="cb-esp32-network-option">
          <label className="cb-prop-check">
            <span>Bluetooth Low Energy (BLE)</span>
            <input type="checkbox" checked={draft.bleEnabled === true}
              onChange={event => setDraft({ ...draft, bleEnabled: event.target.checked })} />
          </label>
          <small className="cb-prop-help">Connect the virtual phone to BLE advertising firmware. Requires a fresh compile with application symbols.</small>
        </div>
        {error && <p className="cb-prop-error" role="alert">{error}</p>}
        <div className="cb-esp32-settings-actions">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="sm">Save settings</Button>
        </div>
      </form>
    </Modal>
  );
}
