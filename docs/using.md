# アプリから使う（2026-12-11）

アプリ（math-lab・教材の build など）は、Tally に直接触れず、Assure の結び付けの束 `dist/assure-bind.mjs` を通して計算する。

## 取り込み方

1. このリポジトリの `dist/`（`assure-bind.mjs`・`assure-bind.d.mts`・`types/`）を、アプリの中に写す。
2. 写した版（このリポジトリのコミット）と `assure-bind.mjs` の sha256 を、アプリの lock に書く。手で直さない。

束の中に Tally の束が入っている。Tally の版は `tally.lock.json` にある。

## 定義の本

意味の定義はアプリが持つ（JSON）。式は Tally の ID の組み合わせで書く。

```json
{
  "definitions": [
    {
      "id": "stats2:ratio-lab:chain-total",
      "meaning": "2 回の増減の全体の増減率",
      "source": { "where": "教科書 第6章 6.4", "what": "全体の倍率は 2 つの倍率の積" },
      "expr": { "call": "C-CHAIN-RATE-2", "args": [{ "data": "r1" }, { "data": "r2" }] }
    }
  ]
}
```

任意で書ける欄：`range`（値域。`{ "min": "-1", "why": "販売数は 0 以上なので…" }`、含まない端は `"open": ["min"]`）・`identities`（恒等式）・`examples`（出どころの例：データと答えと出どころ）。例があれば、恒等式と値域はそのデータでも当てる。

節は 4 種類：`{ "call": "ID", "args": [...] }`・`{ "data": "元のデータの名前" }`・`{ "def": "ほかの定義の id" }`・`{ "num": "数を書いた文字" }`。数は文字で書く（浮動小数を経ない）。

使える ID と定義は `TALLY_CATALOG`（または Tally の `packages/tally-math/src/catalog.ts`）にある。

## 呼び方

```ts
import { bind, show, showAligned, TALLY_CATALOG } from "./assure-bind.mjs";

const r = show(book, "stats2:ratio-lab:chain-total", { r1: "0.25", r2: "-0.1" }, "pct:1");
if (r.ok) r.text; // "12.5"
else r.reason;     // 断った理由（投げない）
```

- `bind(book, id, data)`：値（Tally の値）か、断った理由。
- `show(book, id, data, 書式)`：見せる文字。書式は `num:d`（小数第 d 位まで）・`pct:d`（×100）・`pctabs:d`（絶対値を ×100）。負の数の印は「−」。
- `showAligned(book, [{ id, data }, …], 種類, 桁の上限)`：並べて比べる数を同じ桁で（「27.6」と「27.60」を並べない）。返る `fmt` をページの印に書く。
- 元のデータは、数を書いた文字（`"0.25"`）か、その並び。

## ページの印（照合が読む）

ページに出す数には印を付ける：計算した数は `<span data-def="id" data-fmt="書式">文字</span>`、元のデータは `<span data-data="名前">文字</span>`。図（SVG）では同じ属性を `text`・`tspan` に付ける。照合（`src/check.ts`。CI で走る）は、この印の付いた文字を、元のデータと定義の本と Tally で計算し直して比べ、印の無い数を数える。

## 教科書の動く図の 9 つのモードで使う ID

| ラボ | モード | ID |
| --- | --- | --- |
| 割合 | base | `P-DIV`・`P-MUL`（部分＝基準量×割合 など） |
| 割合 | point | `P-SUB`（ポイント）・`C-RELATIVE-CHANGE`（%） |
| 割合 | chain | `C-CHAIN-RATE-2`・`C-BACK-RATE` |
| 時系列 | growth | `C-GROWTH-GEOMETRIC`・`C-MEAN`（算術平均の率） |
| 代表値 | mm | `C-MEAN`・`C-MEDIAN`・`C-MODES-REPEATED`・`C-QUARTILES-HALVES`・`C-TRIMMED-MEAN` |
| 代表値 | means | `C-MEAN`・`C-GEOMETRIC-MEAN`・`C-HARMONIC-MEAN`（[a, b] を並びで渡す） |
| 分布 | hist | `P-COUNT-BINS-LEFT-CLOSED`・`C-RELATIVE-FREQUENCIES`・`C-CUMULATIVE-RELATIVE-FREQUENCIES` |
| 尺度 | unit | `P-ADD`・`P-MUL`（換算の数は定義の本に書く） |
| 尺度 | likert | `C-WEIGHTED-MEAN`・`P-COUNTS-MEDIAN-POSITIONS`・`P-AT`・`P-SUM` |

本文でよく出る型：`P-COUNT-IN-RANGE-LEFT-CLOSED`（a 以上 b 未満の個数）・`C-SHARE-BELOW`（累積相対度数）・`C-SHARE-IN-RANGE-LEFT-CLOSED`・`C-RELATIVE-CHANGE`・`C-RATIOS-TO-FIRST`（指数は ×100）。
