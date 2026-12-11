// 照合の束（dist/assure-check.mjs）を、教材の CI と同じ使い方で確かめる（2026-12-11。案A。実装のレビュー T-50〜55 を受けて作り直した）。
// 確かめる対象：教材の build が書くもの（定義の本・元のデータ・本文）→ 束を node で走らせる → 終了コードと報告。
// 想定する故障と見つけ方：
//   束がリポジトリの外で動かない（vendor を読みに行く）→ 束だけを一時のフォルダーに写して走らせる
//   本文でなく別の一覧の文字を比べる（T-50）→ 本文の印の文字を変えると止まるか
//   確かめる物が無くても通る（T-51）→ 本文が無い・印が無い・上限の表に無い節・古い marks.json
//   同じ理由で断った「求められない」を一致にする（T-52）→ 定義が無い ID・決めていない状態で止まるか、決めた状態だけ通るか
//   自分で書いた例で段 3（T-53）→ 出どころの種類で段が変わるか
//   半角の - の後ろの数を落とす（T-54）、並びの 1 つに印を付けられない（T-55）
// 入力の見本は、レビューが「照合 OK になる」と示したものをそのまま使う（レビューの 6 章の表）。
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import book from "../consumers/stats2/definitions.json";
import data from "../consumers/stats2/data.json";
import { render } from "../consumers/stats2/render";
import type { Book } from "../src/bind";
import { countUnmarked } from "../src/check";

const SRC = readFileSync(join(__dirname, "..", "consumers", "stats2", "pages", "CH-06-s-chain.src.md"), "utf8");
const page = render(SRC, book as unknown as Book, data.values);
const PAGE = "CH-06-s-chain";
const N = countUnmarked(page).length;

// 束だけを、リポジトリの外の一時のフォルダーに写して走らせる（教材が写して使うのと同じ）
const bin = join(mkdtempSync(join(tmpdir(), "assure-check-bin-")), "assure-check.mjs");
copyFileSync(join(__dirname, "..", "dist", "assure-check.mjs"), bin);

type Over = { definitions?: unknown; data?: unknown; texts?: unknown; limits?: unknown; raw?: Record<string, string>; html?: Record<string, string>; noTexts?: boolean };
function run(over: Over = {}) {
  const dir = mkdtempSync(join(tmpdir(), "assure-site-"));
  const files: Record<string, unknown> = { definitions: book, data: data.values, texts: [{ page: PAGE, text: page }], ...over };
  for (const k of ["definitions", "data", "texts"]) {
    if (k === "texts" && (over.noTexts || over.html)) continue;
    writeFileSync(join(dir, `${k}.json`), over.raw?.[k] ?? JSON.stringify(files[k]));
  }
  if (over.raw?.marks) writeFileSync(join(dir, "marks.json"), over.raw.marks);
  const args = [bin, "--dir", dir, "--json", join(dir, "report.json"), "--limits", join(dir, "limits.json")];
  writeFileSync(join(dir, "limits.json"), JSON.stringify(over.limits ?? { [PAGE]: N }));
  if (over.html) {
    const h = join(dir, "html");
    for (const [name, text] of Object.entries(over.html)) {
      mkdirSync(join(h, name, ".."), { recursive: true });
      writeFileSync(join(h, `${name}.html`), text);
    }
    args.push("--html", h);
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

const def = (id: string, expr: unknown, more: object = {}) => ({ id, meaning: "試験用", expr, ...more });
const rel = (a: string, b: string) => ({ call: "C-RELATIVE-CHANGE", args: [{ data: a }, { data: b }] });

describe("照合の束：教材の CI と同じ使い方", () => {
  it("第 6 章の写しは全部一致して 0 で終わる（印は本文から拾う）", () => {
    const r = run();
    expect(r.code, r.out).toBe(0);
    expect(r.report.summary.marks).toBeGreaterThan(20);
    expect(r.report.summary.matched).toBe(r.report.summary.marks);
  });
  it("公開するページのフォルダー（--html）を読める。page はフォルダーからの道", () => {
    const r = run({ html: { "ch06/s-chain": page }, limits: { "ch06/s-chain": N } });
    expect(r.code, r.out).toBe(0);
    expect(r.report.unmarked[0].page).toBe("ch06/s-chain");
  });
  it("T-50：本文の印の文字が違えば止める（比べるのはページに出た文字）", () => {
    const bad = page.replace(/(data-def="stats2:ch06-change-1-3" data-fmt="pct:1">)12\.5</, "$199<");
    expect(bad).not.toBe(page);
    const r = run({ texts: [{ page: PAGE, text: bad }] });
    expect(r.code).toBe(1);
    expect(r.report.mismatches).toEqual([{ page: PAGE, id: "stats2:ch06-change-1-3", fmt: "pct:1", expected: "12.5", actual: "99", why: "ページの文字が定義どおりでない" }]);
  });
  it("T-50：古い形の marks.json が置いてあれば、入力の誤りで止める", () => {
    const r = run({ raw: { marks: "[]" } });
    expect(r.code).toBe(2);
    expect(r.out).toContain("marks.json は使わない");
  });
  it("T-51：本文が無い・本文が空・印が 1 つも無いは、入力の誤りで止める（2）", () => {
    expect(run({ noTexts: true }).code).toBe(2);
    expect(run({ texts: [] }).code).toBe(2);
    const plain = run({ texts: [{ page: "X", text: "印の無い文。" }], limits: { X: 0 } });
    expect(plain.code).toBe(2);
    expect(plain.report.inputErrors[0]).toMatch(/印が 1 つも拾えない/);
  });
  it("T-51：上限の表に無い節は上限 0。表に本文に無い節があれば止める", () => {
    const t = [{ page: PAGE, text: page }, { page: "新しい節", text: "25%増えて10%減ったから15%増。売上は1,200円。" }];
    const r = run({ texts: t });
    expect(r.code).toBe(1);
    expect(r.report.unmarked.find((u: { page: string }) => u.page === "新しい節")).toMatchObject({ count: 4, limit: 0, over: true });
    const stale = run({ limits: { [PAGE]: N, "消えた節": 3 } });
    expect(stale.code).toBe(1);
    expect(stale.report.limitErrors[0]).toMatch(/消えた節/);
  });
  it("T-52：定義が無い ID を呼んで「—」を出した印は止める（両方が同じ理由で断っても一致にしない）", () => {
    const b = { definitions: [def("x:none", { call: "C-NO-SUCH-ID", args: [{ data: "a" }] })] };
    const text = `<span data-def="x:none" data-fmt="pct:0" data-refused="求められない">—</span>`;
    const r = run({ definitions: b, data: { a: "80" }, texts: [{ page: "X", text }], limits: { X: 0 } });
    expect(r.code).toBe(1);
    expect(r.report.mismatches[0].why).toMatch(/関数の一覧に C-NO-SUCH-ID が無い/);
  });
  it("T-52：定義の本に書いた状態（基準が 0）でだけ、求められないを通し、段に数えない", () => {
    const zero = { call: "P-EQ", args: [{ data: "a" }, { num: "0" }] };
    const b = { definitions: [def("x:rel", rel("a", "b"), { refuse_when: [{ when: zero, why: "基準が 0 のときは増減率を求められない" }] })] };
    const refusedMark = `<span data-def="x:rel" data-fmt="pct:0" data-refused="基準が 0">—</span>`;
    const ok = run({ definitions: b, data: { a: "0", b: "5" }, texts: [{ page: "X", text: refusedMark }], limits: { X: 0 } });
    expect(ok.code, ok.out).toBe(0);
    expect(ok.report.refused).toEqual([{ page: "X", id: "x:rel", why: "基準が 0 のときは増減率を求められない" }]);
    expect(ok.report.summary.byLevel).toEqual({});
    // 状態を書いていなければ、Tally が断っても止める
    const none = { definitions: [def("x:rel", rel("a", "b"))] };
    const r2 = run({ definitions: none, data: { a: "0", b: "5" }, texts: [{ page: "X", text: refusedMark }], limits: { X: 0 } });
    expect(r2.code).toBe(1);
    expect(r2.report.mismatches[0].why).toMatch(/定義の本に書いた状態ではない/);
    // 書いた状態でないのに求められない（元のデータの名前の打ち間違い）は止める
    const typo = { definitions: [def("x:rel", rel("aa", "b"), { refuse_when: [{ when: zero, why: "基準が 0" }] })] };
    expect(run({ definitions: typo, data: { a: "0", b: "5" }, texts: [{ page: "X", text: refusedMark }], limits: { X: 0 } }).code).toBe(1);
  });
  it("T-53：段 3 は外の出どころ（場所まで書いた文献・公の答え・持ち主）の例があるときだけ", () => {
    const mark = `<span data-def="x:rel" data-fmt="pct:0">25</span>`;
    const ex = (source: unknown) => ({ definitions: [def("x:rel", rel("a", "b"), { examples: [{ data: { a: "100", b: "110" }, answer: "0.1", source }] })] });
    const level = (source: unknown) => run({ definitions: ex(source), data: { a: "80", b: "100" }, texts: [{ page: "X", text: mark }], limits: { X: 0 } }).report.summary.byLevel;
    expect(level("自分で計算した")).toEqual({ 段2: 1 });
    expect(level({ kind: "教材自身", where: "教科書 第6章" })).toEqual({ 段2: 1 });
    expect(level({ kind: "文献", where: "ある統計の教科書" })).toEqual({ 段2: 1 });
    expect(level({ kind: "文献", where: "ある統計の教科書", locator: "p.42 例題3" })).toEqual({ 段3: 1 });
  });
  it("T-55：並びの元のデータの 1 つに data-at で印を付けられる", () => {
    const t = `<span data-data="xs" data-at="1">5</span>・<span data-data="xs" data-at="3">8</span>・<span data-data="xs">5</span>`;
    const r = run({ definitions: { definitions: [] }, data: { xs: ["3", "5", "8"] }, texts: [{ page: "X", text: t }], limits: { X: 0 } });
    expect(r.report.summary.matched).toBe(1);
    expect(r.report.mismatches.map((m: { why: string }) => m.why)).toEqual([expect.stringMatching(/0 以上 2 以下/), expect.stringMatching(/data-at に書く/)]);
  });
  it("data-args で同じ定義を別のデータに当てる。読めない形は止める", () => {
    const t = `<span data-def="stats2:ch06-change-1-2" data-fmt="pct:1" data-args="week1=a1; week2=a2">25.0</span><span data-def="stats2:ch06-change-1-2" data-fmt="pct:1" data-args="week1">25.0</span>`;
    const r = run({ data: { ...data.values, a1: "200", a2: "250" }, texts: [{ page: "X", text: t }], limits: { X: 0 } });
    expect(r.report.summary.matched).toBe(1);
    expect(r.report.mismatches[0].why).toMatch(/data-args を読めない/);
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
      "U04 と CH-06 と #792 と TERM-12 と x2 と x_1。`x = 3`。<code>y = 5</code>",
      "1. 最初の項目",
      '<svg width="380"><text x="12">',
    ].join("\n");
    expect(nums(s)).toEqual([]);
  });
  it("裸の節の参照・場面の数・桁区切り・小数・全角は数える（迷う物は数える）", () => {
    expect(nums("7.2を見る。20日の売上は3,000円で、平均は１２．５。")).toEqual(["7.2", "20", "3,000", "１２．５"]);
  });
  it("T-54：前に英字の無い半角の - の後ろの数は数える（引き算・負の数・数式）", () => {
    expect(nums("25-10=15 と考える。$\\frac{100-80}{80}=0.25$ である。n=20, x2, 3-1, -5")).toEqual(["25", "10", "15", "100", "80", "80", "0.25", "20", "3", "1", "5"]);
  });
});
