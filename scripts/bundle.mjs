// アプリが使う束を作る：dist/assure-bind.mjs（結び付け。Tally の束を中に含む）と、型の宣言。
// アプリ（math-lab・教材の build など）は、このファイルを版と sha256 を固定して取り込み、Tally には直接触れない。
// 照合は別の束 dist/assure-check.mjs（src/site.ts。CI で node から走らせる外の確かめ）。結び付けの束には入れず、照合の束は結び付けのコードを含まない。
//   node scripts/bundle.mjs          作り直して書く
//   node scripts/bundle.mjs --check  今の元から作った束が、コミットした束と同じか
import { build } from "rolldown";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const check = process.argv.includes("--check");
const HEAD = "// 生成物：src/bind.ts（と vendor の Tally）から scripts/bundle.mjs で作る。手で直さない（npm run bundle）\n";
const files = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
const out = mkdtempSync(join(tmpdir(), "assure-"));
try {
  const r = await build({ input: "src/bind.ts", output: { format: "esm" }, write: false, logLevel: "silent" });
  writeFileSync(join(out, "assure-bind.mjs"), HEAD + r.output[0].code);
  const c = await build({ input: "src/site.ts", platform: "node", output: { format: "esm" }, write: false, logLevel: "silent" });
  if (/function bind\(|function show\(/.test(c.output[0].code)) throw new Error("照合の束に結び付けのコードが入った");
  writeFileSync(join(out, "assure-check.mjs"), HEAD.replace("src/bind.ts", "src/site.ts・src/check.ts") + c.output[0].code);
  execFileSync("npx", ["tsc", "src/bind.ts", "src/site.ts", "--declaration", "--emitDeclarationOnly", "--target", "ES2022", "--module", "ESNext", "--moduleResolution", "Bundler", "--skipLibCheck", "--strict", "--types", "node", "--outDir", join(out, "types", "src")], { stdio: "inherit" });
  for (const f of files("vendor")) if (/\.d\.m?ts$/.test(f)) { mkdirSync(join(out, "types", relative(".", f), ".."), { recursive: true }); cpSync(f, join(out, "types", relative(".", f))); }
  writeFileSync(join(out, "assure-bind.d.mts"), HEAD + 'export * from "./types/src/bind";\n');
  writeFileSync(join(out, "assure-check.d.mts"), HEAD.replace("src/bind.ts", "src/site.ts・src/check.ts") + 'export * from "./types/src/site";\n');
  let bad = 0;
  if (check) {
    for (const f of files(out)) {
      const have = join("dist", relative(out, f));
      if (!existsSync(have) || readFileSync(have, "utf8") !== readFileSync(f, "utf8")) { console.error(`✗ ${have} が元と違う（npm run bundle）`); bad++; }
    }
    if (bad) process.exit(1);
    console.log("✓ 束は元と同じ");
  } else {
    rmSync("dist", { recursive: true, force: true });
    cpSync(out, "dist", { recursive: true });
    console.log(`dist/assure-bind.mjs ${readFileSync("dist/assure-bind.mjs", "utf8").length} 字・dist/assure-check.mjs ${readFileSync("dist/assure-check.mjs", "utf8").length} 字`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
