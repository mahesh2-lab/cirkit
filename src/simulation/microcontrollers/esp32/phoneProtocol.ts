export type PhoneCommand =
  | { type: 'poll' | 'close' }
  | { type: 'scan'; enabled: boolean }
  | { type: 'bleConnect'; address: number[] }
  | { type: 'bleDisconnect'; connection: number }
  | { type: 'att'; connection: number; bytes: number[] }
  | { type: 'tcpConnect'; port: number }
  | { type: 'tcpSend'; bytes: number[] }
  | { type: 'tcpClose' };

export type PhoneEvent =
  | { type: 'advertisement'; address: number[]; name: string; rssi: number; connectable: boolean }
  | { type: 'bleConnected'; connection: number; status: number }
  | { type: 'bleDisconnected'; connection: number }
  | { type: 'att'; bytes: number[] }
  | { type: 'tcpData'; bytes: number[] }
  | { type: 'tcpClosed' };

export interface PhoneResult {
  events: PhoneEvent[];
}

export function* wirelessFrames(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let offset = 0; offset + 5 <= data.length;) {
    const size = view.getUint32(offset, true);
    const end = offset + 4 + size;
    if (size < 1 || end > data.length) return;
    yield { type: data[offset + 4], body: data.subarray(offset + 5, end) };
    offset = end;
  }
}

function advertisingName(data: Uint8Array): string {
  for (let offset = 0; offset < data.length;) {
    const size = data[offset];
    if (!size || offset + size >= data.length) break;
    if (data[offset + 1] === 8 || data[offset + 1] === 9) {
      return new TextDecoder().decode(data.subarray(offset + 2, offset + size + 1));
    }
    offset += size + 1;
  }
  return '';
}

export function decodeBleEvent(type: number, body: Uint8Array): PhoneEvent | undefined {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  if (type === 1 && body.length >= 11) {
    const advEnd = 10 + body[9];
    if (advEnd >= body.length || advEnd + 1 + body[advEnd] > body.length) return;
    return { type: 'advertisement', address: Array.from(body.subarray(0, 6)),
      name: advertisingName(body.subarray(advEnd + 1, advEnd + 1 + body[advEnd])) ||
        advertisingName(body.subarray(10, advEnd)), rssi: view.getInt8(8), connectable: !!body[7] };
  }
  if (type === 2 && body.length >= 9) return { type: 'bleConnected', connection: view.getUint16(0, true), status: body[8] };
  if (type === 3 && body.length >= 3) return { type: 'bleDisconnected', connection: view.getUint16(0, true) };
  if (type === 4 && body.length >= 3) return { type: 'att', bytes: Array.from(body.subarray(2, 514)) };
}

export function checkedBytes(bytes: number[], max = 4096): Uint8Array {
  if (!Array.isArray(bytes) || !bytes.length || bytes.length > max ||
    bytes.some(byte => !Number.isInteger(byte) || byte < 0 || byte > 255)) throw new Error('Invalid wireless payload.');
  return Uint8Array.from(bytes);
}
