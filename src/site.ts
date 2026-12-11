// 照合の束の入口（2026-12-11。統計の教材の依頼：案A、教材の CI から公開の前に走らせる）。
// 教材の build が書き出すもの（定義の本・元のデータ・公開するページの本文）を読み、
// 印は本文から自分で拾い（出力は、ページに実際に出た文字から取る）、計算し直して比べる。定義の本も確かめ（恒等式・値域・出どころの例）、節ごとに印の無い数を数える。
// 確かめた証拠が無ければ止める（実装のレビュー T-50〜52）：印が本文から 1 つも拾えない・本文が無い・上限の表に無い節（上限 0 として扱う）・定義の本に書いていない「求められない」。
// 結び付け（src/bind.ts）のコードは読まない。dist/assure-check.mjs に束ねる（scripts/bundle.mjs）。
//
//   node assure-check.mjs --dir out/site/assure [--html 公開するページのフォルダー] [--limits 上限.json] [--json 報告.json]
//
// 終了コード：0＝全部一致、1＝一致しない印・定義の本の誤り・上限を超えた印の無い数・上限の表の誤りがある、2＝入力を読めない・確かめる物が無い。
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { checkBook, checkMark, countUnmarked, parseMarks, type Def, type Finding, type Raw } from "./check";

/** ページ 1 つ：page は章と節の id、text は公開するページの本文（印は <span data-def …>…</span> のまま） */
export type SitePage = { page: string; text: string };
export type SiteInput = { definitions: { definitions: Def[] }; data: Raw; pages: SitePage[] };

export type SiteReport = {
  ok: boolean;
  /** 入力の誤り（確かめる物が無いなど）。あれば終了コード 2 */
  inputErrors: string[];
  /** 一致しない印（どこで・期待と実際・理由） */
  mismatches: { page: string; id: string; fmt?: string; expected?: string; actual: string; why: string }[];
  /** 定義の本に書いた状態で求められなかった印（理由付き。段には数えない） */
  refused: { page: string; id: string; why: string }[];
  /** 定義の本の誤り（恒等式・値域・出どころの例） */
  book: { kind: "恒等式" | "値域" | "出どころの例"; def: string; detail: string }[];
  /** 節ごとの印の無い数。上限の表に無い節は上限 0 */
  unmarked: { page: string; count: number; limit: number; over: boolean; items: { text: string; around: string }[] }[];
  /** 上限の表の誤り（本文に無い節の上限。節の名前が変わったのに表が古い） */
  limitErrors: string[];
  /** 数：印・一致・保証の段ごと */
  summary: { pages: number; marks: number; matched: number; byLevel: Record<string, number>; refused: number; unmarked: number; book: { identities: number; ranges: number; examples: number } };
};

/** 入力を照らす。投げない（読めない印は、その印の理由になる）。 */
export function checkSite(input: SiteInput, limits: Record<string, number> = {}): SiteReport {
  const defs = input.definitions.definitions;
  const inputErrors: string[] = [];
  if (input.pages.length === 0) inputErrors.push("本文が 1 節も無い（確かめる物が無い）");
  const findings: (Finding & { at: string })[] = input.pages.flatMap((p) => parseMarks(p.text).map((m) => ({ ...checkMark(defs, input.data, { ...m, page: p.page }), at: p.page })));
  if (input.pages.length > 0 && findings.length === 0) inputErrors.push("本文から印が 1 つも拾えない（build が印を書き出していない）");
  const b = checkBook(defs, input.data);
  const book: SiteReport["book"] = [
    ...b.identities.filter((x) => !x.ok).map((x) => ({ kind: "恒等式" as const, def: x.def, detail: `${x.why}：${x.detail ?? ""}` })),
    ...b.ranges.filter((x) => !x.ok).map((x) => ({ kind: "値域" as const, def: x.def, detail: `${x.on}：${x.detail ?? ""}` })),
    ...b.examples.filter((x) => !x.ok).map((x) => ({ kind: "出どころの例" as const, def: x.def, detail: `${x.source}：${x.detail ?? ""}` })),
  ];
  const unmarked = input.pages.map((t) => {
    const items = countUnmarked(t.text);
    const limit = limits[t.page] ?? 0;
    return { page: t.page, count: items.length, limit, over: items.length > limit, items };
  });
  const names = new Set(input.pages.map((p) => p.page));
  const limitErrors = Object.keys(limits).filter((k) => !names.has(k)).map((k) => `上限の表の ${k} は本文に無い（節の名前が変わった・消えた）`);
  const mismatches = findings.filter((f) => !f.ok).map((f) => ({ page: f.at, id: f.id, ...(f.fmt ? { fmt: f.fmt } : {}), ...(f.expected !== undefined ? { expected: f.expected } : {}), actual: f.page, why: f.why ?? "" }));
  const refused = findings.filter((f) => f.ok && f.refusedAs !== undefined).map((f) => ({ page: f.at, id: f.id, why: f.refusedAs! }));
  const byLevel: Record<string, number> = {};
  for (const f of findings) if (f.ok && f.kind === "def" && f.refusedAs === undefined) byLevel[`段${f.level}`] = (byLevel[`段${f.level}`] ?? 0) + 1;
  return {
    ok: inputErrors.length === 0 && mismatches.length === 0 && book.length === 0 && !unmarked.some((u) => u.over) && limitErrors.length === 0,
    inputErrors,
    mismatches,
    refused,
    book,
    unmarked,
    limitErrors,
    summary: {
      pages: input.pages.length,
      marks: findings.length,
      matched: findings.filter((f) => f.ok).length,
      byLevel,
      refused: refused.length,
      unmarked: unmarked.reduce((s, u) => s + u.count, 0),
      book: { identities: b.identities.length, ranges: b.ranges.length, examples: b.examples.length },
    },
  };
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** 入力を読む。本文は texts.json（[{page, text}]）か、--html のフォルダーの .html（page はフォルダーからの道。.html を除く）。
 *  marks.json は読まない（印は本文から拾う）。置いてあれば、古い形のままの誤りとして止める。 */
export function readSite(dir: string, htmlDir?: string): SiteInput {
  if (existsSync(join(dir, "marks.json"))) throw new Error("marks.json は使わない（印は本文から拾う。docs/using.md）。消して、本文に印を残す");
  let pages: SitePage[];
  if (htmlDir) {
    const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
    pages = files(htmlDir)
      .filter((f) => f.endsWith(".html"))
      .sort()
      .map((f) => ({ page: relative(htmlDir, f).replace(/\\/g, "/").replace(/\.html$/, ""), text: readFileSync(f, "utf8") }));
  } else {
    if (!existsSync(join(dir, "texts.json"))) throw new Error("texts.json が無い（本文を書き出すか、--html で公開するページのフォルダーを指す）");
    pages = readJson(join(dir, "texts.json")) as SitePage[];
  }
  return {
    definitions: readJson(join(dir, "definitions.json")) as SiteInput["definitions"],
    data: readJson(join(dir, "data.json")) as Raw,
    pages,
  };
}

function main(argv: string[]): number {
  const opt = (k: string) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const dir = opt("--dir");
  if (!dir) {
    console.error("使い方：node assure-check.mjs --dir out/site/assure [--html ページのフォルダー] [--limits 上限.json] [--json 報告.json]");
    return 2;
  }
  let input: SiteInput, limits: Record<string, number> = {};
  try {
    input = readSite(dir, opt("--html"));
    const l = opt("--limits");
    if (l) limits = readJson(l) as Record<string, number>;
  } catch (e) {
    console.error(`✗ 入力を読めない：${e instanceof Error ? e.message : String(e)}`);
    return 2;
  }
  const r = checkSite(input, limits);
  const out = opt("--json");
  if (out) writeFileSync(out, JSON.stringify(r, null, 1) + "\n");
  const s = r.summary;
  for (const e of r.inputErrors) console.log(`✗ 入力：${e}`);
  console.log(`節 ${s.pages}・印 ${s.marks}・一致 ${s.matched}（${Object.entries(s.byLevel).map(([k, v]) => `${k} ${v}`).join("・") || "—"}・求められない ${s.refused}）・印の無い数 ${s.unmarked}`);
  for (const x of r.mismatches) console.log(`✗ ${x.page} ${x.id}${x.fmt ? `|${x.fmt}` : ""}：ページ ${x.actual} ／ 照合 ${x.expected ?? "—"}：${x.why}`);
  for (const x of r.book) console.log(`✗ 定義の本（${x.kind}）${x.def}：${x.detail}`);
  for (const u of r.unmarked.filter((u) => u.over)) console.log(`✗ ${u.page}：印の無い数 ${u.count}（上限 ${u.limit}${u.limit === 0 ? "。上限の表に無い節は 0" : ""}）`);
  for (const e of r.limitErrors) console.log(`✗ ${e}`);
  console.log(r.ok ? "✓ 照合 OK" : "✗ 照合で止める");
  return r.inputErrors.length ? 2 : r.ok ? 0 : 1;
}

const self = (() => {
  try {
    return process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (self) process.exitCode = main(process.argv.slice(2));
