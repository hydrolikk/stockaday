"""The analytics job end to end on a small seeded database."""

from __future__ import annotations

import json
from datetime import date, timedelta
from typing import Any

import numpy as np
import psycopg
import pytest

from jobs.analytics.service import run

SESSIONS = [date(2025, 1, 1) + timedelta(days=i) for i in range(560)]
SESSIONS = [d for d in SESSIONS if d.weekday() < 5]  # 2025-01-01 .. mid 2026
LATEST = SESSIONS[-1]
TODAY = LATEST + timedelta(days=1)
rng = np.random.default_rng(7)
MARKET = 5000 * np.cumprod(1 + rng.normal(0.0004, 0.01, len(SESSIONS)))


def seed(conn: psycopg.Connection[Any]) -> None:
    stocks = [  # id, ticker, sector, active, cik, foreign
        (1, "AAA", "Consumer Staples", True, 100, False),
        (2, "BBB", "Consumer Staples", True, None, False),
        (3, "OLD", "Consumer Staples", False, None, False),  # delisted mid-way
        (4, "FOR", "Technology", True, 400, True),
        (5, "NEW", "Technology", True, None, False),  # listed this year
    ]
    with conn.transaction():
        for sid, t, sector, active, cik, foreign in stocks:
            conn.execute(
                "INSERT INTO securities (security_id, ticker, name, sector, is_active, delisted_on,"
                " cik, is_foreign_filer, first_listed_seen) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (
                    sid,
                    t,
                    f"{t} Inc.",
                    sector,
                    active,
                    None if active else SESSIONS[300],
                    cik,
                    foreign,
                    SESSIONS[0],
                ),
            )
        with conn.cursor().copy("COPY benchmark_prices FROM STDIN") as cp:
            for d, v in zip(SESSIONS, MARKET, strict=True):
                cp.write_row(("^GSPC", d, float(v)))
        with conn.cursor().copy(
            "COPY daily_prices (security_id, session_date, open, high, low, close, volume)"
            " FROM STDIN"
        ) as cp:
            for sid, beta in ((1, 0.5), (2, 1.5), (3, 1.0), (4, 1.0), (5, 1.0)):
                price = 50.0
                for i, d in enumerate(SESSIONS):
                    if i:
                        price *= 1 + beta * (MARKET[i] / MARKET[i - 1] - 1) + rng.normal(0, 0.004)
                    if (sid == 3 and i > 300) or (sid == 5 and d.year < 2026):
                        continue
                    vol = 1_000_000 * (8 if sid == 1 and i == len(SESSIONS) - 20 else 1)
                    vol = int(vol * (1 + 0.1 * rng.random()))
                    cp.write_row((sid, d, price, price, price, price, vol))
        # AAA: earnings 8-Ks every ~63 sessions, and an 8-K on the volume-spike day.
        for k, i in enumerate(range(10, len(SESSIONS), 63)):
            conn.execute(
                "INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at,"
                " items, is_earnings, title, url, session_date) VALUES (%s, 100, '8-K', false,"
                " %s, '{2.02}', true, 't', 'u', %s)",
                (f"a-{k}", SESSIONS[i], SESSIONS[i]),
            )
        conn.execute(
            "INSERT INTO filings (accession_no, cik, form_type, is_amendment, accepted_at, items,"
            " is_earnings, title, url, session_date) VALUES ('s-1', 100, '8-K', false, %s,"
            " '{7.01}', false, 't', 'u', %s)",
            (SESSIONS[-20], SESSIONS[-20]),
        )
        conn.execute(
            "INSERT INTO corporate_actions VALUES (1, %s, 'dividend', 0.5)", (SESSIONS[100],)
        )


def analytics(conn: psycopg.Connection[Any], ticker: str) -> tuple[dict[str, Any], dict[str, Any]]:
    row = conn.execute(
        "SELECT metrics, series FROM analytics_latest JOIN securities USING (security_id)"
        " WHERE ticker = %s",
        (ticker,),
    ).fetchone()
    assert row is not None
    return row[0], row[1]


def test_analytics_job(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    result = run(conn, TODAY)
    assert (result.stocks, result.written, result.without_prices) == (4, 4, 0)

    a, sa = analytics(conn, "AAA")
    b, _ = analytics(conn, "BBB")
    assert a["volatility"]["status"] == "ok" and a["volatility"]["obs"] == 252
    assert 0.3 < a["volatility"]["beta"] < 0.7 < 1.3 < b["volatility"]["beta"] < 1.7
    assert a["volatility"]["sigma_market"] == b["volatility"]["sigma_market"]

    n_events = len(range(10, len(SESSIONS), 63))
    assert a["earnings"]["status"] == "ok" and a["earnings"]["n"] == n_events == 7
    assert [e[0] for e in sa["earnings"]] == [str(SESSIONS[i]) for i in range(10, 400, 63)]
    assert analytics(conn, "FOR")[0]["earnings"] == {"status": "foreign"}
    assert b["earnings"] == {"status": "no_filings"}

    assert a["volume"]["spikes"] >= 1
    spike = [s for s in sa["spikes"] if s[0] == str(SESSIONS[-20])]
    assert spike and spike[0][3] == 1  # explained by the 8-K that day

    assert analytics(conn, "NEW")[0]["ytd"]["status"] == "listed_after"
    assert a["ytd"]["status"] == "ok" and a["ytd"]["y0"] == "2025-12-31"
    assert a["ytd"]["peers"] == 1 and a["ytd"]["percentile"] in (0.0, 100.0)
    assert a["ytd"]["diff_pp"] == pytest.approx(
        (a["ytd"]["stock"] - a["ytd"]["sector_ytd"]) * 100, rel=1e-4
    )
    assert sa["ytd"][0] == ["2025-12-31", 100.0, 100.0]
    assert sa["ytd"][-1][0] == str(LATEST)

    assert a["drawdown"]["status"] == "ok" and a["drawdown"]["max_dd"] <= 0
    assert sa["drawdown"][-1][0] == str(LATEST)
    t = a["trend"]
    assert t["status"] == "ok" and t["phase"] in ("up", "down", "sideways")
    assert t["close"] == pytest.approx(sa["trend"][-1][1]) and sa["trend"][-1][0] == str(LATEST)
    assert t["rs_peers"] == 2 and 0 <= t["rs_percentile"] <= 100  # AAA, BBB (FOR); NEW too young
    assert t["sp500_12m"] == pytest.approx(MARKET[-1] / MARKET[-253] - 1, rel=1e-4)
    assert analytics(conn, "NEW")[0]["trend"]["status"] == "insufficient"
    breadth = conn.execute(
        "SELECT session_date, stocks, n200, above200 FROM market_breadth ORDER BY session_date"
    ).fetchall()
    assert result.breadth_sessions == len(breadth) == 260 and breadth[-1][0] == LATEST
    assert breadth[-1][1] == 4 and breadth[-1][2] == 3  # NEW has no 200-day average yet
    assert json.dumps(a, allow_nan=False)  # no NaN reaches the database


def test_sector_index_includes_stocks_delisted_later(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    run(conn, TODAY)
    rows = conn.execute(
        "SELECT session_date, level, n_constituents FROM sector_index"
        " WHERE sector = 'Consumer Staples' ORDER BY session_date"
    ).fetchall()
    # A stock counts from its 11th session, once 10 sessions of dollar volume are known.
    assert rows[0][0] == SESSIONS[9] and rows[0][1] == 100.0 and rows[0][2] == 0
    by_date = {d: n for d, _, n in rows}
    assert by_date[SESSIONS[300]] == 3 and by_date[SESSIONS[301]] == 2  # OLD stops after 300
    # Recompute the first return by hand: the equal-weighted mean of three close-to-close returns.
    closes = {
        sid: [
            r[0]
            for r in conn.execute(
                "SELECT close FROM daily_prices WHERE security_id = %s"
                " ORDER BY session_date OFFSET 9 LIMIT 2",
                (sid,),
            )
        ]
        for sid in (1, 2, 3)
    }
    mean = sum(c[1] / c[0] - 1 for c in closes.values()) / 3
    assert rows[1][1] == pytest.approx(100 * (1 + mean), rel=1e-9)


def test_reruns_and_keeps_delisted_rows(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    with conn.transaction():
        conn.execute(
            "INSERT INTO analytics_latest (security_id, as_of_session, metrics, series)"
            " VALUES (3, '2025-03-01', '{}', '{}')"
        )
    run(conn, TODAY)
    run(conn, TODAY)
    n = conn.execute("SELECT count(*) FROM analytics_latest").fetchone()
    assert n is not None and n[0] == 5
    old = conn.execute("SELECT metrics FROM analytics_latest WHERE security_id = 3").fetchone()
    assert old is not None and old[0] == {}


def test_no_session_yet_in_the_new_year(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    run(conn, date(LATEST.year + 1, 1, 1))
    assert analytics(conn, "AAA")[0]["ytd"]["status"] == "no_session_yet"


def test_needs_the_benchmark(conn: psycopg.Connection[Any]) -> None:
    with pytest.raises(RuntimeError, match="S&P 500"):
        run(conn, TODAY)


def test_a_headline_explains_a_volume_spike(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    # Without the 8-K on the spike day, the spike is unexplained...
    conn.execute("DELETE FROM filings WHERE accession_no = 's-1'")
    conn.commit()
    run(conn, TODAY)
    a, sa = analytics(conn, "AAA")
    spike = [s for s in sa["spikes"] if s[0] == str(SESSIONS[-20])]
    assert spike and spike[0][3] == 0
    # ...and a headline the session before explains it (t or t-1, §6.3).
    conn.execute(
        "INSERT INTO news_articles (security_id, provider, published_at, headline, headline_key,"
        " source, url, session_date) VALUES (1, 'fake', %s, 'h', 'h', 's', 'u', %s)",
        (SESSIONS[-21], SESSIONS[-21]),
    )
    conn.commit()
    run(conn, TODAY)
    a2, sa2 = analytics(conn, "AAA")
    spike = [s for s in sa2["spikes"] if s[0] == str(SESSIONS[-20])]
    assert spike and spike[0][3] == 1
    assert a2["volume"]["explained"] == a["volume"]["explained"] + 1


def test_financial_ratios_card(conn: psycopg.Connection[Any]) -> None:
    from jobs.tests.test_financials_ratios import ITEMS

    seed(conn)
    for kind, end, fy in (("FY", "2025-12-31", 2025), ("FY", "2024-12-31", 2024),
                          ("TTM", "2026-03-31", 2026)):  # fmt: skip
        items = dict(ITEMS, shares=100.0)
        sources = {"shares": {"tag": "dei:EntityCommonStockSharesOutstanding", "as_of": end}}
        conn.execute(
            "INSERT INTO financial_statements (cik, period_kind, period_start, period_end,"
            " fiscal_year, filed, accession_no, items, sources)"
            " VALUES (100, %s, NULL, %s, %s, %s, %s, %s, %s)",
            (kind, end, fy, date.fromisoformat(end) + timedelta(days=50), f"acc-{end}",
             json.dumps(items), json.dumps(sources)),
        )  # fmt: skip
    run(conn, TODAY)
    a, sa = analytics(conn, "AAA")
    r = a["ratios"]
    assert r["status"] == "ok" and [p["kind"] for p in r["periods"]] == ["TTM", "FY", "FY"]
    assert r["values"]["roe"][1] == [0.2, "ok", None]
    close = conn.execute(
        "SELECT close FROM daily_prices WHERE security_id = 1 ORDER BY session_date DESC LIMIT 1"
    ).fetchone()
    assert close is not None
    assert r["values"]["price_to_book"][0][0] == pytest.approx(float(close[0]) / 5.0, rel=1e-5)
    assert r["sector"]["roe"] == [None, 1, None]  # one company in Consumer Staples
    assert len(sa["ratios"]["dupont"]) == 2
    assert analytics(conn, "BBB")[0]["ratios"] == {"status": "none"}
    assert analytics(conn, "FOR")[0]["ratios"] == {"status": "foreign"}


def test_thinly_traded_stocks_stay_out_of_the_index_and_the_peer_lists(
    conn: psycopg.Connection[Any],
) -> None:
    seed(conn)
    with conn.transaction():
        # BBB now trades about $50,000 a day.
        conn.execute("UPDATE daily_prices SET volume = volume / 1000 WHERE security_id = 2")
    run(conn, TODAY)
    n = conn.execute(
        "SELECT max(n_constituents) FROM sector_index WHERE sector = 'Consumer Staples'"
    ).fetchone()
    assert n == (2,)  # AAA and OLD
    a, _ = analytics(conn, "AAA")
    b, _ = analytics(conn, "BBB")
    named = {p[1] for part in ("most", "least") for p in a["correlation"]["raw"][part]}
    assert named == {"FOR"} and a["correlation"]["stocks"] == 2
    # Its own page still compares it with the stocks that trade enough, and with its sector.
    named = {p[1] for part in ("most", "least") for p in b["correlation"]["raw"][part]}
    assert named == {"AAA", "FOR"} and b["correlation"]["stocks"] == 3
    assert b["ytd"]["sector_status"] == "ok" and b["ytd"]["peers"] == 1


def test_sessions_without_most_prices_are_left_out(conn: psycopg.Connection[Any]) -> None:
    """The provider can be days late with a session: only one stock of four has the last one."""
    seed(conn)
    conn.execute("DELETE FROM daily_prices WHERE session_date = %s AND security_id <> 1", (LATEST,))
    result = run(conn, TODAY)
    before = SESSIONS[-2]
    assert result.thin_sessions == [str(LATEST)]
    for table in ("market_breadth", "sector_index"):
        row = conn.execute(f"SELECT max(session_date) FROM {table}").fetchone()
        assert row == (before,)
    row = conn.execute("SELECT DISTINCT as_of_session FROM analytics_latest").fetchall()
    assert row == [(before,)]
    assert analytics(conn, "AAA")[1]["trend"][-1][0] == str(before)
