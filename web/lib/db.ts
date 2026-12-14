import "server-only";
import postgres from "postgres";

// The website reads with the read-only role (SPEC §3). It never writes.
const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

function connect(): postgres.Sql {
  const url = process.env.WEB_DATABASE_URL;
  if (!url) throw new Error("WEB_DATABASE_URL is not set (see .env.example)");
  return postgres(url, { max: 5, idle_timeout: 20, prepare: false });
}

export const sql: postgres.Sql = globalForDb.sql ?? connect();
if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;
