"use client";

import { useRef } from "react";
import { PageLink } from "@/components/PageLink";
import { useLoadingTarget } from "@/components/pageLoad";
import menu from "@/components/SectionMenu.module.css";
import { useStrip } from "@/components/useStrip";
import { pathOf } from "@/lib/placeholder";

/** A category page's menu: the main page's section menu, leading to the other categories' pages. */
export function CategoryMenu({ categories, current }: { categories: { slug: string; name: string }[]; current: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const target = useLoadingTarget();
  const links = [{ href: "/lifestyle", label: "All" }, ...categories.map((c) => ({ href: `/lifestyle/${c.slug}`, label: c.name }))];
  const here = `/lifestyle/${current}`;
  // The bar moves at the click, before the page arrives, like the header's.
  const to = target === null ? here : pathOf(target);
  const marked = links.some((l) => l.href === to) ? to : here;
  useStrip(strip, marked);
  return (
    <nav className={menu.menu} aria-label="Categories" data-section-menu data-testid="category-menu">
      <div ref={strip} className={menu.sections}>
        {links.map((l) => (
          <PageLink
            key={l.href} href={l.href} className={menu.link}
            aria-current={l.href === here ? "page" : undefined} data-marked={l.href === marked || undefined}
          >
            {l.label}
          </PageLink>
        ))}
      </div>
    </nav>
  );
}
