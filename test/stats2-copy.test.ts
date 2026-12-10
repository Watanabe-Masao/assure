// 教材の写しで、本物の数を端から端まで通す（2026-12-11）：第 6 章 6.4「増減を重ねる」の 12.5%増（80 → 100 → 90 パック）。
// 流れ：元のデータ（consumers/stats2/data.json）→ 結び付け（src/bind.ts。定義の本の id → Tally の ID の組み合わせ）→ ページの文字
//       → 照合（src/check.ts。結び付けのコードを使わず、元のデータと定義の本と Tally で計算し直してページの文字と比べる）。
// 想定する故障と見つけ方：
//   ページの文字の書き換え・丸めの違い・元のデータの渡し間違い → 照合がページの文字と比べて見つける
//   定義の本の式の誤り（結び付けと照合が共有するので、両方が同じ誤りを出す）→ 恒等式で見つける
//   照合が結び付けのコードを使う（自分で自分を確かめる）→ 形の確かめで止める
//   印の無い数（直書き）→ 一覧に出し、上限を超えたら止める
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import book from "../consumers/stats2/definitions.json";
import data from "../consumers/stats2/data.json";
import limits from "../consumers/stats2/limits.json";
import { render } from "../consumers/stats2/render";
import { bind, showAligned, type Book } from "../src/bind";
import { check } from "../src/check";

const SRC = readFileSync(join(__dirname, "..", "consumers", "stats2", "pages", "CH-06-s-chain.src.md"), "utf8");
const B = book as unknown as Book;
const D = data.values;
const page = render(SRC, B, D);
const report = check(page, book as never, D);

describe("教材の写し：第 6 章 6.4 増減を重ねる", () => {
  it("ページの数は全部、照合で計算し直した文字と一致し、恒等式も成り立つ", () => {
    const bad = report.findings.filter((f) => !f.ok).map((f) => `${f.id}（${f.fmt ?? "データ"}）：ページ ${f.page} ／ 照合 ${f.expected ?? "—"}：${f.why}`);
    expect(bad, bad.join("\n")).toEqual([]);
    expect(report.identities.filter((x) => !x.ok)).toEqual([]);
    expect(report.findings.length).toBeGreaterThan(0);
  });
  it("12.5%増は、元のデータからページの文字まで通り、保証の 2 段目まで届く", () => {
    const f = report.findings.find((x) => x.id === "stats2:ch06-change-1-3" && x.fmt === "pct:1")!;
    expect(f).toMatchObject({ page: "12.5", ok: true, level: 2 });
    const b = bind(B, "stats2:ch06-change-1-3", D);
    expect(b.ok && b.via).toEqual(["C-RELATIVE-CHANGE", "P-SUB", "P-DIV"]);
  });
  it("印の無い数（直書き）は一覧に出し、上限を超えたら止める", () => {
    const lim = (limits as unknown as Record<string, number>)["CH-06-s-chain"]!;
    expect(report.unmarked.length).toBeLessThanOrEqual(lim);
    expect(report.unmarked.some((u) => u.text === "8" && u.around.includes("8パック"))).toBe(true);
    console.log(`CH-06-s-chain：印の付いた数 ${report.findings.length}（定義 ${report.findings.filter((f) => f.kind === "def").length}・データ ${report.findings.filter((f) => f.kind === "data").length}）・印の無い数 ${report.unmarked.length}：${report.unmarked.map((u) => u.text).join(" ")}`);
  });
  it("照合は結び付けのコードを読まない", () => {
    const src = readFileSync(join(__dirname, "..", "src", "check.ts"), "utf8");
    expect(src).not.toMatch(/from\s+["'][^"']*bind["']/);
  });
});

// 照合の壊し方：わざと誤らせると、照合がそれを見つけること（見つけなければ、照合は何も確かめていない）
describe("照合は、誤りを見つける", () => {
  const fails = (p: string, raw = D, b = book as never) => check(p, b, raw).findings.filter((f) => !f.ok).length;
  it("ページの文字を書き換えると見つける（12.5 → 15.0）", () => {
    expect(fails(page.replace(">12.5<", ">15.0<"))).toBeGreaterThan(0);
  });
  it("元のデータの渡し間違いを見つける（ページは 91 パックで作ったが、元のデータは 90）", () => {
    expect(fails(render(SRC, B, { ...D, week3: "91" }))).toBeGreaterThan(0);
  });
  it("結び付けが断った数（無い定義）を見つける", () => {
    expect(fails(render(SRC.replace("stats2:ch06-change-1-3|pct:1", "stats2:nope|pct:1"), B, D))).toBeGreaterThan(0);
  });
  it("定義の本の式の誤りは、ページとの比べでは見つからず、恒等式で見つける", () => {
    const wrong = JSON.parse(JSON.stringify(book));
    const d = wrong.definitions.find((x: { id: string }) => x.id === "stats2:ch06-change-1-3");
    d.expr.args.reverse(); // 基準の取り違え：(80−90)÷90
    const p = render(SRC, wrong as Book, D);
    const r = check(p, wrong, D);
    expect(r.findings.filter((f) => !f.ok)).toEqual([]); // 共有する物の誤りは、両方が同じ誤りを出す
    expect(r.identities.some((x) => !x.ok)).toBe(true);
  });
});

// 並べた数の桁をそろえる（showAligned）。返した書式をページの印に書けば、照合はその桁で確かめる。
describe("並べた数の桁をそろえる", () => {
  it("2 つの増減率を同じ桁で見せ、照合もその桁で一致する", () => {
    const r = showAligned(B, [{ id: "stats2:ch06-change-1-3", data: D }, { id: "stats2:ch06-change-1-2", data: D }], "pct", 3);
    expect(r).toEqual({ ok: true, fmt: "pct:1", texts: ["12.5", "25.0"] });
    if (!r.ok) return;
    const p = `<span data-def="stats2:ch06-change-1-3" data-fmt="${r.fmt}">${r.texts[0]}</span>・<span data-def="stats2:ch06-change-1-2" data-fmt="${r.fmt}">${r.texts[1]}</span>`;
    expect(check(p, book as never, D).findings.every((f) => f.ok)).toBe(true);
  });
});

// 値域・図の印・恒等式を複数のデータで当てる（2026-12-11。保証の 2〜3 段目の穴を埋める）。
// 想定する故障と見つけ方：
//   ありえない元のデータ（負の販売数）から出た数 → ページと定義は一致しても、定義の本の値域で止める
//   図（SVG）の中の数 → text の印を読んで比べる。座標などの属性の数字は、印の無い数に数えない
//   1 組のデータで偶然成り立つ「恒等式」→ 出どころの例のデータでも当てて見つける
describe("値域・図の印・恒等式の当て方", () => {
  it("値域：負の販売数から出た −113% は、ページと定義が一致しても止める", () => {
    const bad = { ...D, week2: "-10" };
    const r = check(render(SRC, B, bad), book as never, bad);
    const f = r.findings.find((x) => x.id === "stats2:ch06-change-1-2" && x.fmt === "pct:0")!;
    expect(f.ok).toBe(false);
    expect(f.why).toMatch(/下の端 -1/);
    expect(r.ranges.some((x) => !x.ok)).toBe(true);
    expect(report.ranges.length).toBeGreaterThan(0);
    expect(report.ranges.every((x) => x.ok)).toBe(true);
  });
  it("図（SVG）の text の印を読み、座標の数字は印の無い数に数えない", () => {
    const svg = `<svg width="380" height="200"><rect x="10" y="20" width="40" height="120"/><text x="12" y="30" data-fmt="pct:1" data-def="stats2:ch06-change-1-3">12.5</text><text x="60" y="30"><tspan data-data="week1">80</tspan></text></svg>`;
    const r = check(svg, book as never, D);
    expect(r.findings.map((f) => [f.id, f.ok])).toEqual([["stats2:ch06-change-1-3", true], ["week1", true]]);
    expect(r.unmarked).toEqual([]);
    expect(check(svg.replace(">12.5<", ">12.4<"), book as never, D).findings.some((f) => !f.ok)).toBe(true);
    expect(check(svg.replace("<tspan data-data=\"week1\">80</tspan>", "80"), book as never, D).unmarked.map((u) => u.text)).toEqual(["80"]);
  });
  it("恒等式は、出どころの例のデータでも当てる（1 組のデータで偶然成り立つ式を見つける）", () => {
    const b = JSON.parse(JSON.stringify(book));
    const d = b.definitions.find((x: { id: string }) => x.id === "stats2:ch06-change-1-3");
    // 誤った「恒等式」：全体＝足した値−0.025（80→100→90 のときだけ成り立つ）
    d.identities = [{ why: "誤った式", equals: { call: "P-SUB", args: [{ def: "stats2:ch06-naive-sum" }, { num: "0.025" }] } }];
    expect(check(page, b, D).identities.every((x) => x.ok)).toBe(true); // ページのデータだけでは見つからない
    d.examples = [{ data: { week1: "100", week2: "200", week3: "100" }, answer: "0", source: "見本の例（試験用）" }];
    expect(check(page, b, D).identities.some((x) => !x.ok)).toBe(true);
  });
});
