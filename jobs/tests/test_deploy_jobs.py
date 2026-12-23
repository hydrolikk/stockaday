"""M8: the nightly runner, revalidation and the extra health checks."""

from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import psycopg
import pytest

from jobs import health, nightly
from jobs.prices.service import MAX_FULL_PER_NIGHT
from jobs.revalidate import RevalidateError, revalidate

TODAY = date(2026, 12, 15)

# --- health --------------------------------------------------------------------------------


def test_missing_picks_fail(conn: psycopg.Connection[Any]) -> None:
    conn.execute(
        "INSERT INTO securities (security_id, ticker, name, first_listed_seen)"
        " VALUES (1, 'KO', 'Coca-Cola', '2020-01-02')"
    )
    conn.execute("INSERT INTO stock_of_the_day VALUES (%s, 1, 'random')", (TODAY,))
    report = health.Report()
    health.check_picks(conn, TODAY, report)
    assert report.failures == [f"no stock_of_the_day row for {TODAY + timedelta(days=1)}"]

    conn.execute(
        "INSERT INTO stock_of_the_day VALUES (%s, 1, 'random')", (TODAY + timedelta(days=1),)
    )
    ok = health.Report()
    health.check_picks(conn, TODAY, ok)
    assert ok.ok and ok.stats["picks_missing"] == []


def test_the_website_role_reads_everything_and_writes_nothing(
    conn: psycopg.Connection[Any],
) -> None:
    if not conn.execute("SELECT 1 FROM pg_roles WHERE rolname = 'web_ro'").fetchone():
        pytest.skip("no web_ro role on this server (db/init/01_roles.sql creates it)")
    report = health.Report()
    health.check_web_role(conn, report)
    assert report.ok, report.failures
    assert report.stats["web_role"]["tables"] >= 20

    # A role that can write (e.g. one made in the Neon console) fails the check.
    conn.execute("GRANT INSERT ON job_runs TO web_ro")
    try:
        bad = health.Report()
        health.check_web_role(conn, bad)
        assert bad.stats["web_role"]["writable"] == {"job_runs": ["INSERT"]}
        assert "web_ro can write to 1 tables" in bad.failures[0]
    finally:
        conn.rollback()


def test_a_missing_role_is_a_warning_not_a_failure(conn: psycopg.Connection[Any]) -> None:
    report = health.Report()
    health.check_web_role(conn, report, role="no_such_role")
    assert report.ok and "no_such_role does not exist" in report.warnings[0]


# --- revalidate ----------------------------------------------------------------------------


def _transport(replies: list[int], seen: list[httpx.Request]) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        code = replies.pop(0)
        return httpx.Response(code, json={"revalidated": True} if code == 200 else {"e": 1})

    return httpx.MockTransport(handler)


def test_revalidate_posts_the_secret_as_a_bearer_token() -> None:
    seen: list[httpx.Request] = []
    reply = revalidate("https://example.vercel.app/", "s3cret", transport=_transport([200], seen))
    assert reply == {"revalidated": True}
    (req,) = seen
    assert req.method == "POST" and str(req.url) == "https://example.vercel.app/api/revalidate"
    assert req.headers["authorization"] == "Bearer s3cret"
    assert "s3cret" not in str(req.url)


def test_revalidate_retries_server_errors_but_not_a_wrong_secret() -> None:
    seen: list[httpx.Request] = []
    slept: list[float] = []
    t = _transport([503, 502, 200], seen)
    assert revalidate("https://x.test", "s", transport=t, sleep=slept.append)
    assert len(seen) == 3 and slept == [2.0, 8.0]

    seen.clear()
    with pytest.raises(RevalidateError, match="refused the secret"):
        revalidate("https://x.test", "wrong", transport=_transport([401], seen), sleep=slept.append)
    assert len(seen) == 1

    with pytest.raises(RevalidateError, match="failed after 4 attempts"):
        revalidate("https://x.test", "s", transport=_transport([500] * 4, []), sleep=lambda _: None)


# --- nightly -------------------------------------------------------------------------------


def test_steps_run_in_order_and_a_failure_does_not_stop_the_rest() -> None:
    ran: list[str] = []

    def execute(name: str, args: Sequence[str]) -> int:
        ran.append(name)
        return 1 if name == "prices" else 0

    results = nightly.run_steps(nightly.STEPS, execute=execute, clock=lambda: 0.0)
    assert ran == [s for s, _ in nightly.STEPS]
    assert [r.name for r in results if r.code] == ["prices"]
    # The pick is stored before the slow news step, and health runs last.
    assert ran.index("pick") < ran.index("news") and ran[-1] == "health"
    assert ran.index("prices") < ran.index("pick")
    assert dict(nightly.STEPS)["prices"] == ["nightly", "--no-health"]
    # A night's new listings get their full price history the same night, with room for splits.
    assert dict(nightly.STEPS)["universe"] == ["--max-new", "800"]
    assert nightly.MAX_NEW_LISTINGS < MAX_FULL_PER_NIGHT


def test_summary_lists_steps_job_runs_and_partial_runs(conn: psycopg.Connection[Any]) -> None:
    since = datetime.now(UTC) - timedelta(seconds=1)
    for job, status, stats in [
        ("prices_nightly", "partial", {"failed_count": 3, "rows": 1800}),
        ("pick", "success", {"tomorrow": "KO"}),
        ("health", "failed", {"failures": ["no stock_of_the_day row for 2026-12-16"]}),
        ("sec", "failed", {}),
    ]:
        error = "Traceback ...\nRuntimeError: SEC said 403" if job == "sec" else None
        conn.execute(
            "INSERT INTO job_runs (job, status, started_at, finished_at, stats, error)"
            " VALUES (%s, %s, now(), now(), %s, %s)",
            (job, status, json.dumps(stats), error),
        )
    results = [
        nightly.StepResult("prices", 0, 600.0),
        nightly.StepResult("pick", 0, 6.0),
        nightly.StepResult("sec", 1, 3.0),
        nightly.StepResult("health", 1, 12.0),
    ]
    text = nightly.summary(conn, since, results)
    assert "**Failed steps:** sec, health" in text
    assert "**Partial runs (some stocks failed, retried next night):** prices_nightly" in text
    assert "| prices | ✅ 0 | 10.0 min | partial | failed_count 3, rows 1800 |" in text
    assert "| pick | ✅ 0 | 0.1 min | success | tomorrow KO |" in text
    assert "| sec | ❌ 1 | 0.1 min | failed | RuntimeError: SEC said 403 |" in text
    assert "| health | ❌ 1 | 0.2 min | failed | no stock_of_the_day row for 2026-12-16 |" in text
