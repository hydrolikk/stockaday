"""Health checks after the nightly run (SPEC §4.3). Usage: python -m jobs.health [--date D]

- Prices: coverage of the last session, OHLC sanity and database size (jobs.prices.health).
- Picks: today's and tomorrow's (UTC) stock_of_the_day rows exist.
- Fama-French factors: a warning when the weekly job has not received new ones for a long time.
- Website role: `web_ro` can read every table except people's data (PRIVATE_TABLES) and write none
  (M8 acceptance 4). On Neon, a role made in the console joins `neon_superuser`, which can read and
  write everything; this catches that.

A failure exits 1, which fails the workflow step and makes GitHub send its email.
"""

from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Any

import psycopg

from jobs import db
from jobs.prices import health as price_health

WEB_ROLE = "web_ro"
WRITE_PRIVILEGES = ("INSERT", "UPDATE", "DELETE", "TRUNCATE")
FACTORS_LATE_DAYS = 120  # the library adds a month at a time, some five weeks after it ends
# People's data: only `web_app` and the jobs read these (migration 0039). And factor_returns, which
# we may not republish (SPEC §2.8). A new table is closed to `web_ro`: its migration grants SELECT
# on it, or its name goes here and in db/grants_web_ro.sql.
PRIVATE_TABLES = frozenset(
    {
        "achievement_awards",
        "app_settings",
        "app_users",
        "factor_returns",
        "invites",
        "name_reports",
        "pick_votes",
        "player_blocks",
        "player_stats",
        "player_xp",
        "private_board_invites",
        "private_board_members",
        "private_boards",
        "rate_limits",
        "stream_links",
        "stream_pictures",
        "stripe_events",
        "watchlist",
        "xp_adjustments",
        "xp_events",
        "xp_ledger",
    }
)


@dataclass
class Report:
    failures: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    stats: dict[str, Any] = field(default_factory=dict)

    @property
    def ok(self) -> bool:
        return not self.failures


def check_picks(conn: psycopg.Connection[Any], today: date, report: Report) -> None:
    days = [today, today + timedelta(days=1)]
    stored = {
        r[0]
        for r in conn.execute(
            "SELECT pick_date FROM stock_of_the_day WHERE pick_date = ANY(%s)", (days,)
        )
    }
    missing = [str(d) for d in days if d not in stored]
    report.stats["picks_missing"] = missing
    if missing:
        report.failures.append(f"no stock_of_the_day row for {', '.join(missing)}")


def check_factors(conn: psycopg.Connection[Any], today: date, report: Report) -> None:
    """The scores job goes on with the stored factors when the download fails, so say it here."""
    row = conn.execute("SELECT max(session_date) FROM factor_returns").fetchone()
    last: date | None = row[0] if row else None
    report.stats["factors_to"] = str(last) if last else None
    if last and (today - last).days > FACTORS_LATE_DAYS:
        report.warnings.append(f"the Fama-French factors end on {last}: is the download failing?")


def check_web_role(conn: psycopg.Connection[Any], report: Report, role: str = WEB_ROLE) -> None:
    exists = conn.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (role,)).fetchone()
    if not exists:
        report.warnings.append(f"role {role} does not exist: website access not checked")
        return
    rows = conn.execute(
        "SELECT c.relname, has_table_privilege(%(r)s, c.oid, 'SELECT'),"
        " array_remove(ARRAY["
        + ", ".join(
            f"CASE WHEN has_table_privilege(%(r)s, c.oid, '{p}') THEN '{p}' END"
            for p in WRITE_PRIVILEGES
        )
        + "], NULL)"
        " FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace"
        " WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm') ORDER BY 1",
        {"r": role},
    ).fetchall()
    writable = {name: list(privs) for name, _, privs in rows if privs}
    unreadable = [name for name, can_read, _ in rows if not can_read and name not in PRIVATE_TABLES]
    exposed = [name for name, can_read, _ in rows if can_read and name in PRIVATE_TABLES]
    report.stats["web_role"] = {
        "tables": sum(can_read for _, can_read, _ in rows),
        "writable": writable,
        "unreadable": unreadable,
        "exposed": exposed,
    }
    if writable:
        report.failures.append(
            f"{role} can write to {len(writable)} tables (e.g. {next(iter(writable))}):"
            " the website role must be read-only"
        )
    if unreadable:
        report.failures.append(f"{role} cannot read {', '.join(unreadable[:5])}")
    if exposed:
        report.failures.append(f"{role} can read private tables: {', '.join(exposed[:5])}")


def run(conn: psycopg.Connection[Any], today: date, now: datetime | None = None) -> Report:
    report = Report()
    h = price_health.check(conn, now)
    report.stats["prices"] = h.stats()
    report.failures += h.failures
    report.warnings += h.warnings
    check_picks(conn, today, report)
    check_factors(conn, today, report)
    check_web_role(conn, report)
    return report


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m jobs.health")
    p.add_argument("--date", type=date.fromisoformat, help="today's UTC date (default: now)")
    args = p.parse_args(argv)
    today = args.date or datetime.now(UTC).date()
    with db.connect() as conn, db.job_run(conn, "health") as job:
        report = run(conn, today, None if args.date else datetime.now(UTC))
        job.stats = report.stats | {"failures": report.failures, "warnings": report.warnings}
        if not report.ok:
            job.status = "failed"
    prices = report.stats["prices"]
    print(f"Health for {today}")
    print(
        f"  price coverage   {prices['coverage']:.1%} of {prices['expected']} stocks"
        f" on {prices['latest_session']}; database {prices['db_mb']} MB"
    )
    print(f"  picks            {'ok' if not report.stats['picks_missing'] else 'MISSING'}")
    web = report.stats.get("web_role")
    if web:
        print(f"  {WEB_ROLE} role      reads {web['tables']} tables, writes {len(web['writable'])}")
    for w in report.warnings:
        print(f"  warning: {w}")
    for f in report.failures:
        print(f"  FAILED: {f}")
    return 0 if report.ok else 1


if __name__ == "__main__":
    sys.exit(main())
