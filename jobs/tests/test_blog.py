"""The weekly blog draft (SPEC §5.7): the week's facts, the prompt, cleaning the reply and the
run. No network: the Claude call is a fake."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

import psycopg
import pytest

from jobs.blog import facts, service
from jobs.summary.service import JsonReply

SUNDAY = date(2026, 12, 13)  # the job runs on Sundays
FRIDAY = date(2026, 12, 11)  # the week's last session
BASE = date(2026, 12, 4)  # the session before the week


def sessions(last: date, n: int) -> list[date]:
    out: list[date] = []
    d = last
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d -= timedelta(days=1)
    return out[::-1]


def seed(conn: psycopg.Connection[Any]) -> None:
    days = sessions(FRIDAY, 300)
    in_week = lambda d: d > BASE  # noqa: E731
    conn.execute(
        "INSERT INTO securities (security_id, ticker, name, cik, sector, first_listed_seen) VALUES"
        " (1, 'SBC', 'Sample Beverage Co', 21344, 'Consumer Staples', '2020-01-01'),"
        " (2, 'BIG', 'Big Bank Corp', NULL, 'Financials', '2020-01-01'),"
        " (3, 'DRP', 'Dropping Mining', NULL, 'Materials', '2020-01-01'),"
        " (4, 'TNY', 'Tiny Co', NULL, 'Materials', '2020-01-01')"
    )
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO benchmark_prices (symbol, session_date, close) VALUES ('^GSPC', %s, %s)",
            [(d, 5050.0 if in_week(d) else 5000.0) for d in days],
        )
        for sector, up in (("Consumer Staples", 104.0), ("Financials", 101.0), ("Materials", 95.0)):
            cur.executemany(
                "INSERT INTO sector_index (sector, session_date, level, n_constituents)"
                " VALUES (%s, %s, %s, 40)",
                [(sector, d, up if in_week(d) else 100.0) for d in days],
            )
        # SBC +10% in the week, BIG +20%, DRP -15%, TNY +50% but too small to be a mover.
        for sid, start, end in ((1, 50.0, 55.0), (2, 100.0, 120.0), (3, 20.0, 17.0), (4, 2.0, 3.0)):
            cur.executemany(
                "INSERT INTO daily_prices (security_id, session_date, open, high, low, close,"
                " volume) VALUES (%s, %s, 1, 1, 1, %s, 1000)",
                # SBC jumps on its pick date (9 Dec), the others on the week's first day.
                [
                    (sid, d, end if (d >= date(2026, 12, 9) if sid == 1 else in_week(d)) else start)
                    for d in days
                ],
            )
    conn.execute(
        "INSERT INTO key_stats (security_id, as_of_session, last_close, market_cap,"
        " fundamentals_status) VALUES"
        " (1, %(f)s, 55, 30e9, 'ok'), (2, %(f)s, 120, 90e9, 'ok'), (3, %(f)s, 17, 5e9, 'ok'),"
        " (4, %(f)s, 3, 1e8, 'ok')",
        {"f": FRIDAY},
    )
    conn.execute(
        "INSERT INTO stock_of_the_day (pick_date, security_id, method) VALUES"
        " ('2026-12-09', 1, 'random'), ('2026-12-01', 2, 'random')"
    )
    conn.execute(
        "INSERT INTO news_articles (security_id, provider, provider_id, published_at, headline,"
        " headline_key, source, url, session_date) VALUES"
        " (1, 'finnhub', 'a', '2026-12-10 14:00Z', 'Sample Beverage raises its outlook',"
        "  'k1', 'Daily Ledger', 'https://news.example.com/1', '2026-12-10'),"
        " (1, 'finnhub', 'b', '2026-11-20 14:00Z', 'An older headline',"
        "  'k2', 'Daily Ledger', 'https://news.example.com/2', '2026-11-20'),"
        " (3, 'finnhub', 'c', '2026-12-08 14:00Z', 'Dropping Mining cuts output',"
        "  'k3', 'Ore Wire', 'https://news.example.com/3', '2026-12-08')"
    )
    conn.execute(
        "INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at,"
        " report_date, items, is_earnings, title, url, session_date) VALUES"
        " ('0002', 21344, '8-K', false, '2026-12-08 12:00Z', NULL, '{2.02}', true,"
        "  '8-K — Earnings release (Item 2.02)', 'https://www.sec.gov/x', '2026-12-08'),"
        " ('0001', 21344, '8-K', false, '2026-11-02 12:00Z', NULL, '{8.01}', false,"
        "  '8-K — Other events', 'https://www.sec.gov/y', '2026-11-02')"
    )


def test_the_week(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    w = facts.load(conn, SUNDAY)
    assert w is not None
    assert (w.start, w.end, w.base, w.sessions) == (date(2026, 12, 7), FRIDAY, BASE, 5)
    assert w.market == pytest.approx(0.01)
    assert [s for s, _ in w.sectors] == ["Consumer Staples", "Financials", "Materials"]
    assert [p.ticker for p in w.picks] == ["SBC"]  # BIG was picked the week before
    p = w.picks[0]
    assert p.since_pick == pytest.approx(0.10)
    assert p.headlines == [
        (date(2026, 12, 10), "Daily Ledger", "Sample Beverage raises its outlook")
    ]
    assert p.filings == [(date(2026, 12, 8), "8-K — Earnings release (Item 2.02)")]
    assert [m.ticker for m in w.gainers] == ["BIG", "SBC"]  # TNY is under $2 billion
    assert [m.ticker for m in w.losers] == ["DRP"]
    assert w.losers[0].headlines[0][2] == "Dropping Mining cuts output"
    assert w.tickers() == ["SBC", "BIG", "DRP"]

    text = facts.render(w)
    assert "S&P 500 over the week: +1.0%" in text
    assert "- Consumer Staples: +4.0%" in text
    assert "## 2026-12-09: Sample Beverage Co (NYSE: SBC), link /stock/SBC" in text
    assert "Change from the close before its pick date to the week's last close: +10.0%" in text
    assert "An older headline" not in text
    assert "Big Bank Corp (NYSE: BIG, link /stock/BIG), Financials: +20.0%" in text
    assert "  - headline 2026-12-08 (Ore Wire): Dropping Mining cuts output" in text


def test_a_mid_week_run_covers_the_week_so_far(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    w = facts.load(conn, date(2026, 12, 9))
    assert w is not None and w.end == date(2026, 12, 9) and w.sessions == 3


def test_clean_body_keeps_only_the_site_subset() -> None:
    body = (
        "# Big title\nIntro with [Sample](/stock/SBC) and [elsewhere](https://evil.example)"
        " and [Unknown](/stock/ZZZ).\n\n\n\n### Small\n<script>x</script>Text"
    )
    out = service.clean_body(body, {"SBC"})
    assert out == (
        "## Big title\nIntro with [Sample](/stock/SBC) and elsewhere and Unknown.\n\n"
        "## Small\nxText"
    )


def test_slugify() -> None:
    assert service.slugify("Banks lead; miners slip — Week 50!") == "banks-lead-miners-slip-week-50"
    assert service.slugify("???") == "week"


BODY = "Opening paragraph about [Sample Beverage](/stock/SBC). " * 10 + "\n\n## Picks\nMore."


class FakeAsker:
    def __init__(self, fail: bool = False) -> None:
        self.prompts: list[str] = []
        self.fail = fail

    def ask(
        self, system: str, prompt: str, schema: dict[str, Any], max_tokens: int = 16000
    ) -> JsonReply:
        assert system == service.SYSTEM and schema == service.SCHEMA
        self.prompts.append(prompt)
        if self.fail:
            raise RuntimeError("declined (category None)")
        data = {
            "title": "Staples lead a quiet week",
            "summary": "  A look back. ",
            "body": BODY,
            "tickers": ["sbc", "BIG", "NOPE"],
        }
        return JsonReply(data, "claude-x", 3000, 900)


def test_run_writes_one_draft_a_week(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    asker = FakeAsker()
    r = service.run(conn, asker, SUNDAY)
    assert (r.status, r.slug) == ("written", "staples-lead-a-quiet-week-2026-12-11")
    row = conn.execute(
        "SELECT status, title, summary, tickers, week_start, week_end, model, facts->'picks',"
        " input_tokens FROM blog_posts"
    ).fetchone()
    assert row == (
        "draft",
        "Staples lead a quiet week",
        "A look back.",
        ["SBC", "BIG"],
        date(2026, 12, 7),
        FRIDAY,
        "claude-x",
        ["SBC"],
        3000,
    )

    assert service.run(conn, asker, SUNDAY).status == "exists"
    assert len(asker.prompts) == 1
    assert service.run(conn, asker, SUNDAY, force=True).status == "written"
    assert conn.execute("SELECT count(*) FROM blog_posts").fetchone() == (1,)

    conn.execute("UPDATE blog_posts SET status = 'published', published_at = now()")
    assert service.run(conn, asker, SUNDAY, force=True).status == "published"


def test_a_failed_reply_stores_nothing(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    r = service.run(conn, FakeAsker(fail=True), SUNDAY)
    assert r.status == "failed" and "declined" in r.detail
    assert conn.execute("SELECT count(*) FROM blog_posts").fetchone() == (0,)


def test_nothing_to_write_without_prices(conn: psycopg.Connection[Any]) -> None:
    assert service.run(conn, FakeAsker(), SUNDAY).status == "nothing"
