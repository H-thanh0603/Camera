/**
 * UI tool — `show_catalog`: agent lọc trang /products thay khách.
 * Model chỉ chọn giá trị bộ lọc; URL do server dựng nên không trỏ ra ngoài được.
 * Client tự chuyển trang nếu khách đang ở /products, còn lại chỉ hiện nút.
 */

import { z } from "zod";
import type { CommerceTool } from "../agent/executor";
import { ToolRunError } from "../agent/executor";
import type { CommerceDataSource } from "./data-source";
import { buildCatalogQuery, describeCatalogFilters, type CatalogParsed } from "@/lib/utils/catalog-params";

const MAX_COUNT = 60;

const catalogSchema = z
  .object({
    query: z.string().trim().min(1).max(100).optional().describe("từ khoá tên/dòng máy"),
    category: z.enum(["camera", "lens", "lighting", "tripod", "storage", "battery", "bag", "accessory"]).optional(),
    brand: z.string().trim().min(1).max(60).optional(),
    minPrice: z.number().int().min(0).optional(),
    maxPrice: z.number().int().min(0).optional(),
    inStockOnly: z.boolean().optional(),
    sort: z.enum(["price_asc", "price_desc", "rating_desc", "best_selling"]).optional(),
  })
  .refine((o) => Object.values(o).some((v) => v !== undefined && v !== false), { message: "Cần ít nhất một bộ lọc." });

export interface CatalogLinkPayload {
  href: string;
  label: string;
  count: number;
}

export function showCatalogTool(source: CommerceDataSource): CommerceTool<typeof catalogSchema, { catalog: CatalogLinkPayload; note: string }> {
  return {
    name: "show_catalog",
    description:
      "Lọc trang danh mục sản phẩm cho khách theo loại, hãng, khoảng giá, còn hàng, sắp xếp. Dùng khi khách muốn xem/lọc cả danh sách thay vì vài gợi ý.",
    input: catalogSchema,
    run: async (args) => {
      const { query, category, brand, ...rest } = args;
      const found = await source.searchProducts({ q: query, category, brand, ...rest, limit: MAX_COUNT });
      if (found.length === 0) {
        throw new ToolRunError("not_found", "Không có sản phẩm nào khớp bộ lọc này. Hãy nới điều kiện.");
      }
      const filters: CatalogParsed = {
        page: 1,
        search: query,
        categories: category && [category],
        brands: brand ? [brand] : undefined,
        ...rest,
      };
      return {
        catalog: {
          href: `/products${buildCatalogQuery(filters, {})}`,
          label: describeCatalogFilters(filters),
          count: found.length,
        },
        note: `Đã gửi bộ lọc cho khách (${found.length}${found.length === MAX_COUNT ? "+" : ""} sản phẩm). Chỉ tóm tắt ngắn, không liệt kê lại.`,
      };
    },
  };
}
