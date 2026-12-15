import { env, serviceClient, authenticatedUser } from "../_shared/supabase.ts";
import { bearerToken, jsonResponse, optionsResponse } from "../_shared/http.ts";
import { assertActivationEncryptionConfigured } from "../_shared/activation-code.ts";
import { checkoutAvailable } from "../_shared/wayl-contract.ts";

const WAYL_BASE_URL = "https://api.thewayl.com";
const CHECKOUT_HOSTS = new Set(["checkout.thewayl.com"]);

function isAllowedCheckoutUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && CHECKOUT_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

async function providerJson(response: Response) {
  const text = await response.text();
  let value: unknown = null;
  if (text) {
    try {
      value = JSON.parse(text);
    } catch {
      value = null;
    }
  }
  if (!response.ok) {
    throw new Error(`تعذر إنشاء رابط Wayl (HTTP ${response.status}).`);
  }
  if (!value || typeof value !== "object") throw new Error("استجابة Wayl غير صالحة.");
  return value as Record<string, unknown>;
}

function normalizeLink(response: Record<string, unknown>) {
  const data = response.data;
  if (!data || typeof data !== "object") throw new Error("استجابة Wayl لا تتضمن بيانات الرابط.");
  return data as Record<string, unknown>;
}

async function existingLink(referenceId: string, token: string) {
  const response = await fetch(
    `${WAYL_BASE_URL}/api/v1/links/${encodeURIComponent(referenceId)}`,
    {
      headers: { "X-WAYL-AUTHENTICATION": token },
      signal: AbortSignal.timeout(12_000),
    },
  );
  if (response.status === 404) return null;
  return normalizeLink(await providerJson(response));
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse(request);
  if (request.method !== "POST") {
    return jsonResponse(request, { error: "الطريقة غير مدعومة." }, 405);
  }

  const accessToken = bearerToken(request);
  if (!accessToken) return jsonResponse(request, { error: "سجّل الدخول أولاً." }, 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(request, { error: "بيانات الطلب غير صالحة." }, 400);
  }

  const products = body.products;
  const idempotencyKey = body.idempotencyKey;
  const couponCode = typeof body.couponCode === "string" ? body.couponCode.trim() : null;
  if (!Array.isArray(products) || !products.every((slug) => typeof slug === "string")) {
    return jsonResponse(request, { error: "اختر منتجات صالحة." }, 400);
  }
  if (typeof idempotencyKey !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
    return jsonResponse(request, { error: "تعذّر بدء جلسة الدفع؛ أعد المحاولة." }, 400);
  }

  if (!checkoutAvailable(Deno.env.get("STORE_CHECKOUT_ENABLED"))) {
    return jsonResponse(request, { error: "الدفع غير متاح حتى اعتماد التحقق من Wayl والتفعيل." }, 503);
  }

  let user: Awaited<ReturnType<typeof authenticatedUser>>;
  let waylToken: string;
  let webhookSecret: string;
  let siteUrl: URL;
  let waylEnv: string;
  let service: ReturnType<typeof serviceClient>;
  try {
    user = await authenticatedUser(accessToken);
    waylToken = env("WAYL_API_TOKEN");
    webhookSecret = env("WAYL_WEBHOOK_SECRET");
    if (webhookSecret.length < 10 || webhookSecret.length > 255) {
      throw new Error("WAYL_WEBHOOK_SECRET must be between 10 and 255 characters.");
    }
    siteUrl = new URL(env("SARH_SITE_URL"));
    if (siteUrl.protocol !== "https:") throw new Error("SARH_SITE_URL must use HTTPS.");
    service = serviceClient();
    await assertActivationEncryptionConfigured();
    waylEnv = Deno.env.get("WAYL_ENV") === "live" ? "live" : "test";
  } catch (error) {
    console.error("Store checkout is not ready:", error);
    return jsonResponse(request, { error: "إعداد الدفع غير مكتمل على الخادم." }, 503);
  }

  let order: Record<string, unknown>;
  try {
    const { data, error } = await service.rpc("create_store_order", {
      p_user_id: user.id,
      p_product_slugs: products,
      p_coupon_code: couponCode,
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw new Error(error.message);
    if (!data || typeof data !== "object") throw new Error("لم يُنشأ الطلب.");
    order = data as Record<string, unknown>;
  } catch (error) {
    console.error("Store order creation failed:", error);
    return jsonResponse(request, { error: error instanceof Error ? error.message : "تعذّر إنشاء الطلب." }, 400);
  }

  if (order.status === "paid") {
    return jsonResponse(request, { error: "هذا الطلب مدفوع بالفعل." }, 409);
  }
  if (order.status !== "pending") {
    return jsonResponse(request, { error: "انتهت صلاحية جلسة الدفع؛ ابدأ طلباً جديداً." }, 409);
  }
  if (typeof order.reference_id !== "string" || typeof order.total_iqd !== "number" ||
      !Array.isArray(order.items)) {
    return jsonResponse(request, { error: "تعذّر قراءة بيانات الطلب المحفوظ." }, 500);
  }

  try {
    let link: Record<string, unknown> | null = await existingLink(order.reference_id, waylToken);
    if (link?.status === "Complete" || link?.status === "Delivered") {
      return jsonResponse(request, { error: "وصل الدفع؛ بانتظار تأكيد Wayl. راجع حسابك بعد لحظات." }, 409);
    }
    if (link?.status === "Cancelled" || link?.status === "Rejected") {
      const { error: cancelError } = await service.rpc("cancel_store_order", {
        p_order_id: String(order.id),
        p_reason: link.status === "Cancelled" ? "cancelled" : "failed",
      });
      if (cancelError) throw new Error("تعذّر إغلاق رابط الدفع المنتهي.");
      return jsonResponse(request, { error: "انتهت صلاحية رابط الدفع. ابدأ طلباً جديداً." }, 409);
    }
    if (!link) {
      const lineItems = (order.items as Record<string, unknown>[]).map((item) => ({
        label: String(item.label),
        amount: Number(item.unit_price_iqd),
        type: "increase",
      }));
      if (Number(order.discount_iqd) > 0) {
        lineItems.push({
          label: `خصم ${String(order.coupon_code || "")}`.trim(),
          amount: Number(order.discount_iqd),
          type: "decrease",
        });
      }
      const redirectUrl = new URL("index.html", siteUrl.href.endsWith("/") ? siteUrl : `${siteUrl.href}/`);
      redirectUrl.searchParams.set("payment", "return");
      redirectUrl.searchParams.set("referenceId", order.reference_id);
      const webhookUrl = `${env("SUPABASE_URL").replace(/\/+$/, "")}/functions/v1/wayl-webhook`;
      const response = await fetch(`${WAYL_BASE_URL}/api/v1/links`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-WAYL-AUTHENTICATION": waylToken,
        },
        body: JSON.stringify({
          env: waylEnv,
          referenceId: order.reference_id,
          total: order.total_iqd,
          currency: "IQD",
          customParameter: `sarh-order:${String(order.id)}`,
          lineItem: lineItems,
          webhookUrl,
          webhookSecret,
          redirectionUrl: redirectUrl.href,
          linkExpiresIn: "24h",
        }),
        signal: AbortSignal.timeout(15_000),
      });
      link = normalizeLink(await providerJson(response));
    }

    if (!isAllowedCheckoutUrl(link.url) ||
        link.referenceId !== order.reference_id ||
        link.currency !== "IQD" ||
        Number(link.total) !== order.total_iqd) {
      throw new Error("بيانات رابط Wayl لا تطابق الطلب المحفوظ.");
    }

    const { error: updateError } = await service
      .from("store_orders")
      .update({
        checkout_url: link.url,
        wayl_link_id: typeof link.id === "string" ? link.id : null,
        wayl_code: typeof link.code === "string" ? link.code : null,
        wayl_status: typeof link.status === "string" ? link.status : "Created",
        updated_at: new Date().toISOString(),
      })
      .eq("id", String(order.id))
      .eq("status", "pending");
    if (updateError) throw new Error("تعذّر حفظ رابط الدفع في حسابك؛ أعد المحاولة.");

    return jsonResponse(request, {
      orderId: order.id,
      referenceId: order.reference_id,
      checkoutUrl: link.url,
    });
  } catch (error) {
    console.error("Wayl checkout link creation failed:", error);
    return jsonResponse(request, {
      error: error instanceof Error ? error.message : "تعذّر إنشاء رابط الدفع.",
    }, 502);
  }
});
