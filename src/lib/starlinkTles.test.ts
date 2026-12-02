import { describe, expect, it } from "vitest";
import { parseTles } from "./starlinkTles";

const ISS_1 = "1 25544U 98067A   24001.50000000  .00016717  00000+0  10270-3 0  9005";
const ISS_2 = "2 25544  51.6400 208.9163 0006317  69.9862  25.2906 15.50000000    17";

describe("parseTles", () => {
  it("reads name/line1/line2 triplets, with or without CRLF", () => {
    const text = `STARLINK-1\r\n${ISS_1}\r\n${ISS_2}\r\nSTARLINK-2\n${ISS_1}\n${ISS_2}\n`;
    expect(parseTles(text)).toEqual([
      { name: "STARLINK-1", line1: ISS_1, line2: ISS_2 },
      { name: "STARLINK-2", line1: ISS_1, line2: ISS_2 },
    ]);
  });

  it("skips a malformed triplet", () => {
    expect(parseTles(`BROKEN\nnot a tle\n${ISS_2}`)).toEqual([]);
  });
});
