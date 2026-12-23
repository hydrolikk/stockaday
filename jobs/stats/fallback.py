"""Market cap and P/E from a price provider when SEC data can't give them (SPEC §6.2).

SEC companyfacts has no usable share count or 12-month EPS for foreign issuers (20-F, 40-F),
for companies that report per share class (V, BRK.B), and for some others. For those stocks
the stats job asks the provider (Yahoo) about once a week and keeps its answer in
provider_fundamentals. Each night the values are brought to the latest close:

- shares = the provider's market cap / the provider's price when fetched: every share class,
  counted in shares of this ticker (BRK.B: B-share equivalents). Market cap = last close × that.
- P/E = last close / the provider's 12-month EPS of this ticker.
- A split since the fetch multiplies the shares and divides the EPS.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from jobs.stats.fundamentals import Fundamentals, split_factor

FALLBACK_STATUSES = frozenset({"foreign_filer", "multi_class", "missing"})
REFRESH_AFTER_DAYS = 7  # fetch again after this, for stocks that need the fallback
PROFILE_REFRESH_DAYS = 30  # every other stock, for its sector and industry
USE_FOR_DAYS = 30  # an older answer is not used
MAX_FETCHES = 1000  # per run: fallback stocks first, then never-asked ones, then the oldest


@dataclass(frozen=True)
class ProviderRow:
    fetched_on: date
    price: float | None
    market_cap: float | None
    eps_ttm: float | None


def apply(
    row: ProviderRow | None,
    *,
    last_close: float | None,
    latest_session: date,
    splits: Sequence[tuple[date, float]],
) -> Fundamentals | None:
    """Fundamentals from the provider's row, or None when it can't give a market cap."""
    if row is None or last_close is None or not row.price or not row.market_cap:
        return None
    if (latest_session - row.fetched_on).days > USE_FOR_DAYS:
        return None
    f = split_factor(splits, row.fetched_on, latest_session)
    shares = row.market_cap / row.price * f
    out = Fundamentals("missing", market_cap=last_close * shares, shares=shares)
    out.shares_as_of = row.fetched_on
    if row.eps_ttm is not None:
        out.eps_ttm = row.eps_ttm / f
        if out.eps_ttm > 0:
            out.status = "ok"
            out.pe_ttm = last_close / out.eps_ttm
        else:
            out.status = "negative_eps"
    return out
