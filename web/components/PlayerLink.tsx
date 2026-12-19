import Link from "next/link";

// A player's name on a board (SPEC §5.11): your own goes to your account page, anyone else's to
// their public profile.
export function PlayerLink({ name, playerNo, own }: { name: string; playerNo: number; own: boolean }) {
  return (
    <Link href={own ? "/account" : `/player/${playerNo}`} data-testid="player-name" className="player-link">
      {name}
    </Link>
  );
}
