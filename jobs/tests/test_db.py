"""keep_awake: Neon drops the connections of a database nobody queries for five minutes. Here
Postgres does it after 0.3 seconds (idle_session_timeout)."""

from __future__ import annotations

import time
from typing import Any

import psycopg
import pytest

from jobs import db


def test_an_idle_connection_is_dropped(database_url: str) -> None:
    with db.connect(database_url) as conn:
        conn.execute("SET idle_session_timeout = '300ms'")
        time.sleep(0.9)
        with pytest.raises(psycopg.OperationalError):
            conn.execute("SELECT 1")


def test_keep_awake_keeps_it(database_url: str) -> None:
    with db.connect(database_url) as conn:
        conn.execute("SET idle_session_timeout = '300ms'")
        with db.keep_awake(conn, every=0.05):
            time.sleep(0.9)
        assert conn.execute("SELECT 7").fetchone() == (7,)


def test_keep_awake_lets_the_work_query_and_fail(conn: psycopg.Connection[Any]) -> None:
    with pytest.raises(ValueError, match="mine"), db.keep_awake(conn, every=0.001):
        for i in range(200):
            assert conn.execute("SELECT %s::int", (i,)).fetchone() == (i,)
        raise ValueError("mine")
    assert conn.execute("SELECT 1").fetchone() == (1,)
