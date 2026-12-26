import { unblockPlayerAction } from "@/app/player/[no]/actions";
import type { BlockedPlayer } from "@/lib/blocks";
import styles from "./account.module.css";

// The players this player blocked (SPEC §5.11), with the way back. Not there when there are none.
export function BlockedPlayers({ players }: { players: BlockedPlayer[] }) {
  if (!players.length) return null;
  return (
    <section className="open-section" id="blocked-players" aria-labelledby="blocked-heading" data-testid="blocked-players">
      <h2 id="blocked-heading" className="section-title">Blocked players</h2>
      <p className={styles.hint}>
        You do not see them on the leaderboards, their invitations do not reach you, and they cannot
        join your private leaderboard. They are not told.
      </p>
      <ul className={styles.boardList}>
        {players.map((p) => (
          <li key={p.playerNo} className={styles.boardRow}>
            <span>{p.name}</span>
            <form action={unblockPlayerAction}>
              <input type="hidden" name="player" value={p.playerNo} />
              <button type="submit" className={styles.linkButton} aria-label={`Unblock ${p.name}`}>Unblock</button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
