import { describe, expect, it, vi } from "vitest";
import { createWebMcpTools, registerWebMcpTools, type WebMcpDeps } from "@/lib/webmcp";
import { buildCartSnapshot } from "@/lib/services/cart-service";
import { getCatalog, getProductById, mergeCatalogProducts } from "@/lib/repositories/product-repository";
import { products } from "@/lib/data/products";
import type { Product, SlimProduct } from "@/lib/types";

const base: Product = { ...products[0]!, variants: undefined, availability: "in_stock", stock: 3 };

function setup(product: Product = base, overrides: Partial<WebMcpDeps> = {}) {
  const urls: string[] = [];
  const deps = {
    fetch: vi.fn(async (url: RequestInfo | URL) => {
      urls.push(String(url));
      return Response.json(String(url).startsWith("/api/products?") ? { items: [product], total: 1 } : { product });
    }),
    confirm: vi.fn(() => true),
    addToCart: vi.fn(() => true),
    ...overrides,
  };
  const tools = createWebMcpTools(deps as WebMcpDeps);
  const run = (name: string, input: Record<string, unknown>) =>
    tools.find((t) => t.name === name)!.execute(input) as Promise<Record<string, unknown>>;
  return { deps, tools, run, urls };
}

describe("WebMCP tools", () => {
  it("không công bố tool đặt hàng/thanh toán; chỉ add_to_cart là có tác dụng phụ", () => {
    const { tools } = setup();
    expect(tools.map((t) => t.name)).toEqual(["search_products", "get_product_details", "add_to_cart"]);
    expect(tools.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name)).toEqual(["add_to_cart"]);
  });

  it("search_products map tham số sang /api/products", async () => {
    const { run, urls } = setup();
    await run("search_products", { query: "leica", maxPrice: 200_000_000, inStockOnly: true });
    const params = new URL(urls[0]!, "http://x").searchParams;
    expect(Object.fromEntries(params)).toEqual({ slim: "1", pageSize: "10", q: "leica", maxPrice: "200000000", inStockOnly: "1" });
  });

  it("add_to_cart: khách đồng ý → thêm, số lượng kẹp theo tồn kho", async () => {
    const { run, deps } = setup();
    expect(await run("add_to_cart", { productId: base.id, quantity: 9 })).toMatchObject({ added: true, quantity: 3 });
    expect(deps.addToCart).toHaveBeenCalledWith(base, undefined, 3);
  });

  it("add_to_cart: khách từ chối → giỏ không đổi", async () => {
    const { run, deps } = setup(base, { confirm: () => false });
    expect(await run("add_to_cart", { productId: base.id })).toMatchObject({ added: false });
    expect(deps.addToCart).not.toHaveBeenCalled();
  });

  it("add_to_cart: hết hàng hoặc biến thể lạ → không hỏi, không thêm", async () => {
    for (const [product, input] of [
      [{ ...base, stock: 0 }, {}],
      [base, { variantId: "khong-co" }],
    ] as const) {
      const { run, deps } = setup(product);
      expect(await run("add_to_cart", { productId: product.id, ...input })).toHaveProperty("error");
      expect(deps.confirm).not.toHaveBeenCalled();
      expect(deps.addToCart).not.toHaveBeenCalled();
    }
  });

  it("lỗi API trả về dạng { error } cho agent", async () => {
    const { run } = setup(base, { fetch: (async () => Response.json({ error: "Không tìm thấy sản phẩm." }, { status: 404 })) as typeof fetch });
    expect(await run("get_product_details", { ids: ["x"] })).toEqual({ error: "Không tìm thấy sản phẩm." });
  });

  it("trình duyệt không có modelContext → bỏ qua êm", () => {
    expect(() => registerWebMcpTools(setup().tools, new AbortController().signal, {})).not.toThrow();
  });

  it("sản phẩm mới ngoài seed vào được cache giỏ hàng", () => {
    mergeCatalogProducts([{ ...base, id: "new-from-db", slug: "new-from-db" }]);
    expect(getProductById("new-from-db")?.slug).toBe("new-from-db");
  });

  it("sản phẩm ngoài seed chỉ có bản slim vẫn tính được vào giỏ sau khi tải lại trang", () => {
    const slim: Partial<Product> = { ...base, id: "slim-from-db", slug: "slim-from-db", price: 123_000 };
    for (const key of ["images", "description", "shortDescription", "specifications"] as const) delete slim[key];
    const before = getCatalog().length;
    mergeCatalogProducts([slim as SlimProduct]);
    const cart = buildCartSnapshot([{ productId: "slim-from-db", quantity: 1, addedAt: "" }], getProductById);
    expect(cart.lines.map((l) => l.unitPrice)).toEqual([123_000]);
    expect(getCatalog()).toHaveLength(before);
  });
});
