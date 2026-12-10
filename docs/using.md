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

## 照合を教材の CI から走らせる（案A。公開の前）

照合は結び付けとは別の束 `dist/assure-check.mjs`（結び付けのコードを含まない）。版と sha256 を固定して写し、ブラウザなしで node から走らせる。

```sh
node assure-check.mjs --dir out/site/assure [--limits 上限.json] [--json 報告.json]
```

`--dir` に置く 4 つのファイル（アプリの build が書く）：

| ファイル | 中身 |
| --- | --- |
| `definitions.json` | 定義の本（上の形のまま） |
| `data.json` | 元のデータ `{名前: 数を書いた文字か、その並び}` |
| `marks.json` | 印の一覧 `[{ page, def か data, fmt, data_args?, text, refused? }]` |
| `texts.json` | 節ごとの本文 `[{ page, text }]`（印の付いた所は `<span data-def …>…</span>` のまま。印の無い数を数える） |

- `page`：章と節の id（報告の「どこで」）。
- `data_args`（任意）：同じ定義を別のデータに当てるときの読み替え `{定義の中のデータの名前: data.json の名前}`。
- `refused`（任意）：ページが「求められない」と出した印に、その理由。照合でも求められなければ一致、求められれば不一致。
- `texts` は、`marks.json` を `{ "marks": [...], "texts": [...] }` の形で書いてもよい。
- `--limits`：`{page: 印の無い数の上限}`（アプリが持つ。移すたびに下げる）。

終了コード：0＝全部一致。1＝一致しない印、定義の本の誤り（恒等式・値域・出どころの例）、上限を超えた印の無い数のどれかがある。2＝入力を読めない。
報告（`--json`）：`mismatches`（どこで・期待・実際・理由）・`refused`（求められなかった印と理由）・`book`（定義の本の誤り）・`unmarked`（節ごとの数と、前後の文字）・`summary`（印の数・一致・保証の段ごとの数）。

### 印の無い数の数え方

数とみなすのは、本文の中の数字の並び（全角も。小数点と桁区切りのコンマを含む）。**迷う物は数える**（見逃すより、数えすぎて目に見える方がよい）。数えないのは、数でないと確かに言える物だけ：

1. 印の中（照合する）と、タグの中（図の座標などの属性）
2. 見出し（`#` で始まる行、`<h1>`〜`<h6>`）
3. 番号の語：第N章・節・部・問・項・版、N章・N節（「6.4節」「第6章」）、§N.N
4. 日付と時刻：N年・N月・N月N日・2026-12-11・2026/12/11・12:30
5. 記号の付いた番号と ID：英字・#・_・- に続く数（U04・CH-06・#792・TERM-12）、コードの中（`` `…` ``・`<code>`）
6. 行の頭の箇条書きの番号（「1. 」「1) 」）

数えるもの：裸の節の参照（「7.2を見る」。数えたくなければ「7.2節」か「§7.2」と書く）、「20日」のような場面の数（日付か日数か決まらないので数える）、「1週目」のような番号の付いた語。
