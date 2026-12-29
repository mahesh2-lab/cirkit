import { describe, expect, it } from "vitest";
import { checkedBytes, decodeBleEvent, wirelessFrames } from "../phoneProtocol";

describe("virtual phone protocol", () => {
  it("decodes advertising data and scan response name", () => {
    const address = [1, 2, 3, 4, 5, 6];
    const body = Uint8Array.from([...address, 0, 1, 196, 3, 2, 1, 6, 5, 4, 9, 65, 66, 67]);
    expect(decodeBleEvent(1, body)).toEqual({ type: "advertisement", address, name: "ABC", rssi: -60, connectable: true });
    expect(decodeBleEvent(1, body.subarray(0, 12))).toBeUndefined();
  });
  it("decodes ATT packets and rejects truncated frames", () => {
    const frames = [...wirelessFrames(Uint8Array.from([5,0,0,0,4,1,0,0x0b,65, 50,0,0,0,1]))];
    expect(frames).toHaveLength(1);
    expect(decodeBleEvent(frames[0].type, frames[0].body)).toEqual({ type: "att", bytes: [0x0b,65] });
    expect(() => checkedBytes([256])).toThrow();
    expect(() => checkedBytes([0, 1], 1)).toThrow();
  });
});
