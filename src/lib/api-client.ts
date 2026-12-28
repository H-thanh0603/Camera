import type { Order, Review, SessionUser } from "@/lib/types";

/**
 * API client — cầu nối UI ↔ API routes.
 * Mọi fetch đi qua đây với xử lý lỗi thống nhất (không gọi fetch rải rác trong component).
 */

export interface AuthError {
  field?: "email" | "password" | "name";
  message: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, (data as { error?: string }).error ?? "Có lỗi xảy ra. Vui lòng thử lại.", (data as { fieldErrors?: Record<string, string> }).fieldErrors);
  }
  return data as T;
}

/* ---------- Auth ---------- */

export type LoginResult =
  | { user: SessionUser }
  | { twoFactorRequired: true; challengeToken: string }
  | { adminRequires2fa: true; challengeToken: string };

export async function apiLogin(email: string, password: string): Promise<LoginResult> {
  // Fetch thủ công (không qua request()) để đọc được cả body 403
  // (adminRequires2fa challenge) lẫn 200 — request() vứt body khi !ok.
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    user?: SessionUser;
    twoFactorRequired?: true;
    adminRequires2fa?: true;
    challengeToken?: string;
    error?: string;
    fieldErrors?: Record<string, string>;
  };
  if (data.twoFactorRequired && data.challengeToken) {
    return { twoFactorRequired: true, challengeToken: data.challengeToken };
  }
  if (data.adminRequires2fa && data.challengeToken) {
    return { adminRequires2fa: true, challengeToken: data.challengeToken };
  }
  if (!res.ok) {
    throw new ApiError(res.status, data.error ?? "Có lỗi xảy ra. Vui lòng thử lại.", data.fieldErrors);
  }
  return { user: data.user as SessionUser };
}

/** Challenge 2FA do OAuth callback để lại (cookie httpOnly, đọc 1 lần). */
export async function apiGoogleChallenge(): Promise<string | null> {
  try {
    const { challengeToken } = await request<{ challengeToken: string }>("/api/auth/google/challenge");
    return challengeToken;
  } catch {
    return null;
  }
}

export async function apiVerify2fa(challengeToken: string, code: string): Promise<SessionUser> {
  const { user } = await request<{ user: SessionUser }>("/api/auth/2fa/verify", {
    method: "POST",
    body: JSON.stringify({ challengeToken, code }),
  });
  return user;
}

export async function api2faStatus(): Promise<{ enabled: boolean }> {
  return request<{ enabled: boolean }>("/api/auth/2fa/status");
}

export async function api2faSetup(): Promise<{ secret: string; otpauthUrl: string }> {
  return request("/api/auth/2fa/setup", { method: "POST", body: "{}" });
}

export async function api2faConfirm(code: string): Promise<{ backupCodes: string[] }> {
  return request("/api/auth/2fa/confirm", { method: "POST", body: JSON.stringify({ code }) });
}

export async function api2faDisable(code: string): Promise<void> {
  await request("/api/auth/2fa/disable", { method: "POST", body: JSON.stringify({ code }) });
}

/**
 * Đăng ký: server luôn trả 202 + body Y HỆT NHAU (user:null — chống enumerate,
 * F1). Server vẫn tạo session cho email mới: client nhận diện qua GET /me.
 */
export async function apiRegister(
  name: string,
  email: string,
  password: string,
): Promise<{ message: string }> {
  const data = await request<{ user: unknown; message: string }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ name, email, password }),
  });
  return { message: data.message };
}

export async function apiLogout(): Promise<void> {
  await request<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
}

export async function apiMe(): Promise<SessionUser | null> {
  const { user } = await request<{ user: SessionUser | null }>("/api/auth/me");
  return user;
}

export function toAuthError(err: unknown): AuthError {
  if (err instanceof ApiError) {
    const firstField = err.fieldErrors ? (Object.keys(err.fieldErrors)[0] as AuthError["field"]) : undefined;
    return { field: firstField, message: err.fieldErrors?.[firstField ?? ""] ?? err.message };
  }
  return { message: "Không thể kết nối server. Vui lòng thử lại." };
}

/* ---------- Orders ---------- */

const GUEST_TOKENS_KEY = "lumina.guestTokens";

function readGuestTokens(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(GUEST_TOKENS_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

/** Lưu token sở hữu đơn guest (trả 1 lần lúc đặt hàng) vào localStorage. */
export function saveGuestToken(orderId: string, token: string): void {
  try {
    localStorage.setItem(GUEST_TOKENS_KEY, JSON.stringify({ ...readGuestTokens(), [orderId]: token }));
  } catch {
    // storage đầy/blocked → bỏ qua, user vẫn thấy đơn trong phiên này
  }
}

function guestTokenOf(orderId: string): string | undefined {
  try {
    return readGuestTokens()[orderId];
  } catch {
    return undefined;
  }
}

export function newGuestToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function apiPlaceOrder(
  draft: {
    contact: unknown;
    shipping: unknown;
    delivery: string;
    payment: string;
    lines: { productId: string; variantId?: string; quantity: number }[];
    couponCode?: string;
    guestToken?: string;
  },
  idempotencyKey?: string,
): Promise<Order> {
  const order = await request<{ order: Order }>("/api/orders", {
    method: "POST",
    body: JSON.stringify(draft),
    headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
  }).then((r) => r.order);
  if (order.guestToken) saveGuestToken(order.id, order.guestToken);
  return order;
}

export async function apiListOrders(): Promise<Order[]> {
  return request<{ orders: Order[] }>("/api/orders").then((r) => r.orders);
}

function guestHeaders(id: string): Record<string, string> {
  const token = guestTokenOf(id);
  return token ? { "x-guest-token": token } : {};
}

export async function apiCancelOrder(id: string): Promise<Order> {
  return request<{ order: Order }>(`/api/orders/${id}/cancel`, {
    method: "POST",
    headers: guestHeaders(id),
  }).then((r) => r.order);
}

export async function apiVnpayUrl(id: string): Promise<string> {
  return request<{ url: string }>(`/api/orders/${id}/vnpay-url`, {
    method: "POST",
    headers: guestHeaders(id),
  }).then((r) => r.url);
}

/**
 * Tra cứu đơn guest: token qua BODY (M13), không qua URL (rò history/logs).
 */
export async function apiLookupGuestOrder(number: string, token: string): Promise<Order> {
  return request<{ order: Order }>("/api/orders/lookup", {
    method: "POST",
    body: JSON.stringify({ number, token }),
  }).then((r) => r.order);
}

/* ---------- Catalog resolve (bounded, thay snapshot full) ---------- */

export async function apiResolveProducts(ids: string[]): Promise<import("@/lib/types").SlimProduct[]> {
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 50);
  if (unique.length === 0) return [];
  const { products } = await request<{ products: import("@/lib/types").SlimProduct[] }>("/api/products/resolve", {
    method: "POST",
    body: JSON.stringify({ ids: unique }),
  });
  const { mergeCatalogProducts } = await import("@/lib/repositories/product-repository");
  mergeCatalogProducts(products);
  return products;
}

/** Tải sản phẩm đầy đủ (thông số, biến thể) vào cache client. */
export async function apiGetProduct(id: string): Promise<import("@/lib/types").Product> {
  const { product } = await request<{ product: import("@/lib/types").Product }>(`/api/products/${encodeURIComponent(id)}`);
  const { mergeCatalogProducts } = await import("@/lib/repositories/product-repository");
  mergeCatalogProducts([product]);
  return product;
}

/* ---------- GDPR tự phục vụ ---------- */

export async function apiExportAccount(): Promise<Record<string, unknown>> {
  const res = await fetch("/api/account/export");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, (data as { error?: string }).error ?? "Không xuất được dữ liệu.");
  }
  return data as Record<string, unknown>;
}

export async function apiDeleteAccount(
  input: { password?: string; otp?: string; requestOtp?: boolean },
): Promise<{ ok?: true; otpSent?: boolean }> {
  return request<{ ok: true; otpSent?: boolean }>("/api/account/delete", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/* ---------- Hồ sơ & bảo mật tài khoản ---------- */

export async function apiUpdateProfile(name: string): Promise<SessionUser> {
  const data = await request<{ user: SessionUser }>("/api/account/profile", {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
  return data.user;
}

export async function apiChangePassword(currentPassword: string, newPassword: string): Promise<void> {
  await request("/api/account/password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

/* ---------- Tra cứu đơn khách vãng lai ---------- */

export async function apiLookupOrder(orderNumber: string, token: string): Promise<Order> {
  const data = await request<{ order: Order }>("/api/orders/lookup", {
    method: "POST",
    body: JSON.stringify({ number: orderNumber, token }),
  });
  return data.order;
}

/* ---------- Reviews ---------- */

export async function apiSubmitReview(input: {
  productId: string;
  author: string;
  rating: number;
  title: string;
  body: string;
  photos?: string[];
}): Promise<{ ok: true }> {
  return request<{ ok: true }>("/api/reviews", { method: "POST", body: JSON.stringify(input) });
}

export async function apiGetProductReviews(productId: string): Promise<{ approved: Review[]; pending: Review[] }> {
  return request(`/api/products/${productId}/reviews`);
}
