-- Private leaderboards (SPEC §5.11). A player may own one; its members see the usual boards,
-- limited to them. Players join by accepting an invitation sent to their leaderboard name, or
-- through the board's join link (join_code). The owner is a member too. The website keeps the
-- limits (500 members a board, 10 boards of others a player) inside one transaction.

CREATE TABLE private_boards (
  board_id   bigserial PRIMARY KEY,
  owner_id   text NOT NULL UNIQUE REFERENCES app_users ON DELETE CASCADE, -- one board per player
  name       text NOT NULL CHECK (name ~ '^[A-Za-z0-9][A-Za-z0-9 _''.!&-]{1,38}[A-Za-z0-9!.]$'),
  join_code  text NOT NULL UNIQUE CHECK (join_code ~ '^[a-z2-9]{12}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE private_board_members (
  board_id  bigint NOT NULL REFERENCES private_boards ON DELETE CASCADE,
  user_id   text NOT NULL REFERENCES app_users ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);
CREATE INDEX private_board_members_user ON private_board_members (user_id);

-- Invitations waiting for an answer. Accepting or declining deletes the row.
CREATE TABLE private_board_invites (
  board_id   bigint NOT NULL REFERENCES private_boards ON DELETE CASCADE,
  user_id    text NOT NULL REFERENCES app_users ON DELETE CASCADE,
  invited_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);
CREATE INDEX private_board_invites_user ON private_board_invites (user_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON private_boards, private_board_members, private_board_invites TO web_app;
    GRANT USAGE ON SEQUENCE private_boards_board_id_seq TO web_app;
  END IF;
END $$;
