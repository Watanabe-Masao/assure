// 小売の計数の契約（2 つ目の使う側の実例。consumers/retail/contracts.json）を、Tally のつないだ契約の評価で確かめる（2026-12-10）。
// 確かめる対象：統計以外の量（粗利率・売変率・値入率・在庫法・推定法）でも、同じ仕組み（契約の木・場合分け・つなぎ・記号の範囲）で正しく計算できること。
// 想定する故障：つなぎの値の取り違え／「分母が 0 なら 0」の場合分けの誤り／ふつうでない状態（売価が原価より下・全部廃棄）で止まる、または知らせない／
//   契約の木が定義と違う（分母の取り違え・率を通した戻し方など）／書いた状態をどのデータも作っていない。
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

  it("ふつうでない状態は止めずに値を出し、目安を外れたことを知らせる", () => {
    const red = src.datasets.find((d) => d.name === "粗利が赤字")!.data;
    const mkp = contract.evaluateAll(SPEC, closure(items, "R-MKP"), red).at(-1)!;
    expect(mkp.notices.map((n) => n.text)).toEqual(["結果の値が目安「ふつうは 0 以上 1 以下（売価を原価より下に付ければ負になる）」を外れた"]);
    const waste = src.datasets.find((d) => d.name.startsWith("全部を廃棄"))!.data;
    const margin = contract.evaluateAll(SPEC, closure(items, "R-EST-MARGIN"), waste).at(-1)!;
    expect(core.toFraction((margin.value as { value: core.Rational }).value)).toBe("-1000");
  });

  it("通った約束（via）に、場合分けで選ばれなかった割り算は入らない", () => {
    const zero = src.datasets.find((d) => d.name === "売上が 0（休業）")!.data;
    const r = contract.evaluateAll(SPEC, closure(items, "R-GPR"), zero).at(-1)!;
    expect(r.via).toEqual(["core.compareToRational"]);
  });
});

// 量の種類（単位・範囲・率）で、式の使い方を値の前に確かめる。データは使わない。
// 想定する故障：範囲の違う率で額を戻す式（Test4 の今の推定法の粗売上）を通す／推定法の前提（仕入の値入率を売上に当てる）を書かずに通す。
describe("量の種類で、式の使い方を値の前に確かめる", () => {
  const rules = Object.fromEntries(Object.entries(SPEC.ops).map(([k, op]) => [k, op?.quantity]));
  const qOf = (all: Linked[], id: string): contract.Quantity | undefined => {
    const byId = new Map(all.map((it) => [it.contract.id, it]));
    const memo = new Map<string, contract.Quantity | undefined>();
    const go = (k: string): contract.Quantity | undefined => {
      if (memo.has(k)) return memo.get(k);
      const it = byId.get(k)!;
      const incoming = Object.fromEntries(Object.entries(it.sources).filter(([, s]) => s.from === "result").map(([sym, s]) => [sym, go((s as { contract: string }).contract)]));
      const q = contract.quantityOf(rules, it.contract, incoming);
      memo.set(k, q);
      return q;
    };
    return go(id);
  };
  it("どの契約も、量を書き、量が合う", () => {
    for (const it of items) {
      expect(it.contract.quantity, `${it.contract.id} に量が無い`).toBeDefined();
      for (const sy of it.contract.symbols) expect(sy.quantity, `${it.contract.id} の ${sy.key} に量が無い`).toBeDefined();
      expect(() => qOf(items, it.contract.id), it.contract.id).not.toThrow();
    }
  });
  const withGross = (tree: contract.TreeNode, sources: Linked["sources"], symbols: contract.SymbolSpec[]): Linked[] =>
    items.map((it) => (it.contract.id === "R-EST-GROSS" ? { contract: { ...it.contract, tree, symbols }, sources } : it));
  it("今の Test4 の粗売上の式（コア売上 ÷（1 − 店全体の売変率））は、データなしで止まる", () => {
    const t4 = withGross(
      { op: "div", args: [{ sym: "core" }, { op: "sub", args: [{ num: "1" }, { sym: "dsc" }] }] },
      { core: { from: "result", contract: "R-CORE" }, dsc: { from: "result", contract: "R-DSC" } },
      [
        { key: "core", meaning: "コア売上", quantity: { unit: { 円: 1 }, scope: "コア" } },
        { key: "dsc", meaning: "売変率", quantity: { ratio: true, scope: "店全体", unit: {} } },
      ],
    );
    expect(() => qOf(t4, "R-EST-GROSS")).toThrow(/範囲の違う率.*戻して/);
  });
  it("推定法の前提（仕入の値入率を、売れたコアの品に当てる）を書かなければ止まる", () => {
    const noAssume = items.map((it) =>
      it.contract.id === "R-EST-COST"
        ? { ...it, contract: { ...it.contract, symbols: it.contract.symbols.map((sy) => (sy.key === "mkp" ? { ...sy, conditions: [] } : sy)) } }
        : it,
    );
    expect(() => qOf(noAssume, "R-EST-COST")).toThrow(/読み替えの仮定/);
  });
});

// 書いた状態を、データで確かめる（言葉の定義と状態はセット。書くだけにしない）。
// 状態がデータに現れているかは、ラベルでなく、ここで書いた判定（データから計算する）で見る：名札だけを付けた見本を通さないため。
// 想定する故障：契約に書いた状態を、どのデータも作っていない（その状態の計算を一度も確かめていない）／確かめ方の無い状態を足す。
describe("契約に書いた状態は、どれかのデータで起きている", () => {
  const n = (d: Record<string, string>, k: string) => Number(d[k]);
  const holds: Record<string, (d: Record<string, string>) => boolean> = {
    "GPR-赤字": (d) => n(d, "粗利益") < 0,
    売上0: (d) => n(d, "総売上") === 0,
    売変0: (d) => n(d, "売変額") === 0,
    全部廃棄: (d) => n(d, "総売上") === 0 && n(d, "売変額") > 0,
    売価が原価より下: (d) => n(d, "仕入売価") < n(d, "仕入原価"),
  };
  const states = [...new Set(items.flatMap((it) => [...(it.contract.states ?? []), ...it.contract.symbols.flatMap((s) => s.states ?? [])]).map((s) => s.id))];
  it.each(states)("%s", (id) => {
    expect(holds[id], `状態 ${id} の確かめ方（判定）が test/retail.test.ts に無い`).toBeDefined();
    expect(src.datasets.filter((ds) => holds[id]!(ds.data)).map((ds) => ds.name).length, `状態 ${id} を作るデータが無い`).toBeGreaterThan(0);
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
  it("あるべき粗利率：額の式＝率の式（値入率 − 売変率）÷（1 − 売変率）（売変率はコアの粗売上に対する割合。全部廃棄でないとき）", () => {
    fc.assert(
      fc.property(yen, yen, yen, yen, (core0, dis, price, cost) => {
        fc.pre(core0 !== "0" && price !== "0");
        const data = { 総売上: core0, 花売価: "0", 産直売価: "0", 売変額: dis, 仕入売価: price, 仕入原価: cost };
        const got = run("R-IDEAL-GPR", data);
        const g = core.plus(core0, dis);
        const d = core.over(dis, g);
        const m = core.over(core.minus(price, cost), price);
        return eq(got, core.over(core.minus(m, d), core.minus(one, d)));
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
    ["粗売上を率で戻す（全部廃棄の日に 0 ÷ 0 になる）", swap("R-EST-GROSS", { op: "div", args: [S("core"), { op: "sub", args: [{ num: "1" }, { op: "div", args: [S("discount"), { op: "add", args: [S("core"), S("discount")] }] }] }] })],
    ["あるべき粗利率の分母を売変率にする", swap("R-IDEAL-GPR", { op: "div", args: [{ op: "sub", args: [S("mkp"), { op: "div", args: [S("discount"), S("gross")] }] }, { op: "div", args: [S("discount"), S("gross")] }] })],
    ["推定原価の原価算入費を引く", swap("R-EST-COST", { op: "sub", args: [{ op: "mul", args: [S("gross"), { op: "sub", args: [{ num: "1" }, S("mkp")] }] }, S("inclusion")] })],
  ])("%s", (_n, broken) => {
    expect(mismatches(broken).length).toBeGreaterThan(0);
  });
});
