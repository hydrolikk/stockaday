"""All nightly steps in order (SPEC §4). Usage: python -m jobs.nightly [--skip STEP ...]

Each step runs as its own process (`python -m jobs.<step>`) and writes its own job_runs row.
A failed step does not stop the others: the pick and the revalidation must happen whatever
else broke. The run exits 1 if any step failed, which fails the workflow and makes GitHub
send its email. A summary of this run's job_runs rows (partial runs included) is printed and,
on GitHub Actions, written to the workflow summary.

`pick` runs right after `prices`, before the slow `news` step (up to two and a half hours):
tomorrow's row is then stored well before midnight UTC, and the news backfill, which serves
featured stocks first, fetches the new pick's year of headlines the same night.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import psycopg

from jobs import db

NEWS_MAX_MINUTES = 150  # about 100 for every stock's latest headlines, the rest for backfill
INSIDERS_MAX_MINUTES = 30  # the first year of Form 4s takes a few weeks (SPEC §6.8)
# New listings added per night: a new exchange (3,200 Nasdaq companies) arrives over a few
# nights, so that prices, SEC and news keep up within the workflow's time limit (SPEC §2.1).
MAX_NEW_LISTINGS = 800

STEPS: list[tuple[str, list[str]]] = [
    ("universe", ["--max-new", str(MAX_NEW_LISTINGS)]),
    ("prices", ["nightly", "--no-health"]),  # health runs last, over everything
    ("pick", []),
    ("votes", []),  # scores the up-or-down votes and awards their XP
    ("sec", []),
    ("insiders", ["--max-minutes", str(INSIDERS_MAX_MINUTES)]),  # the Form 4s jobs.sec listed
    ("news", ["--max-minutes", str(NEWS_MAX_MINUTES)]),
    ("stats", []),
    ("financials", []),
    ("analytics", []),
    ("summary", []),  # the AI company summary for tomorrow's pick (SPEC §6.5)
    ("revalidate", []),
    ("health", []),
]


@dataclass
class StepResult:
    name: str
    code: int
    seconds: float


def run_module(name: str, args: Sequence[str]) -> int:
    print(f"::group::{name}" if os.environ.get("GITHUB_ACTIONS") else f"=== {name} ===", flush=True)
    try:
        return subprocess.call([sys.executable, "-m", f"jobs.{name}", *args])
    finally:
        if os.environ.get("GITHUB_ACTIONS"):
            print("::endgroup::", flush=True)


def run_steps(
    steps: Sequence[tuple[str, list[str]]],
    execute: Callable[[str, Sequence[str]], int] = run_module,
    clock: Callable[[], float] = time.monotonic,
) -> list[StepResult]:
    out = []
    for name, args in steps:
        start = clock()
        code = execute(name, args)
        out.append(StepResult(name, code, clock() - start))
        if code != 0:
            print(f"step {name} failed (exit {code}); carrying on with the next step", flush=True)
    return out


def _brief(stats: dict[str, Any] | None) -> str:
    """A few headline numbers from a job's stats: scalars only, failures first."""
    if not stats:
        return ""
    scalars = [k for k, v in stats.items() if isinstance(v, int | float | str | bool)]
    keys = sorted(scalars, key=lambda k: (not k.startswith("fail"), k))
    return ", ".join(f"{k} {stats[k]}" for k in keys[:6])


def summary(conn: psycopg.Connection[Any], since: datetime, results: Sequence[StepResult]) -> str:
    """Markdown: one line per step, with its job_runs rows since `since`."""
    runs = conn.execute(
        "SELECT job, status, finished_at - started_at, stats, error FROM job_runs"
        " WHERE started_at >= %s ORDER BY run_id",
        (since,),
    ).fetchall()
    lines = [
        "| Step | Exit | Time | job_runs | Details |",
        "|---|---|---|---|---|",
    ]
    by_job: dict[str, list[tuple[Any, ...]]] = {}
    for r in runs:
        by_job.setdefault(r[0], []).append(r)
    for res in results:
        mine = [r for job, rows in by_job.items() if job.split("_")[0] == res.name for r in rows]
        status = ", ".join(r[1] for r in mine) or "-"
        stats = mine[-1][3] if mine else None
        if isinstance(stats, str):
            stats = json.loads(stats)
        error = (mine[-1][4] or "").strip().splitlines() if mine else []
        details = error[-1][:200].replace("|", "/") if error else _brief(stats)
        if not details and isinstance(stats, dict) and stats.get("failures"):
            details = "; ".join(map(str, stats["failures"]))[:200]
        mark = "✅" if res.code == 0 else "❌"
        lines.append(
            f"| {res.name} | {mark} {res.code} | {res.seconds / 60:.1f} min | {status}"
            f" | {details} |"
        )
    partial = [r[0] for r in runs if r[1] == "partial"]
    failed = [res.name for res in results if res.code != 0]
    head = "## Nightly run\n\n"
    if failed:
        head += f"**Failed steps:** {', '.join(failed)}\n\n"
    if partial:
        head += (
            f"**Partial runs (some stocks failed, retried next night):** {', '.join(partial)}\n\n"
        )
    return head + "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m jobs.nightly")
    p.add_argument("--skip", nargs="*", default=[], choices=[s for s, _ in STEPS])
    args = p.parse_args(argv)
    since = datetime.now(UTC)
    results = run_steps([s for s in STEPS if s[0] not in args.skip])
    with db.connect() as conn:
        text = summary(conn, since, results)
    print(text)
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(text)
    return 1 if any(r.code != 0 for r in results) else 0


if __name__ == "__main__":
    sys.exit(main())
