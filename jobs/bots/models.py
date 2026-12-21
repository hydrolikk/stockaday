"""The model robots' methods (SPEC §5.11). Pure numpy: no database here.

Each model estimates the probability that the pick closes higher at the end of its horizon and
calls "up" from 50%. Two kinds:

- logistic: a logistic regression on some of the features (jobs/bots/features.py), fitted by
  Newton's method (iteratively reweighted least squares) with a ridge penalty. Its intercept
  carries the market's upward drift, so a weak signal leaves the call at "up": over 2021-2026,
  "always up" was right about 52% of the time and beat every single signal on its own.
- montecarlo: simulates price paths by resampling the stock's last year of daily moves, made
  robust (winsorized at 5 robust deviations) and with the drift shrunk to the market's as far
  as a year of noisy returns warrants;
  the probability is the share of paths that end higher.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass

import numpy as np

RIDGE = 5.0  # penalty on the standardized coefficients (not the intercept)
NEWTON_STEPS = 30
MC_PATHS = 2000
MC_WINDOW = 252
# Spread of true daily drifts across stocks (about 12% a year): how far a stock's own mean
# return is trusted against the market's (empirical Bayes shrinkage).
DRIFT_SPREAD = 0.0005
WINSOR = 5.0


@dataclass(frozen=True)
class Spec:
    name: str  # key in bot_models
    horizon: int  # calendar days: 7 or 90
    kind: str  # 'logistic' | 'montecarlo'
    features: tuple[str, ...] = ()

    @property
    def sessions(self) -> int:
        """Sessions ahead, as simulated by the Monte Carlo model."""
        return 5 if self.horizon == 7 else 62


SPECS: tuple[Spec, ...] = (
    # One week.
    Spec("rebound_7", 7, "logistic", ("z5",)),
    Spec("snapback_7", 7, "logistic", ("z1", "rel5", "mkt5")),
    Spec("kalman_7", 7, "logistic", ("kdev", "kslope")),
    Spec("montecarlo_7", 7, "montecarlo"),
    Spec(
        "ensemble_7",
        7,
        "logistic",
        ("z1", "z5", "z21", "rel5", "mkt5", "mom", "high", "ma200", "vol", "kdev", "kslope"),
    ),
    # 90 days.
    Spec("momentum_90", 90, "logistic", ("mom",)),
    Spec("trend_90", 90, "logistic", ("ma200", "high", "kslope")),
    Spec("reversal_90", 90, "logistic", ("z21", "vol")),
    Spec("montecarlo_90", 90, "montecarlo"),
    Spec(
        "ensemble_90",
        90,
        "logistic",
        ("z1", "z5", "z21", "rel5", "mkt5", "mom", "high", "ma200", "vol", "kdev", "kslope"),
    ),
)
BY_NAME = {s.name: s for s in SPECS}


def fit_logistic(x: np.ndarray, y: np.ndarray, ridge: float = RIDGE) -> dict[str, list[float]]:
    """Ridge logistic regression on standardized columns. Returns what `predict_logistic` needs."""
    mean = x.mean(axis=0)
    sd = x.std(axis=0)
    sd[sd == 0] = 1.0
    z = np.column_stack([np.ones(len(x)), (x - mean) / sd])
    w = np.zeros(z.shape[1])
    pen = np.full(z.shape[1], ridge)
    pen[0] = 0.0
    for _ in range(NEWTON_STEPS):
        p = 1.0 / (1.0 + np.exp(-(z @ w)))
        grad = z.T @ (y - p) - pen * w
        hess = (z * (p * (1 - p))[:, None]).T @ z + np.diag(pen)
        step = np.linalg.solve(hess, grad)
        w += step
        if np.max(np.abs(step)) < 1e-8:
            break
    return {"mean": mean.tolist(), "sd": sd.tolist(), "coef": w.tolist()}


def predict_logistic(params: dict[str, list[float]], x: np.ndarray) -> np.ndarray:
    z = (x - np.asarray(params["mean"])) / np.asarray(params["sd"])
    coef = np.asarray(params["coef"])
    return 1.0 / (1.0 + np.exp(-(coef[0] + z @ coef[1:])))


def robust_returns(r: np.ndarray) -> np.ndarray:
    """Daily log returns winsorized at WINSOR robust deviations (median, 1.4826 × MAD)."""
    r = r[np.isfinite(r)]
    if len(r) == 0:
        return r
    med = np.median(r)
    mad = 1.4826 * np.median(np.abs(r - med))
    if mad == 0:
        return r
    return np.clip(r, med - WINSOR * mad, med + WINSOR * mad)


def seed_for(*parts: object) -> int:
    """A stable seed, so a rerun on the same day draws the same paths."""
    h = hashlib.sha256(":".join(str(p) for p in parts).encode()).digest()
    return int.from_bytes(h[:8], "little")


def montecarlo_up(
    returns: np.ndarray, market_drift: float, sessions: int, seed: int, paths: int = MC_PATHS
) -> float:
    """Share of simulated paths that end higher after `sessions` sessions.

    Each path adds `sessions` daily moves drawn with replacement from the stock's robust,
    demeaned last-year returns, plus the drift: the stock's own mean shrunk toward the market's,
    weight DRIFT_SPREAD² / (DRIFT_SPREAD² + variance of that mean).
    """
    r = robust_returns(returns[-MC_WINDOW:])
    if len(r) < 100:
        return 0.51 if market_drift >= 0 else 0.49  # too little history: the market's drift
    noise = float(r.var()) / len(r)
    weight = DRIFT_SPREAD**2 / (DRIFT_SPREAD**2 + noise)
    drift = weight * float(r.mean()) + (1 - weight) * market_drift
    shocks = r - r.mean()
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(shocks), size=(paths, sessions))
    total = shocks[idx].sum(axis=1) + sessions * drift
    return float((total > 0).mean())


def call(p: float) -> str:
    return "up" if p >= 0.5 else "down"
