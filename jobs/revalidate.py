"""Ask the website to rebuild its cached pages after the nightly data update (SPEC §4, §5).

Usage: python -m jobs.revalidate

POSTs to `{SITE_URL}/api/revalidate` with `Authorization: Bearer {REVALIDATE_SECRET}`. With
SITE_URL unset (local runs) it does nothing. Pages also refresh on their own every hour, so a
failure here only delays fresh data; it still fails the step so you hear about it.
"""

from __future__ import annotations

import os
import sys
import time
from collections.abc import Callable

import httpx

from jobs import db
from jobs.config import require

PATH = "/api/revalidate"
WAITS = (2.0, 8.0, 32.0)


class RevalidateError(RuntimeError):
    pass


def revalidate(
    site_url: str,
    secret: str,
    transport: httpx.BaseTransport | None = None,
    sleep: Callable[[float], None] = time.sleep,
) -> dict[str, object]:
    """POST, retrying 5xx and network errors after 2, 8 and 32 s. Returns the JSON reply."""
    url = site_url.rstrip("/") + PATH
    headers = {"Authorization": f"Bearer {secret}", "User-Agent": "TickerOfTheDay data job"}
    last: Exception | None = None
    with httpx.Client(timeout=30.0, transport=transport) as client:
        for wait in (*WAITS, None):
            try:
                resp = client.post(url, headers=headers)
                if resp.status_code in (401, 403):
                    raise RevalidateError(
                        f"{url} refused the secret (HTTP {resp.status_code}): REVALIDATE_SECRET"
                        " must match the website's"
                    )
                if resp.status_code < 500:
                    resp.raise_for_status()
                    body = resp.json()
                    return body if isinstance(body, dict) else {"reply": body}
                last = httpx.HTTPStatusError(
                    f"HTTP {resp.status_code}", request=resp.request, response=resp
                )
            except httpx.TransportError as exc:
                last = exc
            if wait is not None:
                sleep(wait)
    raise RevalidateError(f"{url} failed after {len(WAITS) + 1} attempts: {last}")


def main() -> int:
    site = os.environ.get("SITE_URL", "").strip()
    if not site:
        print("SITE_URL is not set: no website to revalidate (local run).")
        return 0
    secret = require("REVALIDATE_SECRET")
    with db.connect() as conn, db.job_run(conn, "revalidate") as job:
        job.stats = {"site": site, "reply": revalidate(site, secret)}
    print(f"Revalidated {site}: {job.stats['reply']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
