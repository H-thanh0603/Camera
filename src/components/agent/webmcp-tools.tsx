"use client";

import { useEffect, useRef } from "react";
import { mergeCatalogProducts } from "@/lib/repositories/product-repository";
import { createWebMcpTools, registerWebMcpTools } from "@/lib/webmcp";
import { useStore } from "@/state/store";

/** Đăng ký tool WebMCP một lần cho cả site. Không render gì. */
export function WebMcpTools() {
  const { addToCart, hydrated } = useStore();
  // addToCart đổi identity sau mỗi state change — giữ ref để không đăng ký lại.
  const addToCartRef = useRef(addToCart);
  useEffect(() => {
    addToCartRef.current = addToCart;
  }, [addToCart]);

  useEffect(() => {
    // Chờ giỏ hydrate từ localStorage, nếu không món agent thêm sẽ bị ghi đè.
    if (!hydrated) return;
    const controller = new AbortController();
    registerWebMcpTools(
      createWebMcpTools({
        fetch: (input, init) => fetch(input, init),
        confirm: (message) => window.confirm(message),
        addToCart: (product, variantId, quantity) => {
          mergeCatalogProducts([product]);
          return addToCartRef.current(product, variantId, quantity);
        },
      }),
      controller.signal,
    );
    return () => controller.abort();
  }, [hydrated]);

  return null;
}
