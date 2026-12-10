import { type Def, type Raw } from "./check";
/** 教材の印の一覧の 1 行（marks.json）。def か data のどちらか 1 つ */
export type SiteMark = {
    page: string;
    def?: string;
    data?: string;
    fmt?: string;
    data_args?: Record<string, string>;
    text: string;
    refused?: string;
};
export type SiteInput = {
    definitions: {
        definitions: Def[];
    };
    data: Raw;
    marks: SiteMark[];
    texts: {
        page: string;
        text: string;
    }[];
};
export type SiteReport = {
    ok: boolean;
    /** 一致しない印（どこで・期待と実際・理由） */
    mismatches: {
        page: string;
        id: string;
        fmt?: string;
        expected?: string;
        actual: string;
        why: string;
    }[];
    /** ページが「求められない」と出し、照合でも求められなかった印（理由付き） */
    refused: {
        page: string;
        id: string;
        why: string;
    }[];
    /** 定義の本の誤り（恒等式・値域・出どころの例） */
    book: {
        kind: "恒等式" | "値域" | "出どころの例";
        def: string;
        detail: string;
    }[];
    /** 節ごとの印の無い数 */
    unmarked: {
        page: string;
        count: number;
        limit?: number;
        over: boolean;
        items: {
            text: string;
            around: string;
        }[];
    }[];
    /** 数：印・一致・保証の段ごと */
    summary: {
        marks: number;
        matched: number;
        byLevel: Record<string, number>;
        unmarked: number;
        book: {
            identities: number;
            ranges: number;
            examples: number;
        };
    };
};
/** 4 つの入力を照らす。投げない（読めない入力は、その印の理由になる）。 */
export declare function checkSite(input: SiteInput, limits?: Record<string, number>): SiteReport;
/** 4 つのファイルを読む。texts は texts.json か、marks.json を {marks, texts} の形で書いたもの。 */
export declare function readSite(dir: string): SiteInput;
