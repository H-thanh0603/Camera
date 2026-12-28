"use client";

import Link from "next/link";
import { useEffect, useReducer, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { getProductsByIds } from "@/lib/repositories/product-repository";
import { apiGetProduct } from "@/lib/api-client";
import { useStore } from "@/state/store";
import { formatVND, cn } from "@/lib/utils/format";
import { EmptyState } from "@/components/ui/states";
import { RatingStars } from "@/components/ui/rating-stars";
import type { Product } from "@/lib/types";

/**
 * So sánh 2–4 sản phẩm, đồng bộ với URL (?ids=) và store.
 * Highlight better/worse/same trên từng thông số có thể so sánh.
 */

interface Metric {
  key: string;
  label: string;
  get: (p: Product) => string;
  /** Trả về số để so sánh; direction: 1 = cao hơn tốt, -1 = thấp hơn tốt */
  num?: (p: Product) => number | undefined;
  direction?: 1 | -1;
}

const METRICS: Metric[] = [
  { key: "price", label: "Giá", get: (p) => formatVND(p.price), num: (p) => p.price, direction: -1 },
  { key: "rating", label: "Đánh giá", get: (p) => `${p.rating.toFixed(1)}/5 (${p.reviewCount})`, num: (p) => p.rating, direction: 1 },
  { key: "sensor", label: "Cảm biến", get: (p) => p.specifications.sensor ?? "—" },
  { key: "resolution", label: "Độ phân giải", get: (p) => p.specifications.resolution ?? "—", num: (p) => parseNumber(p.specifications.resolution), direction: 1 },
  { key: "iso", label: "Dải ISO", get: (p) => p.specifications.iso ?? "—" },
  { key: "autofocus", label: "Lấy nét tự động", get: (p) => p.specifications.autofocus ?? "—" },
  { key: "burst", label: "Chụp liên tiếp", get: (p) => p.specifications.burst ?? "—", num: (p) => parseNumber(p.specifications.burst), direction: 1 },
  { key: "video", label: "Quay video", get: (p) => p.specifications.video ?? "—" },
  { key: "ibis", label: "Chống rung IBIS", get: (p) => p.specifications.ibis ?? "—", num: (p) => parseNumber(p.specifications.ibis), direction: 1 },
  { key: "battery", label: "Pin", get: (p) => p.specifications.battery ?? "—", num: (p) => parseNumber(p.specifications.battery), direction: 1 },
  { key: "weight", label: "Trọng lượng", get: (p) => p.specifications.weight ?? "—", num: (p) => parseNumber(p.specifications.weight), direction: -1 },
  { key: "dimensions", label: "Kích thước", get: (p) => p.specifications.dimensions ?? "—" },
  { key: "mount", label: "Ngàm mount", get: (p) => p.specifications.mount ?? "—" },
];

function parseNumber(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = value.match(/[\d.]+/);
  if (!match) return undefined;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : undefined;
}

function verdictFor(metric: Metric, products: Product[], target: Product): "better" | "worse" | "same" | null {  if (!metric.num || !metric.direction) return null;
  const values = products.map((p) => metric.num!(p)).filter((v): v is number => v !== undefined);
  if (values.length < 2) return null;
  const targetVal = metric.num(target);
  if (targetVal === undefined) return null;
  const best = metric.direction === 1 ? Math.max(...values) : Math.min(...values);
  const allSame = values.every((v) => v === values[0]);
  if (allSame) return "same";
  if (targetVal === best) return "better";
  return "worse";
}

export default function ComparePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { compare, toggleCompare, setCompare, hydrated, user, pushToast } = useStore();
  // Import lần đầu từ URL (khi user mở link ?ids=...) — sau đó store là source of truth
  const importedRef = useRef(false);
  const [saved, setSaved] = useState<{ id: string; name: string; productIds: string[] }[]>([]);
  const [copied, setCopied] = useState(false);

  const refreshSaved = async () => {
    try {
      const res = await fetch("/api/battles");
      if (res.ok) {
        const data = await res.json();
        setSaved(Array.isArray(data.battles) ? data.battles : []);
      }
    } catch { /* im lặng */ }
  };

  useEffect(() => {
    if (hydrated && user) refreshSaved();
    else if (hydrated) setSaved([]);
  }, [hydrated, user]);

  useEffect(() => {
    if (!hydrated || importedRef.current) return;
    importedRef.current = true;
    const urlIds = (searchParams.get("ids")?.split(",").filter(Boolean) ?? []).slice(0, 4);
    if (compare.length === 0 && urlIds.length > 0) {
      for (const id of urlIds) toggleCompare(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  // Store → URL: mọi thay đổi từ card/PDP phản ánh vào query string
  useEffect(() => {
    if (!hydrated) return;
    const desired = compare.length ? compare.join(",") : "";
    if ((searchParams.get("ids") ?? "") !== desired) {
      router.replace(desired ? `/compare?ids=${desired}` : "/compare", { scroll: false });
    }
  }, [hydrated, compare, searchParams, router]);

  // Sản phẩm ngoài seed chưa có thông số trong cache — tải bản đầy đủ.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!hydrated) return;
    const incomplete = compare.filter((id) => Object.keys(getProductsByIds([id])[0]?.specifications ?? {}).length === 0);
    if (incomplete.length === 0) return;
    void Promise.allSettled(incomplete.map(apiGetProduct)).then(rerender);
  }, [hydrated, compare]);

  if (!hydrated) {
    return <div className="container-page py-space-3xl"><EmptyState icon="hourglass_empty" title="Đang tải..." /></div>;
  }

  const products = getProductsByIds(compare);

  return (
    <div className="container-page flex flex-col gap-space-xl py-space-xl">
      <header className="flex flex-col gap-space-2xs">
        <span className="section-telemetry">SIDE-BY-SIDE OPTICAL DUEL</span>
        <h1 className="font-headline-lg text-headline-lg text-on-surface">So Sánh Thiết Bị</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">Tối đa 4 thiết bị. Thêm từ nút “So sánh” trên card sản phẩm.</p>
        {products.length >= 2 && (
          <div className="flex flex-wrap gap-space-xs pt-space-xs">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(window.location.href);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                } catch {
                  pushToast("Không sao chép được link.", "error");
                }
              }}
              className="flex items-center gap-space-2xs rounded-lg bg-surface-container-high px-space-sm py-space-2xs font-headline-sm text-telemetry-data uppercase text-on-surface transition-colors hover:bg-surface-container-highest"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">link</span>
              <span>{copied ? "Đã sao chép!" : "Sao chép link battle"}</span>
            </button>
            {user ? (
              <button
                type="button"
                onClick={async () => {
                  const res = await fetch("/api/battles", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ name: products.map((p) => p.name).join(" vs "), productIds: products.map((p) => p.id) }),
                  });
                  if (res.ok) {
                    pushToast("Đã lưu battle vào tài khoản.", "success");
                    refreshSaved();
                  } else {
                    const data = await res.json().catch(() => ({}));
                    pushToast(data.error ?? "Lưu thất bại.", "error");
                  }
                }}
                className="flex items-center gap-space-2xs rounded-lg bg-surface-container-high px-space-sm py-space-2xs font-headline-sm text-telemetry-data uppercase text-on-surface transition-colors hover:bg-surface-container-highest"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">bookmark_add</span>
                <span>Lưu battle</span>
              </button>
            ) : (
              <Link href="/account" className="font-body-sm text-body-sm text-on-surface-variant underline">Đăng nhập để lưu battle</Link>
            )}
          </div>
        )}
      </header>

      {products.length === 0 ? (
        <EmptyState          icon="compare_arrows"
          title="Chưa chọn thiết bị nào"
          description="Thêm 2–4 sản phẩm từ catalogue để bắt đầu màn so sánh thông số chi tiết."
          action={
            <Link href="/products?category=camera" className="rounded-lg bg-primary px-space-lg py-space-xs font-headline-sm text-telemetry-data uppercase text-on-primary">
              Chọn máy ảnh
            </Link>
          }
        />
      ) : (
        <>
          <BattleBars products={products} />
          {user && saved.length > 0 && (
            <section aria-label="Battle đã lưu" className="flex flex-col gap-space-xs rounded-xl bg-surface-container p-space-lg shadow-xl">
              <h2 className="font-headline-sm text-headline-sm uppercase text-on-surface">Battle đã lưu</h2>
              <ul className="flex flex-col gap-space-2xs">
                {saved.map((b) => (
                  <li key={b.id} className="flex items-center gap-space-sm">
                    <Link
                      href={`/compare?ids=${(Array.isArray(b.productIds) ? b.productIds : []).join(",")}`}
                      // Store là nguồn chuẩn: chỉ đổi URL thì bị ghi đè lại ngay.
                      onClick={() => setCompare(Array.isArray(b.productIds) ? b.productIds : [])}
                      className="flex-1 truncate font-body-sm text-body-sm text-on-surface hover:text-primary"
                    >
                      {b.name || (Array.isArray(b.productIds) ? b.productIds.join(" vs ") : "Battle")}
                    </Link>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/api/battles?id=${b.id}`, { method: "DELETE" });
                        refreshSaved();
                      }}
                      className="font-telemetry-xs text-telemetry-xs uppercase text-outline hover:text-error"
                      aria-label={`Xóa battle ${b.name}`}
                    >
                      Xóa
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="overflow-x-auto rounded-xl bg-surface-container shadow-xl">
          <table className="w-full min-w-[720px] border-collapse">
            <caption className="sr-only">Bảng so sánh thông số {products.map((p) => p.name).join(", ")}</caption>
            <thead>
              <tr>
                <th scope="col" className="w-44 p-space-md text-left font-telemetry-xs text-telemetry-xs uppercase text-outline">Thông số</th>
                {products.map((p) => (
                  <th key={p.id} scope="col" className="p-space-md text-left align-top">
                    <div className="flex flex-col gap-space-2xs">
                      <Link href={`/products/${p.slug}`} className="font-headline-sm text-headline-sm text-on-surface transition-colors hover:text-primary">{p.name}</Link>
                      <span className="font-telemetry-xs text-telemetry-xs text-outline">{p.brand}</span>
                      <RatingStars rating={p.rating} size={14} />
                      <button
                        type="button"
                        onClick={() => toggleCompare(p.id)}
                        className="w-fit font-telemetry-xs text-telemetry-xs uppercase text-outline transition-colors hover:text-error"
                      >
                        Bỏ khỏi so sánh
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {METRICS.map((metric) => (
                <tr key={metric.key} className="border-t border-surface-container-high">
                  <th scope="row" className="p-space-md text-left font-telemetry-xs text-telemetry-xs uppercase text-on-surface-variant">{metric.label}</th>
                  {products.map((p) => {
                    const verdict = verdictFor(metric, products, p);
                    return (
                      <td
                        key={p.id}
                        className={cn(
                          "p-space-md font-telemetry-data text-telemetry-data text-on-surface",
                          verdict === "better" && "bg-primary/10 font-bold text-primary",
                          verdict === "worse" && "text-on-surface-variant",
                        )}
                      >
                        {metric.get(p)}
                        {verdict === "better" && <span className="ml-space-2xs font-telemetry-xs text-telemetry-xs uppercase" title="Ưu thế hơn">▲</span>}
                        {verdict === "worse" && <span className="ml-space-2xs font-telemetry-xs text-telemetry-xs text-outline" title="Kém hơn">▽</span>}
                        {verdict === "same" && <span className="ml-space-2xs font-telemetry-xs text-telemetry-xs text-outline">=</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}

/** Battle bars: chuẩn hóa 0–100 từng chỉ số số học + đếm hạng mục thắng. */
function BattleBars({ products }: { products: Product[] }) {
  const numeric = METRICS.filter((m) => m.num && m.direction);
  const bars = numeric.map((m) => {
    const vals = products.map((p) => ({ p, v: m.num!(p) }));
    const max = Math.max(0, ...vals.map((x) => x.v ?? 0));
    return { metric: m, vals: vals.map((x) => ({ ...x, pct: x.v != null && max > 0 ? Math.round((x.v / max) * 100) : 0 })) };
  });
  const wins = new Map<string, number>();
  for (const p of products) {
    let w = 0;
    for (const m of numeric) if (verdictFor(m, products, p) === "better") w++;
    wins.set(p.id, w);
  }
  const champion = products.reduce((a, b) => ((wins.get(b.id) ?? 0) > (wins.get(a.id) ?? 0) ? b : a));

  return (
    <section aria-label="Battle bars" className="flex flex-col gap-space-md rounded-xl bg-surface-container p-space-lg shadow-xl">
      <div className="flex items-center justify-between">
        <h2 className="font-headline-sm text-headline-sm uppercase text-on-surface">Camera Battle</h2>
        <span className="rounded-lg bg-primary px-space-xs py-space-2xs font-telemetry-xs text-telemetry-xs font-bold uppercase text-on-primary">
          {champion.name} thắng {wins.get(champion.id)} hạng mục
        </span>
      </div>
      <div className="grid grid-cols-1 gap-space-md md:grid-cols-2">
        {bars.map(({ metric, vals }) => (
          <div key={metric.key} className="flex flex-col gap-space-2xs">
            <span className="font-telemetry-xs text-telemetry-xs uppercase text-on-surface-variant">{metric.label}</span>
            {vals.map(({ p, v, pct }) => (
              <div key={p.id} className="grid grid-cols-[110px_1fr_40px] items-center gap-space-xs">
                <span className="truncate font-body-sm text-body-sm text-on-surface">{p.brand} {p.name.split(" ").slice(-2).join(" ")}</span>
                <div className="h-2 overflow-hidden rounded-full bg-surface-container-high">
                  <div className={cn("h-full rounded-full", pct === 100 && v != null ? "bg-primary" : "bg-outline")} style={{ width: `${pct}%` }} />
                </div>
                <span className="text-right font-telemetry-data text-telemetry-data text-on-surface-variant">{v ?? "—"}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
