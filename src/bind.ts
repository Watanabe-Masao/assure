// 結び付け（Assure の通り道。2026-12-11）：定義の本の id で式を引き、Tally で計算して返すだけ（薄く作る）。
// アプリは Tally に直接触れず、ここを通す。式の置き場所を 1 つにする役（「教材で勝手に式を作らせない」）。
// 確かめはしない（それは照合 src/check.ts の仕事。照合はこのファイルを読まない）。
// 断り方：投げずに、値か断った理由を返す（Tally の call と同じ形）。
import { call, CATALOG, core, present, type Datum } from "../vendor/tally-math/tally-math.mjs";

/** Tally の関数の一覧（ID・引数・定義）。定義の本を書くときに読む（計算はしない）。 */
export const TALLY_CATALOG = CATALOG.map((e) => ({ id: e.id, kind: e.kind, params: [...e.params], definition: e.definition }));

/** 定義の式の節：Tally の ID の呼び出し・元のデータの名前・ほかの定義・数・場合分け。
 *  場合分け { if, then, else }：if は 0 か 1 になる式（P-EQ・P-LT・P-LE など）。1 なら then、0 なら else だけを計算する（選ばなかった側は計算しない。例：分母が 0 なら 0）。 */
export type Expr =
  | { readonly if: Expr; readonly then: Expr; readonly else: Expr }
  | { readonly call: string; readonly args: readonly Expr[] }
  | { readonly data: string }
  | { readonly def: string }
  | { readonly num: string };

export type Definition = {
  readonly id: string;
  readonly meaning: string;
  readonly source?: { readonly where: string; readonly what: string };
  readonly expr: Expr;
  readonly identities?: readonly { readonly why: string; readonly equals: Expr }[];
  /** 出どころの例（照合が当てる。段 3 に数えるのは外の出どころ：持ち主・文献・公の答え。文献と公の答えは locator も） */
  readonly examples?: readonly {
    readonly data: Readonly<Record<string, string>>;
    readonly answer: string;
    readonly source: string | { readonly kind: "持ち主" | "文献" | "公の答え" | "教材自身"; readonly where: string; readonly locator?: string };
  }[];
  /** 求められないと決めてある状態（照合が当てる。ここに当たらない「求められない」は照合で止まる） */
  readonly refuse_when?: readonly { readonly when: Expr; readonly why: string }[];
  readonly range?: { readonly min?: string; readonly max?: string; readonly open?: readonly ("min" | "max")[]; readonly why: string };
};
export type Book = { readonly definitions: readonly Definition[] };
export type Data = Readonly<Record<string, string | readonly string[]>>;

export type Bound = { readonly ok: true; readonly value: Datum; readonly via: readonly string[] } | { readonly ok: false; readonly reason: string };
export type Shown = { readonly ok: true; readonly text: string; readonly via: readonly string[] } | { readonly ok: false; readonly reason: string };

class Refused extends Error {}

/** 定義の id で式を引き、元のデータで計算する。 */
export function bind(book: Book, id: string, data: Data): Bound {
  const byId = new Map(book.definitions.map((d) => [d.id, d]));
  const via: string[] = [];
  const stack: string[] = [];
  const evalDef = (k: string): Datum => {
    const d = byId.get(k);
    if (!d) throw new Refused(`定義 ${k} が定義の本に無い`);
    if (stack.includes(k)) throw new Refused(`定義が輪になっている：${[...stack, k].join(" → ")}`);
    stack.push(k);
    const v = ev(d.expr);
    stack.pop();
    return v;
  };
  const ev = (e: Expr): Datum => {
    if ("num" in e) return core.exact(core.q(e.num));
    if ("data" in e) {
      if (!Object.hasOwn(data, e.data)) throw new Refused(`元のデータ ${e.data} が無い`);
      const v = data[e.data]!;
      return Array.isArray(v) ? v.map((s) => core.exact(core.q(s))) : core.exact(core.q(v as string));
    }
    if ("def" in e) return evalDef(e.def);
    if ("if" in e) {
      const c = ev(e.if);
      const t = !Array.isArray(c) && (c as core.Value).kind === "exact" ? core.toFraction((c as { value: core.Rational }).value) : undefined;
      if (t !== "0" && t !== "1") throw new Refused(`場合分けの条件は 0 か 1 になる式で書く（${t ?? "数でない"}）`);
      return ev(t === "1" ? e.then : e.else);
    }
    const r = call(e.call, e.args.map(ev));
    if (!r.ok) throw new Refused(`${e.call}：${r.reason}`);
    for (const x of r.via) if (!via.includes(x)) via.push(x);
    return r.value;
  };
  try {
    return { ok: true, value: evalDef(id), via };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 見せる文字にする。書式：num:d（小数第 d 位まで）・pct:d（×100 して小数第 d 位まで）・pctabs:d（絶対値を ×100）。
 * ×100 と絶対値は Tally の関数で計算する。負の数の印は「−」。
 */
export function show(book: Book, id: string, data: Data, fmt: string): Shown {
  const b = bind(book, id, data);
  if (!b.ok) return b;
  const m = /^(num|pct|pctabs):(\d+)$/.exec(fmt);
  if (!m) return { ok: false, reason: `書式 ${fmt} を読めない（num:d・pct:d・pctabs:d）` };
  let v = b.value;
  const via = [...b.via];
  const step = (id2: string, args: Datum[]) => {
    const r = call(id2, args);
    if (!r.ok) throw new Refused(`${id2}：${r.reason}`);
    for (const x of r.via) if (!via.includes(x)) via.push(x);
    return r.value;
  };
  try {
    if (m[1] === "pctabs") v = step("P-ABS", [v]);
    if (m[1] !== "num") v = step("P-MUL", [v, core.exact(core.q("100"))]);
    if (Array.isArray(v)) return { ok: false, reason: "並びは文字にしない（1 つの数だけ）" };
    return { ok: true, text: present.fixed(v as core.Value, Number(m[2])).text.replace(/^-/, "−"), via };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 並べて比べる数を、同じ桁で見せる（同じページに「27.6」と「27.60」が並ばないように）。
 * kind：num（そのまま）・pct（×100）・pctabs（絶対値を ×100）。桁は、それぞれがちょうど書ける最小の桁のいちばん大きい桁（maxDigits まで）。
 * 返す fmt（例 pct:1）を、ページの印（data-fmt）に書けば、照合はその桁で確かめる。
 */
export function showAligned(
  book: Book,
  items: readonly { readonly id: string; readonly data: Data }[],
  kind: "num" | "pct" | "pctabs",
  maxDigits: number,
): { ok: true; fmt: string; texts: string[] } | { ok: false; reason: string } {
  try {
    const vals = items.map(({ id, data }) => {
      const b = bind(book, id, data);
      if (!b.ok) throw new Refused(`${id}：${b.reason}`);
      let v = b.value;
      const one = (id2: string, args: Datum[]) => {
        const r = call(id2, args);
        if (!r.ok) throw new Refused(`${id2}：${r.reason}`);
        return r.value;
      };
      if (kind === "pctabs") v = one("P-ABS", [v]);
      if (kind !== "num") v = one("P-MUL", [v, core.exact(core.q("100"))]);
      if (Array.isArray(v)) throw new Refused("並びは文字にしない（1 つの数だけ）");
      return v as core.Value;
    });
    const r = present.aligned(vals, maxDigits);
    return { ok: true, fmt: `${kind}:${r.digits}`, texts: r.shown.map((s) => s.text.replace(/^-/, "−")) };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}
