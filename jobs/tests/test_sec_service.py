"""The sec job end to end against Postgres and a fake SEC (SPEC §4, §7.2)."""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import psycopg

from jobs.net import peak_rate
from jobs.sec.service import SecConfig, mark_all_for_facts, run
from jobs.tests.fake_sec import USER_AGENT, FakeSec, add_recent, filing_table, fixture
from jobs.universe.directory import DirectoryRow
from jobs.universe.sync import sync

TODAY = date(2026, 12, 14)
NOW = datetime(2026, 12, 14, 23, 30, tzinfo=UTC)
KO_CIK, BRK_CIK, TSM_CIK, CNQ_CIK = 21344, 1067983, 1046179, 1017413
KO_OLDER = "https://data.sec.gov/submissions/CIK0000021344-submissions-001.json"
BRK_OLDER = "https://data.sec.gov/submissions/CIK0001067983-submissions-001.json"


def add_securities(conn: psycopg.Connection[Any], rows: list[tuple[str, int | None]]) -> None:
    with conn.transaction():
        for ticker, cik in rows:
            conn.execute(
                "INSERT INTO securities (ticker, name, cik, first_listed_seen)"
                " VALUES (%s, %s, %s, '2026-12-01')",
                (ticker, f"{ticker} Common Stock", cik),
            )


def add_sessions(conn: psycopg.Connection[Any], start: date, end: date) -> None:
    with conn.transaction():
        d = start
        while d <= end:
            if d.weekday() < 5:
                conn.execute(
                    "INSERT INTO benchmark_prices VALUES ('^GSPC', %s, 6000)"
                    " ON CONFLICT DO NOTHING",
                    (d,),
                )
            d += timedelta(days=1)


def universe(conn: psycopg.Connection[Any]) -> None:
    add_securities(
        conn,
        [("KO", KO_CIK), ("BRK.A", BRK_CIK), ("BRK.B", BRK_CIK), ("TSM", TSM_CIK),
         ("CNQ", CNQ_CIK), ("NOCIK", None)],
    )  # fmt: skip
    add_sessions(conn, date(2016, 1, 1), date(2026, 12, 11))


def fake() -> FakeSec:
    sec = FakeSec()
    for name in ("ko", "brk", "tsm_20f", "cnq_40f"):
        sec.serve_company(name)
    # Older history: one 10-K inside the 10-year window, one 8-K before it, one Form 4.
    sec.serve(
        KO_OLDER,
        filing_table(
            [
                {"accessionNumber": "0000021344-17-000009", "form": "10-K",
                 "acceptanceDateTime": "2017-02-24T16:05:00.000Z", "reportDate": "2016-12-31",
                 "primaryDocument": "ko-10k-2016.htm"},
                {"accessionNumber": "0000021344-17-000001", "form": "4",
                 "acceptanceDateTime": "2017-01-03T16:05:00.000Z"},
                {"accessionNumber": "0000021344-16-000050", "form": "8-K", "items": "2.02,9.01",
                 "acceptanceDateTime": "2016-10-20T10:30:00.000Z"},
            ]
        ),
    )  # fmt: skip
    sec.serve(BRK_OLDER, filing_table([]))
    return sec


def count(conn: psycopg.Connection[Any], query: str, *params: Any) -> Any:
    row = conn.execute(query, params).fetchone()
    assert row is not None
    return row[0]


def test_first_night_loads_everything(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    sec = fake()
    client = sec.client()
    result = run(conn, client, SecConfig(), TODAY, now=NOW)

    assert result.requested == 4 and result.updated == 4 and not result.failed
    assert result.older_pages == 2  # KO's 2004-2018 page and BRK's; KO's 1994-2004 page is too old
    assert result.facts_fetched == 4  # BRK.A and BRK.B share one CIK: fetched once
    assert sorted(sec.paths()).count("/submissions/CIK0001067983.json") == 1

    ko_filings = count(conn, "SELECT count(*) FROM filings WHERE cik = %s", KO_CIK)
    assert ko_filings == 141 + 1  # every kept form from 'recent', plus the 2017 10-K
    old = conn.execute(
        "SELECT form_type, session_date FROM filings WHERE accession_no = '0000021344-17-000009'"
    ).fetchone()
    assert old == ("10-K", date(2017, 2, 24))  # 11:05 ET, a session
    assert count(conn, "SELECT count(*) FROM filings WHERE accepted_at < '2016-12-14'") == 0
    # The bell tells players about a filing from the moment it reached us (SPEC §5.11).
    assert count(conn, "SELECT count(*) FROM filings WHERE added_at IS NULL") == 0

    # The earnings 8-K accepted at 06:58 ET is plotted on that day's session.
    assert count(
        conn, "SELECT session_date FROM filings WHERE accession_no = '0001628280-26-067403'"
    ) == date(2026, 10, 27)
    sectors = dict(conn.execute("SELECT ticker, sector FROM securities ORDER BY ticker").fetchall())
    assert sectors == {
        "BRK.A": "Financials", "BRK.B": "Financials", "CNQ": "Energy",
        "KO": "Consumer Staples", "NOCIK": "Unclassified", "TSM": "Technology",
    }  # fmt: skip
    foreign = {r[0] for r in conn.execute("SELECT ticker FROM securities WHERE is_foreign_filer")}
    assert foreign == {"TSM", "CNQ"}
    assert result.foreign_filers == 2
    sic = count(conn, "SELECT sic_code FROM securities WHERE ticker = 'KO'")
    assert sic == 2080
    facts = count(conn, "SELECT count(*) FROM fundamental_facts WHERE cik = %s", KO_CIK)
    assert facts == result.facts_rows - count(
        conn, "SELECT count(*) FROM fundamental_facts WHERE cik <> %s", KO_CIK
    )
    assert count(
        conn, "SELECT min(period_end) FROM fundamental_facts WHERE cik = %s", KO_CIK
    ) >= date(2020, 12, 14)  # 6 years
    # The Form 4s of the last year are listed for jobs.insiders, with the raw XML's name; the
    # 2017 one on the older page is not. TSMC's six are about a company it holds shares in:
    # jobs.insiders sets those aside when it reads the issuer.
    assert result.new_form4 == 3 + 2 + 6
    refs = conn.execute(
        "SELECT cik, document, fetched_at FROM insider_filings ORDER BY accepted_at DESC"
    ).fetchall()
    assert [r[0] for r in refs].count(KO_CIK) == 3
    assert {r[1] for r in refs if r[0] != TSM_CIK} == {"form4.xml", "ownership.xml"}
    assert all(r[2] is None for r in refs)


def test_rate_limit_and_user_agent(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    sec = fake()
    client = sec.client()
    run(conn, client, SecConfig(), TODAY, now=NOW)
    assert len(sec.requests) == 4 + 2 + 4
    assert all(r.headers["User-Agent"] == USER_AGENT for r in sec.requests)
    assert peak_rate(sec.times) <= 5
    assert sec.times[-1] - sec.times[0] >= (len(sec.times) - 1) / 5 - 1e-9
    assert client.request_times == sec.times


def test_second_night_only_fetches_submissions(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    sec = fake()
    run(conn, sec.client(), SecConfig(), TODAY, now=NOW)
    sec.requests.clear()

    again = run(conn, sec.client(), SecConfig(), TODAY + timedelta(days=1), now=NOW + timedelta(1))
    assert again.new_form4 == 0
    assert again.new_filings == 0 and again.facts_fetched == 0 and again.older_pages == 0
    assert all(p.startswith("/submissions/CIK") and p.count("-") == 0 for p in sec.paths())
    assert len(sec.requests) == 4


def test_new_periodic_filing_refetches_facts(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    sec = fake()
    run(conn, sec.client(), SecConfig(), TODAY, now=NOW)
    url = "https://data.sec.gov/submissions/CIK0000021344.json"
    new_8k = {"accessionNumber": "0001628280-26-099001", "form": "8-K", "items": "7.01",
              "acceptanceDateTime": "2026-12-15T13:00:00.000Z"}  # fmt: skip
    sec.serve(url, add_recent(fixture("submissions", "ko"), new_8k))
    r1 = run(conn, sec.client(), SecConfig(), date(2026, 12, 15), now=NOW + timedelta(1))
    assert (r1.new_filings, r1.facts_fetched) == (1, 0)  # an 8-K does not change the facts

    new_10k = {
        "accessionNumber": "0001628280-26-099002",
        "form": "10-K",
        "acceptanceDateTime": "2026-12-16T21:30:00.000Z",
        "reportDate": "2026-12-31",
    }
    sec.serve(url, add_recent(add_recent(fixture("submissions", "ko"), new_8k), new_10k))
    sec.requests.clear()
    r2 = run(conn, sec.client(), SecConfig(), date(2026, 12, 16), now=NOW + timedelta(2))
    assert (r2.new_filings, r2.facts_fetched) == (1, 1)
    assert "/api/xbrl/companyfacts/CIK0000021344.json" in sec.paths()
    # Accepted after the close on 16 Dec, beyond the stored sessions: next weekday, provisional.
    assert count(
        conn, "SELECT session_date FROM filings WHERE accession_no = '0001628280-26-099002'"
    ) == date(2026, 12, 17)


def test_provisional_sessions_are_corrected(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    sec = fake()
    url = "https://data.sec.gov/submissions/CIK0000021344.json"
    xmas_eve = {"accessionNumber": "0001628280-26-099003", "form": "8-K", "items": "8.01",
                "acceptanceDateTime": "2026-12-24T22:00:00.000Z"}  # fmt: skip
    sec.serve(url, add_recent(fixture("submissions", "ko"), xmas_eve))
    run(conn, sec.client(), SecConfig(), date(2026, 12, 24), now=NOW)
    q = "SELECT session_date FROM filings WHERE accession_no = '0001628280-26-099003'"
    assert count(conn, q) == date(2026, 12, 25)  # provisional: Christmas is a weekday
    # Prices arrive: 24 Dec and 28 Dec are sessions, Christmas is not.
    with conn.transaction():
        for d in (date(2026, 12, 14), date(2026, 12, 24), date(2026, 12, 28)):
            conn.execute("INSERT INTO benchmark_prices VALUES ('^GSPC', %s, 6000)", (d,))
    run(conn, sec.client(), SecConfig(), date(2026, 12, 28), now=NOW + timedelta(4))
    assert count(conn, q) == date(2026, 12, 28)


def test_a_failing_company_is_recorded_and_retried_first(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    sec = fake()
    sec.serve("https://data.sec.gov/submissions/CIK0000021344.json", 503)
    result = run(conn, sec.client(), SecConfig(), TODAY, now=NOW)
    assert list(result.failed) == [KO_CIK] and result.updated == 3
    assert count(conn, "SELECT count(*) FROM filings WHERE cik = %s", KO_CIK) == 0
    status = conn.execute(
        "SELECT consecutive_failures, last_error FROM sec_companies WHERE cik = %s", (KO_CIK,)
    ).fetchone()
    assert status is not None and status[0] == 1 and "503" in status[1]
    # 1 + 2 retries (the fake client waits 2 s and 8 s); then the next company.
    ko_calls = [p for p in sec.paths() if p == "/submissions/CIK0000021344.json"]
    assert len(ko_calls) == 3

    sec.serve_company("ko")
    sec.requests.clear()
    second = run(conn, sec.client(), SecConfig(), TODAY + timedelta(1), now=NOW + timedelta(1))
    assert sec.paths()[0] == "/submissions/CIK0000021344.json"  # failed ones go first
    assert not second.failed and second.facts_fetched == 1  # only KO's are still missing
    assert count(conn, "SELECT consecutive_failures FROM sec_companies WHERE cik = %s", KO_CIK) == 0


def test_no_companyfacts_is_not_a_failure(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    sec = fake()
    del sec.routes["https://data.sec.gov/api/xbrl/companyfacts/CIK0001046179.json"]  # 404
    result = run(conn, sec.client(), SecConfig(), TODAY, now=NOW)
    assert not result.failed and result.facts_fetched == 4
    assert count(conn, "SELECT needs_facts FROM sec_companies WHERE cik = %s", TSM_CIK) is False


def test_tickers_option(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    sec = fake()
    result = run(conn, sec.client(), SecConfig(tickers=["BRK.B"]), TODAY, now=NOW)
    assert result.requested == 1
    assert sec.paths()[0] == "/submissions/CIK0001067983.json"


def test_spacs_and_funds_leave_the_universe_on_the_next_run(
    conn: psycopg.Connection[Any],
) -> None:
    def row(sym: str, name: str) -> DirectoryRow:
        return DirectoryRow(sym, name, "N", sym, False, False)

    names = {"KO": "Coca-Cola Company (The) Common Stock",
             "XSPC": "Xenon Holdings Inc. Class A Ordinary Shares",
             "XFND": "Xenon Global Holdings Common Stock"}  # fmt: skip
    ciks = {"KO": KO_CIK, "XSPC": 9000001, "XFND": 9000002}
    rows = [row(s, n) for s, n in names.items()]
    pad = [row(f"P{i}", f"Padding {i} Inc. Common Stock") for i in range(10)]
    sync(conn, rows + pad, TODAY, ciks)
    assert count(conn, "SELECT count(*) FROM securities WHERE is_active") == 13

    sec = fake()
    spac = fixture("submissions", "ko") | {"cik": "9000001", "sic": "6770"}
    spac["filings"]["files"] = []
    fund = fixture("submissions", "ko") | {"cik": "9000002", "sic": ""}
    ncsr = {
        "accessionNumber": "0009000002-26-000001",
        "form": "N-CSR",
        "acceptanceDateTime": "2026-03-01T12:00:00.000Z",
    }
    fund["filings"] = {"recent": filing_table([ncsr]), "files": []}
    sec.serve("https://data.sec.gov/submissions/CIK0009000001.json", spac)
    sec.serve("https://data.sec.gov/submissions/CIK0009000002.json", fund)
    result = run(conn, sec.client(), SecConfig(), TODAY, now=NOW)
    assert result.spacs_by_sic == ["XSPC"] and result.funds_by_ncsr == ["XFND"]

    nxt = TODAY + timedelta(1)
    res, classes = sync(conn, rows + pad, nxt, ciks)
    assert classes["XSPC"].kind == "spac" and "6770" in (classes["XSPC"].reason or "")
    assert classes["XFND"].kind == "closed_end_fund"
    assert classes["KO"].included
    assert sorted(res.delisted) == ["XFND", "XSPC"]
    # Without the SEC ticker map, the stored CIKs are used.
    _, classes2 = sync(conn, rows + pad, nxt + timedelta(1), None)
    assert classes2["XSPC"].kind == "spac"
    # A manual override still wins.
    with conn.transaction():
        conn.execute("INSERT INTO universe_overrides VALUES ('XSPC', 'include', 'de-SPACed')")
    _, classes3 = sync(conn, rows + pad, nxt + timedelta(2), ciks)
    assert classes3["XSPC"].included


def test_refetch_facts_marks_companies(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    run(conn, fake().client(), SecConfig(), TODAY, now=NOW)
    pending = "SELECT count(*) FROM sec_companies WHERE needs_facts"
    assert count(conn, pending) == 0
    assert mark_all_for_facts(conn, ["BRK.B"]) == 1
    assert count(conn, pending) == 1
    total = count(conn, "SELECT count(*) FROM sec_companies")
    assert mark_all_for_facts(conn) == total
    sec = fake()
    result = run(conn, sec.client(), SecConfig(), TODAY + timedelta(days=1), now=NOW)
    assert result.facts_fetched == 4 and count(conn, pending) == 0


def test_known_filings_are_not_written_again(conn: psycopg.Connection[Any]) -> None:
    universe(conn)
    sec = fake()
    run(conn, sec.client(), SecConfig(), TODAY, now=NOW)

    def versions() -> dict[str, str]:
        return dict(conn.execute("SELECT accession_no, xmin::text FROM filings").fetchall())

    before = versions()
    acc = "0001628280-26-067403"
    conn.execute("UPDATE filings SET title = 'old wording' WHERE accession_no = %s", (acc,))
    conn.commit()
    again = run(conn, sec.client(), SecConfig(), TODAY, now=NOW + timedelta(days=1))
    assert again.new_filings == 0 and again.new_form4 == 0
    after = versions()
    assert {a for a in before if before[a] != after[a]} == {acc}  # only the changed one
    assert count(conn, "SELECT title FROM filings WHERE accession_no = %s", acc) != "old wording"
