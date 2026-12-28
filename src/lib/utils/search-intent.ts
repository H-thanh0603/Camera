import type { CatalogParsed } from "./catalog-params";

/**
 * Tách ý định từ câu tìm kiếm tiếng Việt (có hoặc không dấu), không cần AI:
 * "máy ảnh Leica dưới 200 triệu còn hàng" → loại + giá + còn hàng + "Leica".
 * Tên hãng để lại trong từ khoá — tìm kiếm server đã khớp theo hãng.
 *
 * ponytail: luật cố định, không hiểu câu vòng vo ("đừng đắt quá"); khi log
 * tìm kiếm cho thấy trượt nhiều thì thay bằng model phân loại ở chính hàm này.
 */
export type SearchIntent = Pick<CatalogParsed, "search" | "categories" | "minPrice" | "maxPrice" | "inStockOnly" | "sort">;

const UNITS: Record<string, number> = {
  k: 1e3, nghin: 1e3, ngan: 1e3,
  tr: 1e6, trieu: 1e6, cu: 1e6,
  ty: 1e9, ti: 1e9,
};
const NUM = String.raw`(\d+(?:[.,]\d+)*)(?![.,]?\d)\s*(k|nghin|ngan|trieu|tr|cu|ty|ti)?(?:\s*(?:vnd|dong|d))?(?![a-z0-9])`;
const START = "(?<![a-z0-9])";
const RANGE = new RegExp(`${START}(?:(?:gia|tu|tam|khoang|trong)\\s+)*${NUM}\\s*(?:-|–|den|toi)\\s*${NUM}`);
const MAX = new RegExp(`(?:${START}(?:gia\\s+)?(?:duoi|toi da|khong qua|re hon|nho hon)|<=?)\\s*${NUM}`);
const MIN = new RegExp(`(?:${START}(?:gia\\s+)?(?:tren|tu|hon|it nhat|toi thieu)|>=?)\\s*${NUM}`);
const AROUND = new RegExp(`${START}(?:gia\\s+)?(?:khoang|tam|co)\\s+${NUM}`);

/** Cụm cụ thể đứng trước: "túi máy ảnh" là túi, không phải máy ảnh. */
const CATEGORIES: [RegExp, string][] = [
  [/(?<![a-z0-9])(?:balo|ba lo|tui)(?: dung)?(?: may anh)?(?![a-z0-9])/, "bag"],
  [/(?<![a-z0-9])(?:chan may(?: anh)?|tripod)(?![a-z0-9])/, "tripod"],
  [/(?<![a-z0-9])the nho(?: may anh)?(?![a-z0-9])/, "storage"],
  [/(?<![a-z0-9])pin(?: may anh)?(?![a-z0-9])/, "battery"],
  [/(?<![a-z0-9])den (?:flash|led|studio|chup)(?![a-z0-9])/, "lighting"],
  [/(?<![a-z0-9])(?:ong kinh|lens)(?: may anh)?(?![a-z0-9])/, "lens"],
  [/(?<![a-z0-9])(?:may anh|camera)(?![a-z0-9])/, "camera"],
];
const IN_STOCK = /(?<![a-z0-9])(?:con hang|co san|san hang)(?![a-z0-9])/;
const SORTS: [RegExp, NonNullable<SearchIntent["sort"]>][] = [
  [/(?<![a-z0-9])(?:gia )?re nhat(?![a-z0-9])/, "price_asc"],
  [/(?<![a-z0-9])(?:dat|cao cap) nhat(?![a-z0-9])/, "price_desc"],
  [/(?<![a-z0-9])ban chay(?: nhat)?(?![a-z0-9])/, "best_selling"],
  [/(?<![a-z0-9])moi nhat(?![a-z0-9])/, "newest"],
];
const FILLER = /(?<![a-z0-9])(?:toi|minh|can|muon|tim|mua|cho|gia|loai|nao|co|va|chiec|cai)(?![a-z0-9])/g;

/** Bỏ dấu, giữ nguyên độ dài để cắt đúng vị trí trên chuỗi gốc. */
function fold(s: string): string {
  return [...s].map((ch) => ch.normalize("NFD")[0]!.toLowerCase().replace("đ", "d")).join("");
}

function toVnd(raw: string, unit: string | undefined): number {
  // Có đơn vị: "1,5 tỷ" là số thập phân. Không đơn vị: "200.000.000" là phân nhóm.
  const n = unit && /^\d+[.,]\d{1,2}$/.test(raw) ? Number(raw.replace(",", ".")) : Number(raw.replace(/[.,]/g, ""));
  return Math.round(n * (unit ? UNITS[unit]! : 1));
}

/** Dưới 10.000đ không phải giá ("8k video", "từ 50mm"). */
const isPrice = (n: number) => n >= 10_000 && n <= 1e12;

export function parseSearchIntent(input: string): SearchIntent {
  let text = [...input.normalize("NFC")];
  let folded = fold(text.join(""));
  const intent: SearchIntent = {};

  const cut = (m: RegExpExecArray) => {
    const end = m.index + m[0].length;
    text = text.map((ch, i) => (i >= m.index && i < end ? " " : ch));
    folded = folded.slice(0, m.index) + " ".repeat(m[0].length) + folded.slice(end);
  };

  const range = RANGE.exec(folded);
  if (range) {
    const max = toVnd(range[3]!, range[4]);
    const min = toVnd(range[1]!, range[2] ?? range[4]);
    if (isPrice(min) && isPrice(max) && min <= max) {
      Object.assign(intent, { minPrice: min, maxPrice: max });
      cut(range);
    }
  }
  if (intent.maxPrice === undefined) {
    for (const [re, apply] of [
      [MAX, (v: number) => ({ maxPrice: v })],
      [MIN, (v: number) => ({ minPrice: v })],
      [AROUND, (v: number) => ({ minPrice: Math.round(v * 0.8), maxPrice: Math.round(v * 1.2) })],
    ] as const) {
      const m = re.exec(folded);
      const value = m ? toVnd(m[1]!, m[2]) : 0;
      if (!m || !isPrice(value)) continue;
      Object.assign(intent, apply(value));
      cut(m);
      if (re !== MAX) break; // "trên 50 triệu dưới 100 triệu": max rồi vẫn xét min
    }
  }

  for (const [re, category] of CATEGORIES) {
    const m = re.exec(folded);
    if (!m) continue;
    intent.categories = [category];
    cut(m);
    break;
  }
  const stock = IN_STOCK.exec(folded);
  if (stock) {
    intent.inStockOnly = true;
    cut(stock);
  }
  for (const [re, sort] of SORTS) {
    const m = re.exec(folded);
    if (!m) continue;
    intent.sort = sort;
    cut(m);
    break;
  }

  // Không tách được gì → giữ nguyên câu, hành vi tìm kiếm như cũ.
  if (Object.keys(intent).length === 0) return { search: input.trim() || undefined };
  for (const m of [...folded.matchAll(FILLER)]) cut(m);
  const rest = text.join("").replace(/\s+/g, " ").trim();
  if (rest) intent.search = rest;
  return intent;
}
