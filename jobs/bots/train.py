"""Training and backtesting the model robots (SPEC §5.11), and their call on a pick.

`train` (weekly, `python -m jobs.bots --train`): builds the features of every stock, delisted
ones included, one row every 5 sessions; fits each logistic model on every row whose outcome is
known; and measures each model walk-forward over the last BACKTEST_FOLDS blocks of
BLOCK_SESSIONS sessions, each fitted only on outcomes known before its block. One `bot_models`
row per model. `predict` gives a model's call on one stock from the closes before the pick date.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

import numpy as np
import pandas as pd
import psycopg

from jobs.bots import features as ft
from jobs.bots import models as md

SAMPLE_EVERY = 5  # sessions between training rows of a stock
BACKTEST_FOLDS = 4
BLOCK_SESSIONS = 126
MC_BACKTEST_ROWS = 1500  # rows per fold for the Monte Carlo models
MC_BACKTEST_PATHS = 500
MIN_TRAIN_ROWS = 200  # a fold needs this many known outcomes before it


@dataclass
class Panel:
    calendar: pd.DatetimeIndex  # the sessions the stock prices cover
    closes: pd.DataFrame  # sessions × security_id
    market: pd.Series
    drift: np.ndarray  # the market's mean daily log move from its first stored session, long before


def load_panel(conn: psycopg.Connection[Any], before: date) -> Panel:
    bench = conn.execute(
        "SELECT session_date, close FROM benchmark_prices WHERE symbol = '^GSPC'"
        " AND session_date < %s ORDER BY session_date",
        (before,),
    ).fetchall()
    if not bench:
        raise RuntimeError("no S&P 500 sessions in benchmark_prices")
    calendar = pd.DatetimeIndex([pd.Timestamp(d) for d, _ in bench])
    market = pd.Series([float(c) for _, c in bench], index=calendar)
    drift = _market_drift(market)
    rows = conn.execute(
        "SELECT security_id, session_date, close FROM daily_prices"
        " WHERE session_date < %s AND close > 0",
        (before,),
    ).fetchall()
    long = pd.DataFrame(rows, columns=["sid", "d", "c"])
    long["d"] = pd.to_datetime(long["d"])
    long["c"] = long["c"].astype(float)
    if len(long):
        # The index goes back to 1928 and the stocks some 5 years. Every signal is a sessions ×
        # stocks frame, so the empty decades would take 20 times the memory (25 GB, SPEC §5.11).
        first = int(calendar.searchsorted(long["d"].min()))
        calendar, market, drift = calendar[first:], market.iloc[first:], drift[first:]
    closes = long.pivot(index="d", columns="sid", values="c").reindex(calendar)
    return Panel(calendar, closes, market, drift)


@dataclass
class Rows:
    x: dict[str, np.ndarray]
    y: dict[int, np.ndarray]  # horizon -> 1/0/NaN
    t: np.ndarray  # session index
    col: np.ndarray  # column index in the panel
    dates: np.ndarray  # datetime64 of each row


def sample(panel: Panel, feats: dict[str, pd.DataFrame]) -> Rows:
    n = len(panel.calendar)
    ts = np.arange(n - 1, -1, -SAMPLE_EVERY)[::-1]
    ys = {h: ft.labels(panel.closes, panel.calendar, h).to_numpy() for h in (7, 90)}
    x_all = np.stack([feats[f].to_numpy()[ts] for f in ft.FEATURES], axis=-1)  # T × S × F
    finite = np.isfinite(x_all).all(axis=-1)
    ti, ci = np.nonzero(finite)
    return Rows(
        x={f: x_all[ti, ci, k] for k, f in enumerate(ft.FEATURES)},
        y={h: ys[h][ts[ti], ci] for h in ys},
        t=ts[ti],
        col=ci,
        dates=panel.calendar.to_numpy()[ts[ti]],
    )


def _matrix(rows: Rows, spec: md.Spec, mask: np.ndarray) -> np.ndarray:
    return np.column_stack([rows.x[f][mask] for f in spec.features])


def _market_drift(market: pd.Series) -> np.ndarray:
    """At each session, the mean daily log move since the first one: what was known that day."""
    logs = np.log(market.to_numpy(float))
    return (logs - logs[0]) / np.maximum(np.arange(len(logs)), 1)


def _mc_probs(
    panel: Panel, logr: np.ndarray, rows: Rows, idx: np.ndarray, spec: md.Spec, paths: int
) -> np.ndarray:
    out = np.empty(len(idx))
    for k, i in enumerate(idx):
        t, c = int(rows.t[i]), int(rows.col[i])
        window = logr[max(0, t - md.MC_WINDOW + 1) : t + 1, c]
        out[k] = md.montecarlo_up(
            window,
            float(panel.drift[t]),
            spec.sessions,
            md.seed_for("backtest", spec.name, t, c),
            paths,
        )
    return out


def backtest(panel: Panel, rows: Rows, spec: md.Spec, logr: np.ndarray) -> dict[str, Any]:
    """Walk-forward accuracy over the last BACKTEST_FOLDS blocks, against "always up"."""
    y = rows.y[spec.horizon]
    known = np.isfinite(y)
    cal = panel.calendar.to_numpy()
    # The last session whose outcome is known closes the last block.
    last = int(rows.t[known].max()) if known.any() else len(cal) - 1
    folds: list[dict[str, Any]] = []
    rng = np.random.default_rng(md.seed_for("folds", spec.name))
    for k in range(BACKTEST_FOLDS, 0, -1):
        lo, hi = last - k * BLOCK_SESSIONS + 1, last - (k - 1) * BLOCK_SESSIONS
        if lo < 0:
            continue
        test = known & (rows.t >= lo) & (rows.t <= hi)
        if not test.any():
            continue
        horizon_end = rows.dates + np.timedelta64(spec.horizon, "D")
        train = known & (horizon_end < cal[lo])
        if spec.kind == "logistic":
            if train.sum() < MIN_TRAIN_ROWS:
                continue
            params = md.fit_logistic(_matrix(rows, spec, train), y[train])
            p = md.predict_logistic(params, _matrix(rows, spec, test))
            truth = y[test]
        else:
            idx = np.nonzero(test)[0]
            if len(idx) > MC_BACKTEST_ROWS:
                idx = np.sort(rng.choice(idx, MC_BACKTEST_ROWS, replace=False))
            p = _mc_probs(panel, logr, rows, idx, spec, MC_BACKTEST_PATHS)
            truth = y[idx]
        calls = p >= 0.5
        folds.append(
            {
                "start": str(pd.Timestamp(cal[lo]).date()),
                "end": str(pd.Timestamp(cal[hi]).date()),
                "n": int(len(truth)),
                "accuracy": round(float((calls == (truth == 1)).mean()), 4),
                "always_up": round(float(truth.mean()), 4),
                "up_share": round(float(calls.mean()), 4),
            }
        )
    n = sum(f["n"] for f in folds)

    def pooled(key: str) -> float | None:
        return round(sum(f[key] * f["n"] for f in folds) / n, 4) if n else None

    return {
        "folds": folds,
        "n": n,
        "accuracy": pooled("accuracy"),
        "always_up": pooled("always_up"),
        "up_share": pooled("up_share"),
    }


def fit(panel: Panel, rows: Rows, spec: md.Spec) -> dict[str, Any]:
    """The parameters used for the daily calls, fitted on every known outcome."""
    if spec.kind == "montecarlo":
        return {"market_drift": float(panel.drift[-1])}
    y = rows.y[spec.horizon]
    known = np.isfinite(y)
    return md.fit_logistic(_matrix(rows, spec, known), y[known])


@dataclass
class TrainResult:
    models: dict[str, dict[str, Any]]  # name -> backtest

    def stats(self) -> dict[str, Any]:
        return {"models": self.models}


def train(conn: psycopg.Connection[Any], today: date) -> TrainResult:
    panel = load_panel(conn, today)
    feats = ft.build(panel.closes, panel.market)
    rows = sample(panel, feats)
    logr = np.diff(np.log(panel.closes.to_numpy(float)), axis=0, prepend=np.nan)
    as_of = panel.calendar[-1].date()
    out: dict[str, dict[str, Any]] = {}
    for spec in md.SPECS:
        bt = backtest(panel, rows, spec, logr)
        params = fit(panel, rows, spec)
        conn.execute(
            "INSERT INTO bot_models (name, horizon, trained_on, as_of, params, backtest)"
            " VALUES (%s, %s, %s, %s, %s, %s)"
            " ON CONFLICT (name) DO UPDATE SET horizon = EXCLUDED.horizon,"
            " trained_on = EXCLUDED.trained_on, as_of = EXCLUDED.as_of,"
            " params = EXCLUDED.params, backtest = EXCLUDED.backtest, updated_at = now()",
            (spec.name, spec.horizon, today, as_of, json.dumps(params), json.dumps(bt)),
        )
        out[spec.name] = bt
    conn.commit()
    return TrainResult(out)


def stored(conn: psycopg.Connection[Any]) -> dict[str, dict[str, Any]]:
    return {name: params for name, params in conn.execute("SELECT name, params FROM bot_models")}


def predict(
    conn: psycopg.Connection[Any],
    security_id: int,
    pick_date: date,
    params: dict[str, dict[str, Any]],
) -> dict[str, float]:
    """Each model's probability that the pick closes higher, from the closes before pick_date."""
    since = pick_date - timedelta(days=800)
    bench = conn.execute(
        "SELECT session_date, close FROM benchmark_prices WHERE symbol = '^GSPC'"
        " AND session_date >= %s AND session_date < %s ORDER BY session_date",
        (since, pick_date),
    ).fetchall()
    calendar = pd.DatetimeIndex([pd.Timestamp(d) for d, _ in bench])
    market = pd.Series([float(c) for _, c in bench], index=calendar)
    px = conn.execute(
        "SELECT session_date, close FROM daily_prices WHERE security_id = %s"
        " AND session_date >= %s AND session_date < %s AND close > 0",
        (security_id, since, pick_date),
    ).fetchall()
    closes = pd.DataFrame(
        {0: pd.Series({pd.Timestamp(d): float(c) for d, c in px}, dtype=float)}
    ).reindex(calendar)
    feats = ft.build(closes, market) if len(calendar) else {}
    logr = np.diff(np.log(closes[0].to_numpy(float)), prepend=np.nan)
    out: dict[str, float] = {}
    for spec in md.SPECS:
        p = params.get(spec.name)
        if p is None:
            continue
        if spec.kind == "montecarlo":
            out[spec.name] = md.montecarlo_up(
                logr,
                float(p["market_drift"]),
                spec.sessions,
                md.seed_for(spec.name, pick_date, security_id),
            )
            continue
        x = np.array([[feats[f].iloc[-1, 0] if feats else np.nan for f in spec.features]])
        if not np.isfinite(x).all():
            x = np.asarray(p["mean"])[None, :]  # too little history: the average stock
        out[spec.name] = float(md.predict_logistic(p, x)[0])
    return out
