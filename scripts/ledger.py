#!/usr/bin/env python3
"""使う側の台帳の写しから、Tally に当てる見本（cases）を作る（2026-12-10。確かめの作り直しの 2）。

台帳の写し（ledger/<使う側>.json）は、使う側が実際にページに出した数と、そのデータ（文字）と式。
ここで、写しの各行について、Tally とは別の 2 つの答えを毎回作り直す（記録をコミットしない。書いた側が書き換えられないように）：

  答え A：Python の構文木を自分で歩いて、Fraction（ちょうど）と Decimal（60 桁。根だけ）で計算する。
          Tally のコードも、使う側の計算の関数も使わない。関数の名前は定義どおりに、ここで実装する。
  答え B：同じ式を numpy（倍精度の浮動小数）で計算する。作り方が A とも Tally とも違う 2 つ目の出どころ。

Tally に渡す形（契約の木 {op,args}・{sym}・{num}）に直せない式は「まだ」として、理由を付けて数える（落とさない）。
直すときに式の意味を変えない：直した木は Tally が計算し、A・B と突き合わせるので、直し違いは不一致として見つかる。

    python3 scripts/ledger.py                    # out/cases.json を作る（test/ledger.test.ts が読む）
    python3 scripts/ledger.py --import 台帳 データ --name stats2 --source 出どころ   # 写しを取り込む
"""
from __future__ import annotations

import ast
import hashlib
import json
import math
import sys
from decimal import ROUND_HALF_UP, Decimal, getcontext
from fractions import Fraction
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LEDGERS = ROOT / "ledger"
OUT = ROOT / "out" / "cases.json"
getcontext().prec = 60


# ---------------------------------------------------------------- 取り込み
def import_ledger(ledger: Path, env: Path, name: str, source: str) -> None:
    rows = json.loads(ledger.read_text(encoding="utf-8"))["rows"]
    seen: dict[tuple, dict] = {}
    for r in rows:
        k = (r["kind"], r["expr"], r["spec"])
        if k in seen:
            s = seen[k]
            s["n"] += 1
            if r["text"] is not None:   # 文字なし（None）は数のまま使った所（ラボの値など）
                if s["text"] is not None and s["text"] != r["text"]:
                    raise SystemExit(f"同じ式で出した文字が違う：{k}")
                s["text"] = r["text"]
            continue
        seen[k] = {"kind": r["kind"], "expr": r["expr"], "spec": r["spec"], "text": r["text"], "n": 1}
    out = {
        "note": "使う側の台帳の写し（scripts/ledger.py --import で取り込む。手で直さない）。出した数の式・書式・ページの文字と、使ったデータ",
        "source": source,
        "rows": sorted(seen.values(), key=lambda r: (r["kind"], r["expr"], r["spec"])),
        "data": json.loads(env.read_text(encoding="utf-8")),
    }
    LEDGERS.mkdir(exist_ok=True)
    (LEDGERS / f"{name}.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"取り込んだ：{name}（式 {len(seen)}・出した数 {len(rows)}）")


# ---------------------------------------------------------------- 答え A（Fraction・Decimal）
class Unsupported(Exception):
    pass


def num_text(node: ast.AST, src: str) -> str:
    return ast.get_source_segment(src, node) or ""


def dec(x) -> Decimal:
    if isinstance(x, Decimal):
        return x
    return Decimal(x.numerator) / Decimal(x.denominator)


def half_up(x, n: int):
    """小数第 n 位への四捨五入（0 から遠い方）。ちょうどの数は Fraction のまま。"""
    if isinstance(x, Fraction):
        s = 1 if x >= 0 else -1
        m = abs(x) * 10**n
        return s * Fraction(math.floor(m + Fraction(1, 2)), 10**n)
    return Fraction(dec(x).quantize(Decimal(1).scaleb(-n), rounding=ROUND_HALF_UP))


def a_sqrt(x):
    if isinstance(x, Fraction):
        if x < 0:
            raise ValueError("負の数の平方根")
        n, d = math.isqrt(x.numerator), math.isqrt(x.denominator)
        if n * n == x.numerator and d * d == x.denominator:
            return Fraction(n, d)
    return dec(x).sqrt()


def a_mean(xs):
    xs = list(xs)
    if not xs:
        raise ValueError("空の平均")
    return sum(xs, Fraction(0)) / len(xs)


def a_median(xs):
    s = sorted(xs)
    n = len(s)
    if n == 0:
        raise ValueError("空の中央値")
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def a_var(xs, ddof):
    xs = list(xs)
    m = a_mean(xs)
    return sum(((x - m) ** 2 for x in xs), Fraction(0)) / (len(xs) - ddof)


def a_mode(xs):
    xs = list(xs)
    best = max(xs.count(x) for x in xs)
    ms = [x for x in dict.fromkeys(xs) if xs.count(x) == best]
    if len(ms) != 1:
        raise ValueError("最頻値が 1 つに決まらない")
    return ms[0]


FUNCS_A = {
    "sum": lambda xs, start=Fraction(0): sum(xs, start),
    "len": lambda xs: Fraction(len(list(xs))),
    "sorted": lambda xs: sorted(xs),
    "mean": a_mean,
    "median": a_median,
    "mode": a_mode,
    "max": lambda *a: max(a[0]) if len(a) == 1 else max(a),
    "min": lambda *a: min(a[0]) if len(a) == 1 else min(a),
    "abs": abs,
    "round": lambda x, n=0: half_up(x, int(n)),
    "range": lambda *a: [Fraction(i) for i in range(*(int(x) for x in a))],
    "stdev": lambda xs: a_sqrt(a_var(xs, 1)),
    "pstdev": lambda xs: a_sqrt(a_var(xs, 0)),
    "variance": lambda xs: a_var(xs, 1),
    "pvariance": lambda xs: a_var(xs, 0),
    "sqrt": a_sqrt,
    "floor": lambda x: Fraction(math.floor(x)),
    "ceil": lambda x: Fraction(math.ceil(x)),
}
MODULES = {"statistics", "math"}


def eval_a(expr: str, data: dict):
    src = expr
    tree = ast.parse(expr, mode="eval").body
    env = {k: ([Fraction(x) for x in v] if isinstance(v, list) else Fraction(v)) for k, v in data.items()}
    return ev_a(tree, env, src)


def ev_a(n: ast.AST, env: dict, src: str):
    if isinstance(n, ast.Constant):
        if isinstance(n.value, bool) or not isinstance(n.value, (int, float)):
            raise Unsupported("数でない定数")
        return Fraction(num_text(n, src))  # 書いた文字のまま（浮動小数を経ない）
    if isinstance(n, ast.Name):
        if n.id not in env:
            raise Unsupported(f"知らない名前 {n.id}")
        return env[n.id]
    if isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.USub):
        return -ev_a(n.operand, env, src)
    if isinstance(n, ast.BinOp):
        a, b = ev_a(n.left, env, src), ev_a(n.right, env, src)
        if isinstance(n.op, ast.Pow):
            if isinstance(b, Fraction) and b == Fraction(1, 2):
                return a_sqrt(a)
            if isinstance(b, Fraction) and b.denominator == 1:
                return a ** int(b) if isinstance(a, Fraction) else dec(a) ** int(b)
            raise Unsupported("整数でも 1/2 でもない指数")
        ops = {ast.Add: lambda: a + b, ast.Sub: lambda: a - b, ast.Mult: lambda: a * b, ast.Div: lambda: a / b,
               ast.FloorDiv: lambda: Fraction(math.floor(a / b)), ast.Mod: lambda: a - b * math.floor(a / b)}
        if type(n.op) not in ops:
            raise Unsupported("この演算子")
        if isinstance(a, list) or isinstance(b, list):
            raise Unsupported("並びどうしの四則")
        if isinstance(a, Decimal) or isinstance(b, Decimal):
            a, b = dec(a), dec(b)
        return ops[type(n.op)]()
    if isinstance(n, ast.Call):
        f = n.func
        name = f.attr if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name) and f.value.id in MODULES else (
            f.id if isinstance(f, ast.Name) else None)
        if name is None or name not in FUNCS_A or n.keywords:
            raise Unsupported(f"関数 {ast.unparse(f)}")
        return FUNCS_A[name](*(ev_a(a, env, src) for a in n.args))
    if isinstance(n, ast.GeneratorExp | ast.ListComp) and len(n.generators) == 1:
        g = n.generators[0]
        if not isinstance(g.target, ast.Name) or g.is_async:
            raise Unsupported("内包の形")
        out = []
        for x in ev_a(g.iter, env, src):
            e2 = {**env, g.target.id: x}
            if all(ev_cond(c, e2, src) for c in g.ifs):
                out.append(ev_a(n.elt, e2, src))
        return out
    if isinstance(n, ast.List | ast.Tuple):
        return [ev_a(e, env, src) for e in n.elts]
    if isinstance(n, ast.Subscript):
        xs = ev_a(n.value, env, src)
        if not isinstance(xs, list):
            raise Unsupported("並びでない物の取り出し")
        def idx(e):
            if e is None:
                return None
            v = ev_a(e, env, src)
            if not (isinstance(v, Fraction) and v.denominator == 1):
                raise Unsupported("整数でない番号")
            return int(v)
        if isinstance(n.slice, ast.Slice):
            if n.slice.step is not None:
                raise Unsupported("飛ばしの付いた切り出し")
            return xs[idx(n.slice.lower):idx(n.slice.upper)]
        return xs[idx(n.slice)]
    raise Unsupported(f"この形（{type(n).__name__}）")


def ev_cond(n: ast.AST, env: dict, src: str) -> bool:
    if isinstance(n, ast.Compare):
        vals = [ev_a(n.left, env, src)] + [ev_a(c, env, src) for c in n.comparators]
        cmp = {ast.Lt: lambda a, b: a < b, ast.LtE: lambda a, b: a <= b, ast.Gt: lambda a, b: a > b,
               ast.GtE: lambda a, b: a >= b, ast.Eq: lambda a, b: a == b, ast.NotEq: lambda a, b: a != b}
        return all(cmp[type(o)](vals[i], vals[i + 1]) for i, o in enumerate(n.ops))
    if isinstance(n, ast.BoolOp) and isinstance(n.op, ast.And):
        return all(ev_cond(v, env, src) for v in n.values)
    raise Unsupported("条件の形")


# ---------------------------------------------------------------- 答え B（numpy）
def eval_b(expr: str, data: dict) -> float:
    import numpy as np

    def rnd(x, n=0):
        s = np.sign(x)
        return float(s * np.floor(abs(x) * 10.0**n + 0.5) / 10.0**n)

    def mode(xs):
        v, c = np.unique(np.asarray(xs, dtype=float), return_counts=True)
        if (c == c.max()).sum() != 1:
            raise ValueError("最頻値が 1 つに決まらない")
        return float(v[c.argmax()])

    fns = {"sum": lambda xs: float(np.sum(np.asarray(list(xs), dtype=float))), "len": lambda xs: len(list(xs)),
           "sorted": lambda xs: sorted(xs), "mean": lambda xs: float(np.mean(np.asarray(list(xs), dtype=float))),
           "median": lambda xs: float(np.median(np.asarray(list(xs), dtype=float))), "mode": mode,
           "max": lambda *a: float(np.max(a[0])) if len(a) == 1 else float(max(a)),
           "min": lambda *a: float(np.min(a[0])) if len(a) == 1 else float(min(a)),
           "abs": lambda x: float(np.abs(x)), "round": rnd, "range": lambda *a: list(range(*(int(x) for x in a))),
           "stdev": lambda xs: float(np.std(np.asarray(list(xs), dtype=float), ddof=1)),
           "pstdev": lambda xs: float(np.std(np.asarray(list(xs), dtype=float), ddof=0)),
           "variance": lambda xs: float(np.var(np.asarray(list(xs), dtype=float), ddof=1)),
           "pvariance": lambda xs: float(np.var(np.asarray(list(xs), dtype=float), ddof=0)),
           "sqrt": lambda x: float(np.sqrt(x)), "floor": lambda x: int(np.floor(x)), "ceil": lambda x: int(np.ceil(x))}

    class M:
        pass

    mod = M()
    for k, v in fns.items():
        setattr(mod, k, v)
    env = {k: ([float(x) for x in v] if isinstance(v, list) else float(v)) for k, v in data.items()}
    return float(eval(compile(expr, "<式>", "eval"), {"__builtins__": {}, **fns, "statistics": mod, "math": mod, **env}))  # noqa: S307


# ---------------------------------------------------------------- 契約の木（Tally に渡す形）
CALLS = {"sum": "sum", "len": "count", "mean": "mean", "median": "median", "max": "max", "min": "min", "abs": "abs",
         "stdev": "sampleSd", "pstdev": "dataSd", "variance": "unbiasedVar", "pvariance": "dataVar", "sqrt": "sqrt",
         "floor": "floor", "ceil": "ceil"}


def is_sum_sq(n: ast.AST) -> str | None:
    """sum((x - mean(X)) ** 2 for x in X) → X（偏差平方和の決まった書き方だけを読む）"""
    if not (isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == "sum" and len(n.args) == 1):
        return None
    g = n.args[0]
    if not (isinstance(g, ast.GeneratorExp) and len(g.generators) == 1 and not g.generators[0].ifs):
        return None
    it, t = g.generators[0].iter, g.generators[0].target
    if not (isinstance(it, ast.Name) and isinstance(t, ast.Name)):
        return None
    want = f"({t.id} - mean({it.id})) ** 2"
    return it.id if ast.unparse(g.elt) == ast.unparse(ast.parse(want, mode="eval").body) else None


def count_form(n: ast.AST) -> tuple[str, str, ast.AST | None, ast.AST] | None:
    """sum(1 for x in D if A <= x < B) → ("countInRange", D, A, B)、sum(1 for x in D if x < B) → ("countBelow", D, None, B)。
    決まった書き方だけを読む（端の式に x が出ない物だけ）。左を含み右を含まない、の向きを変えて読まない。"""
    if not (isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == "sum" and len(n.args) == 1 and not n.keywords):
        return None
    g = n.args[0]
    if not (isinstance(g, ast.GeneratorExp) and len(g.generators) == 1 and len(g.generators[0].ifs) == 1):
        return None
    gen = g.generators[0]
    if not (isinstance(g.elt, ast.Constant) and g.elt.value == 1 and isinstance(gen.iter, ast.Name) and isinstance(gen.target, ast.Name)):
        return None
    x, c = gen.target.id, gen.ifs[0]
    if not isinstance(c, ast.Compare):
        return None
    free = lambda e: all(not (isinstance(m, ast.Name) and m.id == x) for m in ast.walk(e))
    is_x = lambda e: isinstance(e, ast.Name) and e.id == x
    if len(c.ops) == 2 and isinstance(c.ops[0], ast.LtE) and isinstance(c.ops[1], ast.Lt) and is_x(c.comparators[0]) \
            and free(c.left) and free(c.comparators[1]):
        return ("countInRange", gen.iter.id, c.left, c.comparators[1])
    if len(c.ops) == 1 and isinstance(c.ops[0], ast.Lt) and is_x(c.left) and free(c.comparators[0]):
        return ("countBelow", gen.iter.id, None, c.comparators[0])
    return None


def half_median(n: ast.AST, data: dict) -> tuple[str, int] | None:
    """四分位数の半分の決め方（中央の値を除いた下半分・上半分の中央値）と同じ書き方だけを読む。
    median(sorted(D)[:h]) → (D, 0)。上半分は、個数が偶数なら median(sorted(D)[h:])、奇数なら median(sorted(D)[h + 1:]) → (D, 2)。
    h は len(D) // 2 か len(sorted(D)) // 2。個数の偶奇は、台帳のデータで決める（奇数で [h:] と書いた物は中央の値を含むので読まない）。"""
    if not (isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == "median" and len(n.args) == 1):
        return None
    a = n.args[0]
    if not (isinstance(a, ast.Subscript) and isinstance(a.slice, ast.Slice) and a.slice.step is None):
        return None
    v = a.value
    if not (isinstance(v, ast.Call) and isinstance(v.func, ast.Name) and v.func.id == "sorted" and len(v.args) == 1
            and isinstance(v.args[0], ast.Name)):
        return None
    d = v.args[0].id
    if not isinstance(data.get(d), list):
        return None
    odd = len(data[d]) % 2 == 1
    norm = lambda e: ast.unparse(e).replace(f"len(sorted({d}))", f"len({d})").replace(" ", "")
    h = f"len({d})//2"
    lo, up = a.slice.lower, a.slice.upper
    if lo is None and up is not None and norm(up) == h:
        return d, 0
    if up is None and lo is not None and norm(lo) == (h + "+1" if odd else h):
        return d, 2
    return None


def to_tree(expr: str, data: dict) -> tuple[dict, list[str]]:
    src = expr
    used: list[str] = []
    elem: dict[str, str] = {}

    def t(n: ast.AST) -> dict:
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)) and not isinstance(n.value, bool):
            return {"num": num_text(n, src)}
        if isinstance(n, ast.Name):
            if n.id not in data:
                raise Unsupported(f"知らない名前 {n.id}")
            if n.id not in used:
                used.append(n.id)
            return {"sym": n.id}
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.USub):
            return {"op": "neg", "args": [t(n.operand)]}
        if isinstance(n, ast.Subscript) and isinstance(n.value, ast.Call) and isinstance(n.value.func, ast.Name) \
                and n.value.func.id == "sorted" and len(n.value.args) == 1 and not n.value.keywords and not isinstance(n.slice, ast.Slice):
            # 何番目に小さい値：P-AT(P-SORT-ASC(D), i)。後ろから数える番号（-k）は、個数−k にする
            lst = {"op": "sort", "args": [t(n.value.args[0])]}
            i = n.slice
            if isinstance(i, ast.UnaryOp) and isinstance(i.op, ast.USub) and isinstance(i.operand, ast.Constant):
                idx = {"op": "sub", "args": [{"op": "count", "args": [lst]}, {"num": num_text(i.operand, src)}]}
            else:
                idx = t(i)
            return {"op": "at", "args": [lst, idx]}
        if isinstance(n, ast.Subscript):
            # データの何番目か（決まった番号だけ）：計算でなくデータを指すことなので、その要素を 1 つの記号の値にする
            if not (isinstance(n.value, ast.Name) and n.value.id in data and isinstance(data[n.value.id], list)
                    and isinstance(n.slice, ast.Constant) and isinstance(n.slice.value, int)):
                raise Unsupported("決まった番号でないデータの取り出し")
            key = f"{n.value.id}[{n.slice.value}]"
            if key not in used:
                used.append(key)
            elem[key] = data[n.value.id][n.slice.value]
            return {"sym": key}
        if isinstance(n, ast.BinOp):
            if isinstance(n.op, ast.Pow) and isinstance(n.right, ast.Constant) and num_text(n.right, src) in ("0.5", ".5"):
                return {"op": "sqrt", "args": [t(n.left)]}
            m = {ast.Add: "add", ast.Sub: "sub", ast.Mult: "mul", ast.Div: "div", ast.Pow: "pow", ast.FloorDiv: "floorDiv",
                 ast.Mod: "mod"}.get(type(n.op))
            if m is None:
                raise Unsupported("この演算子")
            return {"op": m, "args": [t(n.left), t(n.right)]}
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == "sorted" and len(n.args) == 1 and not n.keywords:
            return {"op": "sort", "args": [t(n.args[0])]}
        if isinstance(n, ast.Call):
            cf = count_form(n)
            if cf is not None:
                op, d, a, b = cf
                if d not in data:
                    raise Unsupported(f"知らない名前 {d}")
                if d not in used:
                    used.append(d)
                return {"op": op, "args": [{"sym": d}, *([t(a)] if a is not None else []), t(b)]}
            hm = half_median(n, data)
            if hm is not None:
                d, which = hm
                if d not in used:
                    used.append(d)
                return {"op": "at", "args": [{"op": "quartiles", "args": [{"sym": d}]}, {"num": str(which)}]}
            if isinstance(n.func, ast.Name) and n.func.id == "mode" and len(n.args) == 1:
                # statistics.mode は 1 つに決まる最頻値（答え A・B は、1 つに決まらなければ断る）。決まるとき、すべての最頻値の並びの 0 番目と同じ
                return {"op": "at", "args": [{"op": "modes", "args": [t(n.args[0])]}, {"num": "0"}]}
            x = is_sum_sq(n)
            if x is not None:
                if x not in used:
                    used.append(x)
                return {"op": "sumSq", "args": [{"sym": x}]}
            f = n.func
            name = f.attr if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name) and f.value.id in MODULES else (
                f.id if isinstance(f, ast.Name) else None)
            if n.keywords:
                raise Unsupported("名前つきの引数")
            if name == "round":
                if len(n.args) == 1:
                    return {"op": "round", "args": [t(n.args[0]), {"num": "0"}]}
                return {"op": "round", "args": [t(n.args[0]), t(n.args[1])]}
            if name in ("max", "min") and len(n.args) != 1:
                raise Unsupported(f"{name} に 2 つ以上の値")
            if name not in CALLS:
                raise Unsupported(f"関数 {ast.unparse(f)}")
            if len(n.args) != 1:
                raise Unsupported(f"{name} の引数の数")
            return {"op": CALLS[name], "args": [t(n.args[0])]}
        raise Unsupported(f"この形（{type(n).__name__}）")

    tree = t(ast.parse(expr, mode="eval").body)
    return tree, used, elem


# ---------------------------------------------------------------- 見本を作る
def answer_json(v) -> dict:
    if isinstance(v, Fraction):
        return {"exact": f"{v.numerator}" if v.denominator == 1 else f"{v.numerator}/{v.denominator}"}
    # 根など：小数第 20 位への四捨五入（60 桁の Decimal から）
    return {"round20": format(dec(v).quantize(Decimal("1e-20"), rounding=ROUND_HALF_UP), "f")}


def build() -> dict:
    out = {"note": "scripts/ledger.py が台帳の写しから毎回作る見本（コミットしない）", "ledgers": {}}
    for p in sorted(q for q in LEDGERS.glob("*.json") if q.name != "limits.json"):
        L = json.loads(p.read_text(encoding="utf-8"))
        data = L["data"]
        cases = []
        for r in L["rows"]:
            cid = hashlib.sha256(f"{r['kind']}\n{r['expr']}\n{r['spec']}".encode()).hexdigest()[:12]
            c = {"id": cid, "kind": r["kind"], "expr": r["expr"], "spec": r["spec"], "text": r["text"], "n": r["n"]}
            if r["kind"] != "val":
                c["yet"] = "並びを出す式（{{list}}）は、まだ契約の木にしない"
            else:
                try:
                    tree, used, elem = to_tree(r["expr"], data)
                    c["tree"], c["values"] = tree, {k: elem[k] if k in elem else data[k] for k in used}
                except Unsupported as e:
                    c["yet"] = f"契約の木にできない：{e}"
                try:
                    a = eval_a(r["expr"], data)
                    if isinstance(a, list):
                        raise Unsupported("並びになる")
                    c["a"] = answer_json(a)
                    c["b"] = eval_b(r["expr"], data)
                except (Unsupported, TypeError) as e:
                    c.setdefault("yet", f"答え A を作れない：{e}")
                    c.pop("tree", None)
                except (ValueError, ZeroDivisionError) as e:
                    c["a_error"] = str(e)
            cases.append(c)
        out["ledgers"][p.stem] = {"source": L["source"], "cases": cases}
    return out


def main() -> None:
    if "--import" in sys.argv:
        i = sys.argv.index("--import")
        name = sys.argv[sys.argv.index("--name") + 1]
        source = sys.argv[sys.argv.index("--source") + 1]
        import_ledger(Path(sys.argv[i + 1]), Path(sys.argv[i + 2]), name, source)
        return
    out = build()
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for k, v in out["ledgers"].items():
        cs = v["cases"]
        yet = [c for c in cs if "yet" in c]
        print(f"{k}：式 {len(cs)}（Tally に当てる {len(cs) - len(yet)}・まだ {len(yet)}）")


if __name__ == "__main__":
    main()
