import "server-only";
import postgres from "postgres";

// The website's only write path (SPEC §5.6): the web_app role, which may touch the account
// tables and nothing else. Market data is read through lib/db.ts (web_ro).
const g = globalThis as unknown as { accountsSql?: postgres.Sql };

function connect(): postgres.Sql {
  const url = process.env.ACCOUNTS_DATABASE_URL;
  if (!url) throw new Error("ACCOUNTS_DATABASE_URL is not set (see .env.example)");
  return postgres(url, { max: 3, idle_timeout: 20, prepare: false });
}

export function accountsSql(): postgres.Sql {
  g.accountsSql ??= connect();
  return g.accountsSql;
}
