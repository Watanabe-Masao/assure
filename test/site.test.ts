// 照合の束（dist/assure-check.mjs）を、教材の CI と同じ使い方で確かめる（2026-12-11。案A）。
// 確かめる対象：教材の build が書く 4 つのファイル → 束を node で走らせる → 終了コードと報告。
// 想定する故障と見つけ方：
//   束がリポジトリの外で動かない（vendor を読みに行く）→ 束だけを一時のフォルダーに写して走らせる
//   一致しない印・定義の本の誤り・上限を超えた印の無い数で止まらない → 終了コード 1 と報告の中身
//   入力を読めないのに通る → 終了コード 2
//   data_args（同じ定義を別のデータに当てる）・「求められない」の扱いの誤り → 期待した報告と比べる
//   印の無い数の数え方（番号・日付・ID を数える／場面の数を数えない）→ 決まりの見本の文で数える
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import book from "../consumers/stats2/definitions.json";
import data from "../consumers/stats2/data.json";
import { render } from "../consumers/stats2/render";
import type { Book } from "../src/bind";
import { countUnmarked, parseMarks } from "../src/check";

const SRC = readFileSync(join(__dirname, "..", "consumers", "stats2", "pages", "CH-06-s-chain.src.md"), "utf8");
const page = render(SRC, book as unknown as Book, data.values);
const PAGE = "CH-06-s-chain";
const marks: { page: string; def?: string; data?: string; fmt?: string; text: string }[] = parseMarks(page).map((m) => ({ page: PAGE, ...(m.kind === "def" ? { def: m.id } : { data: m.id }), ...(m.fmt ? { fmt: m.fmt } : {}), text: m.text }));

// 束だけを、リポジトリの外の一時のフォルダーに写して走らせる（教材が写して使うのと同じ）
const bin = join(mkdtempSync(join(tmpdir(), "assure-check-bin-")), "assure-check.mjs");
copyFileSync(join(__dirname, "..", "dist", "assure-check.mjs"), bin);

function run(over: { definitions?: unknown; data?: unknown; marks?: unknown; texts?: unknown; limits?: unknown; raw?: Record<string, string> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "assure-site-"));
  const files: Record<string, unknown> = { definitions: book, data: data.values, marks, texts: [{ page: PAGE, text: page }], ...over };
  for (const k of ["definitions", "data", "marks", "texts"]) writeFileSync(join(dir, `${k}.json`), over.raw?.[k] ?? JSON.stringify(files[k]));
  const args = [bin, "--dir", dir, "--json", join(dir, "report.json")];
  if (over.limits) {
    writeFileSync(join(dir, "limits.json"), JSON.stringify(over.limits));
    args.push("--limits", join(dir, "limits.json"));
  }
  let code = 0, out = "";
  try {
    out = execFileSync("node", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    const x = e as { status: number; stdout: string; stderr: string };
    code = x.status;
    out = x.stdout + x.stderr;
  }
  let report: any;
  try {
    report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
  } catch {
    report = undefined;
  }
  return { code, out, report };
}

describe("照合の束：教材の CI と同じ使い方", () => {
  it("第 6 章の写しは全部一致して 0 で終わる", () => {
    const r = run();
    expect(r.code, r.out).toBe(0);
    expect(r.report.summary.marks).toBe(marks.length);
    expect(r.report.summary.matched).toBe(marks.length);
    expect(r.report.unmarked[0].page).toBe(PAGE);
  });
  it("一致しない印は、どこで・期待と実際を出して 1 で終わる", () => {
    const bad = marks.map((m) => (m.def === "stats2:ch06-change-1-3" && m.fmt === "pct:1" ? { ...m, text: "15.0" } : m));
    const r = run({ marks: bad });
    expect(r.code).toBe(1);
    expect(r.report.mismatches).toEqual([{ page: PAGE, id: "stats2:ch06-change-1-3", fmt: "pct:1", expected: "12.5", actual: "15.0", why: "ページの文字が定義どおりでない" }]);
    expect(r.out).toContain("✗ CH-06-s-chain stats2:ch06-change-1-3|pct:1：ページ 15.0 ／ 照合 12.5");
  });
  it("定義の本の誤り（恒等式）で 1 で終わる", () => {
    const wrong = JSON.parse(JSON.stringify(book));
    wrong.definitions.find((x: { id: string }) => x.id === "stats2:ch06-change-1-3").expr.args.reverse();
    const r = run({ definitions: wrong, marks: [] });
    expect(r.code).toBe(1);
    expect(r.report.book.some((x: { kind: string }) => x.kind === "恒等式")).toBe(true);
  });
  it("印の無い数が上限を超えたら 1、上限以内なら 0", () => {
    const n = countUnmarked(page).length;
    expect(run({ limits: { [PAGE]: n } }).code).toBe(0);
    const over = run({ limits: { [PAGE]: n - 1 } });
    expect(over.code).toBe(1);
    expect(over.out).toContain(`印の無い数 ${n}（上限 ${n - 1}）`);
  });
  it("入力を読めなければ 2", () => {
    expect(run({ raw: { data: "{壊れた" } }).code).toBe(2);
  });
  it("data_args で同じ定義を別のデータに当て、求められない印は理由付きで数える", () => {
    const extra = { ...data.values, a1: "200", a2: "250", a3: "225", z: "0" };
    const ms = [
      { page: "X", def: "stats2:ch06-change-1-2", fmt: "pct:1", data_args: { week1: "a1", week2: "a2" }, text: "25.0" },
      { page: "X", def: "stats2:ch06-change-1-2", fmt: "pct:1", data_args: { week1: "z" }, text: "—", refused: "0 で割る" },
      { page: "X", def: "stats2:ch06-change-1-2", fmt: "pct:1", data_args: { week1: "nope" }, text: "25.0" },
    ];
    const r = run({ data: extra, marks: ms, texts: [] });
    expect(r.report.summary.matched).toBe(2);
    expect(r.report.refused).toHaveLength(1);
    expect(r.report.refused[0].why).toMatch(/求められない/);
    expect(r.report.mismatches.map((x: { why: string }) => x.why)).toEqual([expect.stringMatching(/元のデータ nope が無い/)]);
    expect(r.code).toBe(1);
  });
});

describe("印の無い数の数え方（決まりの見本）", () => {
  const nums = (s: string) => countUnmarked(s).map((u) => u.text);
  it("番号・日付・時刻・ID・見出し・コード・箇条書きの番号は数えない", () => {
    const s = [
      "# 6.4 増減を重ねる",
      "<h3>7.2 平均</h3>",
      "第6章と6.4節、§7.2、8章を見る。",
      "2026年12月11日、2026-12-11、12月、12:30 に。",
      "U04 と CH-06 と #792 と TERM-12。`x = 3`。<code>y = 5</code>",
      "1. 最初の項目",
      '<svg width="380"><text x="12">',
    ].join("\n");
    expect(nums(s)).toEqual([]);
  });
  it("裸の節の参照・場面の数・桁区切り・小数・全角は数える（迷う物は数える）", () => {
    expect(nums("7.2を見る。20日の売上は3,000円で、平均は１２．５。")).toEqual(["7.2", "20", "3,000", "１２．５"]);
  });
});
