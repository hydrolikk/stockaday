"""Test fixtures. Integration tests get a throwaway database with all migrations applied."""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import psycopg
import pytest

from jobs import db, migrate

FIXTURES = Path(__file__).parent / "fixtures"


def _admin_url() -> str:
    url = os.environ.get("TEST_DATABASE_ADMIN_URL")
    if not url:
        pytest.fail("TEST_DATABASE_ADMIN_URL is not set (see .env.example); is the docker db up?")
    return url


def _with_db(url: str, dbname: str) -> str:
    return psycopg.conninfo.make_conninfo(url, dbname=dbname)


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    admin = _admin_url()
    name = f"tickerday_test_{uuid.uuid4().hex[:8]}"
    with psycopg.connect(admin, autocommit=True) as conn:
        conn.execute(f'CREATE DATABASE "{name}"')
    url = _with_db(admin, name)
    try:
        with psycopg.connect(url) as conn:
            migrate.apply_all(conn)
        yield url
    finally:
        with psycopg.connect(admin, autocommit=True) as conn:
            conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')


@pytest.fixture
def conn(database_url: str) -> Iterator[psycopg.Connection[Any]]:
    """A connection like the jobs' (autocommit) to a database emptied before each test."""
    with db.connect(database_url) as c:
        tables = [
            r[0]
            for r in c.execute(
                "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
                " AND tablename NOT IN ('schema_migrations', 'sic_sectors')"  # seeded by migrations
            )
        ]
        if tables:
            c.execute("TRUNCATE " + ", ".join(tables) + " RESTART IDENTITY CASCADE")
        yield c


@pytest.fixture
def sample_text() -> str:
    return (FIXTURES / "otherlisted_sample.txt").read_text()


@pytest.fixture
def nasdaq_text() -> str:
    return (FIXTURES / "nasdaqlisted_sample.txt").read_text()
