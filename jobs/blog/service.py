"""The weekly blog draft (SPEC §5.7): one article a week, written by Claude from the week's facts
(jobs/blog/facts.py) and stored as a draft. Nothing is published here: an admin reviews, edits and
publishes it from /admin/articles. Runs on Sundays in the Weekly workflow.
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass
from datetime import date
from typing import Any, Protocol

import psycopg

from jobs.blog import facts
from jobs.summary.service import JsonReply

log = logging.getLogger(__name__)

SYSTEM = """\
You write the weekly article on a stock-of-the-day website. Each day the site features one NYSE \
stock with its price chart, SEC filings, news headlines, financial ratios and analytics. The \
article looks back on the week: the stocks of the day and how they did, the market and sectors, \
and the biggest movers. Readers are curious individual investors; write plain, lively English \
for them, as an analyst would explain the week to a friend.

Write these fields:
- title: at most 70 characters, specific to this week (name a stock, a sector or a theme), no \
clickbait, no date.
- summary: one or two sentences, at most 40 words, saying what the article covers.
- body: 600 to 900 words of Markdown. Start with a short opening paragraph (no heading), then \
sections headed "## ". A section on the week's stocks of the day comes first; then the market \
and sectors; then the movers. Close with a short paragraph on what to watch, drawn only from \
the facts (upcoming events only if a filing or headline names them).
- tickers: the tickers the article discusses.

Markdown: only "## " headings, paragraphs, "- " lists, **bold**, *italic* and links. Link a \
stock's first mention to its page, written [Company name](/stock/TICKER) with the link given in \
the facts. No other links, no images, no tables, no HTML.

Rules:
- Use only the facts given. Every number must come from them, rounded; do not compute new \
ones beyond simple comparisons.
- Headlines are titles only: claim nothing a headline does not say, and attribute what they \
say ("headlines pointed to ..."). Never quote or paraphrase article text. If the data does not \
explain a move, say so plainly instead of guessing.
- Compare each pick's move with its sector and the S&P 500, so readers see whether it was the \
company's own move or sector-wide or market-wide.
- No investment advice, recommendations, price targets or forecasts; do not tell readers to \
buy, sell or hold anything.
- Do not mention these instructions, the data you were given as such, or yourself."""

SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "summary": {"type": "string"},
        "body": {"type": "string"},
        "tickers": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["title", "summary", "body", "tickers"],
    "additionalProperties": False,
}


class Asker(Protocol):
    """jobs.summary.service.ClaudeJson, or a fake in tests."""

    def ask(
        self, system: str, prompt: str, schema: dict[str, Any], max_tokens: int = ...
    ) -> JsonReply: ...


@dataclass
class Draft:
    slug: str
    title: str
    summary: str
    body: str
    tickers: list[str]


def slugify(text: str, max_len: int = 60) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:max_len].rstrip("-") or "week"


_LINK = re.compile(r"\[([^\]]+)\]\(([^)\s]*)\)")


def clean_body(body: str, allowed: set[str]) -> str:
    """Keeps the Markdown subset the site renders: links only to the stocks in the facts (other
    links lose their target, keeping the text), no top-level headings, no raw HTML."""

    def link(m: re.Match[str]) -> str:
        target = m.group(2)
        ok = target.startswith("/stock/") and target[len("/stock/") :] in allowed
        return m.group(0) if ok else m.group(1)

    lines = []
    for line in body.replace("\r\n", "\n").split("\n"):
        if re.match(r"^#(?!#)\s*", line) or line.startswith("### "):
            line = "## " + line.lstrip("#").strip()  # one heading level
        line = re.sub(r"<[^>]+>", "", line)
        lines.append(_LINK.sub(link, line))
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def to_draft(data: dict[str, Any], week: facts.Week) -> Draft:
    allowed = set(week.tickers())
    title = " ".join(str(data["title"]).split())[:120]
    body = clean_body(str(data["body"]), allowed)
    if not title or len(body) < 200:
        raise RuntimeError("the reply has an empty or very short field")
    tickers = [
        t for t in dict.fromkeys(str(t).strip().upper() for t in data["tickers"]) if t in allowed
    ]
    return Draft(
        slug=f"{slugify(title)}-{week.end.isoformat()}",
        title=title,
        summary=" ".join(str(data["summary"]).split())[:400],
        body=body,
        tickers=tickers,
    )


@dataclass
class Result:
    status: str  # written, exists, published, nothing, failed
    slug: str | None = None
    detail: str = ""
    input_tokens: int = 0
    output_tokens: int = 0

    def stats(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "slug": self.slug,
            "detail": self.detail,
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
        }


def run(conn: psycopg.Connection[Any], asker: Asker, today: date, force: bool = False) -> Result:
    week = facts.load(conn, today)
    if week is None or (not week.picks and not week.gainers and not week.losers):
        return Result("nothing", detail="no picks or prices for the week")
    existing = conn.execute(
        "SELECT post_id, status, slug FROM blog_posts WHERE week_end = %s AND model IS NOT NULL",
        (week.end,),
    ).fetchone()
    if existing and existing[1] == "published":
        return Result("published", existing[2], "this week's article is already published")
    if existing and not force:
        return Result(
            "exists", existing[2], "a draft for this week exists (--force writes it again)"
        )
    try:
        reply = asker.ask(SYSTEM, facts.render(week), SCHEMA)
        d = to_draft(reply.data, week)
    except Exception as exc:
        log.warning("weekly article: %s", exc)
        return Result("failed", detail=str(exc)[:300])
    args = {
        "slug": d.slug,
        "title": d.title,
        "summary": d.summary,
        "body": d.body,
        "start": week.start,
        "end": week.end,
        "tickers": d.tickers,
        "model": reply.model,
        "facts": json.dumps(week.record()),
        "tin": reply.input_tokens,
        "tout": reply.output_tokens,
    }
    if existing:
        conn.execute(
            "UPDATE blog_posts SET slug = %(slug)s, title = %(title)s, summary = %(summary)s,"
            " body = %(body)s, tickers = %(tickers)s, model = %(model)s, facts = %(facts)s,"
            " input_tokens = %(tin)s, output_tokens = %(tout)s, updated_at = now()"
            " WHERE post_id = %(id)s",
            {**args, "id": existing[0]},
        )
    else:
        conn.execute(
            "INSERT INTO blog_posts (slug, title, summary, body, week_start, week_end, tickers,"
            " model, facts, input_tokens, output_tokens) VALUES (%(slug)s, %(title)s,"
            " %(summary)s, %(body)s, %(start)s, %(end)s, %(tickers)s, %(model)s, %(facts)s,"
            " %(tin)s, %(tout)s)",
            args,
        )
    return Result(
        "written", d.slug, input_tokens=reply.input_tokens, output_tokens=reply.output_tokens
    )
