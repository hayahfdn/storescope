/**
 * Run the collection steps locally or from CI:  npm run collect [step ...]
 * In production the same steps run on Vercel Cron (see vercel.json).
 */
import { sql } from "../src/lib/db";
import { ORDER, runStep } from "../src/lib/collect/jobs";

async function main() {
  const only = process.argv.slice(2);
  for (const name of only.length ? only : ORDER) {
    const t = Date.now();
    const r = await runStep(name, 60 * 60 * 1000);
    console.log(`${r.ok ? "✓" : "✗"} ${name} (${((Date.now() - t) / 1000).toFixed(0)}s)`, JSON.stringify(r.ok ? r.stats : r.error));
  }
  await sql.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
