"""Apply db/migrations/*.sql in order, once each. Usage: python -m jobs.migrate"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import psycopg

from jobs import config, db


def pending(conn: psycopg.Connection[Any], migrations_dir: Path) -> list[Path]:
    conn.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations ("
        " version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
    )
    conn.commit()
    applied = {r[0] for r in conn.execute("SELECT version FROM schema_migrations")}
    files = sorted(migrations_dir.glob("[0-9][0-9][0-9][0-9]_*.sql"))
    return [f for f in files if f.stem not in applied]


def apply_all(
    conn: psycopg.Connection[Any], migrations_dir: Path = config.MIGRATIONS_DIR
) -> list[str]:
    done: list[str] = []
    for path in pending(conn, migrations_dir):
        with conn.transaction():
            conn.execute(path.read_text().encode())
            conn.execute("INSERT INTO schema_migrations (version) VALUES (%s)", (path.stem,))
        done.append(path.stem)
    return done


def main() -> int:
    with db.connect() as conn:
        done = apply_all(conn)
    print("Applied: " + ", ".join(done) if done else "Database is up to date.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
