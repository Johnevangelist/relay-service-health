import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] || "dist";
mkdirSync(out, { recursive: true });
for (const file of ["app.js", "style.css", "service-usage.json"]) {
  copyFileSync(file, join(out, file));
}
copyFileSync("metrics.mjs", join(out, "metrics.js"));
const html = readFileSync("index.html", "utf8")
  .replace("<html ", "<html data-preview ")
  .replace("USAGE SNAPSHOT", "STATIC PREVIEW");
writeFileSync(join(out, "index.html"), html);
