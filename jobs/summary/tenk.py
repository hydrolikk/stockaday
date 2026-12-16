"""The "Item 1. Business" section of a 10-K (or "Item 4. Information on the Company" of a
20-F), as plain text: what the company says it does (SPEC §6.5)."""

from __future__ import annotations

import re
from html.parser import HTMLParser

MAX_CHARS = 12_000  # about 3,000 tokens: the opening of the section says what the company does

_BLOCK = {
    "p",
    "div",
    "br",
    "tr",
    "li",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "table",
    "section",
}
_SKIP = {"script", "style", "head", "title", "ix:header"}


class _Text(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip = 0  # depth inside elements whose text is not shown
        self.stack: list[bool] = []  # per open element: does it start a skipped region?

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        style = (dict(attrs).get("style") or "").replace(" ", "").lower()
        hidden = tag in _SKIP or "display:none" in style
        if tag in ("br", "img", "hr", "meta", "link", "input"):  # void elements
            if tag == "br":
                self.parts.append("\n")
            return
        self.stack.append(hidden)
        if hidden:
            self.skip += 1
        if tag in _BLOCK:
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("br", "img", "hr", "meta", "link", "input") or not self.stack:
            return
        if self.stack.pop():
            self.skip -= 1
        if tag in _BLOCK:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self.skip:
            self.parts.append(data)


def html_text(html: str) -> str:
    """Visible text with one line per block; runs of spaces collapsed."""
    p = _Text()
    p.feed(html)
    p.close()
    text = "".join(p.parts).replace("\xa0", " ")
    lines = (re.sub(r"[ \t\r\f\v]+", " ", line).strip() for line in text.split("\n"))
    return "\n".join(line for line in lines if line)


_SECTIONS = [
    # (start heading, end heading): 10-K Item 1 -> Item 1A; 20-F Item 4 -> Item 4A or 5.
    (r"item\s*1\s*\.?\s*[-–—:.]?\s*business\b", r"item\s*1a\s*\.?\s*[-–—:.]?\s*risk\s+factors"),
    (
        r"item\s*4\s*\.?\s*[-–—:.]?\s*information\s+on\s+the\s+company",
        r"item\s*(?:4a|5)\s*\.?\s*[-–—:.]?\s*(?:unresolved|operating)",
    ),
]


def business_section(text: str, max_chars: int = MAX_CHARS) -> str | None:
    """The longest stretch from a start heading to the next end heading (the table of contents
    also names both, a line apart), cut to `max_chars` at a line end. None if not found."""
    for start_re, end_re in _SECTIONS:
        starts = [m for m in re.finditer(start_re, text, re.I) if _at_line_start(text, m.start())]
        ends = [m.start() for m in re.finditer(end_re, text, re.I)]
        best: tuple[int, int] | None = None
        for s in starts:
            end = next((e for e in ends if e > s.end()), None)
            if end is None:
                continue
            if best is None or end - s.end() > best[1] - best[0]:
                best = (s.end(), end)
        if best and best[1] - best[0] > 500:
            body = text[best[0] : best[1]].lstrip(" .:-–—\n").strip()
            if len(body) > max_chars:
                cut = body.rfind("\n", 0, max_chars)
                body = body[: cut if cut > max_chars // 2 else max_chars].rstrip()
            return body
    return None


def _at_line_start(text: str, pos: int) -> bool:
    return pos == 0 or text[pos - 1] == "\n"
