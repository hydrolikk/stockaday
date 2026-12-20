import { PLATFORM_LABEL, type Platform, type StreamLink, channelUrl } from "@/lib/streamRules";

// A player's Twitch or Kick channel (SPEC §5.11): a small icon next to their name that opens the
// channel in a new tab. Only channels the player proved theirs by signing in are shown.

const GLYPH: Record<Platform, React.ReactNode> = {
  // The chat bubble with two bars, in Twitch purple.
  twitch: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#9146ff" d="M5 2 2 5.5V20h4.5v3l3-3H13l7-7V2zm13 10-3 3h-3.5l-2.5 2.5V15H6V4h12z" />
      <path fill="#9146ff" d="M14.5 6.5h2v5h-2zM9.5 6.5h2v5h-2z" />
    </svg>
  ),
  // The blocky K, in Kick green.
  kick: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#0b0e0f" />
      <path fill="#53fc18" d="M5 4h4.5v4.5H12V6h2.5V3.5H19V8h-2.5v3H14v2h2.5v3H19v4.5h-4.5V18H12v-2.5H9.5V20H5z" />
    </svg>
  ),
};

export function StreamIcons({ links, name }: { links: StreamLink[] | undefined; name: string }) {
  if (!links?.length) return null;
  return (
    <span className="stream-icons">
      {links.map((l) => (
        <a
          key={l.platform} href={channelUrl(l)} target="_blank" rel="nofollow noopener noreferrer"
          className="stream-icon" data-testid={`stream-${l.platform}`}
          title={`${name} on ${PLATFORM_LABEL[l.platform]}: ${l.channel}`}
          aria-label={`${PLATFORM_LABEL[l.platform]} channel ${l.channel}`}
        >
          {GLYPH[l.platform]}
        </a>
      ))}
    </span>
  );
}
