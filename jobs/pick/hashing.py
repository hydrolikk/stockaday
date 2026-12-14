"""The two date hashes of SPEC §4.2.

`fallback_index` also exists in TypeScript (web/lib/fallback.ts). Change both together and
keep shared/fallback_vectors.json passing in both test suites.
"""

from __future__ import annotations

import hashlib
from datetime import date


def _u64(text: str) -> int:
    """The first 8 bytes of sha256(text), read as an unsigned big-endian 64-bit integer."""
    return int.from_bytes(hashlib.sha256(text.encode("ascii")).digest()[:8], "big")


def pick_seed(d: date) -> int:
    return _u64(f"pick:{d.isoformat()}")


def fallback_hash(d: date) -> int:
    return _u64(f"fallback:{d.isoformat()}")


def fallback_index(d: date, n: int) -> int:
    """Position of the fallback pick among n eligible stocks sorted by security_id."""
    if n <= 0:
        raise ValueError("no eligible stocks")
    return fallback_hash(d) % n
