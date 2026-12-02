import { describe, expect, it } from "vitest";
import { encodeOneofRequest, encodeVarint } from "./deviceRequest";

describe("encodeVarint", () => {
  it("writes 7 bits per byte, low bits first", () => {
    expect(encodeVarint(1)).toEqual([1]);
    expect(encodeVarint(300)).toEqual([0xac, 0x02]);
  });
});

describe("encodeOneofRequest", () => {
  it("encodes an empty getter (get_status, 1004) as tag + zero length", () => {
    // (1004 << 3) | 2 = 8034 → varint [0xe2, 0x3e]
    expect([...encodeOneofRequest(1004)]).toEqual([0xe2, 0x3e, 0]);
  });

  it("carries a short sub-message", () => {
    expect([...encodeOneofRequest(2002, [0x08, 0x01])]).toEqual([0x92, 0x7d, 2, 0x08, 0x01]);
  });

  it("refuses a sub-message whose length wouldn't fit one byte", () => {
    expect(() => encodeOneofRequest(1, new Array(128).fill(0))).toThrow();
  });
});
