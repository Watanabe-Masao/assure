// 使う側の台帳の写しを Tally に当てる（2026-12-10。確かめの作り直しの 2）。
// 確かめる対象：使う側が実際にページに出した数を、Tally の契約の評価（骨格の evaluate ＋ 数学の芯の SPEC）で作り直したとき、
//   ・答え A（scripts/ledger.py：Python の構文木を自分で歩き、Fraction と 60 桁の Decimal で計算）とちょうど一致する
//   ・答え B（numpy の倍精度）と、倍精度の誤差の範囲で一致する
//   ・ページに出た文字が、Tally の見せ方（present）で作った文字と同じ
// 想定する故障：芯の計算・丸め・根の扱いの誤り／見せ方の桁の誤り／対応表の名前と中身の取り違え（mean に別の計算を結ぶなど）。
// 見つけ方：台帳の行ごとに 3 つと突き合わせる。答えは CI が毎回作り直す（out/ はコミットしない）。
// 既存のテストとの違い：core-*.test.ts は芯の関数を直に呼ぶ。ここは使う側と同じ入口（契約の評価）を通し、出た数そのものを見る。
// 確かめる仕組み自身も壊して確かめる（最後の describe：わざと誤った対応表を当てると、不一致が出ること）。
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import limits from "../ledger/limits.json";
import { contract } from "../vendor/tally/tally.mjs";
import { core, present, SPEC, type Datum } from "../vendor/tally-math/tally-math.mjs";

type Case = {
  id: string;
  kind: string;
  expr: string;
  spec: string;
  text: string | null;
  n: number;
  yet?: string;
  tree?: contract.TreeNode;
  values?: Record<string, string | string[]>;
  a?: { exact: string } | { round20: string };
  a_error?: string;
  b?: number;
};
type Spec = contract.CoreSpec<Datum>;
type Verdict = { status: "一致" | "不一致" | "芯がまだ"; why?: string };

const OUT = join(__dirname, "..", "out", "cases.json");
const ledgers: Record<string, { source: string; cases: Case[] }> = existsSync(OUT)
  ? JSON.parse(readFileSync(OUT, "utf8")).ledgers
  : {};

const minus = (s: string) => s.replace(/−/g, "-");

/** 1 つの行を、渡した芯で作り直して 3 つの答えと突き合わせる。 */
function judge(spec: Spec, c: Case): Verdict {
  const keys = Object.keys(c.values!);
  const ct: contract.Contract = {
    id: `${c.id}`,
    version: 1,
    kind: "calc",
    meaning: c.expr,
    tree: c.tree!,
    symbols: keys.map((k) => ({ key: k, meaning: "使う側のデータ" })),
    citations: [],
  };
  const sources = Object.fromEntries(keys.map((k) => [k, { from: "data", ref: k } as const]));
  let v: Datum;
  try {
    v = contract.evaluate(spec, ct, c.values!, sources).value;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (c.a_error) return { status: "一致", why: `どちらも止めた（A：${c.a_error}）` };
    return /まだ|ちょうどの数を取る|まだできない/.test(msg) ? { status: "芯がまだ", why: msg } : { status: "不一致", why: `Tally だけが止めた：${msg}` };
  }
  if (c.a_error) return { status: "不一致", why: `A は止めた（${c.a_error}）のに Tally は値を出した` };
  if (Array.isArray(v)) return { status: "不一致", why: "数でなく並びが出た" };
  const x = v as core.Value;
  // 答え A
  const a = c.a!;
  if ("exact" in a) {
    if (x.kind !== "exact" || core.toFraction(x.value) !== a.exact)
      return { status: "不一致", why: `A ${a.exact} ／ Tally ${x.kind === "exact" ? core.toFraction(x.value) : x.kind}` };
  } else if (present.fixed(x, 20).text !== a.round20) {
    return { status: "不一致", why: `A ${a.round20} ／ Tally ${present.fixed(x, 20).text}` };
  }
  // 答え B（倍精度）
  const t = core.realToNumber(x);
  if (Math.abs(t - c.b!) > 1e-9 * Math.max(1, Math.abs(c.b!))) return { status: "不一致", why: `B ${c.b} ／ Tally ${t}` };
  // ページに出た文字
  if (c.text !== null) {
    const m = /^\.(\d+)f$/.exec(c.spec);
    if (m) {
      const shown = present.fixed(x, Number(m[1])).text;
      if (minus(shown) !== minus(c.text)) return { status: "不一致", why: `ページ ${c.text} ／ Tally ${shown}` };
    } else if (c.spec === "") {
      const ok = x.kind === "exact" ? core.eq(core.q(minus(c.text)), x.value) : Math.abs(Number(minus(c.text)) - t) <= 1e-12 * Math.max(1, Math.abs(t));
      if (!ok) return { status: "不一致", why: `ページ ${c.text} ／ Tally ${x.kind === "exact" ? core.toFraction(x.value) : t}` };
    }
  }
  return { status: "一致" };
}

function run(spec: Spec, cases: Case[]) {
  const out = { 一致: [] as Case[], 不一致: [] as [Case, string][], 芯がまだ: [] as [Case, string][], まだ: [] as Case[] };
  for (const c of cases) {
    if (c.yet) {
      out.まだ.push(c);
      continue;
    }
    const r = judge(spec, c);
    if (r.status === "一致") out.一致.push(c);
    else out[r.status].push([c, r.why!]);
  }
  return out;
}

it("台帳の写しから見本を作ってある（python3 scripts/ledger.py）", () => {
  expect(Object.keys(ledgers).length, "out/cases.json が無い").toBeGreaterThan(0);
});

for (const [name, L] of Object.entries(ledgers)) {
  describe(`台帳 ${name}`, () => {
    const r = run(SPEC, L.cases);
    const lim = (limits as unknown as Record<string, { yet_max: number; core_yet_max: number }>)[name];
    const count = (cs: Case[]) => cs.reduce((s, c) => s + c.n, 0);

    it("Tally に当てた式は、答え A・答え B・ページの文字と全部一致する", () => {
      const lines = r.不一致.map(([c, why]) => `${c.expr}（${c.spec || "書式なし"}）：${why}`);
      expect(lines, lines.join("\n")).toEqual([]);
    });
    it("まだ当てていない式は増やさない（ledger/limits.json。減ったら下げる）", () => {
      expect(lim, `ledger/limits.json に ${name} が無い`).toBeDefined();
      expect(r.まだ.length, "契約の木にできない式").toBeLessThanOrEqual(lim!.yet_max);
      expect(r.芯がまだ.length, "芯がまだ計算できない式").toBeLessThanOrEqual(lim!.core_yet_max);
    });
    it("数えた結果を残す", () => {
      console.log(
        `${name}：式 ${L.cases.length}（出した数 ${count(L.cases)}）／一致 ${r.一致.length}（${count(r.一致)}）・` +
          `芯がまだ ${r.芯がまだ.length}・まだ ${r.まだ.length}（${count(r.まだ)}）・不一致 ${r.不一致.length}`,
      );
      for (const [c, why] of r.芯がまだ) console.log(`  芯がまだ：${c.expr} … ${why}`);
    });
  });
}

// 確かめる仕組み自身の壊し方：わざと誤った芯を当てると、上の突き合わせが不一致を出すこと（出なければ、この仕組みは何も見ていない）。
describe("突き合わせの仕組みは、誤った芯を見つける", () => {
  const all = Object.values(ledgers).flatMap((L) => L.cases);
  const broken = (name: string, apply: (a: readonly Datum[]) => Datum): Spec => ({
    ...SPEC,
    ops: { ...SPEC.ops, [name]: { promise: SPEC.ops[name]!.promise, apply } },
  });
  const exactOf = (x: Datum) => (x as { value: core.Rational }).value;
  const trunc = (a: readonly Datum[]): Datum => {
    const d = core.toNumber(exactOf(a[1]!));
    const t = core.truncateAt(a[0] as core.Value, d);
    return core.exact(core.over(core.q(String(t.sign < 0 ? -t.int : t.int)), core.pow(core.q(10), d)));
  };
  it.each([
    ["平均が少しずれる", broken("mean", (a) => core.mulV(SPEC.ops.mean!.apply(a) as core.Value, core.exact(core.q("1.000001"))))],
    ["標本標準偏差を標本の分散で割った（n と n−1 の取り違え）", broken("sampleSd", (a) => SPEC.ops.dataSd!.apply(a))],
    ["丸めが切り捨て", broken("round", trunc)],
    ["足し算に 0.000001 を足す", broken("add", (a) => core.exact(core.plus(exactOf(a[0]!), exactOf(a[1]!), "1/1000000")))],
  ])("%s", (_name, spec) => {
    expect(run(spec, all).不一致.length).toBeGreaterThan(0);
  });
});
