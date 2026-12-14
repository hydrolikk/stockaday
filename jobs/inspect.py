"""Debug view of one stock. Usage: python -m jobs.inspect KO"""

from __future__ import annotations

import sys

from jobs import db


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


if __name__ == "__main__":
    sys.exit(main())
