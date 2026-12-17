import Link from "next/link";
import type { ReactNode } from "react";

// The Markdown subset blog articles use (SPEC §5.7): "## " headings, paragraphs, "- " lists,
// **bold**, *italic* and links. Rendered as React elements, never as raw HTML, so an article can
// hold no script. Links go to our own pages or to https addresses; anything else stays text.

export type Block =
  | { kind: "h2"; text: string }
  | { kind: "p"; text: string }
  | { kind: "ul"; items: string[] };

export function parseBlocks(md: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: string[] | null = null;
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", text: para.join(" ") });
    if (list) blocks.push({ kind: "ul", items: list });
    para = [];
    list = null;
  };
  for (const raw of md.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    if (h) { flush(); blocks.push({ kind: "h2", text: h[1].trim() }); continue; }
    const li = /^[-*]\s+(.*)$/.exec(line);
    if (li) {
      if (para.length) { blocks.push({ kind: "p", text: para.join(" ") }); para = []; }
      (list ??= []).push(li[1]);
      continue;
    }
    if (list) { blocks.push({ kind: "ul", items: list }); list = null; }
    para.push(line);
  }
  flush();
  return blocks;
}

/** Our own pages ("/stock/KO", not "//evil") or an https address. */
export function safeHref(href: string): string | null {
  if (href.startsWith("/") && !href.startsWith("//") && !href.startsWith("/\\")) return href;
  return /^https:\/\/[^\s]+$/.test(href) ? href : null;
}

const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

export function renderInline(text: string, keyPrefix = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${keyPrefix}-${n++}`;
    if (m[1] !== undefined) out.push(<strong key={key}>{renderInline(m[1], key)}</strong>);
    else if (m[2] !== undefined) out.push(<em key={key}>{renderInline(m[2], key)}</em>);
    else {
      const href = safeHref(m[4]);
      if (!href) out.push(m[3]);
      else if (href.startsWith("/")) out.push(<Link key={key} href={href}>{m[3]}</Link>);
      else out.push(<a key={key} href={href} rel="noopener noreferrer nofollow" target="_blank">{m[3]}</a>);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source, className }: { source: string; className?: string }) {
  return (
    <div className={className}>
      {parseBlocks(source).map((b, i) => {
        const k = `b${i}`;
        if (b.kind === "h2") return <h2 key={k}>{renderInline(b.text, k)}</h2>;
        if (b.kind === "ul") {
          return <ul key={k}>{b.items.map((it, j) => <li key={j}>{renderInline(it, `${k}-${j}`)}</li>)}</ul>;
        }
        return <p key={k}>{renderInline(b.text, k)}</p>;
      })}
    </div>
  );
}

/** Words in an article, for the reading time. */
export function wordCount(md: string): number {
  return md.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").split(/\s+/).filter((w) => /\w/.test(w)).length;
}

/** A URL slug: lowercase words joined by hyphens (the database checks the same shape). */
export function slugify(text: string, max = 80): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "");
}

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
