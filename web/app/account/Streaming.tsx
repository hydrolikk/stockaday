import { StreamIcons } from "@/components/StreamIcons";
import { LINK_ERRORS, PLATFORMS, PLATFORM_LABEL, type Platform, type StreamLink, channelUrl } from "@/lib/streamRules";
import { disconnectStream } from "./actions";
import styles from "./account.module.css";

// Linking a Twitch or Kick channel (SPEC §5.11). The player signs in to the platform, which
// proves the channel is theirs; its icon then shows next to their name on the leaderboard.
export function Streaming({ links, enabled, result, name, plan }: {
  links: StreamLink[]; enabled: Platform[]; result: string | undefined; name: string;
  plan: boolean; // on the Streamer plan
}) {
  const shown = PLATFORMS.filter((p) => enabled.includes(p) || links.some((l) => l.platform === p));
  if (!shown.length) return null;
  const linked = result?.startsWith("linked-") ? result.slice(7) : null;
  const flash = linked
    ? `Your ${PLATFORM_LABEL[linked as Platform] ?? ""} channel is linked.`
    : result === "unlinked" ? "The channel is unlinked." : null;
  const error = result ? LINK_ERRORS[result] : undefined;
  return (
    <section className="open-section" id="streaming" aria-labelledby="streaming-heading">
      <h2 id="streaming-heading" className="section-title">
        Streaming <StreamIcons links={links} name={name} />
      </h2>
      <p className={styles.hint}>
        Link your Twitch or Kick channel to show its icon next to your name on the leaderboard and
        your profile. You sign in to the platform to prove the channel is yours; we keep only the
        channel name.
      </p>
      {plan && (
        <p className={styles.hint} data-testid="streamer-plan">
          You are on the <strong>Streamer</strong> plan: everything members have, free. It ends if you
          unlink {links.length > 1 ? "both channels" : "your channel"}, and your stream pictures are
          deleted.
        </p>
      )}
      {flash && <p className={styles.saved} role="status" data-testid="stream-flash">{flash}</p>}
      {error && <p className={styles.formError} role="alert" data-testid="stream-flash">{error}</p>}
      <ul className={styles.streams}>
        {shown.map((p) => {
          const link = links.find((l) => l.platform === p);
          return (
            <li key={p} data-testid={`stream-row-${p}`}>
              <span className={styles.streamName}>{PLATFORM_LABEL[p]}</span>
              {link ? (
                <>
                  <a href={channelUrl(link)} target="_blank" rel="nofollow noopener noreferrer" className={styles.streamChannel}>
                    {link.channel}
                  </a>
                  <form action={disconnectStream}>
                    <input type="hidden" name="platform" value={p} />
                    <button type="submit" className={styles.secondary}>Unlink</button>
                  </form>
                </>
              ) : (
                <>
                  <span className="muted">Not linked</span>
                  {/* A plain link: the route redirects to the platform's sign-in page. */}
                  <a href={`/api/stream/${p}/connect`} className={styles.secondary} data-testid={`connect-${p}`}>
                    Link {PLATFORM_LABEL[p]}
                  </a>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
