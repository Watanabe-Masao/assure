// アプリが使う束を作る：dist/assure-bind.mjs（結び付け。Tally の束を中に含む）と、型の宣言。
// アプリ（math-lab・教材の build など）は、この 1 つのファイルを版と sha256 を固定して取り込み、Tally には直接触れない。
// 照合（src/check.ts）は束に入れない（照合は CI で走る外の確かめで、アプリの通り道に置かない）。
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
  execFileSync("npx", ["tsc", "src/bind.ts", "--declaration", "--emitDeclarationOnly", "--target", "ES2022", "--module", "ESNext", "--moduleResolution", "Bundler", "--skipLibCheck", "--strict", "--outDir", join(out, "types", "src")], { stdio: "inherit" });
  for (const f of files("vendor")) if (/\.d\.m?ts$/.test(f)) { mkdirSync(join(out, "types", relative(".", f), ".."), { recursive: true }); cpSync(f, join(out, "types", relative(".", f))); }
  writeFileSync(join(out, "assure-bind.d.mts"), HEAD + 'export * from "./types/src/bind";\n');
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
    console.log(`dist/assure-bind.mjs ${readFileSync("dist/assure-bind.mjs", "utf8").length} 字`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
