"""Database connection and job-run bookkeeping."""

from __future__ import annotations

import json
import traceback
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import psycopg

from jobs import config


def connect(url: str | None = None) -> psycopg.Connection[Any]:
    """Autocommit: each `with conn.transaction()` block commits when it ends.

    Without it, the first query opens a transaction that lasts until the connection
    closes, every `transaction()` block becomes a savepoint inside it, and a job that
    dies after hours of work saves nothing.
    """
    return psycopg.connect(url or config.database_url(), autocommit=True)


class JobRun:
    """Records one run in job_runs. Set .stats and .status as the job goes."""

    def __init__(self, conn: psycopg.Connection[Any], job: str) -> None:
        self.conn = conn
        self.job = job
        self.stats: dict[str, Any] = {}
        self.status = "success"
        with conn.transaction():
            row = conn.execute(
                "INSERT INTO job_runs (job, status) VALUES (%s, 'running') RETURNING run_id",
                (job,),
            ).fetchone()
        assert row is not None
        self.run_id: int = row[0]

    def finish(self, status: str, error: str | None = None) -> None:
        with self.conn.transaction():
            self.conn.execute(
                "UPDATE job_runs SET finished_at = now(), status = %s, stats = %s, error = %s "
                "WHERE run_id = %s",
                (status, json.dumps(self.stats, default=str), error, self.run_id),
            )


@contextmanager
def job_run(conn: psycopg.Connection[Any], job: str) -> Iterator[JobRun]:
    run = JobRun(conn, job)
    try:
        yield run
    except BaseException as exc:
        if conn.info.transaction_status != psycopg.pq.TransactionStatus.IDLE:
            conn.rollback()
        run.finish("failed", "".join(traceback.format_exception(exc))[-4000:])
        raise
    run.finish(run.status)
