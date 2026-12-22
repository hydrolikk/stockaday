// Placing names inside a chart so they cover neither the marks nor each other (SPEC §6.7). Pure.

export type LabelPlace = { x: number; y: number; anchor: "start" | "middle" | "end" };
type Box = [left: number, top: number, right: number, bottom: number];

const HEIGHT = 14, GAP = 10, CHAR = 7.4;

/**
 * For each point, in order: its name to the right, else to the left, above or below, at the first
 * place inside the area that touches no other point and no name placed before it.
 */
export function placeLabels(
  points: { x: number; y: number; text: string }[], area: { right: number; top: number; bottom: number },
): LabelPlace[] {
  const taken: Box[] = points.map(({ x, y }) => [x - 7, y - 7, x + 7, y + 7]);
  const free = (b: Box, own: number) =>
    b[0] >= 0 && b[2] <= area.right && b[1] >= area.top && b[3] <= area.bottom
    && taken.every((t, i) => i === own || b[2] <= t[0] || b[0] >= t[2] || b[3] <= t[1] || b[1] >= t[3]);
  return points.map(({ x, y, text }, i) => {
    const w = text.length * CHAR;
    const mid = y + 4; // the baseline that centres the text on y
    const options: [LabelPlace, Box][] = [
      [{ x: x + GAP, y: mid, anchor: "start" }, [x + GAP, y - 7, x + GAP + w, y + 7]],
      [{ x: x - GAP, y: mid, anchor: "end" }, [x - GAP - w, y - 7, x - GAP, y + 7]],
      [{ x, y: y - GAP, anchor: "middle" }, [x - w / 2, y - GAP - HEIGHT, x + w / 2, y - GAP + 2]],
      [{ x, y: y + GAP + 10, anchor: "middle" }, [x - w / 2, y + GAP - 2, x + w / 2, y + GAP + HEIGHT]],
    ];
    const [place, box] = options.find(([, b]) => free(b, i)) ?? options[x + GAP + w > area.right ? 1 : 0];
    taken.push(box);
    return place;
  });
}

/**
 * Where to write a level's name along its line at height y: above or below it, at the first place
 * from the left that the data line stays clear of, else where it comes least close.
 */
export function freeSpot(
  line: [x: number, y: number][], y: number, textWidth: number, width: number,
): { x: number; above: boolean } {
  let best = { x: 6, above: true, room: -1 };
  for (let x = 6; x + textWidth + 6 <= width; x += 12) {
    const near = line.filter(([px]) => px >= x - 8 && px <= x + textWidth + 8);
    for (const above of [true, false]) {
      const middle = above ? y - 10 : y + 11;
      const room = Math.min(...near.map(([, py]) => Math.abs(py - middle)));
      if (room >= 16) return { x, above };
      if (room > best.room) best = { x, above, room };
    }
  }
  return { x: best.x, above: best.above };
}
