// 小売の計数の契約（2 つ目の使う側の実例。consumers/retail/contracts.json）を、Tally のつないだ契約の評価で確かめる（2026-12-10）。
// 確かめる対象：統計以外の量（粗利率・売変率・値入率・在庫法・推定法）でも、同じ仕組み（契約の木・場合分け・つなぎ・記号の範囲）で正しく計算できること。
// 想定する故障：つなぎの値の取り違え／「分母が 0 なら 0」の場合分けの誤り／値域（売変率 0 以上 1 未満・値入率 0 以上 1 以下）を外れても止まらない／
//   契約の木が定義書と違う（分母の取り違えなど）。
// 見つけ方：
//   1. 決まったデータの組で、Tally の答えを scripts/retail.py の答え（定義書の式を Fraction に書き写したもの。契約の木を読まない）とちょうど比べる
//   2. 登録簿の不変条件（売上率＋売変率＝1・原価率＋値入率＝1・粗利＝売上×粗利率）を、乱数のデータ（種は固定）で確かめる
//   3. 確かめる仕組み自身の壊し方：契約の木をわざと誤らせると 1 が不一致を出す
// 既存のテストとの違い：ledger.test.ts は統計の教材の出した数。ここは別の分野の契約と、つなぎ・場合分け・範囲の止め方。
import fc from "fast-check";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import src from "../consumers/retail/contracts.json";
import { contract } from "../vendor/tally/tally.mjs";
import { core, SPEC, type Datum } from "../vendor/tally-math/tally-math.mjs";

type Linked = contract.Linked;
const items = src.contracts as unknown as Linked[];
const answers: { name: string; answers: Record<string, string> }[] = JSON.parse(
  readFileSync(join(__dirname, "..", "out", "retail.json"), "utf8"),
);

/** id の契約と、それが使う前の契約だけを並べる（止まる契約があっても、ほかの契約は評価できるように）。 */
function closure(all: Linked[], id: string): Linked[] {
  const byId = new Map(all.map((it) => [it.contract.id, it]));
  const out: Linked[] = [];
  const add = (k: string) => {
    if (out.some((it) => it.contract.id === k)) return;
    const it = byId.get(k)!;
    for (const s of Object.values(it.sources)) if (s.from === "result") add(s.contract);
    out.push(it);
  };
  add(id);
  return out;
}
function value(all: Linked[], id: string, data: Record<string, string>): string {
  try {
    const r = contract.evaluateAll(SPEC, closure(all, id), data);
    const v = r.at(-1)!.value as core.Value;
    if (v.kind !== "exact") return `ちょうどでない（${v.kind}）`;
    return core.toFraction(v.value);
  } catch (e) {
    if (e instanceof contract.ContractError) return "止める";
    throw e;
  }
}
function mismatches(all: Linked[]): string[] {
  const out: string[] = [];
  src.datasets.forEach((ds, i) => {
    for (const [id, want] of Object.entries(answers[i]!.answers)) {
      const got = value(all, id, ds.data);
      if (got !== want) out.push(`${ds.name}／${id}：答え ${want} ／ Tally ${got}`);
    }
  });
  return out;
}

describe("小売の計数の契約", () => {
  it("どの契約も、定義書から書き写した答えとちょうど一致する（止める所も同じ）", () => {
    expect(answers.length).toBe(src.datasets.length);
    const m = mismatches(items);
    expect(m, m.join("\n")).toEqual([]);
  });

  it("止めるときは、値域を外れた量の契約の名前と理由が付く", () => {
    const red = src.datasets.find((d) => d.name === "粗利が赤字")!.data;
    expect(() => contract.evaluateAll(SPEC, closure(items, "R-EST-COST"), red)).toThrow(/^R-EST-COST：記号 mkp の値が範囲の外/);
    const only = src.datasets.find((d) => d.name === "売上が 0 で売変だけある")!.data;
    expect(() => contract.evaluateAll(SPEC, closure(items, "R-EST-GROSS"), only)).toThrow(/^R-EST-GROSS：記号 dsc の値が範囲の外/);
  });

  it("通った約束（via）に、場合分けで選ばれなかった割り算は入らない", () => {
    const zero = src.datasets.find((d) => d.name === "売上が 0（休業）")!.data;
    const r = contract.evaluateAll(SPEC, closure(items, "R-GPR"), zero).at(-1)!;
    expect(r.via).toEqual(["core.compareToRational"]);
  });
});

describe("登録簿の不変条件（乱数のデータ。種は固定）", () => {
  const yen = fc.integer({ min: 0, max: 10 ** 9 }).map(String);
  const eq = (a: Datum, b: core.Rational) => core.eq((a as { value: core.Rational }).value, b);
  const run = (id: string, data: Record<string, string>) => contract.evaluateAll(SPEC, closure(items, id), data).at(-1)!.value;
  const one = core.q(1);
  it("売上率＋売変率＝1（売上＋売変額が 0 でないとき）", () => {
    fc.assert(
      fc.property(yen, yen, (s, d) => {
        fc.pre(s !== "0" || d !== "0");
        const dsc = run("R-DSC", { 総売上: s, 売変額: d });
        return eq(dsc, core.minus(one, core.over(s, core.plus(s, d))));
      }),
      { seed: 20261210, numRuns: 300 },
    );
  });
  it("原価率＋値入率＝1（売価が 0 でないとき）", () => {
    fc.assert(
      fc.property(yen, yen, (p, c) => {
        fc.pre(p !== "0");
        return eq(run("R-MKP", { 仕入売価: p, 仕入原価: c }), core.minus(one, core.over(c, p)));
      }),
      { seed: 20261210, numRuns: 300 },
    );
  });
  it("粗利＝売上×粗利率（売上が 0 でないとき）", () => {
    fc.assert(
      fc.property(yen, fc.integer({ min: -(10 ** 9), max: 10 ** 9 }).map(String), (s, g) => {
        fc.pre(s !== "0");
        return eq(core.exact(core.times(s, (run("R-GPR", { 総売上: s, 粗利益: g }) as { value: core.Rational }).value)), core.q(g));
      }),
      { seed: 20261210, numRuns: 300 },
    );
  });
});

// 確かめる仕組み自身の壊し方：契約の木をわざと誤らせると、定義書の答えとの突き合わせが不一致を出すこと。
describe("突き合わせは、誤った契約の木を見つける", () => {
  const swap = (id: string, tree: contract.TreeNode): Linked[] =>
    items.map((it) => (it.contract.id === id ? { ...it, contract: { ...it.contract, tree } } : it));
  const S = (k: string) => ({ sym: k });
  it.each([
    ["売変率の分母を売上だけにする", swap("R-DSC", { op: "div", args: [S("discount"), S("sales")] })],
    ["粗利率の「分母 0 なら 0」を外す", swap("R-GPR", { op: "div", args: [S("gp"), S("sales")] })],
    ["売上原価の期首と期末を取り違える", swap("R-INV-COGS", { op: "sub", args: [{ op: "add", args: [S("close"), S("purchase")] }, S("open")] })],
    ["推定原価の原価算入費を引く", swap("R-EST-COST", { op: "sub", args: [{ op: "mul", args: [S("gross"), { op: "sub", args: [{ num: "1" }, S("mkp")] }] }, S("inclusion")] })],
  ])("%s", (_n, broken) => {
    expect(mismatches(broken).length).toBeGreaterThan(0);
  });
});
