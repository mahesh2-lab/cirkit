"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bluetooth, Wifi, X, ArrowLeft, Terminal, Globe, SlidersHorizontal, BatteryFull, LockKeyhole, Power, ChevronRight } from "lucide-react";
import type { PlacedPart } from "../types/circuit";
import { useCircuitStore } from "../store/useCircuitStore";
import { sendEsp32PhoneCommand } from "../store/useArduinoStore";
import type { PhoneCommand, PhoneEvent, PhoneResult } from "../simulation/microcontrollers/esp32/phoneProtocol";

type Advertisement = Extract<PhoneEvent, { type: "advertisement" }>;
const hex = (bytes: number[]) => bytes.map(byte => byte.toString(16).padStart(2, "0")).join(" ").toUpperCase();
const addressKey = (bytes: number[]) => hex(bytes).replace(/ /g, ":");
type App = "home" | "ble" | "tcp" | "http" | "controls";

const PHONE_APPS = [
  { id: "ble", label: "BLE scanner", title: "Bluetooth LE", icon: Bluetooth },
  { id: "tcp", label: "TCP terminal", title: "TCP terminal", icon: Terminal },
  { id: "http", label: "HTTP client", title: "HTTP client", icon: Globe },
  { id: "controls", label: "Control pad", title: "Control pad", icon: SlidersHorizontal },
] as const;

export function VirtualPhone({ part, onClose }: { part: PlacedPart; onClose: () => void }) {
  const running = useCircuitStore(s => s.isSimulating);
  const [app, setApp] = useState<App>("home");
  const [locked, setLocked] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const update = () => setNow(new Date());
    update();
    const timer = window.setInterval(update, 15000);
    return () => window.clearInterval(timer);
  }, []);
  const time = now?.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) ?? "--:--";
  const date = now?.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }) ?? "";
  const selectedApp = PHONE_APPS.find(item => item.id === app);
  const deviceName = String(part.properties.name ?? "ESP32");
  const isLauncher = app === "home" || locked;

  return (
    <aside className="cb-virtual-phone" aria-label="Virtual phone" onPointerDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}>
      <button type="button" className="cb-phone-close" aria-label="Close virtual phone" title="Close virtual phone" onClick={onClose}><X size={15} /></button>
      <div className="cb-phone-case">
        <span className="cb-phone-volume" aria-hidden="true" />
        <button type="button" className="cb-phone-power" aria-label={locked ? "Unlock phone" : "Lock phone"} title={locked ? "Unlock phone" : "Lock phone"} onClick={() => setLocked(value => !value)}><Power size={10} /></button>
        <div className={`cb-phone-screen ${isLauncher ? "cb-phone-screen--launcher" : "cb-phone-screen--app"}`}>
          <div className="cb-phone-camera" aria-hidden="true" />
          <div className="cb-phone-status">
            <span className="cb-phone-status-time">{time}</span>
            <span className="cb-phone-status-icons">
              {running && part.properties.bleEnabled === true && <span title="Bluetooth LE enabled"><Bluetooth size={12} /></span>}
              {running && <span title="Virtual Wi-Fi enabled"><Wifi size={14} /></span>}
              <span title="Virtual phone powered"><BatteryFull size={19} /></span>
            </span>
          </div>

          {locked && <div className="cb-phone-lock-screen">
            <LockKeyhole size={19} />
            <span className="cb-phone-clock">{time}</span>
            <span className="cb-phone-date">{date}</span>
            <button type="button" className="cb-phone-unlock" onClick={() => setLocked(false)}>Unlock <ChevronRight size={16} /></button>
          </div>}

          <div className="cb-phone-main" hidden={locked}>
            {app === "home" ? <div className="cb-phone-launcher">
              <div className="cb-phone-home-clock">
                <span className="cb-phone-clock">{time}</span>
                <span className="cb-phone-date">{date}</span>
              </div>
              <div className="cb-phone-simulation" aria-label="Simulation status">
                <span className={`cb-phone-simulation-dot ${running ? "is-running" : ""}`} />
                <div><strong>{deviceName}</strong><small>{running ? "Simulation active" : "Simulation stopped"}</small></div>
              </div>
              <div className="cb-phone-apps" aria-label="Applications">
                {PHONE_APPS.map(item => <button type="button" key={item.id} onClick={() => setApp(item.id)}>
                  <span className={`cb-phone-app-icon cb-phone-app-icon--${item.id}`}><item.icon size={26} strokeWidth={1.8} /></span>
                  <span className="cb-phone-app-label">{item.label}</span>
                </button>)}
              </div>
            </div> : <div className="cb-phone-heading">
              <button type="button" aria-label="Phone home" title="Back to home" onClick={() => setApp("home")}><ArrowLeft size={19} /></button>
              {selectedApp && <span className={`cb-phone-app-icon cb-phone-app-icon--${selectedApp.id}`}><selectedApp.icon size={17} strokeWidth={2} /></span>}
              <div><strong>{selectedApp?.title}</strong><small>{deviceName} &middot; {running ? "Simulation active" : "Simulation stopped"}</small></div>
            </div>}
            <div className="cb-phone-app-body" hidden={app === "home"}>
              {!running && <p className="cb-phone-notice">Compile your ESP32 sketch and start simulation to use this app.</p>}
              {running && <PhoneApps key={part.id} part={part} app={app} />}
            </div>
          </div>

          <div className="cb-phone-gesture-area">
            <button className="cb-phone-home" type="button" aria-label={locked ? "Unlock phone with home gesture" : "Return to phone home"} onClick={() => locked ? setLocked(false) : setApp("home")}><span /></button>
          </div>
        </div>
      </div>
    </aside>
  );
}

function PhoneApps({ part, app }: { part: PlacedPart; app: App }) {
  const [devices, setDevices] = useState<Advertisement[]>([]);
  const [scanning, setScanning] = useState(false);
  const [connection, setConnection] = useState<number | null>(null);
  const [pendingConnect, setPendingConnect] = useState(false);
  const [tcpOpen, setTcpOpen] = useState(false);
  const [port, setPort] = useState("80");
  const [message, setMessage] = useState("");
  const [path, setPath] = useState("/");
  const [handle, setHandle] = useState("0001");
  const [hexWrite, setHexWrite] = useState(false);
  const [controlTransport, setControlTransport] = useState<"ble" | "tcp">("ble");
  const [controls, setControls] = useState([{ label: "ON", payload: "ON" }, { label: "OFF", payload: "OFF" }]);
  const [editingControls, setEditingControls] = useState(false);
  const [log, setLog] = useState("");
  const [error, setError] = useState("");
  const busy = useRef(false);
  const polling = useRef(false);
  const mounted = useRef(true);
  const addLog = useCallback((line: string) => setLog(previous => (previous + line + "\n").slice(-12000)), []);
  const consume = useCallback((result: PhoneResult) => {
    for (const event of result.events) {
      switch (event.type) {
        case "advertisement":
          setDevices(previous => [...previous.filter(device => addressKey(device.address) !== addressKey(event.address)), event].slice(-24));
          break;
        case "bleConnected":
          setPendingConnect(false);
          if (event.status === 0) { setConnection(event.connection); setScanning(false); addLog("BLE connected"); }
          else setError("BLE connection failed: " + event.status);
          break;
        case "bleDisconnected": setConnection(null); setPendingConnect(false); addLog("BLE disconnected"); break;
        case "att": addLog("ATT RX  " + hex(event.bytes)); break;
        case "tcpData": addLog(new TextDecoder().decode(Uint8Array.from(event.bytes))); break;
        case "tcpClosed": setTcpOpen(false); addLog("TCP flow closed by firmware"); break;
      }
    }
  }, [addLog]);
  const send = useCallback(async (command: PhoneCommand, done?: () => void) => {
    const lock = command.type === "poll" ? polling : busy;
    if (lock.current || (command.type === "poll" && busy.current)) return;
    lock.current = true;
    if (command.type !== "poll") setError("");
    try {
      const result = await sendEsp32PhoneCommand(part.id, command);
      if (mounted.current) { done?.(); consume(result); }
    } catch (err) {
      if (mounted.current && command.type !== "poll") setError(err instanceof Error ? err.message : String(err));
    } finally { lock.current = false; }
  }, [part.id, consume]);
  useEffect(() => {
    mounted.current = true;
    const timer = window.setInterval(() => void send({ type: "poll" }), 350);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
      void sendEsp32PhoneCommand(part.id, { type: "close" }).catch(() => undefined);
    };
  }, [part.id, send]);

  function att(operation: "read" | "write" | "discover" | "characteristics") {
    if (connection === null) return;
    const value = Number.parseInt(handle, 16);
    if ((operation === "read" || operation === "write") && (!/^[0-9a-f]{1,4}$/i.test(handle) || value < 1)) { setError("Enter a valid hexadecimal GATT handle."); return; }
    const cleanHex = message.replace(/\s/g, "");
    if (operation === "write" && hexWrite && (!/^(?:[a-f0-9]{2})+$/i.test(cleanHex))) { setError("Enter complete hexadecimal bytes."); return; }
    const payload = hexWrite ? (cleanHex.match(/.{2}/g) ?? []).map(byte => Number.parseInt(byte, 16)) : Array.from(new TextEncoder().encode(message));
    const bytes = operation === "discover" ? [0x10, 1, 0, 255, 255, 0, 0x28]
      : operation === "characteristics" ? [0x08, 1, 0, 255, 255, 0x03, 0x28]
      : [operation === "read" ? 0x0a : 0x12, value & 255, value >> 8,
        ...(operation === "write" ? payload : [])];
    void send({ type: "att", connection, bytes }, () => addLog("ATT TX  " + hex(bytes)));
  }
  if (app === "home") return null;
  const localWifi = part.properties.wifiInternetAccess !== true;
  const bleEnabled = part.properties.bleEnabled === true;
  return <div className="cb-phone-content">
    {app === "controls" ? <>
      <label>Connection
        <select value={controlTransport} onChange={event => setControlTransport(event.target.value === "tcp" ? "tcp" : "ble")}>
          <option value="ble">Bluetooth LE</option><option value="tcp">Wi-Fi TCP</option>
        </select>
      </label>
      <small>{controlTransport === "ble" ? connection === null ? "Connect in BLE scanner first." : "BLE connected" : tcpOpen ? "TCP flow open" : "Open a connection in TCP terminal first."}</small>
      {controlTransport === "ble" && <label>GATT handle (hex)<input value={handle} maxLength={4} onChange={event => setHandle(event.target.value)} /></label>}
      <div className="cb-phone-inline"><small>Custom commands</small><button type="button" onClick={() => setEditingControls(!editingControls)}>{editingControls ? "Done" : "Edit"}</button></div>
      <div className="cb-phone-control-grid">
        {controls.map((control, index) => editingControls ? <div key={index} className="cb-phone-control-edit">
          <label>Button name<input value={control.label} maxLength={20} onChange={event => setControls(previous => previous.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} /></label>
          <label>Text command<input value={control.payload} maxLength={256} onChange={event => setControls(previous => previous.map((item, i) => i === index ? { ...item, payload: event.target.value } : item))} /></label>
          <button type="button" onClick={() => setControls(previous => previous.filter((_, i) => i !== index))}>Remove</button>
        </div> : <button type="button" className="cb-phone-primary" key={index} disabled={!control.payload || (controlTransport === "ble" ? connection === null : !tcpOpen)} onClick={() => {
          const bytes = Array.from(new TextEncoder().encode(control.payload));
          if (controlTransport === "ble") {
            const value = Number.parseInt(handle, 16);
            if (connection === null || !/^[0-9a-f]{1,4}$/i.test(handle) || value < 1) { setError("Enter a valid GATT handle."); return; }
            void send({ type: "att", connection, bytes: [0x12, value & 255, value >> 8, ...bytes] }, () => addLog("TX  " + control.payload));
          } else void send({ type: "tcpSend", bytes }, () => addLog("TX  " + control.payload));
        }}>{control.label || "Command"}</button>)}
      </div>
      {editingControls && controls.length < 8 && <button type="button" onClick={() => setControls(previous => [...previous, { label: "New", payload: "" }])}>Add command</button>}
    </> : app === "ble" ? <>
      {!bleEnabled ? <p className="cb-phone-notice">Enable Bluetooth LE in ESP32 Settings, recompile, and restart simulation.</p> : <>
        {connection === null && <>
        <button className="cb-phone-primary" type="button" onClick={() => void send({ type: "scan", enabled: !scanning }, () => { setScanning(!scanning); if (!scanning) setDevices([]); })}><Bluetooth size={15} />{scanning ? "Stop scan" : "Scan for devices"}</button>
        <div className="cb-phone-section-label">Nearby devices</div>
        <div className="cb-phone-device-list">
          {!devices.length && <small>{scanning ? "Waiting for firmware advertisements..." : "No advertisements yet"}</small>}
          {devices.map(device => <button type="button" key={addressKey(device.address)} disabled={!device.connectable || pendingConnect} onClick={() => void send({ type: "bleConnect", address: device.address }, () => setPendingConnect(true))}>
            <span className="cb-phone-device-icon"><Bluetooth size={19} /></span><span className="cb-phone-device-name">{device.name || "Unnamed device"}<small>{addressKey(device.address)}</small></span><span>{device.rssi} dBm</span><ChevronRight size={14} />
          </button>)}
          {pendingConnect && <button type="button" onClick={() => void send({ type: "close" }, () => { setPendingConnect(false); setScanning(false); })}>Cancel connection attempt</button>}
        </div></>}
        {connection !== null && <>
          <div className="cb-phone-connected"><span><Bluetooth size={18} /> BLE connected</span><button type="button" onClick={() => void send({ type: "bleDisconnect", connection })}>Disconnect</button></div>
          <div className="cb-phone-section-label">GATT explorer</div>
          <button type="button" onClick={() => att("discover")}>Discover primary services</button>
          <button type="button" onClick={() => att("characteristics")}>Discover characteristics</button>
          <label>GATT handle (hex)<input value={handle} maxLength={4} onChange={event => setHandle(event.target.value)} /></label>
          <label>Write format<select value={hexWrite ? "hex" : "text"} onChange={event => setHexWrite(event.target.value === "hex")}><option value="text">Text</option><option value="hex">Hexadecimal bytes</option></select></label>
          <label>Write value<input value={message} maxLength={256} onChange={event => setMessage(event.target.value)} /></label>
          <div className="cb-phone-action-row"><button type="button" onClick={() => att("read")}>Read</button><button type="button" className="cb-phone-primary" onClick={() => att("write")}>Write</button></div>
          <small>ATT responses and notifications appear below (hex).</small>
        </>}
      </>}
    </> : <>
      {!localWifi ? <p className="cb-phone-notice">Turn off Internet access in ESP32 Settings to use local phone networking.</p> : <>
        <small>Virtual Wi-Fi &middot; {String(part.properties.wifiSsid ?? "Cirkit-ESP32")} &middot; ESP32 server</small>
        <label>Server port<input type="number" min={1} max={65535} value={port} disabled={tcpOpen} onChange={event => setPort(event.target.value)} /></label>
        <button className="cb-phone-primary" type="button" onClick={() => tcpOpen
          ? void send({ type: "tcpClose" }, () => { setTcpOpen(false); addLog("TCP flow closed"); })
          : void send({ type: "tcpConnect", port: Number(port) }, () => { setTcpOpen(true); addLog("TCP flow opened; waiting for firmware"); })}>{tcpOpen ? "Close connection" : "Open connection"}</button>
        {app === "http" ? <label>Request path<input value={path} maxLength={512} onChange={event => setPath(event.target.value)} /></label>
          : <label>Send text<input value={message} maxLength={1024} onChange={event => setMessage(event.target.value)} /></label>}
        <button type="button" disabled={!tcpOpen} onClick={() => {
          if (app === "http" && (!path.startsWith("/") || /[\r\n ]/.test(path))) { setError("Enter a valid HTTP path beginning with /."); return; }
          const text = app === "http" ? "GET " + path + " HTTP/1.1\r\nHost: esp32\r\nConnection: close\r\n\r\n" : message;
          void send({ type: "tcpSend", bytes: Array.from(new TextEncoder().encode(text)) }, () => addLog("TX  " + text));
        }}>{app === "http" ? "Send GET" : "Send text"}</button>
      </>}
    </>}
    {error && <p role="alert" className="cb-phone-error">{error}</p>}
    <div className="cb-phone-inline cb-phone-activity-heading"><span className="cb-phone-section-label">Activity</span><button type="button" onClick={() => setLog("")}>Clear</button></div>
    <pre className="cb-phone-log" aria-live="polite">{log || "No traffic yet"}</pre>
  </div>;
}
