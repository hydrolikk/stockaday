import { ACHIEVEMENT_XP, type AchievementState, DIFFICULTY_LABEL, progressText } from "@/lib/achievements";
import styles from "./Achievements.module.css";

// Achievement badges (SPEC §5.11): each achievement's picture (web/public/achievements), its frame
// in its difficulty's colour (white easy, yellow medium, pink hard, purple super hard), greyed out
// while locked. Each shows the XP it is worth.

/** An achievement's badge, 48 px by default; decorative, as its name is always beside it. */
export function AchievementBadge({ code, earned = true, size = 48 }: { code: string; earned?: boolean; size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static files, already sized
    <img
      src={`/achievements/${code}.webp`} alt="" width={size} height={size} loading="lazy" decoding="async"
      className={`${styles.badge} ${earned ? "" : styles.locked}`} data-testid="achievement-badge"
    />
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
            <AchievementBadge code={a.code} earned={st.earned} size={56} />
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
