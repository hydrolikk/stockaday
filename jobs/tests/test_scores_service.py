"""The weekly risk and outlook job end to end on a small seeded database (SPEC §6.7)."""

from __future__ import annotations

import json
import time
from datetime import date, timedelta
from typing import Any

import numpy as np
import pandas as pd
import psycopg
import pytest

from jobs import db
from jobs.providers import FACTOR_COLUMNS
from jobs.scores import service
from jobs.scores.service import run

SESSIONS = [date(2023, 6, 1) + timedelta(days=i) for i in range(1200)]
SESSIONS = [d for d in SESSIONS if d.weekday() < 5]
LATEST = SESSIONS[-1]
rng = np.random.default_rng(11)


def year(scale: float, **kw: float) -> dict[str, float]:
    y = {
        "revenue": 1000.0 * scale, "cost_of_revenue": 600.0 * scale,
        "gross_profit": 400.0 * scale, "operating_income": 150.0 * scale,
        "net_income": 100.0 * scale, "cfo": 140.0 * scale, "capex": 40.0 * scale,
        "d_and_a": 30.0 * scale, "sga": 200.0 * scale, "total_assets": 2000.0,
        "current_assets": 800.0, "current_liabilities": 400.0, "total_liabilities": 1000.0,
        "equity": 1000.0, "retained_earnings": 600.0, "receivables": 150.0 * scale,
        "ppe_net": 500.0, "long_term_debt": 300.0, "debt": 350.0, "cash": 200.0,
        "short_term_investments": 0.0, "shares": 100.0,
    }  # fmt: skip
    y.update(kw)
    return y


def seed(conn: psycopg.Connection[Any]) -> None:
    stocks = [  # id, ticker, cik, foreign, sic, market cap, beta
        (1, "MFG", 100, False, 3500, 3000.0, 1.1),  # manufacturer: Altman Z
        (2, "SRV", 200, False, 7370, 5000.0, 1.4),  # services: Z''
        (3, "BNK", 300, False, 6020, 2000.0, 0.9),  # bank: no Altman, Beneish or DCF
        (4, "FOR", 400, True, None, 4000.0, 1.0),  # foreign filer: prices only
    ]
    with conn.transaction():
        for sid, t, cik, foreign, sic, mc, beta in stocks:
            conn.execute(
                "INSERT INTO sec_companies (cik, name, sic_code, is_foreign_filer)"
                " VALUES (%s, %s, %s, %s)",
                (cik, t, sic, foreign),
            )
            conn.execute(
                "INSERT INTO securities (security_id, ticker, name, sector, is_active, cik,"
                " is_foreign_filer, first_listed_seen)"
                " VALUES (%s,%s,%s,'Industrials',true,%s,%s,%s)",
                (sid, t, f"{t} Inc.", cik, foreign, SESSIONS[0]),
            )
            conn.execute(
                "INSERT INTO key_stats (security_id, market_cap, fundamentals_status)"
                " VALUES (%s, %s, 'ok')",
                (sid, mc),
            )
            conn.execute(
                "INSERT INTO analytics_latest (security_id, as_of_session, metrics, series)"
                " VALUES (%s, %s, %s, '{}')",
                (sid, LATEST, json.dumps({"volatility": {"beta": beta}})),
            )
        with conn.cursor().copy("COPY benchmark_prices FROM STDIN") as cp:
            for d in SESSIONS:
                cp.write_row(("^GSPC", d, 5000.0))
        with conn.cursor().copy(
            "COPY daily_prices (security_id, session_date, open, high, low, close, volume)"
            " FROM STDIN"
        ) as cp:
            for sid, drift, vol in ((1, 0.001, 0.01), (2, -0.0005, 0.02), (3, 0.0, 0.015),
                                    (4, 0.0003, 0.012)):  # fmt: skip
                price = 50.0
                for d in SESSIONS:
                    price *= 1 + rng.normal(drift, vol)
                    cp.write_row((sid, d, price, price, price, price, 1000))
        sources = json.dumps({"shares": {"as_of": "2025-12-31"}})
        for cik, scale0 in ((100, 1.2), (200, 0.9), (300, 1.0)):
            for k, (fy, scale) in enumerate(((2025, scale0), (2024, 1.0), (2023, 0.95))):
                conn.execute(
                    "INSERT INTO financial_statements (cik, period_kind, period_end, fiscal_year,"
                    " items, sources) VALUES (%s, 'FY', %s, %s, %s, %s)",
                    (cik, date(fy, 12, 31), fy, json.dumps(year(scale)), sources),
                )
                del k
        # A 10-Q after the 10-K for MFG: its TTM row feeds the DCF and the factors.
        conn.execute(
            "INSERT INTO financial_statements (cik, period_kind, period_end, fiscal_year, items,"
            " sources) VALUES (100, 'TTM', '2026-06-30', 2026, %s, '{}')",
            (json.dumps(year(1.3)),),
        )
        # MFG reports diluted EPS of 0.25 a quarter, filed 40 days after each quarter.
        ends = [
            date(2022 + k // 4, (3, 6, 9, 12)[k % 4], (31, 30, 30, 31)[k % 4]) for k in range(18)
        ]
        for k, end in enumerate(ends):
            conn.execute(
                "INSERT INTO fundamental_facts (cik, concept, period_start, period_end, value,"
                " unit, form, filed, accession_no, tag) VALUES (100, 'eps_diluted', %s, %s, 0.25,"
                " 'USD/shares', '10-Q', %s, %s, 'EarningsPerShareDiluted')",
                (end - timedelta(days=90), end, end + timedelta(days=40), f"q-{k}"),
            )
        # A stock no longer active keeps no scores.
        conn.execute(
            "INSERT INTO securities (security_id, ticker, name, is_active, delisted_on,"
            " first_listed_seen) VALUES (9, 'OLD', 'Old Inc.', false, %s, %s)",
            (SESSIONS[10], SESSIONS[0]),
        )
        conn.execute(
            "INSERT INTO stock_scores (security_id, as_of_session, scores) VALUES (9, %s, '{}')",
            (SESSIONS[0],),
        )


def scores(conn: psycopg.Connection[Any]) -> dict[str, dict[str, Any]]:
    rows = conn.execute(
        "SELECT s.ticker, x.scores, x.as_of_session FROM stock_scores x"
        " JOIN securities s USING (security_id)"
    ).fetchall()
    for _, _, as_of in rows:
        assert as_of == LATEST
    return {t: doc for t, doc, _ in rows}


def test_scores_every_active_stock(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    result = run(conn, LATEST)
    assert result.written == 4
    s = scores(conn)
    assert set(s) == {"MFG", "SRV", "BNK", "FOR"}

    mfg, srv, bnk, foreign = s["MFG"], s["SRV"], s["BNK"], s["FOR"]
    assert mfg["altman"]["model"] == "z" and srv["altman"]["model"] == "z2"
    assert bnk["altman"] == {"status": "financial"}
    assert bnk["beneish"] == {"status": "financial"} and bnk["dcf"] == {"status": "financial"}
    assert foreign["altman"] == {"status": "foreign"} and foreign["trend"] == {"status": "foreign"}

    # MFG grew 20% with everything else flat: profitability, margins steady, turnover up.
    assert mfg["piotroski"]["status"] == "ok"
    assert mfg["piotroski"]["signals"]["asset_turnover_up"] is True
    assert mfg["beneish"]["status"] == "ok"
    assert mfg["trend"]["pace"] == "accelerating"
    assert mfg["period"] == {"fy0": 2025, "fy0_end": "2025-12-31", "ttm_end": "2026-06-30"}
    # The DCF reads the TTM row: FCF = 1.3 x (140 - 40) = 130; EV = 3000 + 350 - 200.
    assert mfg["dcf"]["fcf"] == 130.0 and mfg["dcf"]["ev"] == 3150.0
    assert mfg["dcf"]["status"] == "ok"

    for doc in s.values():
        assert doc["risk"]["status"] == "ok"
        assert doc["garch"]["status"] == "ok" and doc["moves"]["status"] == "ok"
        # The seeded S&P 500 never moves: no beta to track.
        assert doc["beta_path"]["status"] == "insufficient"
        # Nor any swing or drop to divide by; and no factor returns have been stored.
        for ratio in ("sortino", "calmar"):
            assert doc[ratio]["status"] == "ok" and doc[ratio]["market"] is None
        assert doc["fama_french"] == {"status": "missing"}
        assert doc["factors"]["momentum"]["status"] == "ok"
        assert doc["factors"]["low_volatility"]["peers"] == 4
    # The calmest stock ranks highest on low volatility.
    calmest = max(s, key=lambda t: s[t]["factors"]["low_volatility"]["pct"])
    assert calmest == "MFG"
    # Value and quality need two parts: the foreign filer has none.
    assert foreign["factors"]["value"] == {"status": "missing"}
    assert mfg["factors"]["quality"]["status"] == "ok"
    assert set(mfg["factors"]["quality"]["parts"]) == {
        "gross_profitability", "roa", "cash_conversion", "low_leverage",
    }  # fmt: skip
    assert "gross_profitability" not in bnk["factors"]["quality"]["parts"]

    # P/E against its history: EPS 1.00 a year, so the P/E is the price.
    pe = mfg["pe_history"]
    assert pe["status"] == "ok" and pe["basis"] == "diluted" and pe["eps_ttm"] == 1.0
    last_close = conn.execute(
        "SELECT close FROM daily_prices WHERE security_id = 1 ORDER BY session_date DESC LIMIT 1"
    ).fetchone()
    assert last_close is not None and pe["now"] == round(last_close[0], 2)
    assert pe["months"] >= 30 and 0 <= pe["percentile"] <= 100
    assert "sector_median" not in pe  # fewer than 5 stocks with a P/E in the sector
    assert srv["pe_history"] == {"status": "missing"}
    assert foreign["pe_history"] == {"status": "foreign"}

    # A second run replaces the rows.
    assert run(conn, LATEST).written == 4
    assert conn.execute("SELECT count(*) FROM stock_scores").fetchone() == (4,)
    # Four stocks leave three partners for each: too few.
    assert {doc["portfolio"]["status"] for doc in s.values()} == {"insufficient"}


def test_long_computing_does_not_lose_the_scores(
    conn: psycopg.Connection[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Thousands of stocks take longer than Neon keeps an idle database's connections."""
    seed(conn)
    keep, garch = db.keep_awake, service.dy.garch
    monkeypatch.setattr(db, "keep_awake", lambda c: keep(c, every=0.05))

    def slow(r: Any) -> dict[str, Any]:
        time.sleep(0.6)
        return garch(r)

    monkeypatch.setattr(service.dy, "garch", slow)
    conn.execute("SET idle_session_timeout = '300ms'")
    result = run(conn, LATEST)
    conn.execute("SET idle_session_timeout = 0")
    assert result.written == 4


class FakeFactors:
    name = "fake"

    def __init__(self, days: list[date] | None) -> None:
        self.days = days

    def fetch(self) -> pd.DataFrame:
        if self.days is None:
            raise ValueError("the library is down")
        values = np.random.default_rng(3).normal(0, 0.01, (len(self.days), 6))
        return pd.DataFrame(values, index=pd.DatetimeIndex(self.days), columns=FACTOR_COLUMNS)


def test_the_factors_are_fetched_and_their_failure_costs_nothing_else(
    conn: psycopg.Connection[Any],
) -> None:
    seed(conn)
    result = run(conn, LATEST, FakeFactors(None))
    assert result.written == 4 and result.factors == "failed: the library is down"
    assert result.stats()["factors_to"] is None
    assert result.status["fama_french"] == {"missing": 4}

    result = run(conn, LATEST, FakeFactors(SESSIONS[:-40]))
    assert result.stats()["factors_to"] == SESSIONS[-41].isoformat()
    ff = scores(conn)["FOR"]["fama_french"]  # prices only: a foreign filer has it too
    assert ff["status"] == "ok" and ff["obs"] == 756 and ff["end"] == SESSIONS[-41].isoformat()

    # Down again: the stored factors still serve.
    result = run(conn, LATEST, FakeFactors(None))
    assert result.status["fama_french"] == {"ok": 4}


def test_portfolio_partners(conn: psycopg.Connection[Any]) -> None:
    seed(conn)
    extra = [  # id, ticker, cik, market cap, drift, vol
        (10, "AAA", 1000, 9000.0, 0.0008, 0.012),
        (11, "BBB", 1100, 8000.0, 0.0006, 0.018),
        (12, "CCC", 1200, 7000.0, 0.0004, 0.010),
        (13, "DDD", 1300, 6000.0, 0.0002, 0.025),
        (14, "MFG.B", 100, 2500.0, 0.0010, 0.010),  # MFG's other share class
        (15, "NEW", 1500, 9500.0, 0.0010, 0.010),  # listed too recently for the pool
    ]
    with conn.transaction():
        for sid, t, cik, mc, drift, vol in extra:
            if cik != 100:
                conn.execute(
                    "INSERT INTO sec_companies (cik, name, sic_code) VALUES (%s, %s, 3500)",
                    (cik, t),
                )
            conn.execute(
                "INSERT INTO securities (security_id, ticker, name, sector, is_active, cik,"
                " first_listed_seen) VALUES (%s,%s,%s,'Industrials',true,%s,%s)",
                (sid, t, f"{t} Inc.", cik, SESSIONS[0]),
            )
            conn.execute(
                "INSERT INTO key_stats (security_id, market_cap, fundamentals_status)"
                " VALUES (%s, %s, 'ok')",
                (sid, mc),
            )
            days = SESSIONS[-300:] if t == "NEW" else SESSIONS
            price = 40.0
            for d in days:
                price *= 1 + rng.normal(drift, vol)
                conn.execute(
                    "INSERT INTO daily_prices (security_id, session_date, open, high, low,"
                    " close, volume) VALUES (%s,%s,%s,%s,%s,%s,1000)",
                    (sid, d, price, price, price, price),
                )
    run(conn, LATEST)
    s = scores(conn)
    mfg = s["MFG"]["portfolio"]
    assert mfg["status"] in ("ok", "min_variance")
    rows = mfg["rows"]
    assert rows[0]["ticker"] == "MFG" and rows[0]["weight"] >= 0.2
    partners = [r["ticker"] for r in rows[1:]]
    assert len(partners) == 4 and len(set(partners)) == 4
    # Not itself, not its other share class, not a stock with under 700 sessions of returns.
    assert not {"MFG", "MFG.B", "NEW"} & set(partners)
    assert abs(sum(r["weight"] for r in rows) - 1) < 0.01
    assert all(0.05 - 1e-3 <= r["weight"] <= 0.4 + 1e-3 for r in rows[1:])
    # The pool: the 8 stocks with enough returns, one class of MFG; less MFG itself.
    assert mfg["obs"] == 756 and mfg["pool"] == 7
    assert set(mfg["mix"]) == {"ret", "vol", "sharpe"} and len(mfg["frontier"]) == 25
    # NEW is too young for the pool and to get partners of its own.
    assert s["NEW"]["portfolio"] == {"status": "insufficient", "obs": 299}


def test_the_screener_columns_copy_the_scores(conn: psycopg.Connection[Any]) -> None:
    """Migration 0041's columns name keys of the JSON document. A key renamed in the job would
    empty a screener filter (SPEC §5.15) without any error, so the job's own output must fill them
    all."""
    seed(conn)
    run(conn, LATEST)
    columns = {
        ticker: rest
        for ticker, *rest in conn.execute(
            "SELECT s.ticker, x.swings, x.strength, x.strength_score, x.bankruptcy_zone,"
            " x.pe_percentile, x.momentum FROM stock_scores x JOIN securities s USING (security_id)"
        )
    }
    docs = scores(conn)
    mfg = docs["MFG"]
    assert columns["MFG"] == [
        mfg["risk"]["sigma_1y"],
        mfg["piotroski"]["band"],
        mfg["piotroski"]["score"],
        mfg["altman"]["zone"],
        mfg["pe_history"]["percentile"],
        mfg["factors"]["momentum"]["pct"],
    ]
    assert None not in columns["MFG"]
    # A stock without a score has nothing to filter on, not a zero.
    swings, *statements, momentum = columns["FOR"]
    assert statements == [None, None, None, None]
    assert swings == docs["FOR"]["risk"]["sigma_1y"] and momentum is not None
