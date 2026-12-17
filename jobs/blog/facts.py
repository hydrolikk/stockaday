"""What the weekly article is written from (SPEC §5.7): only data we store. The week's picks and
how they did, the market and sectors over the week, the biggest movers among large companies,
and the week's filings and headlines (titles only, never article text, §1)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

import psycopg

from jobs.prices.service import BENCHMARK
from jobs.summary import inputs

MOVER_MIN_CAP = 2e9  # movers are companies worth at least $2 billion
MOVERS = 5  # gainers and losers each
PICK_HEADLINES = 12
MOVER_HEADLINES = 3
PICK_FILINGS = 8


@dataclass
class Pick:
    pick_date: date
    ticker: str
    name: str
    sector: str | None
    since_pick: float | None  # close before the pick date to the week's last close
    x: inputs.Inputs  # the summary's facts: moves vs sector and market, key stats, analytics
    headlines: list[tuple[date, str, str]] = field(default_factory=list)  # session, source, title
    filings: list[tuple[date, str]] = field(default_factory=list)


@dataclass
class Mover:
    ticker: str
    name: str
    sector: str | None
    change: float
    market_cap: float
    headlines: list[tuple[date, str, str]] = field(default_factory=list)


@dataclass
class Week:
    start: date  # Monday
    end: date  # the week's last session
    base: date  # the session before the week, its starting point
    sessions: int
    market: float | None
    sectors: list[tuple[str, float]] = field(default_factory=list)  # best first
    picks: list[Pick] = field(default_factory=list)
    gainers: list[Mover] = field(default_factory=list)
    losers: list[Mover] = field(default_factory=list)

    def tickers(self) -> list[str]:
        seen = [p.ticker for p in self.picks] + [m.ticker for m in self.gainers + self.losers]
        return list(dict.fromkeys(seen))

    def record(self) -> dict[str, Any]:
        """Stored with the draft, so what it was written from can be checked later."""
        return {
            "week_start": self.start.isoformat(),
            "week_end": self.end.isoformat(),
            "picks": [p.ticker for p in self.picks],
            "gainers": [m.ticker for m in self.gainers],
            "losers": [m.ticker for m in self.losers],
            "headlines": sum(len(p.headlines) for p in self.picks)
            + sum(len(m.headlines) for m in self.gainers + self.losers),
        }


def _one(conn: psycopg.Connection[Any], query: str, *args: object) -> Any:
    row = conn.execute(query, args).fetchone()
    return row[0] if row else None


def _change(a: float | None, b: float | None) -> float | None:
    return None if not a or b is None else float(b) / float(a) - 1


def _headlines(
    conn: psycopg.Connection[Any], sid: int, d0: date, d1: date, limit: int
) -> list[tuple[date, str, str]]:
    return [
        (r[0], r[1], r[2])
        for r in conn.execute(
            "SELECT session_date, source, headline FROM news_articles WHERE security_id = %s"
            " AND session_date BETWEEN %s AND %s ORDER BY published_at DESC LIMIT %s",
            (sid, d0, d1, limit),
        )
    ]


def load(conn: psycopg.Connection[Any], today: date) -> Week | None:
    """The trading week that ends on or before `today`; None before any benchmark price."""
    end = _one(
        conn,
        "SELECT max(session_date) FROM benchmark_prices WHERE symbol = %s AND session_date <= %s",
        BENCHMARK,
        today,
    )
    if end is None:
        return None
    start = end - timedelta(days=end.weekday())
    base = _one(
        conn,
        "SELECT max(session_date) FROM benchmark_prices WHERE symbol = %s AND session_date < %s",
        BENCHMARK,
        start,
    )
    if base is None:
        return None
    n = _one(
        conn,
        "SELECT count(*) FROM benchmark_prices WHERE symbol = %s"
        " AND session_date BETWEEN %s AND %s",
        BENCHMARK,
        start,
        end,
    )
    bench = "SELECT close FROM benchmark_prices WHERE symbol = %s AND session_date = %s"
    w = Week(
        start,
        end,
        base,
        int(n),
        _change(_one(conn, bench, BENCHMARK, base), _one(conn, bench, BENCHMARK, end)),
    )

    rows = conn.execute(
        "SELECT a.sector, b.level / a.level - 1 FROM sector_index a JOIN sector_index b"
        " ON b.sector = a.sector AND b.session_date = %s WHERE a.session_date = %s"
        " AND a.level > 0 ORDER BY 2 DESC",
        (end, base),
    ).fetchall()
    w.sectors = [(r[0], float(r[1])) for r in rows]

    for pick_date, sid in conn.execute(
        "SELECT pick_date, security_id FROM stock_of_the_day WHERE pick_date BETWEEN %s AND %s"
        " ORDER BY pick_date",
        (start, min(today, start + timedelta(days=6))),
    ).fetchall():
        x = inputs.load(conn, sid)
        if x is None:
            continue
        close = (
            "SELECT close FROM daily_prices WHERE security_id = %s AND session_date {} %s"
            " ORDER BY session_date DESC LIMIT 1"
        )
        before = _one(conn, close.format("<"), sid, pick_date)
        last = _one(conn, close.format("<="), sid, end)
        p = Pick(pick_date, x.ticker, x.name, x.sector, _change(before, last), x)
        p.headlines = _headlines(conn, sid, start, end, PICK_HEADLINES)
        p.filings = [(d, t) for d, t in x.filings if start <= d <= end][:PICK_FILINGS]
        w.picks.append(p)

    movers = conn.execute(
        "SELECT s.security_id, s.ticker, s.name, s.sector, b.close / a.close - 1, k.market_cap"
        " FROM daily_prices a"
        " JOIN daily_prices b ON b.security_id = a.security_id AND b.session_date = %s"
        " JOIN securities s ON s.security_id = a.security_id"
        " JOIN key_stats k ON k.security_id = a.security_id"
        " WHERE a.session_date = %s AND a.close > 0 AND s.is_active AND k.market_cap >= %s"
        " ORDER BY 5 DESC, s.ticker",
        (end, base, MOVER_MIN_CAP),
    ).fetchall()
    as_mover = lambda r: Mover(  # noqa: E731
        r[1],
        r[2],
        r[3],
        float(r[4]),
        float(r[5]),
        _headlines(conn, r[0], start, end, MOVER_HEADLINES),
    )
    w.gainers = [as_mover(r) for r in movers[:MOVERS] if r[4] > 0]
    w.losers = [as_mover(r) for r in reversed(movers[-MOVERS:]) if r[4] < 0]
    return w


def render(w: Week) -> str:
    """The facts block of the prompt, as plain text."""
    pct = lambda v: "n/a" if v is None else f"{v * 100:+.1f}%"  # noqa: E731
    bn = lambda v: f"${v / 1e9:,.1f} billion"  # noqa: E731
    lines = [
        f"Week: {w.start.isoformat()} to {w.end.isoformat()} ({w.sessions} trading sessions);"
        f" changes run from the close on {w.base.isoformat()} to the close on {w.end.isoformat()}.",
        f"S&P 500 over the week: {pct(w.market)}",
        "",
        "Sectors over the week (equal-weighted indexes of our NYSE stocks), best first:",
    ]
    lines += [f"- {s}: {pct(c)}" for s, c in w.sectors] or ["- n/a"]
    lines += ["", "This week's stocks of the day:"]
    if not w.picks:
        lines.append("- none")
    for p in w.picks:
        x = p.x
        lines += [
            "",
            f"## {p.pick_date.isoformat()}: {p.name} (NYSE: {p.ticker}), link /stock/{p.ticker}",
            f"Sector: {p.sector or 'unknown'}; SEC industry: {x.industry or 'unknown'}",
            f"Change from the close before its pick date to the week's last close: "
            f"{pct(p.since_pick)}",
        ]
        if x.market_cap:
            lines.append(f"Market cap: {bn(x.market_cap)}")
        if x.pe_ttm:
            lines.append(f"P/E (trailing 12 months): {x.pe_ttm:.1f}")
        if x.drawdown is not None:
            lines.append(f"Below its 5-year high: {x.drawdown * 100:.1f}%")
        if x.ytd_percentile is not None:
            lines.append(
                f"Year-to-date return percentile among sector peers: {x.ytd_percentile:.0f}"
            )
        lines.append("Price change (stock / its sector / S&P 500):")
        lines += [
            f"- {m.label}: {pct(m.stock)} / {pct(m.sector)} / {pct(m.market)}" for m in x.moves
        ]
        lines.append("SEC filings this week:")
        lines += [f"- {d.isoformat()}: {t}" for d, t in p.filings] or ["- none"]
        lines.append("News headlines this week (titles only):")
        lines += [f"- {d.isoformat()} ({src}): {h}" for d, src, h in p.headlines] or ["- none"]
    for label, movers in (("gainers", w.gainers), ("decliners", w.losers)):
        lines += [
            "",
            f"Biggest {label} this week among companies worth {bn(MOVER_MIN_CAP)} or more:",
        ]
        if not movers:
            lines.append("- none")
        for m in movers:
            lines.append(
                f"- {m.name} (NYSE: {m.ticker}, link /stock/{m.ticker}), {m.sector or 'unknown'}:"
                f" {pct(m.change)}, market cap {bn(m.market_cap)}"
            )
            lines += [f"  - headline {d.isoformat()} ({src}): {h}" for d, src, h in m.headlines]
    return "\n".join(lines)
