"""Settings read from the environment (and .env at the repo root, if present)."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS_DIR = REPO_ROOT / "db" / "migrations"
REPORTS_DIR = REPO_ROOT / "reports"

load_dotenv(REPO_ROOT / ".env")


class ConfigError(RuntimeError):
    pass


def require(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise ConfigError(f"{name} is not set. Add it to .env (see .env.example).")
    return value


def database_url() -> str:
    return require("DATABASE_URL")


def sec_user_agent() -> str:
    ua = require("SEC_USER_AGENT")
    if "@" not in ua:
        raise ConfigError('SEC_USER_AGENT must include a contact email: "AppName you@example.com"')
    return ua
