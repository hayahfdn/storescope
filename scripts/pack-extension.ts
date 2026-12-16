// Zips the /extension folder into public/storescope-extension.zip so it can be downloaded from the app.
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";
import { zipSync } from "fflate";

const root = join(__dirname, "..", "extension");
const files: Record<string, Uint8Array> = {};
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files["storescope-extension/" + relative(root, p).split("\\").join("/")] = readFileSync(p);
  }
};
walk(root);
mkdirSync(join(__dirname, "..", "public"), { recursive: true });
writeFileSync(join(__dirname, "..", "public", "storescope-extension.zip"), zipSync(files, { level: 9 }));
console.log(`extension packed (${Object.keys(files).length} files)`);
