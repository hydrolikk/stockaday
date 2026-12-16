import os
import shutil
import uuid
from pathlib import Path
from typing import Any

import psycopg

from jobs import config, migrate


def test_migrations_are_applied_once(conn: psycopg.Connection[Any]) -> None:
    assert migrate.apply_all(conn) == []  # already applied by the session fixture
    versions = [r[0] for r in conn.execute("SELECT version FROM schema_migrations")]
    assert versions == sorted(versions) and "0001_universe" in versions


def test_web_role_can_read_but_not_write(conn: psycopg.Connection[Any]) -> None:
    if not conn.execute("SELECT 1 FROM pg_roles WHERE rolname = 'web_ro'").fetchone():
        return  # role is created by db/init (local docker) or the Neon console
    privs = conn.execute(
        "SELECT has_table_privilege('web_ro', 'securities', 'SELECT'),"
        "       has_table_privilege('web_ro', 'securities', 'INSERT'),"
        "       has_table_privilege('web_ro', 'job_runs', 'UPDATE')"
    ).fetchone()
    assert privs == (True, False, False)


def test_0007_tags_existing_facts(tmp_path: Path) -> None:
    """Production already holds facts when 0007 runs: they get their tag back."""
    admin = os.environ["TEST_DATABASE_ADMIN_URL"]
    name = f"tickerday_mig_{uuid.uuid4().hex[:8]}"
    with psycopg.connect(admin, autocommit=True) as c:
        c.execute(f'CREATE DATABASE "{name}"')
    try:
        with psycopg.connect(psycopg.conninfo.make_conninfo(admin, dbname=name)) as conn:
            for f in sorted(config.MIGRATIONS_DIR.glob("000[1-6]_*.sql")):
                shutil.copy(f, tmp_path)
            migrate.apply_all(conn, tmp_path)
            with conn.transaction():
                conn.execute(
                    "INSERT INTO fundamental_facts VALUES (1, 'eps_diluted', '2025-01-01',"
                    " '2025-12-31', 2.5, 'USD/shares', '10-K', 'FY', '2026-02-01', 'a'),"
                    " (1, 'shares_outstanding', NULL, '2026-01-20', 9, 'shares', '10-K', NULL,"
                    " '2026-02-01', 'a')"
                )
                conn.execute("INSERT INTO sec_companies (cik, needs_facts) VALUES (1, false)")
            shutil.copy(config.MIGRATIONS_DIR / "0007_financials.sql", tmp_path)
            assert migrate.apply_all(conn, tmp_path) == ["0007_financials"]
            tags = conn.execute("SELECT concept, tag FROM fundamental_facts ORDER BY 1").fetchall()
            assert tags == [
                ("eps_diluted", "us-gaap:EarningsPerShareDiluted"),
                ("shares_outstanding", "dei:EntityCommonStockSharesOutstanding"),
            ]
            assert conn.execute("SELECT needs_facts FROM sec_companies").fetchall() == [(True,)]
            with conn.transaction():  # the same period under another tag is now allowed
                conn.execute(
                    "INSERT INTO fundamental_facts VALUES (1, 'eps_diluted', '2025-01-01',"
                    " '2025-12-31', 2.5, 'USD/shares', '10-K', 'FY', '2026-02-01', 'a', 'x:Y')"
                )
    finally:
        with psycopg.connect(admin, autocommit=True) as c:
            c.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
