import postgres from "postgres";

const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

export const sql =
  globalForDb.sql ??
  postgres(process.env.DATABASE_URL ?? "postgres://ss:ss@localhost:5432/storescope", {
    max: Number(process.env.DB_POOL ?? 5),
    idle_timeout: 20,
    prepare: false, // required for Supabase's transaction pooler
    transform: { undefined: null },
  });

if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;
