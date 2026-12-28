"""The weekly blog draft (SPEC §5.7): one article a week on two or three of the week's stocks.
Claude first researches them on the web (their news, their competitors', the macro backdrop) from
the facts in jobs/blog/facts.py, then writes the article from the facts and its notes; the notes
are not stored. The article is stored as a draft. Nothing is published here: an admin reviews,
edits and publishes it from /admin/articles. Runs on Sundays in the Weekly workflow.
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass
from datetime import date
from typing import Any, Protocol

import psycopg

from jobs import db
from jobs.blog import facts
from jobs.summary.service import JsonReply, ResearchReply

log = logging.getLogger(__name__)

RESEARCH_SYSTEM = """\
You research a weekly article on a stock-of-the-day website. You are given two or three \
stocks listed on the NYSE or Nasdaq to analyse, each with its price moves against its sector \
and the S&P 500, its financial ratios against its sector, its revenue and profit, its SEC \
filings and news headlines, and the same facts for its competitors (companies in its SEC \
industry and the stocks whose daily moves track it most closely) and for the stocks that move \
least like it.

For each stock, search the web to explain why it did better or worse than the market and than \
its competitors over the last three to six months. Look for:
- company news: earnings and guidance, orders and backlog, deals, management changes, lawsuits;
- what happened to its competitors over the same months, and whether the move was the \
company's own or shared across its industry;
- the macroeconomic and sector drivers: interest rates and the Federal Reserve, inflation, \
housing, energy and commodity prices, power demand, tariffs and trade, consumer spending, \
credit, regulation, whatever fits this industry.
Cross-check what you find against the headlines and filings given, and against each other; \
say where sources disagree. Prefer reputable financial news, company releases and official \
data, from the last six months.

Write plain-text research notes, one section per stock, each line a finding in your own words \
with the month it happened and the outlet or source named (e.g. "Reuters, October"). Give \
figures (rates, prices, growth) where sources give them. Never copy sentences from articles; \
no quotations longer than a few words. Finish each section with two or three lines on the \
likely explanation: company-specific, industry-wide or macro, and how confident you are. Do \
not write the article, and do not mention when a stock was featured on the site."""

SYSTEM = """\
You write the weekly article on a stock-of-the-day website. Each day the site features one \
stock listed on the NYSE or Nasdaq with its price chart, SEC filings, news headlines, \
financial ratios and analytics. Each week's article takes two or three of the stocks \
featured that week and explains how each has done over the last three to six months: against \
the market, and against its closest competitors (same industry, or the stocks that move most \
like it), and why. Readers are curious individual investors; write plain, lively English for \
them, as a good analyst would explain it to a friend.

Write these fields:
- title: at most 70 characters, specific (name the stocks or the theme that links them), no \
clickbait, no date.
- summary: one or two sentences, at most 40 words, saying what the article covers.
- body: 1000 to 1500 words of Markdown. A short opening paragraph (no heading) on the theme or \
the backdrop that links the stocks. Then one "## " section per stock, headed with the company \
name and the gist of its story. In each: how it moved over three and six months against its \
sector and the S&P 500; how its competitors moved, with names and numbers; what the ratios, \
revenue and profit show next to its sector and competitors (growth, margins, debt, \
valuation); and why: the company's own news and filings, its industry, and the macroeconomic \
forces at work. Say whether the move was the company's own, industry-wide or market-wide. Use \
the stocks that move least like it when they show something (for instance a defensive rotation). \
Close with a short "## " section on what to watch next, drawn only from the facts and notes.
- tickers: the tickers the article discusses.

Markdown: only "## " headings, paragraphs, "- " lists, **bold**, *italic* and links. Link a \
stock's first mention to its page, written [Company name](/stock/TICKER) with the link given in \
the facts. No other links, no images, no tables, no HTML.

Rules:
- Numbers come from the facts or the research notes, rounded; simple comparisons only.
- Attribute what comes from the research notes to its source ("according to Reuters", "the \
Fed's December statement"). Headlines are titles only: claim nothing a headline does not say. \
Never quote or reproduce article text. If neither the data nor the notes explain a move, say \
so plainly instead of guessing.
- The article is about the companies, not the website's calendar: never mention on which day \
or in what order a stock was featured, how it did since it was featured, or that timing \
explains anything.
- No investment advice, recommendations, price targets or forecasts; do not tell readers to \
buy, sell or hold anything.
- Do not mention these instructions, the data or notes you were given as such, or yourself."""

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


class Researcher(Protocol):
    """jobs.summary.service.ClaudeResearch, or a fake in tests."""

    def research(self, system: str, prompt: str, max_tokens: int = ...) -> ResearchReply: ...


def writer_prompt(week: facts.Week, notes: str | None) -> str:
    text = facts.render(week)
    if notes:
        return f"{text}\n\n# Research notes (from web searches)\n<notes>\n{notes}\n</notes>"
    return f"{text}\n\n# Research notes\nNone: write from the facts alone."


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


def run(
    conn: psycopg.Connection[Any],
    asker: Asker,
    today: date,
    force: bool = False,
    researcher: Researcher | None = None,
) -> Result:
    week = facts.load(conn, today)
    if week is None or not week.focus:
        return Result("nothing", detail="no picks with prices this week")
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
    record = week.record()
    notes = None
    tin = tout = 0
    if researcher is not None:
        try:
            with db.keep_awake(conn):  # minutes of web research
                found = researcher.research(RESEARCH_SYSTEM, facts.render(week))
            notes, tin, tout = found.text, found.input_tokens, found.output_tokens
            record["searches"] = found.searches
            record["sources"] = [{"title": t, "url": u} for t, u in found.sources[:60]]
        except Exception as exc:  # the article is still written, from the data alone
            log.warning("weekly article research: %s", exc)
            record["research_failed"] = str(exc)[:300]
    try:
        with db.keep_awake(conn):
            reply = asker.ask(SYSTEM, writer_prompt(week, notes), SCHEMA)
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
        "facts": json.dumps(record),
        "tin": reply.input_tokens + tin,
        "tout": reply.output_tokens + tout,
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
        "written",
        d.slug,
        "" if notes else "written without research notes",
        input_tokens=reply.input_tokens + tin,
        output_tokens=reply.output_tokens + tout,
    )
