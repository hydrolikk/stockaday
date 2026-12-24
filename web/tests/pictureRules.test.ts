import { describe, expect, it } from "vitest";
import { fitInside, isSide, looksBlurry, pictureSpace, readImage } from "@/lib/pictureRules";

// The same 3 × 5 px picture in each format we accept.
const FILES = {
  png: "iVBORw0KGgoAAAANSUhEUgAAAAMAAAAFCAIAAAAPE8H1AAAAF0lEQVR4nGM8IRfFwMDAwMDAxAAD+FkAPZoBSuvlvXgAAAAASUVORK5CYII=",
  webpLossy: "UklGRjAAAABXRUJQVlA4ICQAAAAwAQCdASoDAAUAAsBMJaAAA3AA/uwl3//5xL/6Bf+AvMAAAAA=",
  webpLossless: "UklGRh4AAABXRUJQVlA4TBEAAAAvAgABAAdQjyJXq/+BiOh/AAA=",
  webpTransparent: "UklGRlQAAABXRUJQVlA4WAoAAAAQAAAAAgAABAAAQUxQSAoAAAABB1C8iAhERP8DVlA4ICQAAAAwAQCdASoDAAUAAsBMJaAAA3AA/uwl3//5xL/6Bf+AvMAAAAA=",
};
const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));

describe("streamers' pictures", () => {
  it("reads the type and size from the file itself", () => {
    expect(readImage(bytes(FILES.png))).toEqual({ mime: "image/png", width: 3, height: 5 });
    for (const f of [FILES.webpLossy, FILES.webpLossless, FILES.webpTransparent]) {
      expect(readImage(bytes(f))).toEqual({ mime: "image/webp", width: 3, height: 5 });
    }
  });

  it("finds a JPEG's size after its other segments", () => {
    const jpeg = (marker: number) => new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x01, 0x02, // a segment to skip
      0xff, 0xc4, 0x00, 0x03, 0x00, // a table, whose marker looks like a frame's
      0xff, marker, 0x00, 0x0b, 0x08, 0x06, 0x40, 0x03, 0x20, 0x01, 0x01, 0x11, 0x00,
    ]);
    expect(readImage(jpeg(0xc0))).toEqual({ mime: "image/jpeg", width: 800, height: 1600 });
    expect(readImage(jpeg(0xc2))).toEqual({ mime: "image/jpeg", width: 800, height: 1600 }); // progressive
  });

  it("refuses anything else, and files cut short", () => {
    const text = (s: string) => new TextEncoder().encode(s);
    for (const f of ["", "hello", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "GIF89a, an animated picture", "RIFF....WEBPnope and some more bytes"]) {
      expect(readImage(text(f))).toBeNull();
    }
    expect(readImage(bytes(FILES.png).slice(0, 20))).toBeNull();
    expect(readImage(new Uint8Array([0xff, 0xd8, 0xff, 0xc0]))).toBeNull();
    expect(readImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
  });

  it("works out the space beside the page", () => {
    expect(pictureSpace(1920, 1905, 945)).toEqual({ width: 388, height: 783 }); // full HD, with a scrollbar
    expect(pictureSpace(2560, 2545, 1300)).toEqual({ width: 480, height: 1138 }); // never wider than 480
    expect(pictureSpace(1440, 1440, 800)).toEqual({ width: 156, height: 638 });
    expect(pictureSpace(1366, 1351, 650)).toBeNull();
    expect(pictureSpace(412, 412, 839)).toBeNull();
  });

  it("shrinks to fit without changing the shape, and never enlarges", () => {
    expect(fitInside({ width: 1600, height: 3200 }, { width: 960, height: 2300 })).toEqual({ width: 960, height: 1920 });
    expect(fitInside({ width: 4000, height: 1000 }, { width: 960, height: 2300 })).toEqual({ width: 960, height: 240 });
    expect(fitInside({ width: 300, height: 200 }, { width: 960, height: 2300 })).toEqual({ width: 300, height: 200 });
  });

  it("warns only about pictures with too few pixels for the space", () => {
    const space = { width: 388, height: 783 };
    expect(looksBlurry({ width: 200, height: 200 }, space)).toBe(true);
    expect(looksBlurry({ width: 800, height: 1600 }, space)).toBe(false);
    expect(looksBlurry({ width: 100, height: 783 }, space)).toBe(false); // the height already fills it
  });

  it("knows the two sides", () => {
    expect(isSide("left")).toBe(true);
    expect(isSide("top")).toBe(false);
    expect(isSide(null)).toBe(false);
  });
});
