#!/usr/bin/env python3
"""小売の計数の契約（consumers/retail/contracts.json）の、Tally と独立した答えを作る（2026-12-10）。

契約の木は読まない。定義書（Test4 の references/01-foundation）の式を、ここで Fraction に書き写して計算する。
契約の木が定義と違えば、Tally の答えとここが食い違って見つかる（物差し「契約の木＝求める量」の一部）。
粗売上は「コア売上 ＋ 売変額」（売変はコアにしか付かない：渡辺さん 2026-12-10）。率を通さないので、全部を廃棄した日も止まらない。

    python3 scripts/retail.py   # out/retail.json を書く（test/retail.test.ts が読む）
"""
from __future__ import annotations

import json
from fractions import Fraction as F
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class Stop(Exception):
    pass


def ratio(num: F, den: F) -> F:
    return F(0) if den == 0 else num / den   # ゼロ除算 → 0（登録簿の「ゼロ除算」の欄）


def answers(d: dict[str, str]) -> dict[str, str]:
    x = {k: F(v) for k, v in d.items()}
    out: dict[str, str] = {}
    v: dict[str, F] = {}

    def put(k: str, f):
        try:
            v[k] = f()
            out[k] = str(v[k].numerator) if v[k].denominator == 1 else f"{v[k].numerator}/{v[k].denominator}"
        except (Stop, KeyError, ZeroDivisionError) as e:
            out[k] = "止める"

    put("R-GPR", lambda: ratio(x["粗利益"], x["総売上"]))
    put("R-DSC", lambda: ratio(x["売変額"], x["総売上"] + x["売変額"]))
    put("R-MKP", lambda: ratio(x["仕入売価"] - x["仕入原価"], x["仕入売価"]))
    put("R-INV-COGS", lambda: x["期首在庫"] + x["総仕入原価"] - x["期末在庫"])
    put("R-INV-GP", lambda: x["総売上"] - v["R-INV-COGS"])
    put("R-INV-GPR-AFTER", lambda: ratio(v["R-INV-GP"] - x["原価算入費"], x["総売上"]))
    put("R-CORE", lambda: x["総売上"] - x["花売価"] - x["産直売価"])

    put("R-EST-GROSS", lambda: v["R-CORE"] + x["売変額"])
    put("R-EST-COST", lambda: v["R-EST-GROSS"] * (1 - v["R-MKP"]) + x["原価算入費"])
    def ideal():   # 率の式（値入率 − 売変率）÷（1 − 売変率）。売変率はコアの粗売上に対する割合。分母が 0 なら 0
        g = v["R-EST-GROSS"]
        if g == 0:
            return F(0)
        d = x["売変額"] / g
        return F(0) if d == 1 else (v["R-MKP"] - d) / (1 - d)

    put("R-IDEAL-GPR", ideal)
    put("R-EST-MARGIN", lambda: v["R-CORE"] - v["R-EST-COST"])
    put("R-EST-RATE", lambda: ratio(v["R-EST-MARGIN"], v["R-CORE"]))
    return out


def main() -> None:
    src = json.loads((ROOT / "consumers" / "retail" / "contracts.json").read_text(encoding="utf-8"))
    res = [{"name": ds["name"], "answers": answers(ds["data"])} for ds in src["datasets"]]
    (ROOT / "out").mkdir(exist_ok=True)
    (ROOT / "out" / "retail.json").write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"小売の計数：データ {len(res)} 組の答えを作った")


if __name__ == "__main__":
    main()
