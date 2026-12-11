// 定義の式の場合分け { if, then, else }（実装のレビュー T-56。渡辺さん 2026-12-11：勧めのとおり木に 1 つ足す）。
// 確かめる対象：結び付け（bind・show）と照合（check）が、それぞれ別の作りで同じ場合分けをすること。
// 想定する故障と見つけ方：
//   選ばなかった側も計算して断る（分母が 0 の側で割る）→ 分母 0 のデータで、then の 0 が返るか
//   then と else の取り違え → 両方のデータで値を比べる
//   条件が 0・1 以外（2 や並び）でも通る → 結び付けは理由付きで断り、照合は止める
//   結び付けと照合の片方だけが場合分けを読む → ページを結び付けで作り、照合で一致するか
import { describe, expect, it } from "vitest";
import { bind, show, type Book } from "../src/bind";
import { check } from "../src/check";

// 小売の「分母が 0 なら 0」：売上が 0 の日の粗利率は 0
const rate = (cond: unknown) => ({
  definitions: [
    {
      id: "r:margin",
      meaning: "粗利率（売上が 0 の日は 0）",
      expr: { if: cond, then: { num: "0" }, else: { call: "P-DIV", args: [{ data: "profit" }, { data: "sales" }] } },
    },
  ],
});
const zero = { call: "P-EQ", args: [{ data: "sales" }, { num: "0" }] };
const B = rate(zero) as unknown as Book;

describe("場合分け { if, then, else }", () => {
  it("条件が 1 なら then だけを計算する（分母 0 の側で割らない）", () => {
    expect(show(B, "r:margin", { profit: "0", sales: "0" }, "pct:1")).toMatchObject({ ok: true, text: "0.0" });
    expect(show(B, "r:margin", { profit: "30", sales: "120" }, "pct:1")).toMatchObject({ ok: true, text: "25.0" });
  });
  it("条件が 0・1 以外なら、結び付けは理由付きで断り、照合は止める", () => {
    const bad = rate({ data: "sales" }) as unknown as Book;
    const r = bind(bad, "r:margin", { profit: "30", sales: "120" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/0 か 1/);
    const page = `<span data-def="r:margin" data-fmt="pct:1">25.0</span>`;
    const f = check(page, bad as never, { profit: "30", sales: "120" }).findings[0]!;
    expect(f.ok).toBe(false);
    expect(f.why).toMatch(/0 でも 1 でもない/);
  });
  it("結び付けで作ったページを、照合が別の作りで計算し直して一致する（両方のデータで）", () => {
    for (const d of [{ profit: "0", sales: "0" }, { profit: "30", sales: "120" }, { profit: "-5", sales: "40" }]) {
      const s = show(B, "r:margin", d, "pct:1");
      expect(s.ok).toBe(true);
      if (!s.ok) continue;
      const page = `<span data-def="r:margin" data-fmt="pct:1">${s.text}</span>`;
      expect(check(page, B as never, d).findings.every((f) => f.ok)).toBe(true);
      // then と else を取り違えた定義の本では、照合が止まる（売上 0 の日は割れずに止まり、ほかの日は 0 と比べて止まる）
      const swapped = { definitions: [{ ...B.definitions[0]!, expr: { if: zero, then: (B.definitions[0]!.expr as any).else, else: { num: "0" } } }] };
      expect(check(page, swapped as never, d).findings.every((f) => f.ok)).toBe(d.profit === "0" && d.sales !== "0");
    }
  });
});
