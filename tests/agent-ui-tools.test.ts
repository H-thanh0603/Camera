import { describe, expect, it, vi } from "vitest";
import { AgentRuntime } from "@/lib/ai/agent/runtime";
import { buildExecutor } from "@/lib/ai";
import { seedCommerceSource } from "@/lib/ai/tools/seed-source";
import { isComparison } from "@/components/agent/comparison-card";
import { parseCatalogParams } from "@/lib/utils/catalog-params";
import { products } from "@/lib/data/products";
import { MockAIProvider, toolCall } from "./ai-mock";

const cameras = products.filter((p) => p.category === "camera");

async function events(name: string, args: Record<string, unknown>, persistAction?: () => Promise<void>) {
  const provider = new MockAIProvider([{ toolCalls: [toolCall("1", name, args)] }, { content: "ok" }]);
  const runtime = new AgentRuntime(provider, buildExecutor(seedCommerceSource), { requestId: "t", toolContext: { persistAction } });
  const out = [];
  for await (const ev of runtime.streamRun([{ role: "user", content: "x" }])) out.push(ev);
  return out;
}

describe("agent UI tools", () => {
  it("compare_products phát bảng hợp lệ, nhận cả slug lẫn id", async () => {
    const ev = (await events("compare_products", { productIds: [cameras[0]!.slug, cameras[1]!.id] })).find((e) => e.type === "comparison");
    expect(ev && "comparison" in ev && isComparison(ev.comparison)).toBe(true);
  });

  it("isComparison loại payload hỏng (localStorage)", () => {
    for (const bad of [null, {}, { products: [] }, { products: [{}, {}], specifications: {}, advantages: [] }]) {
      expect(isComparison(bad)).toBe(false);
    }
  });

  it("show_catalog dựng URL mà trang /products đọc lại đúng", async () => {
    const ev = (await events("show_catalog", { category: "camera", maxPrice: 300_000_000, sort: "price_asc" })).find((e) => e.type === "catalog");
    const { href, count } = (ev as { catalog: { href: string; count: number } }).catalog;
    expect(count).toBeGreaterThan(0);
    const url = new URL(href, "http://x");
    expect(url.pathname).toBe("/products");
    expect(parseCatalogParams(Object.fromEntries(url.searchParams))).toMatchObject({ categories: ["camera"], maxPrice: 300_000_000, sort: "price_asc" });
  });

  it("show_catalog không khớp gì → báo lỗi, không phát link rỗng", async () => {
    const all = await events("show_catalog", { category: "camera", maxPrice: 1 });
    expect(all.some((e) => e.type === "catalog")).toBe(false);
    expect(all.some((e) => e.type === "tool_error")).toBe(true);
  });

  it("add_to_cart: nêu tên + giá để duyệt và lưu hành động qua toolContext", async () => {
    const persist = vi.fn(async () => undefined);
    const ev = (await events("add_to_cart", { productId: cameras[0]!.id }, persist)).find((e) => e.type === "action");
    expect((ev as { summary: string }).summary).toContain(cameras[0]!.name);
    expect(persist).toHaveBeenCalledOnce();
  });
});
