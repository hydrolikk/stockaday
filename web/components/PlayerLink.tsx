import Link from "next/link";

// A player's name on a board (SPEC §5.11): your own goes to your account page, anyone else's to
// their public profile. A robot player's name carries a robot icon.
export function PlayerLink({ name, playerNo, own, bot = false }: { name: string; playerNo: number; own: boolean; bot?: boolean }) {
  return (
    <>
      <Link href={own ? "/account" : `/player/${playerNo}`} data-testid="player-name" className="player-link">
        {name}
      </Link>
      {bot && <BotIcon />}
    </>
  );
}

/** The robot icon, with "Robot player" for screen readers and on hover. */
export function BotIcon() {
  return (
    <span className="bot-icon" title="Robot player: votes at random" data-testid="bot-icon">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M11 2h2v3h4a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h4z" />
        <circle cx="9" cy="11" r="1.7" className="bot-eye" />
        <circle cx="15" cy="11" r="1.7" className="bot-eye" />
        <path d="M9 15.5h6" className="bot-mouth" />
        <path d="M1 10h2v5H1zM21 10h2v5h-2z" />
      </svg>
      <span className="visually-hidden">Robot player</span>
    </span>
  );
}
