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

## 確かめる

```sh
npm ci
npm run check                                # lock・見本・型・テスト
node scripts/sync-tally.mjs --from ../tally  # Tally の新しい束を取り込む
```

## ライセンス

MIT
