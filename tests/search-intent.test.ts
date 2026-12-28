import { describe, expect, it } from "vitest";
import { parseSearchIntent } from "@/lib/utils/search-intent";
import { describeCatalogFilters } from "@/lib/utils/catalog-params";

const M = 1_000_000;

describe("parseSearchIntent", () => {
  it.each([
    ["máy ảnh Leica dưới 200 triệu còn hàng", { categories: ["camera"], maxPrice: 200 * M, inStockOnly: true, search: "Leica" }],
    ["ong kinh duoi 100tr", { categories: ["lens"], maxPrice: 100 * M }],
    ["máy ảnh tầm 100–250 triệu", { categories: ["camera"], minPrice: 100 * M, maxPrice: 250 * M }],
    ["từ 100 đến 200 triệu", { minPrice: 100 * M, maxPrice: 200 * M }],
    ["giá từ 500k đến 2tr", { minPrice: 500_000, maxPrice: 2 * M }],
    ["trên 50 triệu dưới 1,5 tỷ", { minPrice: 50 * M, maxPrice: 1500 * M }],
    ["khoảng 100 triệu", { minPrice: 80 * M, maxPrice: 120 * M }],
    ["dưới 200.000.000đ", { maxPrice: 200 * M }],
    ["Ống kính 50mm", { categories: ["lens"], search: "50mm" }],
    ["túi máy ảnh", { categories: ["bag"] }],
    ["lens rẻ nhất", { categories: ["lens"], sort: "price_asc" }],
  ])("%s", (input, expected) => {
    expect(parseSearchIntent(input)).toEqual(expected);
  });

  it.each(["Leica M11", "Medium format", "Cine 8K PL", "24-70mm f/2.8", "Hasselblad 907X & CFV 100C", "Aputure 600d", "Anamorphic", "CFexpress 512GB", "màu đen"])(
    "không đoán bừa: %s",
    (input) => {
      expect(parseSearchIntent(input)).toEqual({ search: input });
    },
  );

  it("mô tả bộ lọc đọc được", () => {
    expect(describeCatalogFilters(parseSearchIntent("máy ảnh Leica dưới 200 triệu còn hàng"))).toBe("Máy ảnh · “Leica” · dưới 200 triệu ₫ · còn hàng");
  });
});
