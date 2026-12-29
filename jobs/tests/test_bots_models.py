"""The model robots (SPEC §5.11): features, models, training and their daily votes."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

import numpy as np
import pandas as pd
import psycopg
import pytest

from jobs.bots import features as ft
from jobs.bots import models as md
from jobs.bots import train as tr
from jobs.bots.service import COUNT, MODEL_BOTS, model_choices, model_roster, run


def test_kalman_follows_a_trend_and_skips_gaps() -> None:
    t = np.arange(400, dtype=float)
    rng = np.random.default_rng(1)
    a = 0.002 * t + rng.normal(0, 0.01, 400)  # a steady climb with noise
    b = np.full(400, np.nan)
    b[100:] = 1.0  # starts late, flat
    b[200:210] = np.nan  # a gap
    level, slope = ft.kalman_trend(np.column_stack([a, b]))
    assert abs(slope[-1, 0] - 0.002) < 0.001
    assert abs(level[-1, 0] - a[-50:].mean() - 0.002 * 24.5) < 0.05
    assert np.isnan(level[99, 1]) and abs(level[-1, 1] - 1.0) < 1e-6
    assert np.isfinite(level[205, 1])  # predicted through the gap


def test_labels_use_the_vote_windows() -> None:
    cal = pd.bdate_range("2026-01-05", periods=30)
    closes = pd.DataFrame({1: np.arange(30, dtype=float) + 10}, index=cal)
    closes.iloc[7, 0] = 5.0  # Wednesday of week 2: below Wednesday of week 1
    y = ft.labels(closes, cal, 7)
    assert y.to_numpy()[0, 0] == 1  # Monday -> next Monday, higher
    assert y.to_numpy()[2, 0] == 0  # Wednesday -> next Wednesday (5.0), lower
    assert np.isnan(float(y.to_numpy()[-1, 0]))  # window not complete yet
    flat = pd.DataFrame({1: np.ones(30)}, index=cal)
    assert np.isnan(float(ft.labels(flat, cal, 7).to_numpy()[0, 0]))  # flat counts for nobody


def test_features_see_only_the_past() -> None:
    cal = pd.bdate_range("2024-01-01", periods=400)
    rng = np.random.default_rng(2)
    closes = pd.DataFrame({1: 50 * np.exp(np.cumsum(rng.normal(0.0005, 0.015, 400)))}, index=cal)
    market = pd.Series(4000 * np.exp(np.cumsum(rng.normal(0.0004, 0.01, 400))), index=cal)
    full = ft.build(closes, market)
    cut = ft.build(closes.iloc[:300], market.iloc[:300])
    for f in ft.FEATURES:
        a, b = float(full[f].to_numpy()[299, 0]), float(cut[f].to_numpy()[-1, 0])
        assert np.isclose(a, b, equal_nan=True), f
    assert np.isnan(float(full["z5"].to_numpy()[200, 0]))  # under MIN_HISTORY sessions
    assert np.isfinite(float(full["kslope"].to_numpy()[-1, 0]))


def test_logistic_recovers_a_signal_and_the_base_rate() -> None:
    rng = np.random.default_rng(3)
    x = rng.normal(size=(20000, 2))
    p = 1 / (1 + np.exp(-(0.1 - 0.5 * x[:, 0])))
    y = (rng.random(20000) < p).astype(float)
    params = md.fit_logistic(x, y)
    coef = params["coef"]
    assert abs(coef[1] + 0.5) < 0.06 and abs(coef[2]) < 0.05
    assert md.predict_logistic(params, np.array([[2.0, 0.0]]))[0] < 0.5  # a big rise: down
    # No signal: the intercept alone gives the base rate.
    base = md.fit_logistic(rng.normal(size=(5000, 1)), (rng.random(5000) < 0.53).astype(float))
    assert 0.5 < md.predict_logistic(base, np.zeros((1, 1)))[0] < 0.56


def test_montecarlo_is_robust_and_seeded() -> None:
    rng = np.random.default_rng(4)
    up = rng.normal(0.002, 0.01, 252)
    assert md.montecarlo_up(up, 0.0003, 62, seed=1) > 0.7
    assert md.montecarlo_up(-up, 0.0003, 62, seed=1) < 0.3
    assert md.montecarlo_up(up, 0.0003, 5, 7) == md.montecarlo_up(up, 0.0003, 5, 7)
    crash = up.copy()
    crash[-1] = -0.9  # one bad print hardly moves the robust drift
    assert md.robust_returns(crash).min() > -0.1
    assert md.montecarlo_up(np.full(20, 0.01), -0.001, 5, 1) == 0.49  # too little history


def test_model_robots_specialize() -> None:
    bots = model_roster()
    assert len(bots) == 10 and {b.model for b in bots} == {s.name for s in md.SPECS}
    assert sum(md.BY_NAME[b.model].horizon == 7 for b in bots if b.model) == 5
    day = date(2027, 3, 1)
    short = next(b for b in bots if b.model == "rebound_7")
    assert model_choices(short, day, {"rebound_7": 0.3})[7] == "down"
    assert model_choices(short, day, {"rebound_7": 0.6})[7] == "up"
    other = {model_choices(short, day + timedelta(days=i), {})[90] for i in range(30)}
    assert other == {"up", "down"}  # the other horizon is a coin flip


def _seed_market(
    conn: psycopg.Connection[Any], sessions: int = 700, stocks: int = 12
) -> list[date]:
    cal = pd.bdate_range("2023-01-02", periods=sessions)
    rng = np.random.default_rng(5)
    market = 4000 * np.exp(np.cumsum(rng.normal(0.0004, 0.01, sessions)))
    with conn.cursor().copy("COPY benchmark_prices (symbol, session_date, close) FROM STDIN") as cp:
        for d, c in zip(cal, market, strict=True):
            cp.write_row(("^GSPC", d.date(), float(c)))
    for sid in range(1, stocks + 1):
        conn.execute(
            "INSERT INTO securities (security_id, ticker, name, first_listed_seen)"
            " VALUES (%s, %s, %s, '2020-01-01')",
            (sid, f"S{sid}", f"Stock {sid}"),
        )
        # Daily moves with some short-term reversal, so the rebound model has something to find.
        e = rng.normal(0.0004, 0.015, sessions)
        r = e - 0.2 * np.concatenate([[0.0], e[:-1]])
        px = 30 * np.exp(np.cumsum(r))
        start = 0 if sid > 2 else 300  # two stocks list late
        with conn.cursor().copy(
            "COPY daily_prices (security_id, session_date, open, high, low, close, volume)"
            " FROM STDIN"
        ) as cp:
            for d, c in zip(cal[start:], px[start:], strict=True):
                cp.write_row((sid, d.date(), c, c, c, c, 1000))
    return [d.date() for d in cal]


def test_training_and_daily_votes(conn: psycopg.Connection[Any]) -> None:
    cal = _seed_market(conn)
    today = cal[-1] + timedelta(days=1)
    trained = tr.train(conn, today)
    assert set(trained.models) == {s.name for s in md.SPECS}
    rows = conn.execute(
        "SELECT name, horizon, as_of, backtest FROM bot_models ORDER BY name"
    ).fetchall()
    assert len(rows) == 10 and all(r[2] == cal[-1] for r in rows)
    rebound = dict((r[0], r[3]) for r in rows)["rebound_7"]
    assert rebound["n"] > 0 and len(rebound["folds"]) >= 2
    assert 0 <= rebound["accuracy"] <= 1 and rebound["always_up"] is not None

    conn.execute("INSERT INTO stock_of_the_day VALUES (%s, 3, 'random')", (today,))
    result = run(conn, today)
    assert not result.trained and result.pick
    assert set(result.probs) == {s.name for s in md.SPECS}
    assert all(0 <= p <= 1 for p in result.probs.values())
    models = conn.execute(
        "SELECT count(*) FROM app_users WHERE is_bot AND bot_style = 'model'"
    ).fetchone()
    assert models == (len(MODEL_BOTS),) and result.created == COUNT + len(MODEL_BOTS)
    votes = conn.execute(
        "SELECT user_id, horizon_days, direction FROM pick_votes"
        " WHERE pick_date = %s AND user_id >= 'bot:101'",
        (today,),
    ).fetchall()
    assert len(votes) == 20  # every model robot, both horizons
    for no, _, model in MODEL_BOTS:
        spec = md.BY_NAME[model]
        mine = {h: d for u, h, d in votes if u == f"bot:{no:03d}"}
        assert mine[spec.horizon] == md.call(result.probs[model])
    assert run(conn, today).votes == 0  # a rerun changes nothing


def test_the_panel_covers_only_the_sessions_with_prices(conn: psycopg.Connection[Any]) -> None:
    # The index is stored since 1928. A frame over all of it, for every stock and signal, is what
    # ran the weekly job out of memory.
    cal = _seed_market(conn, sessions=400, stocks=4)
    old = pd.bdate_range(end=pd.Timestamp(cal[0]) - pd.Timedelta(days=1), periods=2000)
    with conn.cursor().copy("COPY benchmark_prices (symbol, session_date, close) FROM STDIN") as cp:
        for k, d in enumerate(old):
            cp.write_row(("^GSPC", d.date(), 100 + float(k)))
    panel = tr.load_panel(conn, cal[-1] + timedelta(days=1))
    assert [d.date() for d in panel.calendar] == cal
    assert panel.closes.shape == (400, 4) and len(panel.market) == len(panel.drift) == 400
    # The market's drift still comes from its whole history.
    last = float(panel.market.iloc[-1])
    assert panel.drift[-1] == pytest.approx(np.log(last / 100) / 2399)


def test_first_run_trains_when_no_model_is_stored(conn: psycopg.Connection[Any]) -> None:
    cal = _seed_market(conn, sessions=600, stocks=6)
    today = cal[-1] + timedelta(days=3)
    conn.execute("INSERT INTO stock_of_the_day VALUES (%s, 1, 'random')", (today,))  # listed late
    result = run(conn, today)
    assert result.trained and len(result.probs) == 10
    assert conn.execute("SELECT count(*) FROM bot_models").fetchone() == (10,)


def test_a_model_failure_leaves_the_other_robots_voting(conn: psycopg.Connection[Any]) -> None:
    day = date(2027, 1, 4)  # no prices at all: training fails
    conn.execute(
        "INSERT INTO securities (security_id, ticker, name, first_listed_seen)"
        " VALUES (1, 'KO', 'Coca-Cola', '2020-01-01')"
    )
    conn.execute("INSERT INTO stock_of_the_day VALUES (%s, 1, 'random')", (day,))
    result = run(conn, day)
    assert result.model_error and "benchmark_prices" in result.model_error
    assert result.votes > 50 and not result.probs
    smart = conn.execute(
        "SELECT count(*) FROM pick_votes WHERE user_id >= 'bot:101' AND user_id <= 'bot:110'"
    ).fetchone()
    assert smart == (0,)
