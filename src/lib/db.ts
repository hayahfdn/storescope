import postgres from "postgres";

const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

/**
 * DATABASE_URL, or POSTGRES_URL as set by the Supabase ↔ Vercel integration.
 * Extra query params some providers append (e.g. `supa=...`) are stripped so Postgres doesn't reject them.
 */
function connectionString(): string {
  const raw = process.env.DATABASE_URL || process.env.POSTGRES_URL || "postgres://ss:ss@localhost:5432/storescope";
  const url = new URL(raw);
  for (const k of [...url.searchParams.keys()]) if (k !== "sslmode") url.searchParams.delete(k);
  return url.toString();
}

const cs = connectionString();
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(cs);

export const sql =
  globalForDb.sql ??
  postgres(cs, {
    max: Number(process.env.DB_POOL ?? 5),
    idle_timeout: 20,
    prepare: false, // required for Supabase's transaction pooler
    onnotice: () => {},
    ssl: local ? false : "require",
    transform: { undefined: null },
  });

if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;
