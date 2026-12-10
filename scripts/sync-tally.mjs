// Tally が公開した束（骨格 packages/tally/dist と数学の芯 packages/tally-math/dist）を vendor/ に取り込み、版と sha256 を tally.lock.json に固定する。
// Assure は使う側と同じ物（束）を確かめる。Tally の元（src）は読まない。
//   node scripts/sync-tally.mjs --from <tally のリポジトリの場所>   取り込んで lock を書く（Tally の CI はこれで作り直した束を入れる）
//   node scripts/sync-tally.mjs --check                            vendor/ が lock の指紋と同じか（違えば止める）
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const VENDOR = "vendor", LOCK = "tally.lock.json";
const files = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)])).sort();
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const digest = () => Object.fromEntries(files(VENDOR).map((f) => [relative(VENDOR, f), sha(f)]));

const i = process.argv.indexOf("--from");
if (i > 0) {
  const from = process.argv[i + 1];
  const dists = ["tally", "tally-math"].map((p) => [p, join(from, "packages", p, "dist")]);
  for (const [, d] of dists) if (!existsSync(d)) throw new Error(`${d} がない`);
  let commit = "（不明）";
  try { commit = execFileSync("git", ["-C", from, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch {}
  rmSync(VENDOR, { recursive: true, force: true });
  for (const [p, d] of dists) cpSync(d, join(VENDOR, p), { recursive: true });
  writeFileSync(LOCK, JSON.stringify({ repo: "Watanabe-Masao/tally", packages: dists.map(([p]) => p), commit, files: digest() }, null, 2) + "\n");
  console.log(`取り込んだ：tally ${commit.slice(0, 12)}（${Object.keys(digest()).length} ファイル）`);
} else if (process.argv.includes("--check")) {
  const want = JSON.parse(readFileSync(LOCK, "utf8")).files, have = digest();
  const bad = [...new Set([...Object.keys(want), ...Object.keys(have)])].filter((k) => want[k] !== have[k]);
  if (bad.length) { console.error(`✗ vendor/ が lock と違う：${bad.join(", ")}（手で直さない。--from で取り込む）`); process.exit(1); }
  console.log("✓ vendor/ は lock と同じ");
} else {
  console.error("--from <場所> か --check");
  process.exit(2);
}
