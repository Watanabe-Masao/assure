# Assure

[Tally](https://github.com/Watanabe-Masao/tally) の外から、Tally が公開した束（`vendor/`）が約束どおりに計算するかを確かめる。設計の段の途中。

- Tally は Assure を知らない。Assure は Tally の元（src）を読まず、使う側と同じ束を、版と sha256（`tally.lock.json`）で固定して確かめる。
- 答えの見本（`test/fixtures/reference.json`）は、Tally と別の作り方（Python の標準ライブラリの Fraction・Decimal）で `scripts/oracle.py` が作る。期待値と実際値が同じ誤りを共有しないため。
- 設計と決まりの正本は Tally の [docs/design.md](https://github.com/Watanabe-Masao/tally/blob/main/docs/design.md)。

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
