"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { blockPlayerAction } from "@/app/player/[no]/actions";
import { MAX_JOINED, MAX_MEMBERS } from "@/lib/boardRules";
import type { BoardSummary, MyBoards } from "@/lib/privateBoards";
import {
  type BoardReply, acceptInviteAction, cancelInviteAction, createBoardAction, declineInviteAction,
  deleteBoardAction, inviteAction, leaveBoardAction, removeMemberAction, renameBoardAction, resetLinkAction,
} from "./boardActions";
import styles from "./account.module.css";

// Private leaderboards on the account page (SPEC §5.11): invitations to answer, the player's own
// board (create, invite, join link, members) and the boards they are in. The scores are on the
// leaderboard page (?b=<id>).

const start: BoardReply = { ok: true, message: "" };

function Reply({ r }: { r: BoardReply }) {
  if (!r.message) return null;
  return <p className={r.ok ? styles.saved : styles.formError} role={r.ok ? "status" : "alert"}>{r.message}</p>;
}

const boardLink = (id: number) => `/leaderboard?b=${id}`;
const people = (n: number) => `${n} ${n === 1 ? "member" : "members"}`;

function InviteRow({ b }: { b: BoardSummary }) {
  const [reply, accept, pending] = useActionState(acceptInviteAction, start);
  const [blockReply, block] = useActionState(blockPlayerAction, { message: "" });
  return (
    <li className={styles.boardRow} data-testid="board-invite">
      <div>
        <strong>{b.name}</strong>
        <span className={styles.hint}> by {b.owner} · {people(b.members)}</span>
        <Reply r={reply} />
        <Reply r={{ ok: false, message: blockReply.message }} />
      </div>
      <div className={styles.rowActions}>
        <form action={accept}>
          <input type="hidden" name="board" value={b.id} />
          <button type="submit" className={styles.primary} disabled={pending}>Accept</button>
        </form>
        <form action={declineInviteAction}>
          <input type="hidden" name="board" value={b.id} />
          <button type="submit" className={styles.secondary}>Decline</button>
        </form>
        <form
          action={block}
          onSubmit={(e) => { if (!confirm(`Block ${b.owner}? You no longer see them or their invitations. They are not told.`)) e.preventDefault(); }}
        >
          <input type="hidden" name="player" value={b.ownerNo} />
          <button type="submit" className={styles.linkButton} aria-label={`Block ${b.owner}`}>Block</button>
        </form>
      </div>
    </li>
  );
}

function CreateForm() {
  const [reply, action, pending] = useActionState(createBoardAction, start);
  return (
    <form action={action} className={styles.boardForm} data-testid="create-board">
      <label htmlFor="board-name">Create your private leaderboard</label>
      <p className={styles.hint}>
        For you and up to {MAX_MEMBERS - 1} others: your stream, your friends, your club. 3 to 40
        characters. Only its members see it.
      </p>
      <div className={styles.nicknameRow}>
        <input id="board-name" name="name" maxLength={40} className={styles.textInput} placeholder="My stream's calls" />
        <button type="submit" className={styles.primary} disabled={pending}>Create</button>
      </div>
      <Reply r={reply} />
    </form>
  );
}

function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={styles.nicknameRow}>
      <input readOnly value={url} aria-label="Join link" className={styles.textInput} data-testid="join-link"
        onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button" className={styles.secondary}
        onClick={async () => {
          try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
          catch { /* clipboard blocked: the field can still be copied by hand */ }
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function OwnedBoardCard({ board, origin }: { board: NonNullable<MyBoards["owned"]>; origin: string }) {
  const [renameReply, rename, renaming] = useActionState(renameBoardAction, start);
  const [inviteReply, invite, inviting] = useActionState(inviteAction, start);
  const url = `${origin}/leaderboard/join/${board.joinCode}`;
  return (
    <div data-testid="owned-board">
      <div className={styles.boardHead}>
        <div>
          <p className={styles.boardName}>{board.name}</p>
          <p className={styles.hint}>{board.members.length} of {MAX_MEMBERS} members</p>
        </div>
        <Link href={boardLink(board.id)} className={styles.secondary}>See the scores</Link>
      </div>

      <form action={invite} className={styles.boardForm} data-testid="invite-form">
        <label htmlFor="invite-player">Invite a player</label>
        <p className={styles.hint}>Their leaderboard name, as on the leaderboard. They accept on their account page.</p>
        <div className={styles.nicknameRow}>
          <input id="invite-player" name="player" maxLength={40} className={styles.textInput} placeholder="Leaderboard name" />
          <button type="submit" className={styles.secondary} disabled={inviting}>Invite</button>
        </div>
        <Reply r={inviteReply} />
      </form>

      <div className={styles.boardForm}>
        <p className={styles.label}>Join link</p>
        <p className={styles.hint}>Anyone signed in who opens it can join. Share it in your chat; reset it to stop old copies working.</p>
        <CopyLink url={url} />
        <form action={resetLinkAction}>
          <button type="submit" className={styles.linkButton}>Reset the link</button>
        </form>
      </div>

      {board.pending.length > 0 && (
        <div className={styles.boardForm}>
          <p className={styles.label}>Invitations waiting ({board.pending.length})</p>
          <ul className={styles.boardList} data-testid="pending-invites">
            {board.pending.map((p) => (
              <li key={p.userId} className={styles.boardRow}>
                <span>{p.name}</span>
                <form action={cancelInviteAction}>
                  <input type="hidden" name="user" value={p.userId} />
                  <button type="submit" className={styles.linkButton}>Cancel</button>
                </form>
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className={styles.boardForm} data-testid="members">
        <summary className={styles.label}>Members ({board.members.length})</summary>
        <ul className={styles.boardList}>
          {board.members.map((m) => (
            <li key={m.userId} className={styles.boardRow}>
              <span>{m.name}{m.owner && <span className={styles.hint}> (you)</span>}</span>
              {!m.owner && (
                <form action={removeMemberAction}>
                  <input type="hidden" name="user" value={m.userId} />
                  <button type="submit" className={styles.linkButton}>Remove</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </details>

      <details className={styles.boardForm}>
        <summary className={styles.label}>Rename or delete</summary>
        <form action={rename} className={styles.nicknameRow} style={{ marginTop: 8 }}>
          <input name="name" aria-label="New name" defaultValue={board.name} maxLength={40} className={styles.textInput} />
          <button type="submit" className={styles.secondary} disabled={renaming}>Rename</button>
        </form>
        <Reply r={renameReply} />
        <form
          action={deleteBoardAction} style={{ marginTop: 12 }}
          onSubmit={(e) => { if (!confirm(`Delete "${board.name}"? Its members and invitations go too.`)) e.preventDefault(); }}
        >
          <button type="submit" className={styles.danger}>Delete this leaderboard</button>
        </form>
      </details>
    </div>
  );
}

export function PrivateBoards({ boards, origin }: { boards: MyBoards; origin: string }) {
  return (
    <section className="open-section" id="private-leaderboards" aria-labelledby="boards-heading" data-testid="private-boards">
      <h2 id="boards-heading" className="section-title">Private leaderboards</h2>

      {boards.invites.length > 0 && (
        <div className={styles.boardForm} data-testid="invites">
          <p className={styles.label}>Invitations</p>
          <ul className={styles.boardList}>{boards.invites.map((b) => <InviteRow key={b.id} b={b} />)}</ul>
        </div>
      )}

      {boards.owned ? <OwnedBoardCard board={boards.owned} origin={origin} /> : <CreateForm />}

      <div className={styles.boardForm} data-testid="joined-boards">
        <p className={styles.label}>Leaderboards you are in ({boards.joined.length} of {MAX_JOINED})</p>
        {boards.joined.length === 0 ? (
          <p className={styles.hint}>None yet. Accept an invitation, or open a join link someone shared.</p>
        ) : (
          <ul className={styles.boardList}>
            {boards.joined.map((b) => (
              <li key={b.id} className={styles.boardRow} data-testid="joined-board">
                <div>
                  <Link href={boardLink(b.id)}><strong>{b.name}</strong></Link>
                  <span className={styles.hint}> by {b.owner} · {people(b.members)}</span>
                </div>
                <form
                  action={leaveBoardAction}
                  onSubmit={(e) => { if (!confirm(`Leave "${b.name}"?`)) e.preventDefault(); }}
                >
                  <input type="hidden" name="board" value={b.id} />
                  <button type="submit" className={styles.linkButton}>Leave</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
