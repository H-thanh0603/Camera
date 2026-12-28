import { NextResponse } from "next/server";
import { dbGetProductById } from "@/lib/server/product-db";

/** GET /api/products/:id — một sản phẩm đầy đủ (thông số, biến thể). Dữ liệu công khai như trang sản phẩm. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const product = id.length <= 80 ? await dbGetProductById(id) : null;
  if (!product) return NextResponse.json({ error: "Không tìm thấy sản phẩm." }, { status: 404 });
  return NextResponse.json({ product }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" } });
}
