// 照合の束の入口（2026-12-11。統計の教材の依頼：案A、教材の CI から公開の前に走らせる）。
// 教材の build が書き出す 4 つのファイル（定義の本・元のデータ・印の一覧・節ごとの本文）を読み、
// 印ごとに計算し直して比べ、定義の本を確かめ（恒等式・値域・出どころの例）、節ごとに印の無い数を数える。
// 結び付け（src/bind.ts）のコードは読まない。dist/assure-check.mjs に束ねる（scripts/bundle.mjs）。
//
//   node assure-check.mjs --dir out/site/assure [--limits 上限.json] [--json 報告.json]
//
// 終了コード：0＝全部一致、1＝一致しない印・定義の本の誤り・上限を超えた印の無い数がある、2＝入力を読めない。
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { checkBook, checkMark, countUnmarked, type Def, type Finding, type Mark, type Raw } from "./check";

/** 教材の印の一覧の 1 行（marks.json）。def か data のどちらか 1 つ */
export type SiteMark = { page: string; def?: string; data?: string; fmt?: string; data_args?: Record<string, string>; text: string; refused?: string };
export type SiteInput = { definitions: { definitions: Def[] }; data: Raw; marks: SiteMark[]; texts: { page: string; text: string }[] };

export type SiteReport = {
  ok: boolean;
  /** 一致しない印（どこで・期待と実際・理由） */
  mismatches: { page: string; id: string; fmt?: string; expected?: string; actual: string; why: string }[];
  /** ページが「求められない」と出し、照合でも求められなかった印（理由付き） */
  refused: { page: string; id: string; why: string }[];
  /** 定義の本の誤り（恒等式・値域・出どころの例） */
  book: { kind: "恒等式" | "値域" | "出どころの例"; def: string; detail: string }[];
  /** 節ごとの印の無い数 */
  unmarked: { page: string; count: number; limit?: number; over: boolean; items: { text: string; around: string }[] }[];
  /** 数：印・一致・保証の段ごと */
  summary: { marks: number; matched: number; byLevel: Record<string, number>; unmarked: number; book: { identities: number; ranges: number; examples: number } };
};

/** 4 つの入力を照らす。投げない（読めない入力は、その印の理由になる）。 */
export function checkSite(input: SiteInput, limits: Record<string, number> = {}): SiteReport {
  const defs = input.definitions.definitions;
  const findings: (Finding & { at: string })[] = input.marks.map((m) => {
    const kind = m.def !== undefined ? "def" : "data";
    const mark: Mark = {
      page: m.page,
      kind,
      id: (m.def ?? m.data)!,
      text: m.text,
      ...(m.fmt !== undefined ? { fmt: m.fmt } : {}),
      ...(m.refused !== undefined ? { refused: m.refused } : {}),
      ...(m.data_args ? { args: m.data_args } : {}),
    };
    if ((m.def === undefined) === (m.data === undefined)) return { kind, id: String(m.def ?? m.data), page: m.text, ok: false, level: 0, why: "def と data のどちらか 1 つを書く", at: m.page };
    return { ...checkMark(defs, input.data, mark), at: m.page };
  });
  const b = checkBook(defs, input.data);
  const book: SiteReport["book"] = [
    ...b.identities.filter((x) => !x.ok).map((x) => ({ kind: "恒等式" as const, def: x.def, detail: `${x.why}：${x.detail ?? ""}` })),
    ...b.ranges.filter((x) => !x.ok).map((x) => ({ kind: "値域" as const, def: x.def, detail: `${x.on}：${x.detail ?? ""}` })),
    ...b.examples.filter((x) => !x.ok).map((x) => ({ kind: "出どころの例" as const, def: x.def, detail: `${x.source}：${x.detail ?? ""}` })),
  ];
  const unmarked = input.texts.map((t) => {
    const items = countUnmarked(t.text);
    const limit = limits[t.page];
    return { page: t.page, count: items.length, ...(limit !== undefined ? { limit } : {}), over: limit !== undefined && items.length > limit, items };
  });
  const mismatches = findings.filter((f) => !f.ok).map((f) => ({ page: f.at, id: f.id, ...(f.fmt ? { fmt: f.fmt } : {}), ...(f.expected !== undefined ? { expected: f.expected } : {}), actual: f.page, why: f.why ?? "" }));
  const refused = findings.filter((f) => f.ok && f.expected === "（求められない）").map((f) => ({ page: f.at, id: f.id, why: f.why ?? "" }));
  const byLevel: Record<string, number> = {};
  for (const f of findings) if (f.ok && f.kind === "def") byLevel[`段${f.level}`] = (byLevel[`段${f.level}`] ?? 0) + 1;
  return {
    ok: mismatches.length === 0 && book.length === 0 && !unmarked.some((u) => u.over),
    mismatches,
    refused,
    book,
    unmarked,
    summary: {
      marks: findings.length,
      matched: findings.filter((f) => f.ok).length,
      byLevel,
      unmarked: unmarked.reduce((s, u) => s + u.count, 0),
      book: { identities: b.identities.length, ranges: b.ranges.length, examples: b.examples.length },
    },
  };
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** 4 つのファイルを読む。texts は texts.json か、marks.json を {marks, texts} の形で書いたもの。 */
export function readSite(dir: string): SiteInput {
  const m = readJson(join(dir, "marks.json")) as SiteMark[] | { marks: SiteMark[]; texts: SiteInput["texts"] };
  const texts = Array.isArray(m) ? (existsSync(join(dir, "texts.json")) ? (readJson(join(dir, "texts.json")) as SiteInput["texts"]) : []) : m.texts;
  return {
    definitions: readJson(join(dir, "definitions.json")) as SiteInput["definitions"],
    data: readJson(join(dir, "data.json")) as Raw,
    marks: Array.isArray(m) ? m : m.marks,
    texts,
  };
}

function main(argv: string[]): number {
  const opt = (k: string) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const dir = opt("--dir");
  if (!dir) {
    console.error("使い方：node assure-check.mjs --dir out/site/assure [--limits 上限.json] [--json 報告.json]");
    return 2;
  }
  let input: SiteInput, limits: Record<string, number> = {};
  try {
    input = readSite(dir);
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
  console.log(`印 ${s.marks}・一致 ${s.matched}（${Object.entries(s.byLevel).map(([k, v]) => `${k} ${v}`).join("・") || "—"}）・求められない ${r.refused.length}・印の無い数 ${s.unmarked}`);
  for (const x of r.mismatches) console.log(`✗ ${x.page} ${x.id}${x.fmt ? `|${x.fmt}` : ""}：ページ ${x.actual} ／ 照合 ${x.expected ?? "—"}：${x.why}`);
  for (const x of r.book) console.log(`✗ 定義の本（${x.kind}）${x.def}：${x.detail}`);
  for (const u of r.unmarked.filter((u) => u.over)) console.log(`✗ ${u.page}：印の無い数 ${u.count}（上限 ${u.limit}）`);
  console.log(r.ok ? "✓ 照合 OK" : "✗ 照合で止める");
  return r.ok ? 0 : 1;
}

const self = (() => {
  try {
    return process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (self) process.exitCode = main(process.argv.slice(2));
