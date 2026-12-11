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

場合分け：`{ "if": 条件, "then": 式, "else": 式 }`。条件は 0 か 1 になる式（`P-EQ`・`P-LT`・`P-LE`）で、選んだ側だけを計算する。例：売上が 0 の日は 0 `{ "if": { "call": "P-EQ", "args": [{ "data": "sales" }, { "num": "0" }] }, "then": { "num": "0" }, "else": { "call": "P-DIV", "args": [{ "data": "profit" }, { "data": "sales" }] } }`。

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
node assure-check.mjs --dir out/site/assure [--html 公開するページのフォルダー] [--limits 上限.json] [--json 報告.json]
```

`--dir` に置くもの（アプリの build が書く）：

| ファイル | 中身 |
| --- | --- |
| `definitions.json` | 定義の本（上の形のまま） |
| `data.json` | 元のデータ `{名前: 数を書いた文字か、その並び}` |
| `texts.json` | 公開するページの本文 `[{ page, text }]`。`--html` を使うなら要らない |

- **印は本文から照合が拾う**。印の一覧は書き出さない（`marks.json` が置いてあれば止まる）。本文は、できれば公開する HTML そのもの（`--html`。page はフォルダーからの道、`.html` を除く）。
- `page`：章と節の id（報告の「どこで」と、上限の表の鍵）。
- `--limits`：`{page: 印の無い数の上限}`（アプリが持つ。移すたびに下げる）。**表に無い節は上限 0**。表に本文に無い節があれば止まる。

印に書ける属性（span・SVG の text・tspan）：

| 属性 | 中身 |
| --- | --- |
| `data-def` ＋ `data-fmt` | 計算した数（定義の id と書式） |
| `data-data` | 元のデータ。並びの 1 つなら `data-at`（0 から数える番号）も |
| `data-args` | 同じ定義を別のデータに当てる読み替え `定義の中の名前=data.json の名前; …` |
| `data-refused` | ページが「求められない」と出した理由 |

**止まるもの**（確かめた証拠が無ければ止める）：

- 終了コード 2（入力の誤り）：本文が無い・空、印が 1 つも拾えない、`marks.json` がある、ファイルを読めない。
- 終了コード 1：一致しない印、定義の本の誤り（恒等式・値域・出どころの例）、上限を超えた印の無い数、上限の表の誤り。
- **「求められない」は、定義の本の `refuse_when` に書いた状態でだけ通る**（例：`{ "when": { "call": "P-EQ", "args": [{ "data": "week1" }, { "num": "0" }] }, "why": "基準が 0 のときは増減率を求められない" }`）。通った印は段に数えず、報告の `refused` に理由付きで出る。定義・データの名前・ID が無いことによる失敗は、ページが「—」でも止まる。
- **段 3 は外の出どころの例があるときだけ**。例の `source` は `{ "kind": "文献", "where": "本の名前", "locator": "p.42 例題3" }` の形で書く（kind は 持ち主・文献・公の答え・教材自身。文献と公の答えは locator が要る）。教材自身・文字だけの source の例も確かめるが、段 3 には数えない。

報告（`--json`）：`inputErrors`・`mismatches`（どこで・期待・実際・理由）・`refused`・`book`（定義の本の誤り）・`unmarked`（節ごとの数・上限・前後の文字）・`limitErrors`・`summary`（節・印・一致・保証の段ごとの数）。

### 印の無い数の数え方

数とみなすのは、本文の中の数字の並び（全角も。小数点と桁区切りのコンマを含む）。**迷う物は数える**（見逃すより、数えすぎて目に見える方がよい）。数えないのは、数でないと確かに言える物だけ：

1. 印の中（照合する）と、タグの中（図の座標などの属性）
2. 見出し（`#` で始まる行、`<h1>`〜`<h6>`）
3. 番号の語：第N章・節・部・問・項・版、N章・N節（「6.4節」「第6章」）、§N.N
4. 日付と時刻：N年・N月・N月N日・2026-12-11・2026/12/11・12:30
5. 英字で始まる語に続く数と # に続く数（U04・CH-06・TERM-12・x2・x_1・#792）、コードの中（`` `…` ``・`<code>`）。半角の `-` は、前に英字があるときだけ ID の一部とみなす（`25-10`・`100-80`・`-5` の数は数える）
6. 行の頭の箇条書きの番号（「1. 」「1) 」）

数えるもの：裸の節の参照（「7.2を見る」。数えたくなければ「7.2節」か「§7.2」と書く）、「20日」のような場面の数、「1週目」のような番号の付いた語。
