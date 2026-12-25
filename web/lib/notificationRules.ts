import { ACHIEVEMENTS, ACHIEVEMENT_XP } from "./achievements";
import { formatCompact, formatDate, formatPercent } from "./format";
import { VERDICT_TEXT, type Verdict, change, verdict } from "./revealRules";
import { HORIZON_ADJECTIVE, type Horizon } from "./voteDates";
import type { Direction, Outcome } from "./votes";
import { levelFor } from "./xp";

// Notifications (SPEC §5.11): what each one says, and which ones a player gets. Pure, so unit tests
// and the page's switches can load it; lib/notifications.ts reads the data. Times are milliseconds.

export const DAYS_KEPT = 30;
/** A day's move that counts as large for a stock on a watchlist. */
export const BIG_MOVE = 0.05;

export const KINDS = [
  { kind: "calls", label: "Your calls", hint: "One of your calls is scored", on: true },
  { kind: "progress", label: "Levels and achievements", hint: "You reach a level or earn an achievement", on: true },
  { kind: "invites", label: "Private leaderboards", hint: "A player invites you to theirs", on: true },
  {
    kind: "watchlist", label: "Your watchlist", on: true,
    hint: `One of its stocks reports earnings, has insider trades, or moves ${BIG_MOVE * 100}% or more in a day`,
  },
  { kind: "blog", label: "Blog", hint: "A new article comes out", on: false },
] as const;

export type Kind = (typeof KINDS)[number]["kind"];
export type Switches = Record<Kind, boolean>;

export const isKind = (x: unknown): x is Kind => KINDS.some((k) => k.kind === x);

/** The switches, from the ones the player changed. Only members have a watchlist. */
export function switches(changed: Record<string, unknown>, member: boolean): Switches {
  const on = Object.fromEntries(KINDS.map((k) => {
    const mine = changed[k.kind];
    return [k.kind, typeof mine === "boolean" ? mine : k.on];
  })) as Switches;
  return member ? on : { ...on, watchlist: false };
}

export type Mark = Verdict | "level" | "invite" | "stock" | "article" | { achievement: string };

export interface Notice {
  id: string;
  mark: Mark;
  title: string;
  detail: string;
  href: string;
  at: number;
  /** The homepage's results card says it too, so seeing it there counts. */
  onCard?: boolean;
}

/** What a player's row says about their notifications. */
export interface Inbox {
  seenAt: number;                    // how far they have read the list
  resultsSeenAt: number;             // and the homepage's results card
  changed: Record<string, unknown>;  // the switches they changed
}

export const isNew = (n: Notice, i: Inbox) => n.at > (n.onCard ? Math.max(i.seenAt, i.resultsSeenAt) : i.seenAt);

export interface ScoredCall {
  pickDate: string; horizon: Horizon; ticker: string | null; direction: Direction; outcome: Outcome;
  startClose: number | null; endClose: number | null; xp: number; at: number;
}

export function callNotice(c: ScoredCall): Notice {
  const v = verdict(c);
  const call = `Your ${HORIZON_ADJECTIVE[c.horizon]} call on ${c.ticker ?? "a stock"}`;
  const move = change(c);
  const said = `You said ${c.direction === "up" ? "Up" : "Down"}`;
  const went = move !== null ? formatPercent(move) : `it went ${c.outcome}`;
  const detail: Record<Verdict, string> = {
    right: [said, went, ...(c.xp > 0 ? [`+${c.xp} XP`] : [])].join(" · "),
    wrong: [said, went].join(" · "),
    flat: "The price ended where it started",
    void: "There were no prices to score it with",
  };
  return {
    id: `call-${c.pickDate}-${c.horizon}`, mark: v, detail: detail[v], href: "/leaderboard#your-calls", at: c.at, onCard: true,
    title: v === "right" || v === "wrong" ? `${call} was ${VERDICT_TEXT[v].toLowerCase()}` : `${call} was not counted`,
  };
}

/**
 * The levels reached, from the XP now and what was earned since some time, one entry for each
 * instant: a night's scoring that passes several levels says only the one it ends on.
 */
export function levelNotices(xpNow: number, earned: { at: number; xp: number }[]): Notice[] {
  let xp = xpNow - earned.reduce((sum, e) => sum + e.xp, 0);
  const out: Notice[] = [];
  for (const e of [...earned].sort((a, b) => a.at - b.at)) {
    const before = levelFor(xp).level;
    xp += e.xp;
    const now = levelFor(xp);
    if (now.level <= before) continue;
    out.push({
      id: `level-${now.level}`, mark: "level", title: `You reached level ${now.level}`, detail: now.name,
      href: "/account#level", at: e.at, onCard: true,
    });
  }
  return out;
}

/** Null for an achievement that no longer exists. */
export function achievementNotice(code: string, at: number): Notice | null {
  const a = ACHIEVEMENTS.find((x) => x.code === code);
  return a ? {
    id: `achievement-${code}`, mark: { achievement: code }, title: `Achievement unlocked: ${a.name}`,
    detail: `${a.description.replace(/\.$/, "")} · +${ACHIEVEMENT_XP[a.difficulty]} XP`, href: "/account#achievements", at,
  } : null;
}

export function inviteNotice(i: { board: string; name: string; owner: string; at: number }): Notice {
  return {
    id: `invite-${i.board}`, mark: "invite", title: `${i.owner} invited you to ${i.name}`,
    detail: "Accept or decline this private leaderboard on your account page", href: "/account#private-leaderboards", at: i.at,
  };
}

const stockPage = (ticker: string, section: string) => `/stock/${encodeURIComponent(ticker)}#${section}`;

export function earningsNotice(f: { id: string; ticker: string; form: string; day: string; at: number }): Notice {
  return {
    id: `earnings-${f.id}-${f.ticker}`, mark: "stock", title: `${f.ticker} reported its earnings`,
    detail: `${f.form} filed with the SEC on ${formatDate(f.day)}`, href: stockPage(f.ticker, "news"), at: f.at,
  };
}

export interface InsiderNight {
  ticker: string; buyers: number; bought: number; sellers: number; sold: number; at: number;
}

/** One for each stock and night, whatever the number of forms and trades. */
export function insiderNotice(n: InsiderNight): Notice {
  const side = (people: number, did: string, value: number) => people === 0 ? []
    : [`${people} ${people === 1 ? "insider" : "insiders"} ${did} ${value > 0 ? `$${formatCompact(value)} of ` : ""}shares`];
  return {
    id: `insiders-${n.ticker}-${n.at}`, mark: "stock", title: `Insider trades at ${n.ticker}`,
    detail: [...side(n.buyers, "bought", n.bought), ...side(n.sellers, "sold", n.sold)].join(" · "),
    href: stockPage(n.ticker, "insiders"), at: n.at,
  };
}

const MOVES_NAMED = 5;

/** One a day for the whole watchlist, the largest moves first. */
export function moveNotices(moves: { ticker: string; day: string; change: number; at: number }[]): Notice[] {
  return [...new Set(moves.map((m) => m.day))].map((day) => {
    const list = moves.filter((m) => m.day === day).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    const [first] = list;
    const base = { id: `moves-${day}`, mark: "stock" as const, at: first.at };
    if (list.length === 1) {
      return {
        ...base, title: `${first.ticker} ${first.change > 0 ? "rose" : "fell"} ${(Math.abs(first.change) * 100).toFixed(1)}%`,
        detail: `On ${formatDate(day)}`, href: stockPage(first.ticker, "chart"),
      };
    }
    const named = list.slice(0, MOVES_NAMED).map((m) => `${m.ticker} ${formatPercent(m.change, 1)}`).join(" · ");
    const more = list.length - MOVES_NAMED;
    return {
      ...base, title: `${list.length} large moves on your watchlist`,
      detail: `${named}${more > 0 ? ` and ${more} more` : ""} on ${formatDate(day)}`, href: "/watchlist",
    };
  });
}

export function articleNotice(p: { slug: string; title: string; at: number }): Notice {
  return {
    id: `article-${p.slug}`, mark: "article", title: p.title, detail: "New article on the blog",
    href: `/blog/${p.slug}`, at: p.at,
  };
}

/** Newest first; at the same time, in the order given. */
export const newestFirst = (notices: Notice[]) => [...notices].sort((a, b) => b.at - a.at);
