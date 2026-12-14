"""Debug view of one stock. Usage: python -m jobs.inspect KO"""

from __future__ import annotations

import sys
from datetime import timedelta
from typing import Any

import psycopg

from jobs import db

AVG_VOLUME_SESSIONS = 63  # ~3 months; must match web/lib/stocks.ts


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1:
        print("usage: python -m jobs.inspect TICKER")
        return 2
    ticker = args[0].upper()
    with db.connect() as conn:
        sec = conn.execute(
            "SELECT security_id, name, cik, is_active, delisted_on FROM securities"
            " WHERE ticker = %s ORDER BY is_active DESC, security_id DESC LIMIT 1",
            (ticker,),
        ).fetchone()
        if sec is None:
            print(f"{ticker}: not in the universe")
            return 1
        sid, name, cik, active, delisted = sec
        print(f"{ticker}  {name}")
        print(
            f"  security_id {sid}  CIK {cik or '-'}  "
            + ("active" if active else f"delisted on {delisted}")
        )

        cov = conn.execute(
            "SELECT (SELECT min(week_end) FROM weekly_prices WHERE security_id = %(s)s),"
            "       (SELECT count(*) FROM weekly_prices WHERE security_id = %(s)s),"
            "       min(session_date), max(session_date), count(*)"
            " FROM daily_prices WHERE security_id = %(s)s",
            {"s": sid},
        ).fetchone()
        assert cov is not None
        print(
            f"  history: weekly from {cov[0] or '-'} ({cov[1]} weeks),"
            f" daily {cov[2] or '-'} .. {cov[3] or '-'} ({cov[4]} sessions)"
        )

        st = conn.execute(
            "SELECT last_success_session, last_full_fetch_at, consecutive_failures, last_error,"
            " needs_full_refetch FROM price_fetch_status WHERE security_id = %s",
            (sid,),
        ).fetchone()
        if st:
            print(
                f"  fetch: last success {st[0]}, full fetch {st[1]:%Y-%m-%d %H:%M} UTC"
                if st[1]
                else f"  fetch: last success {st[0]}, never fully fetched"
            )
            if st[2]:
                print(f"  failing {st[2]} night(s): {st[3]}")
            if st[4]:
                print("  flagged for full re-download")

        print("\n  session      open      high       low     close        volume")
        for d, o, h, lo, c, v in reversed(
            conn.execute(
                "SELECT session_date, open, high, low, close, volume FROM daily_prices"
                " WHERE security_id = %s ORDER BY session_date DESC LIMIT 10",
                (sid,),
            ).fetchall()
        ):
            print(f"  {d}  {o:8.2f}  {h:8.2f}  {lo:8.2f}  {c:8.2f}  {v:12,d}")

        print_key_stats(conn, sid)
        print_sec(conn, sid, cik)

        print("\n  recent actions:")
        acts = conn.execute(
            "SELECT ex_date, action, value FROM corporate_actions WHERE security_id = %s"
            " ORDER BY ex_date DESC LIMIT 8",
            (sid,),
        ).fetchall()
        for d, a, val in acts:
            print(f"  {d}  {a:<9} {val:g}" + ("-for-1" if a == "split" else " per share"))
        if not acts:
            print("  none")
    return 0


def print_key_stats(conn: psycopg.Connection[Any], sid: int) -> None:
    """The site's key stats, recomputed in Python from raw rows (M3 cross-check)."""
    rows = conn.execute(
        "SELECT session_date, high, low, close, volume FROM daily_prices"
        " WHERE security_id = %s ORDER BY session_date DESC LIMIT 400",
        (sid,),
    ).fetchall()
    print("\n  key stats (as the website shows them):")
    if not rows:
        print("  no daily prices")
        return
    last = rows[0]
    year = [r for r in rows if r[0] > last[0] - timedelta(days=365)]
    vols = [r[4] for r in rows[:AVG_VOLUME_SESSIONS]]
    change = f"{(last[3] / rows[1][3] - 1) * 100:+.2f}%" if len(rows) > 1 else "-"
    print(f"  close of {last[0]}: {last[3]:.2f} ({change})")
    print(f"  latest volume:      {last[4]:,d}")
    print(f"  avg volume ({len(vols)}d):  {round(sum(vols) / len(vols)):,d}")
    print(f"  52-week high:       {max(r[1] for r in year):.2f}")
    print(f"  52-week low:        {min(r[2] for r in year):.2f}")


def print_sec(conn: psycopg.Connection[Any], sid: int, cik: int | None) -> None:
    """SEC side (M4): classification, fundamentals as stored by jobs.stats, recent filings."""
    print("\n  SEC:")
    co = (
        conn.execute(
            "SELECT name, sic_code, sic_description, latest_annual_form, submissions_at,"
            " facts_at, consecutive_failures, last_error FROM sec_companies WHERE cik = %s",
            (cik,),
        ).fetchone()
        if cik is not None
        else None
    )
    sec = conn.execute(
        "SELECT sector, is_foreign_filer, is_multi_class FROM securities WHERE security_id = %s",
        (sid,),
    ).fetchone()
    assert sec is not None
    if co is None:
        print("  not fetched yet (run jobs.sec)" if cik else "  no CIK: no SEC data")
    else:
        name, sic, sic_desc, annual, sub_at, facts_at, fails, err = co
        print(f"  {name}; SIC {sic or '-'} {sic_desc or ''} -> sector {sec[0] or '-'}")
        print(
            f"  latest annual report {annual or '-'};"
            f" foreign filer {'yes' if sec[1] else 'no'}; multi-class {'yes' if sec[2] else 'no'}"
        )
        print(f"  submissions fetched {sub_at:%Y-%m-%d %H:%M} UTC" if sub_at else "  never fetched")
        if facts_at:
            print(f"  companyfacts fetched {facts_at:%Y-%m-%d %H:%M} UTC")
        if fails:
            print(f"  failing {fails} night(s): {err}")

    ks = conn.execute(
        "SELECT as_of_session, fundamentals_status, market_cap, pe_ttm, eps_ttm, eps_basis,"
        " shares_outstanding, shares_as_of, latest_report_form, latest_report_filed"
        " FROM key_stats WHERE security_id = %s",
        (sid,),
    ).fetchone()
    if ks is None:
        print("  key_stats: none (run jobs.stats)")
    else:
        asof, status, mcap, pe, eps, basis, sh, sh_asof, rform, rfiled = ks
        print(f"  key_stats as of {asof}: status {status}")
        if sh is not None:
            print(f"  shares outstanding {sh:,d} (reported as of {sh_asof}, split-adjusted)")
        if mcap is not None:
            print(f"  market cap {mcap:,.0f}")
        if eps is not None:
            print(f"  EPS (TTM, {basis}) {eps:.4f}" + (f"   P/E {pe:.2f}" if pe else "   P/E n/m"))
        if rform:
            print(f"  latest {rform} filed {rfiled}")

    if cik is None:
        return
    rows = conn.execute(
        "SELECT session_date, accepted_at, title FROM filings"
        " WHERE cik = %s AND NOT is_amendment ORDER BY accepted_at DESC LIMIT 8",
        (cik,),
    ).fetchall()
    total = conn.execute(
        "SELECT count(*), count(*) FILTER (WHERE is_earnings) FROM filings WHERE cik = %s",
        (cik,),
    ).fetchone()
    assert total is not None
    print(f"\n  filings: {total[0]} stored, {total[1]} earnings releases; latest:")
    for d, ts, title in rows:
        print(f"  {d}  (accepted {ts:%Y-%m-%d %H:%M} UTC)  {title}")


if __name__ == "__main__":
    sys.exit(main())
