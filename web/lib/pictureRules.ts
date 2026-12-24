// Streamers' pictures (SPEC §5.11): the rules the browser and the server share. A streamer puts a
// picture on each side of the page; the space there depends on the size of their window.

export const SIDES = ["left", "right"] as const;
export type Side = (typeof SIDES)[number];
export const isSide = (v: unknown): v is Side => SIDES.includes(v as Side);

export interface Picture { side: Side; width: number; height: number; version: string }

/** The largest file the server keeps. The browser shrinks bigger ones first. */
export const MAX_BYTES = 700_000;
/** What the browser shrinks a picture to: twice the largest space, for sharp screens. */
export const MAX_PIXELS = { width: 960, height: 2300 };
/** The size we recommend: it fills the sides of a full-HD window and stays sharp on larger ones. */
export const BEST = { width: 800, height: 1600 };
/** Under this window width the sides are too narrow to read a picture, so none shows. */
export const MIN_WINDOW = 1440;

// The same numbers as in StreamerPictures.module.css; e2e/stream-pictures.spec.ts compares them.
const CONTENT = 1048;
const GAPS = 24 + 16; // next to the content, and at the window's edge
const MAX_WIDTH = 480;
const ABOVE_AND_BELOW = 124 + 16 + 22; // the header, the bottom margin and the caption

/** The space for a picture on each side of a window, or null when none shows. */
export function pictureSpace(windowWidth: number, pageWidth: number, windowHeight: number): { width: number; height: number } | null {
  if (windowWidth < MIN_WINDOW) return null;
  return {
    width: Math.min(MAX_WIDTH, Math.floor((pageWidth - CONTENT) / 2 - GAPS)),
    height: Math.max(0, windowHeight - ABOVE_AND_BELOW),
  };
}

/** Fits a size into a box, keeping its shape. It never enlarges. */
export function fitInside(size: { width: number; height: number }, box: { width: number; height: number }) {
  const scale = Math.min(1, box.width / size.width, box.height / size.height);
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
}

/** Whether a picture has fewer pixels than the space it fills, and so looks blurry there. */
export function looksBlurry(size: { width: number; height: number }, space: { width: number; height: number }): boolean {
  return Math.min(space.width / size.width, space.height / size.height) > 1.25;
}

export interface ImageInfo { mime: "image/png" | "image/jpeg" | "image/webp"; width: number; height: number }

/**
 * Reads a picture's type and size from its own bytes, whatever its name or declared type says.
 * Null for anything but a PNG, JPEG or WebP.
 */
export function readImage(b: Uint8Array): ImageInfo | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const text = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  const info = (mime: ImageInfo["mime"], width: number, height: number) => (width > 0 && height > 0 ? { mime, width, height } : null);
  if (b.length >= 24 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a && text(12, 4) === "IHDR") {
    return info("image/png", v.getUint32(16), v.getUint32(20));
  }
  if (b.length >= 30 && text(0, 4) === "RIFF" && text(8, 4) === "WEBP") {
    const kind = text(12, 4);
    if (kind === "VP8X") {
      const u24 = (at: number) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);
      return info("image/webp", u24(24) + 1, u24(27) + 1);
    }
    if (kind === "VP8L" && b[20] === 0x2f) {
      const bits = v.getUint32(21, true);
      return info("image/webp", (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    if (kind === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      return info("image/webp", v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff);
    }
    return null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let at = 2;
    while (at + 9 <= b.length && b[at] === 0xff) {
      const marker = b[at + 1];
      if (marker === 0xff) { at += 1; continue; } // padding
      // The frame headers hold the size: C0 to CF, but not C4, C8 and CC.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return info("image/jpeg", v.getUint16(at + 7), v.getUint16(at + 5));
      }
      at += 2 + v.getUint16(at + 2);
    }
  }
  return null;
}
