import { encryptActivationCode, generateActivationCode, hashActivationCode } from "../_shared/activation-code.ts";
import { jsonResponse } from "../_shared/http.ts";
import { env, serviceClient } from "../_shared/supabase.ts";
import { processOrderActivationEmails } from "../_shared/activation-email.ts";
import { getWaylLink } from "../_shared/wayl-link.ts";
import { waylWebhookContractApproved } from "../_shared/wayl-contract.ts";

const BUNDLE_PRODUCTS = ["khizana", "dhura", "darb", "mihwer", "myschool"];
function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(value: string): Uint8Array | null {
  if (!/^[0-9a-f]{64}$/i.test(value)) return null;
  return Uint8Array.from(value.match(/.{2}/g) ?? [], (part) => Number.parseInt(part, 16));
}

async function signatureIsValid(rawBody: ArrayBuffer, provided: string | null, secret: string) {
  if (!provided) return false;
  const signature = provided.trim().replace(/^sha256=/i, "");
  const received = hexToBytes(signature);
  if (!received) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, rawBody));
  if (expected.length !== received.length) return false;
  let mismatch = 0;
  for (let index = 0; index < expected.length; index += 1) mismatch |= expected[index] ^ received[index];
  return mismatch === 0;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  let rawBody: ArrayBuffer;
  try {
    rawBody = await request.arrayBuffer();
  } catch {
    return new Response("Invalid request body", { status: 400 });
  }

  let webhookSecret: string;
  let waylToken: string;
  let service;
  try {
    webhookSecret = env("WAYL_WEBHOOK_SECRET");
    waylToken = env("WAYL_API_TOKEN");
    service = serviceClient();
  } catch (error) {
    console.error("Wayl webhook is not configured:", error);
    return new Response("Webhook is not configured", { status: 503 });
  }

  try {
    if (!await signatureIsValid(rawBody, request.headers.get("x-wayl-signature-256"), webhookSecret)) {
      return new Response("Invalid signature", { status: 401 });
    }

    // Issuance remains disabled until Wayl confirms its webhook authentication contract.
    if (!waylWebhookContractApproved()) {
      console.error("Wayl webhook issuance is disabled pending official verification.");
      return new Response("Webhook verification is not approved", { status: 503 });
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(new TextDecoder().decode(rawBody));
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }
    const data = payload.data && typeof payload.data === "object"
      ? payload.data as Record<string, unknown>
      : payload;
    const referenceId = data.referenceId;
    if (typeof referenceId !== "string" || !referenceId.trim()) {
      return new Response("Missing referenceId", { status: 400 });
    }

    const { data: order, error: orderError } = await service
      .from("store_orders")
      .select("id,status,total_iqd,wayl_reference_id,wayl_link_id")
      .eq("wayl_reference_id", referenceId)
      .maybeSingle();
    if (orderError) throw new Error("تعذّر العثور على الطلب المقابل.");
    if (!order) return new Response("Unknown order", { status: 404 });

    const link = await getWaylLink(order.wayl_reference_id, waylToken);
    if (link.referenceId !== order.wayl_reference_id || link.currency !== "IQD" ||
        (order.wayl_link_id && link.id !== order.wayl_link_id)) {
      return new Response("Payment does not match the order reference", { status: 409 });
    }

    if (link.status === "Cancelled" || link.status === "Rejected") {
      const { error: closeError } = await service.rpc("cancel_store_order", {
        p_order_id: order.id,
        p_reason: link.status === "Cancelled" ? "cancelled" : "failed",
      });
      if (closeError) throw new Error("تعذّر إغلاق الطلب غير المدفوع.");
      return new Response("Order closed", { status: 200 });
    }
    if (link.status === "Returned") {
      return new Response("Provider return status received; refund is not confirmed.", { status: 200 });
    }
    if (order.status === "paid" || order.status === "partially_refunded" ||
        order.status === "refunded" ||
        order.status === "cancelled" || order.status === "failed") {
      return new Response("Order already finalized", { status: 200 });
    }
    if (link.status !== "Complete") {
      return new Response("Payment status is not complete", { status: 200 });
    }
    if (Number(link.total) !== order.total_iqd || typeof link.completedAt !== "string") {
      return new Response("Payment amount or completion time does not match", { status: 409 });
    }

    const { data: items, error: itemsError } = await service
      .from("store_order_items")
      .select("product_slug")
      .eq("order_id", order.id);
    if (itemsError || !items?.length) throw new Error("تعذّر تحميل منتجات الطلب.");
    const productSlugs = items.some((item) => item.product_slug === "bundle")
      ? BUNDLE_PRODUCTS
      : [...new Set(items.map((item) => item.product_slug))];
    const entitlements = await Promise.all(productSlugs.map(async (productSlug) => {
      const code = generateActivationCode();
      const encrypted = await encryptActivationCode(code);
      return {
        product_slug: productSlug,
        activation_code_hash: await hashActivationCode(code),
        activation_code_ciphertext: encrypted.ciphertext,
        activation_code_iv: encrypted.iv,
        activation_code_preview: code.slice(-4),
      };
    }));

    const { error: completionError } = await service.rpc("complete_store_order", {
      p_reference_id: order.wayl_reference_id,
      p_wayl_link_id: typeof link.id === "string" ? link.id : null,
      p_wayl_code: typeof link.code === "string" ? link.code : null,
      p_wayl_status: link.status,
      p_total_iqd: Number(link.total),
      p_currency: link.currency,
      p_completed_at: link.completedAt,
      p_entitlements: entitlements,
    });
    if (completionError) throw new Error("تعذّر تسجيل الدفع وإنشاء التفعيلات.");
    try {
      await processOrderActivationEmails(service, order.id);
    } catch {
      console.error("Activation email processing deferred.");
    }
    return new Response("Payment confirmed", { status: 200 });
  } catch (error) {
    console.error("Wayl webhook processing failed:", error);
    return new Response("Webhook processing failed", { status: 500 });
  }
});
