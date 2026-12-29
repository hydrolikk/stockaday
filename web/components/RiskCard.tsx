import Link from "next/link";
import type { ReactNode } from "react";
import { SCORES_ABOUT, scoreUnavailable } from "@/lib/scores";
import a from "./AnalyticsSection.module.css";

// The pieces every card of "Risk and outlook" is made of (SPEC §6.7).

export function Card({ id, title, children, wide, level: Heading = "h3" }: {
  id: keyof typeof SCORES_ABOUT; title: string; children: ReactNode; wide?: boolean;
  level?: "h3" | "h4";
}) {
  return (
    <article className={`${a.card} ${wide ? a.wide : ""}`} aria-labelledby={`r-${id}`}
      data-testid={`risk-${id}`}>
      <Heading id={`r-${id}`} className={a.cardTitle}>{title}</Heading>
      {children}
      <p className={a.how}><Link href={SCORES_ABOUT[id]}>How is this calculated?</Link></p>
    </article>
  );
}

export function Figures({ items }: { items: { label: string; value: string; testId?: string }[] }) {
  return (
    <dl className={a.figures}>
      {items.map((it) => (
        <div key={it.label}>
          <dt>{it.label}</dt>
          <dd className="num" data-testid={it.testId}>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Na({ s }: { s: { status: string } | undefined }) {
  const text = scoreUnavailable(s);
  return text ? <p className={a.na}>{text}</p> : null;
}
