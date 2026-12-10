// 照合（Assure の外の確かめ。2026-12-11）：アプリが出した数を、定義の本と Tally で計算し直して、ページに実際に出た文字と比べる。
// 結び付け（src/bind.ts）のコードは読まない（自分で自分を確かめないため。設計の文書「結び付けと照合を分ける」）。
// 台帳は通り道の両端で取る：入力は元のデータ（結び付けに渡す前）、出力はページの文字（印の付いた span の中身）。
// 共有する物（Tally・定義の本）の誤りはここでは見つからない。それを守るのは、定義の本の恒等式と出どころの例（ここで当てる）と、Tally 自身の確かめ。
// 返すもの：数ごとの結果と、保証の何段目まで届いたか。id の無い数の一覧。
import { call, core, present, type Datum } from "../vendor/tally-math/tally-math.mjs";

type Expr = { call: string; args: Expr[] } | { data: string } | { def: string } | { num: string };
export type Def = {
  id: string;
  meaning: string;
  expr: Expr;
  identities?: { why: string; equals: Expr }[];
  examples?: { data: Record<string, string>; answer: string; source: string }[];
  /** 値域：意味から決まる、取りうる値の範囲（例：増減率は −1 以上、割合は 0 以上 1 以下）。端は含む。open で含まない端を書く */
  range?: { min?: string; max?: string; open?: ("min" | "max")[]; why: string };
};
export type Raw = Record<string, string | string[]>;

export type Finding = {
  kind: "def" | "data";
  id: string;
  fmt?: string;
  page: string;
  expected?: string;
  ok: boolean;
  why?: string;
  /** 印の場所（章と節の id など。教材の印の一覧から） */
  where?: string;
  /** 保証の段：1＝Tally の関数だけで計算した、2＝ページの文字が定義どおり、3＝出どころの例も通った */
  level: 0 | 1 | 2 | 3;
};
export type Report = {
  findings: Finding[];
  identities: { def: string; why: string; ok: boolean; detail?: string }[];
  examples: { def: string; source: string; ok: boolean; detail?: string }[];
  /** 値域：ページの元のデータと、出どころの例のデータの両方で当てる */
  ranges: { def: string; on: string; ok: boolean; detail?: string }[];
  /** 印の無い数（id も元のデータも付いていない数）。文の中の位置の手掛かり付き */
  unmarked: { text: string; around: string }[];
};

function evaluator(defs: Def[], raw: Raw) {
  const byId = new Map(defs.map((d) => [d.id, d]));
  const ev = (e: Expr, seen: string[]): Datum => {
    if ("num" in e) return core.exact(core.q(e.num));
    if ("data" in e) {
      const v = raw[e.data];
      if (v === undefined) throw new Error(`元のデータ ${e.data} が無い`);
      return Array.isArray(v) ? v.map((s) => core.exact(core.q(s))) : core.exact(core.q(v));
    }
    if ("def" in e) {
      if (seen.includes(e.def)) throw new Error(`定義の輪：${[...seen, e.def].join(" → ")}`);
      const d = byId.get(e.def);
      if (!d) throw new Error(`定義 ${e.def} が無い`);
      return ev(d.expr, [...seen, e.def]);
    }
    const r = call(e.call, e.args.map((a) => ev(a, seen)));
    if (!r.ok) throw new Error(`${e.call}：${r.reason}`);
    return r.value;
  };
  return (e: Expr) => ev(e, []);
}

/** 書式（num:d・pct:d・pctabs:d）どおりの文字を、照合の側で作り直す。 */
function format(v: Datum, fmt: string): string {
  const m = /^(num|pct|pctabs):(\d+)$/.exec(fmt);
  if (!m) throw new Error(`書式 ${fmt} を読めない`);
  if (Array.isArray(v)) throw new Error("並びは文字にしない");
  let x = v as core.Value;
  const one = (id: string, args: Datum[]) => {
    const r = call(id, args);
    if (!r.ok) throw new Error(`${id}：${r.reason}`);
    return r.value as core.Value;
  };
  if (m[1] === "pctabs") x = one("P-ABS", [x]);
  if (m[1] !== "num") x = one("P-MUL", [x, core.exact(core.q("100"))]);
  return present.fixed(x, Number(m[2])).text.replace(/^-/, "−");
}

const same = (a: Datum, b: Datum): boolean => {
  if (Array.isArray(a) || Array.isArray(b)) return false;
  const x = a as core.Value, y = b as core.Value;
  if (x.kind === "exact" && y.kind === "exact") return core.toFraction(x.value) === core.toFraction(y.value);
  return Math.abs(core.realToNumber(x) - core.realToNumber(y)) <= 1e-12 * Math.max(1, Math.abs(core.realToNumber(y)));
};
const show = (v: Datum) => (Array.isArray(v) ? "[並び]" : (v as core.Value).kind === "exact" ? core.toFraction((v as { value: core.Rational }).value) : String(core.realToNumber(v as core.Value)));

// 印：本文の span と、図（SVG）の text・tspan。属性の順は問わない
const markRx = /<(span|text|tspan)\b([^>]*\bdata-(?:def|data)="[^"]*"[^>]*)>([^<]*)<\/\1>/g;
const attr = (a: string, k: string) => new RegExp(`\\b${k}="([^"]*)"`).exec(a)?.[1];
const fails = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 印 1 つ：計算した数（def）か元のデータ（data）。args は、定義の中のデータの名前を元のデータの別の名前に読み替える（同じ定義を別のデータに当てるとき） */
export type Mark = { page?: string; kind: "def" | "data"; id: string; fmt?: string; refused?: string; text: string; args?: Record<string, string> };

/** ページの文字から印を拾う。 */
export function parseMarks(page: string): Mark[] {
  return [...page.matchAll(markRx)].map((m) => {
    const a = m[2]!;
    const kind: "def" | "data" = attr(a, "data-def") !== undefined ? "def" : "data";
    const refused = attr(a, "data-refused"), fmt = attr(a, "data-fmt");
    return { kind, id: attr(a, `data-${kind}`)!, text: m[3]!, ...(fmt !== undefined ? { fmt } : {}), ...(refused !== undefined ? { refused } : {}) };
  });
}

function inRange(d: Def, v: Datum): string | undefined {
  const r = d.range;
  if (!r) return undefined;
  if (Array.isArray(v)) return "値域は数に書く（並びには書けない）";
  const x = v as core.Value;
  const num = (s: string) => core.exact(core.q(s));
  const cmp = (a: core.Value, b: core.Value) => {
    const lt = call("P-LT", [a, b]), eq = call("P-EQ", [a, b]);
    if (!lt.ok || !eq.ok) throw new Error("値域を比べられない");
    return same(lt.value, num("1")) ? -1 : same(eq.value, num("1")) ? 0 : 1;
  };
  const open = r.open ?? [];
  if (r.min !== undefined) {
    const c = cmp(x, num(r.min));
    if (c < 0 || (c === 0 && open.includes("min"))) return `${show(x)} が下の端 ${r.min} より小さい（${r.why}）`;
  }
  if (r.max !== undefined) {
    const c = cmp(x, num(r.max));
    if (c > 0 || (c === 0 && open.includes("max"))) return `${show(x)} が上の端 ${r.max} より大きい（${r.why}）`;
  }
  return undefined;
}

/** 読み替え（args）を当てた元のデータ。 */
function withArgs(raw: Raw, args?: Record<string, string>): Raw {
  if (!args) return raw;
  const out: Raw = { ...raw };
  for (const [k, v] of Object.entries(args)) {
    if (raw[v] === undefined) throw new Error(`読み替え ${k} → ${v}：元のデータ ${v} が無い`);
    out[k] = raw[v]!;
  }
  return out;
}

/** 印 1 つを、定義の本と元のデータで計算し直して比べる。 */
export function checkMark(defs: Def[], raw: Raw, m: Mark): Finding {
  const base = { kind: m.kind, id: m.id, page: m.text, ...(m.fmt !== undefined ? { fmt: m.fmt } : {}), ...(m.page !== undefined ? { where: m.page } : {}) };
  let r: Raw;
  try {
    r = withArgs(raw, m.args);
  } catch (e) {
    return { ...base, ok: false, level: 0, why: fails(e) };
  }
  if (m.kind === "data") {
    const v = r[m.id];
    const ok = m.refused === undefined && typeof v === "string" && v === m.text;
    return { ...base, expected: typeof v === "string" ? v : undefined, ok, level: 0, ...(ok ? {} : { why: m.refused ?? "元のデータと違う" }) };
  }
  const d = defs.find((x) => x.id === m.id);
  try {
    if (!d) throw new Error(`定義 ${m.id} が無い`);
    if (m.fmt === undefined) throw new Error("書式（fmt）が無い");
    let value: Datum;
    try {
      value = evaluator(defs, r)(d.expr);
    } catch (e) {
      // ページが「求められない」と出していて、照合でも求められないなら一致
      if (m.refused !== undefined) return { ...base, ok: true, level: 2, expected: "（求められない）", why: `求められない：${fails(e)}` };
      throw e;
    }
    if (m.refused !== undefined) return { ...base, ok: false, level: 1, why: `ページは求められないと出したが、照合では求められる（${m.refused}）` };
    const want = format(value, m.fmt);
    const outside = inRange(d, value);
    const ok = want === m.text && outside === undefined;
    const exOk = (d.examples ?? []).length > 0 && (d.examples ?? []).every((x) => format(evaluator(defs, x.data)(d.expr), "num:12") === format(core.exact(core.q(x.answer)), "num:12"));
    return { ...base, expected: want, ok, level: ok ? (exOk ? 3 : 2) : 1, ...(ok ? {} : { why: outside ?? "ページの文字が定義どおりでない" }) };
  } catch (e) {
    return { ...base, ok: false, level: 0, why: fails(e) };
  }
}

/** 定義の本そのものの確かめ：恒等式・値域・出どころの例。恒等式と値域は、元のデータと出どころの例のデータの両方で当てる（1 組のデータで偶然合うのを避ける）。 */
export function checkBook(defs: Def[], raw: Raw): Pick<Report, "identities" | "examples" | "ranges"> {
  const identities: Report["identities"] = [];
  const examples: Report["examples"] = [];
  const ranges: Report["ranges"] = [];
  const dataSets: { on: string; raw: Raw }[] = [
    { on: "ページの元のデータ", raw },
    ...defs.flatMap((d) => (d.examples ?? []).map((x) => ({ on: `出どころの例（${d.id}・${x.source}）`, raw: { ...raw, ...x.data } }))),
  ];
  for (const d of defs) {
    for (const idn of d.identities ?? []) {
      for (const ds of dataSets) {
        let a: Datum, b: Datum;
        try {
          a = evaluator(defs, ds.raw)(d.expr);
        } catch {
          continue; // このデータでは定義が決まらない（その組には当てない）
        }
        try {
          b = evaluator(defs, ds.raw)(idn.equals);
          identities.push({ def: d.id, why: `${idn.why}（${ds.on}）`, ok: same(a, b), ...(same(a, b) ? {} : { detail: `${show(a)} ／ ${show(b)}` }) });
        } catch (e) {
          identities.push({ def: d.id, why: `${idn.why}（${ds.on}）`, ok: false, detail: fails(e) });
        }
      }
    }
    if (d.range) {
      for (const ds of dataSets) {
        let v: Datum;
        try {
          v = evaluator(defs, ds.raw)(d.expr);
        } catch {
          continue;
        }
        try {
          const out = inRange(d, v);
          ranges.push({ def: d.id, on: ds.on, ok: out === undefined, ...(out ? { detail: out } : {}) });
        } catch (e) {
          ranges.push({ def: d.id, on: ds.on, ok: false, detail: fails(e) });
        }
      }
    }
    for (const x of d.examples ?? []) {
      try {
        const got = evaluator(defs, x.data)(d.expr);
        const ok = same(got, core.exact(core.q(x.answer)));
        examples.push({ def: d.id, source: x.source, ok, ...(ok ? {} : { detail: `${show(got)} ／ 出どころ ${x.answer}` }) });
      } catch (e) {
        examples.push({ def: d.id, source: x.source, ok: false, detail: fails(e) });
      }
    }
  }
  return { identities, examples, ranges };
}

/**
 * 印の無い数を数える（2026-12-11。数え方の決まり）。
 * 何を数とみなすか：本文の中の、数字の並び（全角も。小数点・桁区切りのコンマを含む）。迷う物は数える（見逃すより、数えすぎて目に見える方がよい）。
 * 数えない物（数でない、と確かに言える物だけ）：
 *   1. 印の中（照合する）と、タグの中（図の座標・大きさなどの属性）
 *   2. 見出し（# で始まる行、<h1>〜<h6>）
 *   3. 番号の語：第N章・節・部・問・項・版、N章・N節（「6.4節」「第6章」「7章」）、§N.N
 *   4. 日付と時刻：N年・N月・N月N日・YYYY-MM-DD・YYYY/MM/DD・H:MM（「20日」だけは場面の数かもしれないので数える）
 *   5. 記号の付いた番号・ID：英字・#・_・- に続く数（U04・CH-06・#792・TERM-12・x2）、コードの中（`…`・<code>）
 *   6. 行の頭の箇条書きの番号（「1. 」「1) 」）
 * 「7.2」のような節の参照は、本文に裸で書くと数に数える。数えたくなければ「7.2節」か「§7.2」と書く。
 */
export function countUnmarked(page: string): { text: string; around: string }[] {
  let t = page.replace(markRx, "□");
  t = t.replace(/<code\b[^>]*>[\s\S]*?<\/code>/g, " ").replace(/`[^`\n]*`/g, " ");
  t = t.replace(/<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]>/g, " ");
  t = t.replace(/<[^>]*>/g, " ");
  t = t.split("\n").filter((l) => !/^\s*#/.test(l)).map((l) => l.replace(/^(\s*)[0-9０-９]+[.)．）]\s/, "$1 ")).join("\n");
  const D = "[0-9０-９]";
  const skip = [
    new RegExp(`第${D}+(?:[.．]${D}+)*\\s*(?:章|節|部|問|項|版)`, "g"),
    new RegExp(`${D}+(?:[.．]${D}+)*\\s*(?:章|節)`, "g"),
    new RegExp(`§\\s*${D}+(?:[.．]${D}+)*`, "g"),
    new RegExp(`${D}{4}[-/]${D}{1,2}[-/]${D}{1,2}`, "g"),
    new RegExp(`${D}+\\s*月\\s*${D}+\\s*日`, "g"),
    new RegExp(`${D}+\\s*(?:年|月)`, "g"),
    new RegExp(`${D}{1,2}[:：]${D}{2}`, "g"),
    new RegExp(`[A-Za-z#_\\-]+${D}+(?:[A-Za-z_\\-]+${D}*)*`, "g"),
  ];
  for (const rx of skip) t = t.replace(rx, (m) => " ".repeat(m.length));
  return [...t.matchAll(/[0-9０-９]+(?:[,，][0-9０-９]{3})*(?:[.．][0-9０-９]+)?/g)].map((m) => ({
    text: m[0],
    around: t.slice(Math.max(0, m.index! - 12), m.index! + m[0].length + 12).replace(/\s+/g, " ").trim(),
  }));
}

/** ページ（印の付いた文字）・定義の本・元のデータを照らす。 */
export function check(page: string, book: { definitions: Def[] }, raw: Raw): Report {
  const defs = book.definitions;
  const findings = parseMarks(page).map((m) => checkMark(defs, raw, m));
  return { findings, ...checkBook(defs, raw), unmarked: countUnmarked(page) };
}
