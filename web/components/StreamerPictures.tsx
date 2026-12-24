import type { Account } from "@/lib/access";
import { picturesOf } from "@/lib/streamPictures";
import { myStreams } from "@/lib/streams";
import styles from "./StreamerPictures.module.css";

/**
 * A streamer's own pictures on each side of the page (SPEC §5.11), for the people who watch their
 * stream. Only the streamer's own screen gets them. The line under each says who added it, so a
 * streamer's sponsor doesn't pass for ours.
 */
export async function StreamerPictures({ account }: { account: Account | null }) {
  if (!account?.streamer || !account.showPictures) return null;
  const [pictures, channels] = await Promise.all([picturesOf(account.userId), myStreams(account.userId)]);
  if (!pictures?.length) return null;
  const by = channels[0]?.channel;
  return (
    <aside aria-label="Your stream pictures" data-testid="stream-pictures">
      {pictures.map((p) => (
        <figure key={p.side} className={styles[p.side]} data-testid={`stream-picture-${p.side}`}>
          <div className={styles.box} style={{ "--shape": p.width / p.height } as React.CSSProperties}>
            {/* A plain img: the file is already small, and next/image would need it public. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/stream-picture/${p.side}?v=${p.version}`} width={p.width} height={p.height}
              alt={`Your ${p.side} picture`} decoding="sync" className={styles.picture}
            />
            <figcaption className={styles.by}>Added by {by ?? "the streamer"}</figcaption>
          </div>
        </figure>
      ))}
    </aside>
  );
}
