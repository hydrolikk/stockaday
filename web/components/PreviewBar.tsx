"use client";

import { useOptimistic, useTransition } from "react";
import { viewAs } from "@/app/admin/previewActions";
import { PREVIEWS, type Preview } from "@/lib/preview";
import { PageLink } from "./PageLink";
import styles from "./PreviewBar.module.css";

/** On every page while an admin sees the site as someone else (SPEC §5.6): switch, go to /admin, or stop. */
export function PreviewBar({ as }: { as: Preview }) {
  const [busy, start] = useTransition();
  const [shown, show] = useOptimistic(as);
  const change = (kind: Preview | null) => start(async () => {
    if (kind) show(kind);
    const form = new FormData();
    form.set("as", kind ?? "");
    await viewAs(form);
  });
  return (
    <aside className={styles.bar} aria-label="Site preview" aria-busy={busy} data-preview-bar data-testid="preview-bar">
      <label className={styles.pick}>
        <span>Viewing as</span>
        <select value={shown} disabled={busy} onChange={(e) => change(e.target.value as Preview)}>
          {PREVIEWS.map((p) => <option key={p.kind} value={p.kind}>{p.label}</option>)}
        </select>
      </label>
      <PageLink href="/admin" className={styles.link}>Admin</PageLink>
      <button type="button" className={styles.link} disabled={busy} onClick={() => change(null)}>Stop</button>
    </aside>
  );
}
