import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown, SLUG_RE, parseBlocks, safeHref, slugify, wordCount } from "@/lib/markdown";

const html = (md: string) => renderToStaticMarkup(<Markdown source={md} />);

describe("blog Markdown (SPEC §5.7)", () => {
  it("splits headings, paragraphs and lists", () => {
    expect(parseBlocks("Intro line one\nline two\n\n## Picks\n- a\n- b\nAfter")).toEqual([
      { kind: "p", text: "Intro line one line two" },
      { kind: "h2", text: "Picks" },
      { kind: "ul", items: ["a", "b"] },
      { kind: "p", text: "After" },
    ]);
  });

  it("renders bold, italic and safe links", () => {
    expect(html("A **big** *move* in [Coca-Cola](/stock/KO) per [SEC](https://www.sec.gov/x)."))
      .toBe('<div><p>A <strong>big</strong> <em>move</em> in <a href="/stock/KO">Coca-Cola</a> per '
        + '<a href="https://www.sec.gov/x" rel="noopener noreferrer nofollow" target="_blank">SEC</a>.</p></div>');
  });

  it("never renders HTML or unsafe links", () => {
    const out = html('<script>alert(1)</script> [x](javascript:alert(1)) [y](//evil.example) [z](http://plain.example)');
    expect(out).not.toContain("<script");
    expect(out).toContain("&lt;script&gt;");
    expect(out).not.toContain("href");
    expect(safeHref("/\\evil")).toBeNull();
    expect(safeHref("/blog/a")).toBe("/blog/a");
  });

  it("counts words and makes slugs", () => {
    expect(wordCount("Two words [and a link](/stock/KO) — done.")).toBe(6);
    expect(slugify("Banks lead; miners slip — Week 50!")).toBe("banks-lead-miners-slip-week-50");
    expect(SLUG_RE.test("a-b-1")).toBe(true);
    expect(SLUG_RE.test("a--b")).toBe(false);
    expect(SLUG_RE.test("A-b")).toBe(false);
  });
});
