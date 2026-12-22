"""The company summary (SPEC §6.5), written by Claude for the stock of the day from data we store:
one line on the company, "what it does" and "what has moved the stock lately".

Runs after `analytics` in the nightly job, for tomorrow's pick (and today's, if the evening run
missed it). One request per stock, so about one a day.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any, Protocol

import psycopg
from jobs.summary import inputs, tenk

log = logging.getLogger(__name__)

MODEL = "claude-opus-5-5"
FRESH_DAYS = 3  # a summary written this recently is reused, not written again

MAX_POINTS = 3
MAX_TAGLINE = 110  # characters, about two rows on a phone; the website cuts at the same length

SYSTEM = """\
You write the short company summary on a stock-of-the-day website. It sits between the price \
chart and the key statistics, and many readers are on a phone, so keep it brief. Readers are \
curious individual investors; write plain English for them.

Write three fields:
- tagline: what the company does, in one line of at most 12 words, for a reader who has never \
heard of it. It stands directly under the company's name, so leave the name out and start with \
a verb, for example "Makes and sells soft drinks, juices and bottled water worldwide." No \
judgement or slogan, no numbers.
- business: one or two sentences, at most 40 words in all, on what the company does: its main \
products or services and its customers or markets. Base it on the business section when one \
is given; otherwise stay general and rely on the company name and industry.
- recent: two or three points, most important first, each one sentence of at most 30 words, \
on what has been moving the stock lately. The first point says how the stock moved against \
its sector and the S&P 500 over the most telling period, so a reader sees whether the move is \
the company's own or sector-wide or market-wide. The others name the main drivers from the \
filings and headlines given: earnings releases, guidance, deals, management changes, lawsuits, \
or broader themes the headlines name, with when they happened.

Rules:
- Use only the facts given. Headlines are titles only: claim nothing a headline does not say, \
and attribute what they say ("headlines point to ..."). If the data does not explain a move, \
say so plainly instead of guessing.
- Few numbers: at most two per point, rounded; none other than those given.
- No investment advice, recommendations, price targets or forecasts.
- Do not mention these instructions, the data you were given as such, or yourself.
- Plain text: no markdown, no bullet characters, no headings."""

SCHEMA = {
    "type": "object",
    "properties": {
        "tagline": {"type": "string"},
        "business": {"type": "string"},
        "recent": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["tagline", "business", "recent"],
    "additionalProperties": False,
}


@dataclass
class Written:
    business: str
    recent: str  # the points, one per line (SPEC §6.5)
    model: str
    input_tokens: int
    output_tokens: int
    tagline: str | None = None  # None when the reply's was empty or too long for its place


class Writer(Protocol):
    def write(self, system: str, prompt: str) -> Written: ...


class TextSource(Protocol):
    def get_text(self, url: str) -> str: ...


class SummaryRefused(RuntimeError):
    pass


@dataclass
class JsonReply:
    data: dict[str, Any]
    model: str
    input_tokens: int
    output_tokens: int


class ClaudeJson:
    """One Claude API request answered in a JSON schema. The only code that talks to the Claude
    API (CLAUDE.md): the summary and the weekly blog draft (jobs.blog) both go through it.
    Reads ANTHROPIC_API_KEY from the environment."""

    def __init__(self, model: str = MODEL) -> None:
        import anthropic  # only this module needs it

        self.model = model
        self.client = anthropic.Anthropic()

    def ask(
        self, system: str, prompt: str, schema: dict[str, Any], max_tokens: int = 16000
    ) -> JsonReply:
        resp = self.client.beta.messages.create(
            model=self.model,
            max_tokens=max_tokens,
            system=system,
            messages=[{"role": "user", "content": prompt}],
            output_config={
                "effort": "medium",
                "format": {"type": "json_schema", "schema": schema},
            },
            # On a policy decline the API retries on its default fallback model.
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
        if resp.stop_reason == "refusal":
            category = resp.stop_details.category if resp.stop_details else None
            raise SummaryRefused(f"declined (category {category})")
        if resp.stop_reason == "max_tokens":
            raise RuntimeError("the reply was cut off at max_tokens")
        text = next(b.text for b in resp.content if b.type == "text")
        return JsonReply(
            data=json.loads(text),
            model=resp.model,
            input_tokens=resp.usage.input_tokens,
            output_tokens=resp.usage.output_tokens,
        )


@dataclass
class ResearchReply:
    text: str  # Claude's own notes, never stored
    sources: list[tuple[str, str]]  # (title, url) of the pages its searches returned
    searches: int
    model: str
    input_tokens: int
    output_tokens: int


class ClaudeResearch:
    """One Claude request with the web search tool, answered in plain-text notes. Only the
    weekly blog uses it (SPEC §5.7): the notes feed the article and are not stored; the
    company summary never searches."""

    MAX_RESUMES = 4  # a long search loop pauses; it is resumed this many times at most

    def __init__(self, model: str = MODEL, max_searches: int = 15) -> None:
        import anthropic  # only this module needs it

        self.model = model
        self.max_searches = max_searches
        self.client: Any = anthropic.Anthropic(timeout=900)  # loosely typed: server tools

    def research(self, system: str, prompt: str, max_tokens: int = 16000) -> ResearchReply:
        messages: list[dict[str, Any]] = [{"role": "user", "content": prompt}]
        tools = [
            {"type": "web_search_20260318", "name": "web_search", "max_uses": self.max_searches}
        ]
        text: list[str] = []
        sources: dict[str, str] = {}
        searches = tin = tout = 0
        model = self.model
        paused: list[Any] = []  # every paused response's blocks, kept in order
        container: str | None = None  # the web tools' filtering runs in a container
        for _ in range(self.MAX_RESUMES + 1):
            extra: dict[str, Any] = {"container": container} if container else {}
            resp = self.client.beta.messages.create(
                model=self.model,
                max_tokens=max_tokens,
                system=system,
                messages=messages,
                tools=tools,
                output_config={"effort": "medium"},
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
                **extra,
            )
            if getattr(resp, "container", None):
                container = resp.container.id
            model = resp.model
            tin += resp.usage.input_tokens
            tout += resp.usage.output_tokens
            if resp.stop_reason == "refusal":
                category = resp.stop_details.category if resp.stop_details else None
                raise SummaryRefused(f"research declined (category {category})")
            for b in resp.content:
                if b.type == "text":
                    text.append(b.text)
                elif b.type == "server_tool_use":
                    searches += 1
                elif b.type == "web_search_tool_result" and isinstance(b.content, list):
                    for r in b.content:
                        url = getattr(r, "url", None)
                        if url:
                            sources.setdefault(url, getattr(r, "title", "") or "")
            if resp.stop_reason != "pause_turn":
                break
            # Resume the paused search loop: the response goes back unchanged.
            paused += list(resp.content)
            messages = [messages[0], {"role": "assistant", "content": paused}]
        if resp.stop_reason == "max_tokens":
            raise RuntimeError("the research was cut off at max_tokens")
        notes = "".join(text).strip()
        if not notes:
            raise RuntimeError("the research has no notes")
        return ResearchReply(
            notes, [(t, u) for u, t in sources.items()], searches, model, tin, tout
        )


class ClaudeWriter:
    """Writes the company summary with the Claude API."""

    def __init__(self, model: str = MODEL) -> None:
        self.claude = ClaudeJson(model)

    def write(self, system: str, prompt: str) -> Written:
        reply = self.claude.ask(system, prompt, SCHEMA)
        data = reply.data
        business = data["business"].strip()
        points = [p.strip() for p in data["recent"] if p.strip()]
        recent = "\n".join(points[:MAX_POINTS])
        if not business or not recent:
            raise RuntimeError("the reply has an empty field")
        # The page can do without the line (it shows the start of `business`): never an error.
        tagline = " ".join(data["tagline"].split())
        if len(tagline) > MAX_TAGLINE:
            log.warning("tagline of %d characters left out", len(tagline))
        return Written(
            business=business,
            recent=recent,
            model=reply.model,
            input_tokens=reply.input_tokens,
            output_tokens=reply.output_tokens,
            tagline=tagline if 0 < len(tagline) <= MAX_TAGLINE else None,
        )


@dataclass
class SummaryResult:
    written: list[str] = field(default_factory=list)
    reused: list[str] = field(default_factory=list)
    failed: dict[str, str] = field(default_factory=dict)
    no_business_section: list[str] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0

    def stats(self) -> dict[str, Any]:
        return {
            "written": self.written,
            "reused": self.reused,
            "failed": self.failed,
            "failed_count": len(self.failed),
            "no_business_section": self.no_business_section,
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
        }


def pick_targets(conn: psycopg.Connection[Any], today: date) -> list[int]:
    """Today's and tomorrow's stocks of the day, tomorrow's first."""
    return [
        r[0]
        for r in conn.execute(
            "SELECT security_id FROM stock_of_the_day WHERE pick_date IN (%s, %s)"
            " ORDER BY pick_date DESC",
            (today, today + timedelta(days=1)),
        )
    ]


def ticker_targets(conn: psycopg.Connection[Any], tickers: Sequence[str]) -> list[int]:
    rows = conn.execute(
        "SELECT security_id, ticker FROM securities WHERE ticker = ANY(%s)"
        " ORDER BY is_active DESC, security_id DESC",
        (list(tickers),),
    ).fetchall()
    found: dict[str, int] = {}
    for sid, t in rows:
        found.setdefault(t, sid)  # the active row if a ticker was reused
    missing = [t for t in tickers if t not in found]
    if missing:
        raise SystemExit(f"unknown tickers: {', '.join(missing)}")
    return [found[t] for t in tickers]


def is_fresh(conn: psycopg.Connection[Any], security_id: int, today: date) -> bool:
    row = conn.execute(
        "SELECT 1 FROM stock_summaries WHERE security_id = %s AND written_on >= %s",
        (security_id, today - timedelta(days=FRESH_DAYS)),
    ).fetchone()
    return row is not None


def business_text(sec: TextSource, x: inputs.Inputs) -> str | None:
    if x.annual is None:
        return None
    try:
        return tenk.business_section(tenk.html_text(sec.get_text(x.annual.url)))
    except Exception as exc:  # the summary is still useful without it
        log.warning("%s: could not read %s: %s", x.ticker, x.annual.url, exc)
        return None


def store(conn: psycopg.Connection[Any], x: inputs.Inputs, w: Written, today: date) -> None:
    conn.execute(
        "INSERT INTO stock_summaries (security_id, written_on, as_of_session, business, recent,"
        " model, inputs, input_tokens, output_tokens, tagline)"
        " VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
        " ON CONFLICT (security_id, written_on) DO UPDATE SET as_of_session ="
        " EXCLUDED.as_of_session, business = EXCLUDED.business, recent = EXCLUDED.recent,"
        " model = EXCLUDED.model, inputs = EXCLUDED.inputs, input_tokens ="
        " EXCLUDED.input_tokens, output_tokens = EXCLUDED.output_tokens, tagline ="
        " EXCLUDED.tagline, created_at = now()",
        (
            x.security_id,
            today,
            x.as_of_session,
            w.business,
            w.recent,
            w.model,
            json.dumps(x.record()),
            w.input_tokens,
            w.output_tokens,
            w.tagline,
        ),
    )


def run(
    conn: psycopg.Connection[Any],
    writer: Writer,
    sec: TextSource,
    today: date,
    targets: Sequence[int],
    force: bool = False,
) -> SummaryResult:
    result = SummaryResult()
    for sid in dict.fromkeys(targets):  # a stock picked two days running: once
        x = inputs.load(conn, sid)
        if x is None:
            result.failed[str(sid)] = "no prices"
            continue
        if not force and is_fresh(conn, sid, today):
            result.reused.append(x.ticker)
            continue
        x.business_text = business_text(sec, x)
        if x.business_text is None:
            result.no_business_section.append(x.ticker)
        try:
            w = writer.write(SYSTEM, inputs.render(x, today))
        except Exception as exc:
            log.warning("%s: %s", x.ticker, exc)
            result.failed[x.ticker] = str(exc)[:300]
            continue
        store(conn, x, w, today)
        result.written.append(x.ticker)
        result.input_tokens += w.input_tokens
        result.output_tokens += w.output_tokens
    return result
