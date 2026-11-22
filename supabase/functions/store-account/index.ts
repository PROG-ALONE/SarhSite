import { decryptActivationCode } from "../_shared/activation-code.ts";
import { authenticatedUser, serviceClient } from "../_shared/supabase.ts";
import { bearerToken, jsonResponse, optionsResponse } from "../_shared/http.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse(request);
  if (request.method !== "POST") {
    return jsonResponse(request, { error: "الطريقة غير مدعومة." }, 405);
  }
  const token = bearerToken(request);
  if (!token) return jsonResponse(request, { error: "سجّل الدخول أولاً." }, 401);

  let user: Awaited<ReturnType<typeof authenticatedUser>>;
  try {
    user = await authenticatedUser(token);
  } catch (error) {
    return jsonResponse(request, { error: error instanceof Error ? error.message : "انتهت جلسة الدخول." }, 401);
  }

  try {
    const service = serviceClient();
    const [profileResult, ordersResult, entitlementsResult, refundsResult, adminResult] = await Promise.all([
      service.from("profiles").select("username").eq("id", user.id).maybeSingle(),
      service.from("store_orders")
        .select("id,status,currency,subtotal_iqd,discount_iqd,total_iqd,coupon_code,wayl_code,checkout_url,created_at,paid_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50),
      service.from("store_entitlements")
        .select("id,order_id,product_slug,status,activation_code_ciphertext,activation_code_iv,activation_code_preview,issued_at,activated_at")
        .eq("user_id", user.id)
        .neq("status", "revoked")
        .order("issued_at", { ascending: false }),
      service.from("store_refund_requests")
        .select("id,order_id,reason,requested_amount_iqd,actual_amount_iqd,status,review_note,manual_reference,created_at,reviewed_at,completed_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false }),
      service.from("store_admins").select("user_id").eq("user_id", user.id).maybeSingle(),
    ]);

    if (profileResult.error || ordersResult.error || entitlementsResult.error || refundsResult.error || adminResult.error) {
      throw new Error("تعذّر تحميل بيانات الحساب والطلبات.");
    }

    const orderIds = (ordersResult.data ?? []).map((order) => order.id);
    const paidOrderIds = new Set((ordersResult.data ?? [])
      .filter((order) => order.status === "paid" || order.status === "partially_refunded")
      .map((order) => order.id));
    const itemsResult = orderIds.length
      ? await service.from("store_order_items")
        .select("order_id,product_slug,label,unit_price_iqd,quantity")
        .in("order_id", orderIds)
      : { data: [], error: null };
    if (itemsResult.error) throw new Error("تعذّر تحميل تفاصيل الطلبات.");

    const [items, entitlements] = await Promise.all([
      Promise.resolve(itemsResult.data ?? []),
      Promise.all((entitlementsResult.data ?? [])
        .filter((entitlement) => paidOrderIds.has(entitlement.order_id))
        .map(async (entitlement) => ({
        id: entitlement.id,
        order_id: entitlement.order_id,
        product_slug: entitlement.product_slug,
        status: entitlement.status,
        activation_code: await decryptActivationCode(
          entitlement.activation_code_ciphertext,
          entitlement.activation_code_iv,
        ),
        activation_code_preview: entitlement.activation_code_preview,
        issued_at: entitlement.issued_at,
        activated_at: entitlement.activated_at,
        }))),
    ]);

    return jsonResponse(request, {
      profile: { username: profileResult.data?.username ?? user.user_metadata?.username ?? "" },
      is_admin: Boolean(adminResult.data),
      orders: (ordersResult.data ?? []).map((order) => ({
        ...order,
        items: items.filter((item) => item.order_id === order.id),
        entitlements: entitlements.filter((item) => item.order_id === order.id),
        refund_requests: (refundsResult.data ?? []).filter((item) => item.order_id === order.id),
      })),
    });
  } catch (error) {
    console.error("Store account data request failed:", error);
    return jsonResponse(request, {
      error: error instanceof Error ? error.message : "تعذّر تحميل حساب المتجر.",
    }, 500);
  }
});
