import { SPEC_LABELS } from "@/lib/utils/catalog-params";
import { formatCompactVND } from "@/lib/utils/format";

/** Payload tool compare_products (server) — xem src/lib/ai/tools/compare-recommend.ts. */
export interface Comparison {
  products: { id: string; slug: string; name: string; priceVND: number; rating: number }[];
  specifications: Record<string, Record<string, string>>;
  advantages: { id: string; advantage: string[] }[];
}

/** Dữ liệu đi qua SSE và localStorage nên phải kiểm lại trước khi render. */
export function isComparison(value: unknown): value is Comparison {
  const v = value as Comparison | null;
  return (
    !!v &&
    Array.isArray(v.products) &&
    v.products.length >= 2 &&
    v.products.every((p) => p && typeof p.id === "string" && typeof p.slug === "string" && typeof p.name === "string" && typeof p.priceVND === "number" && typeof p.rating === "number") &&
    !!v.specifications &&
    Object.values(v.specifications).every((row) => !!row && typeof row === "object" && Object.values(row).every((cell) => typeof cell === "string")) &&
    Array.isArray(v.advantages) &&
    v.advantages.every((a) => a && Array.isArray(a.advantage))
  );
}

export function ComparisonCard({ comparison, onOpen }: { comparison: Comparison; onOpen: (ids: string[]) => void }) {
  const { products, specifications, advantages } = comparison;
  const rows: { label: string; cells: string[] }[] = [
    { label: "Giá", cells: products.map((p) => formatCompactVND(p.priceVND)) },
    { label: "Đánh giá", cells: products.map((p) => `★ ${p.rating.toFixed(1)}`) },
    // Khung chat hẹp: 4 thông số khác nhau đầu tiên, phần còn lại ở trang so sánh.
    ...Object.entries(specifications)
      .map(([key, row]) => ({ label: SPEC_LABELS[key] ?? key, cells: products.map((p) => row[p.id] ?? "—") }))
      .filter((row) => new Set(row.cells).size > 1)
      .slice(0, 4),
    { label: "Mạnh hơn", cells: products.map((p) => advantages.find((a) => a.id === p.id)?.advantage.join(", ") || "—") },
  ];

  return (
    <div className="flex flex-col gap-space-2xs rounded-xl bg-surface-container p-space-2xs ring-1 ring-outline/10">
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng so sánh, cuộn ngang được">
        <table className="w-full border-collapse text-left font-body-xs text-body-xs text-on-surface">
          <caption className="sr-only">So sánh {products.map((p) => p.name).join(", ")}</caption>
          <thead>
            <tr>
              <td className="p-space-2xs" />
              {products.map((p) => (
                <th key={p.id} scope="col" className="min-w-28 p-space-2xs align-top font-label-md text-label-md">
                  <a href={`/products/${p.slug}`} className="hover:text-primary">{p.name}</a>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-outline/10">
                <th scope="row" className="whitespace-nowrap p-space-2xs align-top font-normal text-on-surface-variant">{row.label}</th>
                {row.cells.map((cell, i) => (
                  <td key={products[i]!.id} className="p-space-2xs align-top">{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        type="button"
        onClick={() => onOpen(products.map((p) => p.id))}
        className="self-start rounded-lg bg-primary px-space-sm py-space-2xs font-label-sm text-label-sm text-on-primary transition-opacity hover:opacity-90"
      >
        Mở bảng so sánh đầy đủ
      </button>
    </div>
  );
}
