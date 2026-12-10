// 教材の写しのページを作る（使う側の build の代わり。2026-12-11）：{{data:名前}} は元のデータを、{{def:id|書式}} は結び付けで計算した文字を入れる。
// 出す文字には印（data-data・data-def・data-fmt）を付ける。照合は、この印の付いた文字（ページに実際に出た文字）を読む。
import { show, type Book, type Data } from "../../src/bind";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function render(src: string, book: Book, data: Data): string {
  return src
    .replace(/\{\{data:([^}|]+)\}\}/g, (_, k: string) => {
      const v = data[k];
      return typeof v === "string" ? `<span data-data="${esc(k)}">${esc(v)}</span>` : `<span data-data="${esc(k)}" data-refused="元のデータが無い">—</span>`;
    })
    .replace(/\{\{def:([^}|]+)\|([^}]+)\}\}/g, (_, id: string, fmt: string) => {
      const r = show(book, id, data, fmt);
      return r.ok
        ? `<span data-def="${esc(id)}" data-fmt="${esc(fmt)}">${esc(r.text)}</span>`
        : `<span data-def="${esc(id)}" data-fmt="${esc(fmt)}" data-refused="${esc(r.reason)}">—</span>`;
    });
}
