import { formatDate } from "@/lib/format";
import { wordCount } from "@/lib/markdown";

export function postMeta(iso: string | null, body: string): string {
  const minutes = Math.max(1, Math.round(wordCount(body) / 220));
  return `${iso ? formatDate(iso.slice(0, 10)) : "Not published"} · ${minutes} min read`;
}
