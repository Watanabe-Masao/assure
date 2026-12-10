# Assure

アプリと [Tally](https://github.com/Watanabe-Masao/tally) の中間の層。アプリが持つ契約書を読み、意味と Tally の複合関数を結び付け、その結び付きを保証してアプリに計算を渡す。アプリは Tally に直接触れない。設計の段の途中。

- 設計と全体の図：[docs/design.md](docs/design.md)
- アプリから使う：[docs/using.md](docs/using.md)（束 `dist/assure-bind.mjs`、定義の本、呼び方、9 つのモードの ID）
- 今のリポジトリの中身は、0 から考え直す前の形（Tally を外から確かめる道具）。違いは docs/design.md の「今の実装との違い」。

## 今の中身

| 確かめ | 中身 |
| --- | --- |
| `test/core-oracle.test.ts` | 独立した見本とちょうど一致する |
| `test/core-properties.test.ts` | 数学の性質（対称・同変・単調など）。種を固定した性質のテスト |
| `test/core-boundary.test.ts` | 境目・定義域の外・値の種類 |
| `test/present-number.test.ts` | 数の見せ方 |
| `test/retail.test.ts` | 2 つ目の使う側の実例（小売の計数。`consumers/retail/`）を、つないだ契約の評価で確かめる。定義書から書き写した答え（`scripts/retail.py`）・登録簿の不変条件・誤った契約の木を見つけること |
| `test/ledger.test.ts` | 使う側の台帳の写し（`ledger/`）を、使う側と同じ入口（契約の評価）で Tally に当て、出た数を 3 つの答えと突き合わせる。誤った芯を当てると不一致が出ることも確かめる |

## 台帳の突き合わせ

使う側が実際にページに出した数の写しを `ledger/<使う側>.json` に置く（`python3 scripts/ledger.py --import`）。確かめるたびに `scripts/ledger.py` が次を作り直す（`out/`。コミットしない）。

- 答え A：Python の構文木を自分で歩き、Fraction（ちょうど）と 60 桁の Decimal（根）で計算する。Tally のコードも、使う側の計算の関数も使わない。
- 答え B：同じ式を numpy（倍精度）で計算する。
- 契約の木：Tally に渡す形に直せる式だけを直す。直せない式は「まだ」として理由を付けて数え、`ledger/limits.json` の上限を超えたら止める。

Tally の答えが A とちょうど一致し、B と倍精度の誤差の範囲で一致し、ページの文字と Tally の見せ方の文字が同じなら「一致」。1 つでも違えば止める。

## 確かめる

```sh
npm ci
npm run check                                # lock・見本・台帳の答え・型・テスト
node scripts/sync-tally.mjs --from ../tally  # Tally の新しい束を取り込む
```

## ライセンス

MIT
