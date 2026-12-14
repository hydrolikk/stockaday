from typing import Any

import psycopg

from jobs import migrate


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
