import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "../src/lib/db";

async function main() {
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) {
    console.log("no DATABASE_URL/POSTGRES_URL set, skipping migration");
    return;
  }
  const schema = readFileSync(join(__dirname, "..", "db", "schema.sql"), "utf8");
  await sql.unsafe(schema);
  console.log("schema applied");
  await sql.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
