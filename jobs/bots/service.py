"""Robot players (SPEC §5.11).

There are COUNT robots. Each has its own chance of voting on a given day, spread evenly from
19 in 20 (the most regular) to 5 in 20 (the least), and a style: most vote up or down at random,
some always up, some always down. The profiles come from a fixed seed, so every run agrees on
them. Each day, a robot that votes calls the 1-week horizon and, on most of those days, the
90-day one too. A day's choices are seeded by the date and the robot, so running twice in a day
changes nothing. Robots are marked `is_bot` and the website shows them as robots.
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import date
from typing import Any

import psycopg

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
    style: str  # 'up' | 'down' | 'random'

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

    def stats(self) -> dict[str, Any]:
        return {
            "created": self.created,
            "voted": self.voted,
            "votes": self.votes,
            "pick": self.pick,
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


def run(conn: psycopg.Connection[Any], today: date, count: int = COUNT) -> BotsResult:
    bots = roster(count)
    result = BotsResult()
    result.created, result.renamed = ensure(conn, bots)
    pick = conn.execute("SELECT 1 FROM stock_of_the_day WHERE pick_date = %s", (today,))
    if not pick.fetchone():
        result.pick = False
        return result
    rows = [
        (b.user_id, today, horizon, direction)
        for b in bots
        for horizon, direction in choices(b, today).items()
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
