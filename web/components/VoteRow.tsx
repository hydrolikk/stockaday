import styles from "@/app/leaderboard/leaderboard.module.css";
import { PageLink } from "@/components/PageLink";
import { formatDate } from "@/lib/format";
import { HORIZON_LABEL } from "@/lib/voteDates";
import type { MyVote } from "@/lib/votes";

/** One vote with its result: on the leaderboard (yours) and on a player's profile (theirs). */
export function VoteRow({ v, premium }: { v: MyVote; premium: boolean }) {
  const result = v.outcome === null ? `Scored after ${formatDate(v.scoredAfter)}`
    : v.outcome === "flat" ? "Flat: not counted"
      : v.outcome === "void" ? "No prices: not counted"
        : v.outcome === v.direction ? "Right" : "Wrong";
  const tone = v.outcome === null || v.outcome === "flat" || v.outcome === "void" ? styles.pending
    : v.outcome === v.direction ? styles.right : styles.wrong;
  return (
    <tr>
      <td>{formatDate(v.pickDate)}</td>
      <td className="ticker-symbol">{v.ticker && (premium ? <PageLink href={`/stock/${encodeURIComponent(v.ticker)}`}>{v.ticker}</PageLink> : v.ticker)}</td>
      <td className={styles.nowrap}>{HORIZON_LABEL[v.horizon]}</td>
      <td className={styles.nowrap}>{v.direction === "up" ? "▲ Up" : "▼ Down"}</td>
      <td className={tone}>{result}</td>
    </tr>
  );
}

export function VoteTable({ votes, premium }: { votes: MyVote[]; premium: boolean }) {
  return (
    <table className={styles.table}>
      <thead><tr><th scope="col">Day</th><th scope="col">Stock</th><th scope="col">Horizon</th><th scope="col">Vote</th><th scope="col">Result</th></tr></thead>
      <tbody>{votes.map((x) => <VoteRow key={`${x.pickDate}-${x.horizon}`} v={x} premium={premium} />)}</tbody>
    </table>
  );
}
