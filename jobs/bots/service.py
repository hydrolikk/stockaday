"""Robot players (SPEC §5.11).

There are COUNT robots. Each has its own chance of voting on a given day, spread evenly from
19 in 20 (the most regular) to 5 in 20 (the least), and a style: most vote up or down at random,
some always up, some always down. The profiles come from a fixed seed, so every run agrees on
them. Each day, a robot that votes calls the 1-week horizon and, on most of those days, the
90-day one too. A day's choices are seeded by the date and the robot, so running twice in a day
changes nothing. Robots are marked `is_bot` and the website shows them as robots.

Ten more robots (MODEL_BOTS, numbers 101-110) vote every day on both horizons: on their own
horizon the call comes from a model (jobs/bots/models.py, trained weekly by `--train`); on the
other one they vote at random, like the rest.
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import date
from typing import Any

import psycopg

from jobs.bots import models as md
from jobs.bots import train as tr

COUNT = 100
MOST, LEAST = 19 / 20, 5 / 20
ALWAYS_UP, ALWAYS_DOWN = 15, 10  # the rest vote at random
LONG_VIEW = 0.7  # share of voting days with a 90-day call too
SEED = "stockaday-bots-v1"

FIRST = [
    "Chrome",
    "Rusty",
    "Turbo",
    "Quantum",
    "Neon",
    "Copper",
    "Atomic",
    "Pixel",
    "Binary",
    "Static",
]
SECOND = [
    "Bull",
    "Bear",
    "Hedger",
    "Trader",
    "Quant",
    "Ticker",
    "Broker",
    "Analyst",
    "Scalper",
    "Whale",
]


@dataclass(frozen=True)
class Bot:
    no: int  # 1..COUNT
    name: str
    chance: float
    style: str  # 'up' | 'down' | 'random' | 'model'
    model: str | None = None  # a key of models.BY_NAME, for style 'model'

    @property
    def user_id(self) -> str:
        return f"bot:{self.no:03d}"

    @property
    def email(self) -> str:
        return f"bot-{self.no:03d}@bots.invalid"


def roster(count: int = COUNT) -> list[Bot]:
    """The robots' fixed profiles."""
    rng = random.Random(SEED)
    names = [f"{a} {b}" for a in FIRST for b in SECOND]
    rng.shuffle(names)
    styles = ["up"] * ALWAYS_UP + ["down"] * ALWAYS_DOWN
    styles += ["random"] * (count - len(styles))
    rng.shuffle(styles)
    step = (MOST - LEAST) / (count - 1)
    return [Bot(i + 1, names[i], round(MOST - i * step, 4), styles[i]) for i in range(count)]


# The model robots: number, name, model. Each specializes in one horizon.
MODEL_BOTS: tuple[tuple[int, str, str], ...] = (
    (101, "Delta Hawk", "rebound_7"),
    (102, "Gamma Owl", "snapback_7"),
    (103, "Sigma Fox", "kalman_7"),
    (104, "Vector Lynx", "montecarlo_7"),
    (105, "Tensor Wolf", "ensemble_7"),
    (106, "Alpha Bison", "momentum_90"),
    (107, "Omega Tortoise", "trend_90"),
    (108, "Theta Elk", "reversal_90"),
    (109, "Kappa Heron", "montecarlo_90"),
    (110, "Lambda Moose", "ensemble_90"),
)


def model_roster() -> list[Bot]:
    return [Bot(no, name, 1.0, "model", model) for no, name, model in MODEL_BOTS]


def model_choices(bot: Bot, day: date, probs: dict[str, float]) -> dict[int, str]:
    """Both horizons, every day: the model's call on its own, a coin flip on the other."""
    assert bot.model is not None
    spec = md.BY_NAME[bot.model]
    rng = random.Random(f"{SEED}:{day.isoformat()}:{bot.no}")
    other = 90 if spec.horizon == 7 else 7
    p = probs.get(bot.model)
    own = md.call(p) if p is not None else rng.choice(["up", "down"])
    return {spec.horizon: own, other: rng.choice(["up", "down"])}


def choices(bot: Bot, day: date) -> dict[int, str]:
    """The bot's votes for the day's pick: horizon -> direction; empty if it sits the day out."""
    rng = random.Random(f"{SEED}:{day.isoformat()}:{bot.no}")
    if rng.random() >= bot.chance:
        return {}

    def direction() -> str:
        return bot.style if bot.style != "random" else rng.choice(["up", "down"])

    out = {7: direction()}
    if rng.random() < LONG_VIEW:
        out[90] = direction()
    return out


@dataclass
class BotsResult:
    created: int = 0
    voted: int = 0  # robots that voted today
    votes: int = 0
    pick: bool = True  # today's pick exists
    renamed: list[str] = field(default_factory=list)
    trained: bool = False  # the models had to be trained first
    probs: dict[str, float] = field(default_factory=dict)  # model -> P(up) for today's pick
    model_error: str | None = None  # the models failed: the model robots sat the day out

    def stats(self) -> dict[str, Any]:
        return {
            "created": self.created,
            "voted": self.voted,
            "votes": self.votes,
            "pick": self.pick,
            "trained": self.trained,
            "probs": {k: round(v, 4) for k, v in self.probs.items()},
            "model_error": self.model_error,
        }


def ensure(conn: psycopg.Connection[Any], bots: list[Bot]) -> tuple[int, list[str]]:
    """Creates the robots that don't exist yet. A name a person already has gets a number."""
    created, renamed = 0, []
    with conn.transaction():
        have = {r[0] for r in conn.execute("SELECT user_id FROM app_users WHERE is_bot")}
        for b in bots:
            if b.user_id in have:
                continue
            name = b.name
            taken = conn.execute(
                "SELECT 1 FROM app_users WHERE lower(nickname) = lower(%s)", (name,)
            ).fetchone()
            if taken:
                name = f"{b.name[:16]} {b.no:03d}"
                renamed.append(b.name)
            conn.execute(
                "INSERT INTO app_users (user_id, email, name, approved, nickname, is_bot,"
                " bot_vote_chance, bot_style) VALUES (%s, %s, %s, false, %s, true, %s, %s)",
                (b.user_id, b.email, name, name, b.chance, b.style),
            )
            created += 1
    return created, renamed


def run(
    conn: psycopg.Connection[Any], today: date, count: int = COUNT, models: bool = True
) -> BotsResult:
    bots = roster(count)
    smart = model_roster() if models else []
    result = BotsResult()
    result.created, result.renamed = ensure(conn, bots + smart)
    pick = conn.execute(
        "SELECT security_id FROM stock_of_the_day WHERE pick_date = %s", (today,)
    ).fetchone()
    if not pick:
        result.pick = False
        return result
    rows = [
        (b.user_id, today, horizon, direction)
        for b in bots
        for horizon, direction in choices(b, today).items()
    ]
    if smart:
        # A model failure must not stop the other robots: record it, and the job exits with an
        # error after their votes are in (jobs/bots/__main__.py).
        try:
            params = tr.stored(conn)
            if not all(s.name in params for s in md.SPECS):
                tr.train(conn, today)  # first run: no weekly training yet
                result.trained = True
                params = tr.stored(conn)
            result.probs = tr.predict(conn, pick[0], today, params)
        except Exception as e:  # noqa: BLE001
            conn.rollback()
            result.model_error = f"{type(e).__name__}: {e}"
            smart = []
        rows += [
            (b.user_id, today, horizon, direction)
            for b in smart
            for horizon, direction in model_choices(b, today, result.probs).items()
        ]
    with conn.transaction():
        for row in rows:
            cur = conn.execute(
                "INSERT INTO pick_votes (user_id, pick_date, horizon_days, direction)"
                " SELECT %s, %s, %s, %s FROM app_users"
                " WHERE user_id = %s AND is_bot AND suspended_at IS NULL"
                " ON CONFLICT (user_id, pick_date, horizon_days) DO NOTHING",
                (*row, row[0]),
            )
            result.votes += cur.rowcount
    result.voted = len({r[0] for r in rows})
    return result
