"""Recompute key_stats for every active stock (SPEC §4, §6.2).

Price figures come from daily_prices in one query; market cap, EPS and P/E come from
fundamental_facts via jobs.stats.fundamentals, or from the price provider when SEC data
can't give them (jobs.stats.fallback). Delisted stocks keep their last row.
"""

from __future__ import annotations

import logging
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Any

import psycopg

from jobs.providers import FundamentalsProvider
from jobs.stats import fallback
from jobs.stats.fallback import FALLBACK_STATUSES, ProviderRow
from jobs.stats.fundamentals import REPORT_FORMS, FactRow, Fundamentals, compute

log = logging.getLogger(__name__)
MAX_FAILURES_IN_A_ROW = 10  # the provider is down or refusing us: stop asking this run

AVG_VOLUME_SESSIONS = 63  # ~3 months; must match web/lib/stocks.ts and jobs.inspect
PRICE_WINDOW_DAYS = 500  # enough for 63 sessions and 52 weeks


@dataclass
class StatsResult:
    stocks: int = 0
    without_prices: int = 0
    by_status: Counter[str] = field(default_factory=Counter)
    from_provider: int = 0  # key_stats rows whose market cap came from the provider
    fetched: int = 0
    fetch_errors: int = 0

    def stats(self) -> dict[str, Any]:
        return {
            "stocks": self.stocks,
            "without_prices": self.without_prices,
            "by_status": dict(self.by_status),
            "from_provider": self.from_provider,
            "fetched": self.fetched,
            "fetch_errors": self.fetch_errors,
        }


PRICE_SQL = """
WITH ranked AS (
  SELECT p.security_id, p.session_date, p.close, p.high, p.low, p.volume,
         row_number() OVER w AS rn,
         first_value(p.session_date) OVER w AS latest
  FROM daily_prices p JOIN securities s USING (security_id)
  WHERE s.is_active
    AND p.session_date > (SELECT max(session_date) FROM daily_prices) - %(window)s::int
  WINDOW w AS (PARTITION BY p.security_id ORDER BY p.session_date DESC)
)
SELECT security_id,
       max(session_date) FILTER (WHERE rn = 1) AS as_of,
       max(close) FILTER (WHERE rn = 1) AS last_close,
       max(close) FILTER (WHERE rn = 2) AS prev_close,
       max(volume) FILTER (WHERE rn = 1) AS latest_volume,
       round(avg(volume) FILTER (WHERE rn <= %(avg_n)s)) AS avg_volume,
       max(high) FILTER (WHERE session_date > latest - 365) AS high_52w,
       min(low) FILTER (WHERE session_date > latest - 365) AS low_52w
FROM ranked GROUP BY security_id
"""


def refresh_provider(
    conn: psycopg.Connection[Any],
    provider: FundamentalsProvider,
    tickers: dict[int, str],
    needs_fallback: set[int],
    result: StatsResult,
    now: datetime,
    max_fetches: int = fallback.MAX_FETCHES,
) -> None:
    """Ask the provider about stocks (id -> ticker) whose stored answer is due.

    Due: never asked; older than 7 days for a stock that needs the market-cap fallback;
    older than 30 days for any other (its sector and industry). Fallback stocks go first,
    then never-asked ones, then the oldest answers.
    """
    have = dict(
        conn.execute(
            "SELECT security_id, fetched_at FROM provider_fundamentals WHERE provider = %s",
            (provider.name,),
        ).fetchall()
    )

    def is_due(sid: int) -> bool:
        if sid not in have:
            return True
        days = (
            fallback.REFRESH_AFTER_DAYS if sid in needs_fallback else fallback.PROFILE_REFRESH_DAYS
        )
        return bool(have[sid] < now - timedelta(days=days))

    due = [sid for sid in tickers if is_due(sid)]
    due.sort(key=lambda sid: (sid not in needs_fallback, sid in have, have.get(sid) or now, sid))
    failures = 0
    for sid in due[:max_fetches]:
        result.fetched += 1
        try:
            pf = provider.fetch(tickers[sid])
        except Exception as e:  # noqa: BLE001 - one stock's failure must not stop the job
            failures += 1
            result.fetch_errors += 1
            # Figures go (they would age unseen); sector and industry change rarely: kept.
            conn.execute(
                "INSERT INTO provider_fundamentals (security_id, provider, fetched_at, error)"
                " VALUES (%s, %s, %s, %s) ON CONFLICT (security_id) DO UPDATE SET"
                " provider = EXCLUDED.provider, fetched_at = EXCLUDED.fetched_at,"
                " price = NULL, market_cap = NULL, eps_ttm = NULL, error = EXCLUDED.error",
                (sid, provider.name, now, f"{type(e).__name__}: {e}"[:300]),
            )
        else:
            failures = 0
            conn.execute(
                "INSERT INTO provider_fundamentals (security_id, provider, fetched_at, price,"
                " market_cap, eps_ttm, sector, industry, error)"
                " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)"
                " ON CONFLICT (security_id) DO UPDATE SET provider = EXCLUDED.provider,"
                " fetched_at = EXCLUDED.fetched_at, price = EXCLUDED.price,"
                " market_cap = EXCLUDED.market_cap, eps_ttm = EXCLUDED.eps_ttm,"
                " sector = EXCLUDED.sector, industry = EXCLUDED.industry,"
                " error = EXCLUDED.error",
                (
                    sid,
                    provider.name,
                    now,
                    pf.price,
                    pf.market_cap,
                    pf.eps_ttm,
                    pf.sector,
                    pf.industry,
                    None if pf.market_cap is not None else "no USD market cap",
                ),
            )
        conn.commit()
        if failures >= MAX_FAILURES_IN_A_ROW:
            log.warning("provider %s: %d failures in a row, stopping", provider.name, failures)
            break


def run(
    conn: psycopg.Connection[Any],
    provider: FundamentalsProvider | None = None,
    now: datetime | None = None,
) -> StatsResult:
    """Recompute key_stats. With a provider, first fetch what is due (refresh_provider)."""
    result = StatsResult()
    securities = conn.execute(
        # Multi-class: the universe job's flag, or one CIK behind several active tickers.
        "SELECT security_id, cik, is_foreign_filer,"
        " is_multi_class OR count(*) OVER (PARTITION BY cik) > 1 AND cik IS NOT NULL"
        " FROM securities WHERE is_active ORDER BY security_id"
    ).fetchall()
    result.stocks = len(securities)
    prices = {
        r[0]: r[1:]
        for r in conn.execute(
            PRICE_SQL, {"window": PRICE_WINDOW_DAYS, "avg_n": AVG_VOLUME_SESSIONS}
        )
    }

    facts: dict[int, list[FactRow]] = defaultdict(list)
    for cik, *row in conn.execute(
        "SELECT f.cik, concept, period_start, period_end, value, form, filed, accession_no"
        " FROM fundamental_facts f WHERE concept IN ('shares_outstanding', 'eps_diluted',"
        " 'eps_basic') AND cik IN"
        " (SELECT cik FROM securities WHERE is_active AND cik IS NOT NULL)"
    ):
        facts[cik].append(FactRow(*row))
    splits: dict[int, list[tuple[date, float]]] = defaultdict(list)
    for sid, ex, ratio in conn.execute(
        "SELECT security_id, ex_date, value FROM corporate_actions WHERE action = 'split'"
    ):
        splits[sid].append((ex, ratio))
    reports = {
        cik: (form, filed)
        for cik, form, filed in conn.execute(
            "SELECT DISTINCT ON (cik) cik, form_type, (accepted_at AT TIME ZONE 'UTC')::date"
            " FROM filings WHERE form_type = ANY(%s) ORDER BY cik, accepted_at DESC",
            (list(REPORT_FORMS),),
        )
    }

    computed: dict[int, Fundamentals] = {}
    for sid, cik, foreign, multi in securities:
        p = prices.get(sid)
        if p is None:
            continue
        computed[sid] = compute(
            facts=facts.get(cik, []) if cik is not None else [],
            splits=splits.get(sid, []),
            latest_session=p[0],
            last_close=p[1],
            is_foreign_filer=foreign,
            is_multi_class=multi,
            report_filed=reports.get(cik, (None, None))[1],
        )

    if provider is not None:
        tickers = dict(
            conn.execute("SELECT security_id, ticker FROM securities WHERE is_active").fetchall()
        )
        needs = {sid for sid, f in computed.items() if f.status in FALLBACK_STATUSES}
        with_prices = {sid: tickers[sid] for sid in computed}
        refresh_provider(conn, provider, with_prices, needs, result, now or datetime.now(UTC))
    provided = {
        sid: ProviderRow(fetched.date(), price, mc, eps)
        for sid, fetched, price, mc, eps in conn.execute(
            "SELECT security_id, fetched_at AT TIME ZONE 'UTC', price, market_cap, eps_ttm"
            " FROM provider_fundamentals WHERE market_cap IS NOT NULL"
        )
    }

    rows = []
    for sid, cik, _foreign, _multi in securities:
        p = prices.get(sid)
        if p is None:
            result.without_prices += 1
            continue
        as_of, last, prev, vol, avg_vol, hi, lo = p
        report_form, report_filed = reports.get(cik, (None, None))
        f = computed[sid]
        source = "sec"
        if f.status in FALLBACK_STATUSES:
            alt = fallback.apply(
                provided.get(sid),
                last_close=last,
                latest_session=as_of,
                splits=splits.get(sid, []),
            )
            if alt is not None:
                f, source = alt, "yahoo"
                result.from_provider += 1
        result.by_status[f.status] += 1
        rows.append(
            (
                sid,
                as_of,
                last,
                (last / prev - 1) if last is not None and prev else None,
                f.market_cap,
                f.pe_ttm,
                f.eps_ttm,
                f.eps_basis,
                round(f.shares) if f.shares is not None else None,
                f.shares_as_of,
                report_form,
                report_filed,
                vol,
                int(avg_vol) if avg_vol is not None else None,
                hi,
                lo,
                f.status,
                source,
            )
        )

    with conn.transaction():
        conn.execute(
            "DELETE FROM key_stats WHERE security_id IN"
            " (SELECT security_id FROM securities WHERE is_active)"
        )
        with conn.cursor().copy(
            "COPY key_stats (security_id, as_of_session, last_close, change_1d, market_cap,"
            " pe_ttm, eps_ttm, eps_basis, shares_outstanding, shares_as_of, latest_report_form,"
            " latest_report_filed, latest_volume, avg_volume_3m, high_52w, low_52w,"
            " fundamentals_status, fundamentals_source) FROM STDIN"
        ) as copy:
            for r in rows:
                copy.write_row(r)
    return result
