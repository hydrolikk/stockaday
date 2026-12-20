import { ACHIEVEMENT_XP, type AchievementState, DIFFICULTY_LABEL, type Shape, progressText } from "@/lib/achievements";
import styles from "./Achievements.module.css";

// Achievement badges (SPEC §5.11): each achievement's shape, filled in its difficulty's colour
// (white easy, yellow medium, pink hard, purple super hard); grey while locked. Each shows the
// XP it is worth.

const star = (cx: number, cy: number, r: number, inner: number, n = 5) =>
  Array.from({ length: n * 2 }, (_, i) => {
    const a = (Math.PI / n) * i - Math.PI / 2;
    const rr = i % 2 ? inner : r;
    return `${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
const polygon = (n: number, r = 20, rot = -Math.PI / 2) =>
  Array.from({ length: n }, (_, i) => {
    const a = rot + (2 * Math.PI * i) / n;
    return `${(24 + r * Math.cos(a)).toFixed(1)},${(24 + r * Math.sin(a)).toFixed(1)}`;
  }).join(" ");

/** The outline of each shape, in a 48 x 48 box. Details (`cut`) are drawn in the card colour. */
const SHAPES: Record<Shape, { body: React.ReactNode; cut?: React.ReactNode }> = {
  circle: { body: <circle cx="24" cy="24" r="20" /> },
  split: { body: <circle cx="24" cy="24" r="20" />, cut: <path d="M24 4v40" strokeWidth="3" /> },
  square: { body: <rect x="6" y="6" width="36" height="36" rx="8" /> },
  pentagon: { body: <polygon points={polygon(5, 21)} /> },
  hexagon: { body: <polygon points={polygon(6, 21, 0)} /> },
  octagon: { body: <polygon points={polygon(8, 21, Math.PI / 8)} /> },
  drop: { body: <path d="M24 4C24 4 9 21 9 30a15 15 0 0 0 30 0C39 21 24 4 24 4z" /> },
  flame: { body: <path d="M24 3c2 8 12 12 12 25a12 12 0 0 1-24 0c0-6 3-10 6-12 0 4 2 7 4 7-2-8 1-15 2-20z" /> },
  sun: {
    body: <><circle cx="24" cy="24" r="11" /><polygon points={star(24, 24, 22, 13, 12)} /></>,
  },
  check: { body: <circle cx="24" cy="24" r="20" />, cut: <path d="M15 24.5l6 6 12-13" strokeWidth="4" /> },
  triangle: { body: <path d="M24 5l20 36H4z" strokeLinejoin="round" /> },
  hourglass: { body: <path d="M10 4h28v4L27 24l11 16v4H10v-4l11-16L10 8z" /> },
  bolt: { body: <path d="M28 2L8 28h13l-3 18 22-27H27z" /> },
  tree: { body: <path d="M24 3l15 20h-7l9 12H27v10h-6V35H7l9-12H9z" /> },
  star: { body: <polygon points={star(24, 25, 22, 9.5)} /> },
  swap: { body: <circle cx="24" cy="24" r="20" />, cut: <path d="M14 18h20l-5-5M34 30H14l5 5" strokeWidth="3.5" /> },
  wolf: { body: <path d="M6 4l10 10h16L42 4l-2 20-16 20L8 24z" />, cut: <path d="M17 24l4 2M31 24l-4 2" strokeWidth="3" /> },
  diamond: { body: <path d="M24 3l20 21-20 21L4 24z" /> },
  compass: { body: <circle cx="24" cy="24" r="20" />, cut: <path d="M24 9l5 15-5 15-5-15z" strokeWidth="2.5" /> },
  target: { body: <circle cx="24" cy="24" r="20" />, cut: <><circle cx="24" cy="24" r="12.5" strokeWidth="3" /><circle cx="24" cy="24" r="5" strokeWidth="3" /></> },
  eye: { body: <path d="M2 24C8 12 16 8 24 8s16 4 22 16c-6 12-14 16-22 16S8 36 2 24z" />, cut: <circle cx="24" cy="24" r="7" strokeWidth="3.5" /> },
  podium: { body: <path d="M17 8h14v36H17zM3 20h14v24H3zM31 28h14v16H31z" /> },
  trophy: { body: <path d="M13 4h22v4h8c0 9-4 14-10 15-2 4-5 6-7 6v7h7v6H15v-6h7v-7c-2 0-5-2-7-6C9 22 5 17 5 8h8z" /> },
  chevron: { body: <path d="M4 18L24 4l20 14v10L24 14 4 28z M4 34l20-14 20 14v10L24 30 4 44z" /> },
  chevrons: { body: <path d="M6 6h14l14 18-14 18H6l14-18z M24 6h10l12 18-12 18H24l12-18z" /> },
  shield: { body: <path d="M24 3l18 6v13c0 12-8 20-18 24C14 42 6 34 6 22V9z" /> },
  medal: { body: <><path d="M14 2h8l4 14h-8zM26 2h8l-4 14h-8z" /><circle cx="24" cy="31" r="14" /></>, cut: <polygon points={star(24, 31, 7, 3)} strokeWidth="2" /> },
  crown: { body: <path d="M4 14l10 9 10-17 10 17 10-9-4 26H8z" /> },
  tag: { body: <path d="M4 6h20l20 20-18 18L6 24z" />, cut: <circle cx="14" cy="15" r="3.5" strokeWidth="3" /> },
  house: { body: <path d="M24 3l21 18h-5v23H8V21H3z" /> },
  people: { body: <><circle cx="16" cy="14" r="8" /><circle cx="33" cy="16" r="7" /><path d="M2 44c0-11 6-18 14-18s14 7 14 18zM24 44c1-8 4-16 10-16 7 0 12 7 12 16z" /></> },
  cloud: {
    body: <><path d="M13 32a9 9 0 0 1-1-18 12 12 0 0 1 23 2 8 8 0 0 1 1 16z" /><path d="M15 36h4l-3 9h-4zM24 36h4l-3 9h-4zM33 36h4l-3 9h-4z" /></>,
  },
  falling: { body: <path d="M4 8l14 14 8-8 14 14v-8h6v20H26v-6h8L26 22l-8 8L0 12z" /> },
  key: { body: <><circle cx="15" cy="24" r="12" /><path d="M24 20h22v8h-4v7h-6v-7h-4v5h-6v-5h-2z" /></>, cut: <circle cx="13" cy="24" r="4" strokeWidth="3" /> },
  tower: {
    body: <path d="M10 44V10l14-7v13h14v28z" />,
    cut: <path d="M15 14v2M15 22v2M15 30v2M29 23v2M29 31v2M34 23v2M34 31v2" strokeWidth="3" />,
  },
  broadcast: {
    body: <><circle cx="24" cy="22" r="6" /><path d="M20 30h8l5 15H15z" /><path d="M10 8a20 20 0 0 0 0 28l4-4a14 14 0 0 1 0-20zM38 8a20 20 0 0 1 0 28l-4-4a14 14 0 0 0 0-20z" /></>,
  },
};

export function AchievementShape({ shape, difficulty, earned }: { shape: Shape; difficulty: string; earned: boolean }) {
  const s = SHAPES[shape];
  return (
    <svg viewBox="0 0 48 48" className={`${styles.shape} ${earned ? styles[difficulty] : styles.locked}`} aria-hidden="true">
      <g className={styles.body}>{s.body}</g>
      {s.cut && <g className={styles.cut}>{s.cut}</g>}
    </svg>
  );
}

/** A grid of achievements: all of them with progress (your own), or only the earned ones (a profile). */
export function AchievementGrid({ states, onlyEarned = false }: { states: AchievementState[]; onlyEarned?: boolean }) {
  // Earned first, each group in the list's order.
  const shown = onlyEarned ? states.filter((s) => s.earned) : [...states.filter((s) => s.earned), ...states.filter((s) => !s.earned)];
  return (
    <ul className={styles.grid} data-testid="achievements">
      {shown.map((st) => {
        const a = st.achievement;
        const progress = st.earned ? "" : progressText(st);
        return (
          <li
            key={a.code} className={`${styles.item} ${st.earned ? "" : styles.itemLocked}`}
            data-testid="achievement" data-code={a.code} data-earned={st.earned || undefined}
          >
            <AchievementShape shape={a.shape} difficulty={a.difficulty} earned={st.earned} />
            <div className={styles.text}>
              <p className={styles.name}>
                {a.name}
                <span className={styles.level}>
                  {DIFFICULTY_LABEL[a.difficulty]} · {st.earned ? "+" : ""}{ACHIEVEMENT_XP[a.difficulty]} XP{st.earned ? "" : " · locked"}
                </span>
              </p>
              <p className={styles.desc}>{a.description}</p>
              {progress && (
                <div className={styles.progress}>
                  <span className={styles.track}><span style={{ width: `${(st.have / st.need) * 100}%` }} /></span>
                  <span className={styles.progressText}>{progress}</span>
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
