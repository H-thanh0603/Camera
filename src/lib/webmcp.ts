/**
 * WebMCP — công bố tool của trang cho AI agent trong trình duyệt.
 * Chuẩn còn thử nghiệm (Chrome origin trial): mọi chỗ chạm API trình duyệt
 * nằm trong registerWebMcpTools() để đổi một nơi khi spec đổi.
 * https://developer.chrome.com/docs/ai/webmcp/imperative-api
 *
 * Không có tool đặt hàng/thanh toán. add_to_cart luôn hỏi khách trước.
 */

import { clampQuantity, resolveVariant, unitPriceOf } from "@/lib/services/cart-service";
import { formatVND } from "@/lib/utils/format";
import type { Product, SlimProduct } from "@/lib/types";

export interface WebMcpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint?: boolean; consequentialHint?: boolean };
  execute: (input: Record<string, unknown>, options?: { signal?: AbortSignal }) => Promise<unknown>;
}

export interface WebMcpDeps {
  fetch: typeof fetch;
  confirm: (message: string) => boolean;
  /** Đưa sản phẩm vào cache + giỏ của client; false nếu không mua được. */
  addToCart: (product: Product, variantId: string | undefined, quantity: number) => boolean;
}

const CATEGORIES = ["camera", "lens", "lighting", "tripod", "storage", "battery", "bag", "accessory"];
const SORTS = ["featured", "newest", "price_asc", "price_desc", "rating_desc", "best_selling"];

function summary(p: Product | SlimProduct) {
  return {
    id: p.id,
    name: p.name,
    brand: p.brand,
    category: p.category,
    priceVND: p.price,
    availability: p.availability,
    stock: p.stock,
    rating: p.rating,
    url: `/products/${p.slug}`,
  };
}

export function createWebMcpTools(deps: WebMcpDeps): WebMcpTool[] {
  async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
    const res = await deps.fetch(url, { signal });
    const body = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(body.error ?? `Yêu cầu thất bại (${res.status}).`);
    return body;
  }
  const getProduct = async (id: string, signal?: AbortSignal) =>
    (await getJson<{ product: Product }>(`/api/products/${encodeURIComponent(id)}`, signal)).product;

  /** Lỗi trả về cho agent đọc được; lệnh bị huỷ thì ném tiếp (khuyến nghị của Chrome). */
  const guard = (execute: WebMcpTool["execute"]): WebMcpTool["execute"] => async (input, options) => {
    try {
      return await execute(input ?? {}, options);
    } catch (err) {
      if (options?.signal?.aborted) throw err;
      return { error: err instanceof Error ? err.message : "Có lỗi xảy ra." };
    }
  };

  return [
    {
      name: "search_products",
      description: "Tìm máy ảnh, ống kính, phụ kiện đang bán ở LUMINA Optics. Giá tính bằng VND.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Từ khoá: tên, hãng, dòng máy" },
          category: { type: "string", enum: CATEGORIES },
          brand: { type: "string" },
          minPrice: { type: "integer", minimum: 0 },
          maxPrice: { type: "integer", minimum: 0 },
          inStockOnly: { type: "boolean" },
          sort: { type: "string", enum: SORTS },
        },
      },
      annotations: { readOnlyHint: true },
      execute: guard(async (input, options) => {
        const params = new URLSearchParams({ slim: "1", pageSize: "10" });
        for (const [key, param] of [["query", "q"], ["category", "category"], ["brand", "brand"], ["minPrice", "minPrice"], ["maxPrice", "maxPrice"], ["sort", "sort"]] as const) {
          const value = input[key];
          if (value !== undefined && value !== "") params.set(param, String(value));
        }
        if (input.inStockOnly === true) params.set("inStockOnly", "1");
        const page = await getJson<{ items: SlimProduct[]; total: number }>(`/api/products?${params}`, options?.signal);
        return { total: page.total, products: page.items.map(summary) };
      }),
    },
    {
      name: "get_product_details",
      description: "Xem thông số, biến thể và giá của 1–4 sản phẩm theo id (truyền nhiều id để so sánh).",
      inputSchema: {
        type: "object",
        properties: { ids: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 4 } },
        required: ["ids"],
      },
      annotations: { readOnlyHint: true },
      execute: guard(async (input, options) => {
        const ids = Array.isArray(input.ids) ? input.ids.filter((id): id is string => typeof id === "string" && id !== "").slice(0, 4) : [];
        if (ids.length === 0) return { error: "Cần ít nhất một id sản phẩm." };
        const products = await Promise.all(ids.map((id) => getProduct(id, options?.signal)));
        return {
          products: products.map((p) => ({
            ...summary(p),
            description: p.shortDescription,
            specifications: p.specifications,
            variants: p.variants?.map((v) => ({ variantId: v.id, name: v.name, priceVND: v.price, stock: v.stock })) ?? [],
          })),
        };
      }),
    },
    {
      name: "add_to_cart",
      description: "Thêm sản phẩm vào giỏ hàng. Khách phải bấm đồng ý. Không đặt hàng và không thanh toán.",
      inputSchema: {
        type: "object",
        properties: {
          productId: { type: "string" },
          variantId: { type: "string", description: "Lấy từ get_product_details" },
          quantity: { type: "integer", minimum: 1, maximum: 10 },
        },
        required: ["productId"],
      },
      annotations: { consequentialHint: true },
      execute: guard(async (input, options) => {
        if (typeof input.productId !== "string" || !input.productId) return { error: "Thiếu productId." };
        const product = await getProduct(input.productId, options?.signal);
        const variantId = typeof input.variantId === "string" && input.variantId ? input.variantId : undefined;
        const variant = resolveVariant(product, variantId);
        if (variantId && !variant) return { error: "Biến thể không tồn tại." };
        const requested = Number.isInteger(input.quantity) ? (input.quantity as number) : 1;
        const quantity = clampQuantity(product, variantId, requested);
        if (quantity === null) return { error: "Sản phẩm hiện không mua trực tuyến được." };

        const label = `${product.name}${variant ? ` (${variant.name})` : ""}`;
        const price = formatVND(unitPriceOf(product, variant));
        if (!deps.confirm(`Trợ lý trình duyệt muốn thêm vào giỏ:\n${quantity} × ${label} — ${price}\nBạn đồng ý?`)) {
          return { added: false, reason: "Khách từ chối." };
        }
        if (!deps.addToCart(product, variantId, quantity)) return { error: "Không thêm được vào giỏ." };
        return { added: true, productId: product.id, quantity };
      }),
    },
  ];
}

interface ModelContext {
  registerTool: (tool: WebMcpTool, options: { signal: AbortSignal }) => unknown;
}

/** Đăng ký tool nếu trình duyệt hỗ trợ; abort signal để gỡ. */
export function registerWebMcpTools(tools: WebMcpTool[], signal: AbortSignal, doc: unknown = document): void {
  const context = (doc as { modelContext?: ModelContext }).modelContext;
  if (!context?.registerTool) return;
  for (const tool of tools) {
    // registerTool trả Promise từ Chrome 151, trước đó trả void.
    Promise.resolve()
      .then(() => context.registerTool(tool, { signal }))
      .catch((err) => console.warn("webmcp.register_failed", tool.name, err));
  }
}
