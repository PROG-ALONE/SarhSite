import { createClient } from "npm:@supabase/supabase-js@2";
import { bearerToken, jsonResponse, optionsResponse } from "../_shared/http.ts";
import { publicClient, serviceClient, env } from "../_shared/supabase.ts";

class RequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const PRODUCT_AUTH: Record<string, { url: string; anon: string; label: string }> = {};
function productAuthEnv(product: string) {
  const key = product.toUpperCase();
  const url = env(`SARH_${key}_AUTH_URL`) || (product === "mihwer" ? env("SARH_MIHWAR_AUTH_URL") : "");
  const anon = env(`SARH_${key}_ANON_KEY`) || (product === "mihwer" ? env("SARH_MIHWAR_ANON_KEY") : "");
  return { url, anon };
}
function normalizeProduct(value: unknown): string {
  if (typeof value !== "string") return "mihwer";
  const p = value.trim().toLowerCase();
  if (!["mihwer", "myschool", "darb", "khizana"].includes(p)) throw new RequestError("منتج غير مدعوم.", 400);
  return p;
}
async function productUser(token: unknown, product: string = "mihwer") {
  if (typeof token !== "string" || !token || token.length > 16384) {
    throw new RequestError("جلسة المنتج مطلوبة.", 401);
  }
  const { url: rawUrl, anon } = productAuthEnv(product);
  if (!rawUrl || !anon) throw new RequestError("ربط " + product + " غير مهيّأ.", 503);
  const url = new URL(rawUrl);
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((!local && (url.protocol !== "https:" || !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname))) ||
      url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    throw new RequestError("ربط مِحوَر غير مهيّأ.", 503);
  }
  const api = createClient(url.origin, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await api.auth.getUser(token);
  if (error || !data.user || !(data.user.email_confirmed_at || data.user.phone_confirmed_at)) {
    throw new RequestError("تحقق من الدخول إلى حساب " + product + ".", 401);
  }
  return data.user;
}

const userActions = {
  account: { rpc: "sarh_license_account", fields: [] },
  "begin-link": { rpc: "sarh_create_link_challenge", fields: [] },
  redeem: { rpc: "sarh_redeem_license", fields: ["code", "product"] },
  "request-owner": { rpc: "sarh_request_owner", fields: [] },
  "admin-owner-requests": { rpc: "sarh_admin_owner_requests", fields: [] },
  "admin-approve-owner": { rpc: "sarh_admin_approve_owner", fields: ["userId"] },
  "admin-issue-gift": { rpc: "sarh_admin_issue_gift", fields: ["maxUses", "expiresAt"] },
  "admin-gifts": { rpc: "sarh_admin_gifts", fields: [] },
  "admin-update-gift": { rpc: "sarh_admin_update_gift", fields: ["id", "maxUses", "disabled"] },
  "admin-set-gift-expiry": { rpc: "sarh_admin_set_gift_expiry", fields: ["id", "expiresAt"] },
} as const;
type Action = keyof typeof userActions;

function validExpiry(value: unknown): value is string {
  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) &&
    !Number.isNaN(Date.parse(value));
}

export async function handler(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return optionsResponse(request);
  if (request.method !== "POST") return jsonResponse(request, { error: "POST required." }, 405);
  let stage = "request";
  try {
    const text = await request.text();
    if (text.length > 32768) throw new RequestError("حجم الطلب أكبر من المسموح.", 413);
    let body;
    try { body = JSON.parse(text); } catch { throw new RequestError("طلب غير صالح.", 400); }
    if (!body || Array.isArray(body) || typeof body !== "object") throw new RequestError("طلب غير صالح.", 400);
    const token = bearerToken(request);
    if (!token) throw new RequestError("سجّل الدخول أولاً.", 401);
    const action = body.action;
    if (action === "link" || action === "product-access" || action === "unlink") {
      const fields = action === "product-access" ? ["action", "product"] : ["action", "productToken", "product"];
      if (Object.keys(body).some((key) => !fields.includes(key))) throw new RequestError("حقول غير مسموحة.", 400);
      stage = "product_identity";
      if (action === "product-access") {
        const product = normalizeProduct(body.product);
        const subject = await productUser(token, product);
        const { data, error } = await serviceClient().rpc("sarh_product_access", { p_subject: subject.id, p_product: product });
        if (error) throw error;
        return jsonResponse(request, data);
      }
      const central = publicClient(token);
      const { data: identity, error: identityError } = await central.auth.getUser(token);
      if (identityError || !identity.user || !(identity.user.email_confirmed_at || identity.user.phone_confirmed_at)) {
        throw new RequestError("انتهت جلسة صَرح.", 401);
      }
      const linkProduct = normalizeProduct(body.product);
      const product = await productUser(body.productToken, linkProduct);
      // Both sessions are verified server-side; the browser never supplies user ids.
      stage = action === "unlink" ? "unlink" : "link";
      if (action === "unlink") {
        const { data, error } = await serviceClient().rpc("sarh_unlink_verified_account", {
          p_user: identity.user.id, p_subject: product.id, p_product: linkProduct,
        });
        if (error?.code === "22023") throw new RequestError("بيانات الربط غير صالحة.", 400);
        if (error) throw error;
        return jsonResponse(request, data);
      }
      if (typeof body.nonce !== "string" || !/^[0-9a-f]{64}$/i.test(body.nonce)) {
        throw new RequestError("انتهت صلاحية تحدي الربط؛ ابدأ الربط مجدداً.", 400);
      }
      const { data, error } = await serviceClient().rpc("sarh_link_verified_account", {
        p_user: identity.user.id, p_subject: product.id, p_nonce: body.nonce, p_product: linkProduct,
      });
      if (error?.code === "23505") throw new RequestError("أحد الحسابين مرتبط بالفعل؛ لا يمكن نقل الارتباط تلقائياً.", 409);
      if (error?.code === "42501") throw new RequestError("تحدي الربط غير صالح أو منتهي؛ ابدأ الربط مجدداً.", 403);
      if (error?.code === "22023") throw new RequestError("بيانات الربط غير صالحة.", 400);
      if (error) throw error;
      return jsonResponse(request, data);
    }
    if (typeof action !== "string" || !Object.hasOwn(userActions, action)) throw new RequestError("عملية غير مدعومة.", 400);
    const operation = userActions[action as Action];
    if (Object.keys(body).some((key) => key !== "action" && !(operation.fields as readonly string[]).includes(key))) {
      throw new RequestError("حقول غير مسموحة.", 400);
    }
    stage = "central_identity";
    const api = publicClient(token);
    const { data: identity, error: identityError } = await api.auth.getUser(token);
    if (identityError || !identity.user || !(identity.user.email_confirmed_at || identity.user.phone_confirmed_at)) {
      throw new RequestError("انتهت جلسة صَرح.", 401);
    }
    const args: Record<string, unknown> = {};
    let rpc: string = operation.rpc;
    if (action === "redeem") {
      if (typeof body.code !== "string" || body.code.length > 256) throw new RequestError("رمز غير صالح.", 400);
      args.p_code = body.code;
      args.p_product = normalizeProduct(body.product);
    } else if (action === "admin-approve-owner") {
      if (typeof body.userId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.userId)) throw new RequestError("معرّف غير صالح.", 400);
      args.p_user = body.userId;
    } else if (action === "admin-issue-gift" || action === "admin-update-gift") {
      if (!Number.isInteger(body.maxUses) || body.maxUses < 1 || body.maxUses > 1000) throw new RequestError("حد الاسترداد غير صالح.", 400);
      args.p_max_uses = body.maxUses;
      if (action === "admin-issue-gift" && body.expiresAt != null) {
        if (!validExpiry(body.expiresAt)) throw new RequestError("تاريخ انتهاء الهدية غير صالح.", 400);
        rpc = "sarh_admin_issue_gift_with_expiry";
        args.p_expires_at = body.expiresAt;
      } else if (action === "admin-update-gift") {
        if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id) || typeof body.disabled !== "boolean") {
          throw new RequestError("سياسة غير صالحة.", 400);
        }
        args.p_id = body.id;
        args.p_disabled = body.disabled;
      }
    } else if (action === "admin-set-gift-expiry") {
      if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id) ||
          (body.expiresAt !== null && !validExpiry(body.expiresAt))) {
        throw new RequestError("سياسة انتهاء الهدية غير صالحة.", 400);
      }
      args.p_id = body.id;
      args.p_expires_at = body.expiresAt;
    }
    stage = action;
    const { data, error } = await api.rpc(rpc, args);
    if (error?.code === "42501") throw new RequestError("ليست لديك صلاحية تنفيذ العملية.", 403);
    if (error?.code === "22023") throw new RequestError("تعذر تطبيق الطلب؛ تحقق من المدخلات والسياسة.", 400);
    if (action === "admin-approve-owner" && error?.code === "55000") {
      throw new RequestError("اعتماد المالك متوقف إلى أن تتوفر آلية تحقق مستقلة من هويته.", 503);
    }
    if (error) throw error;
    return jsonResponse(request, data);
  } catch (error) {
    if (error instanceof RequestError) return jsonResponse(request, { error: error.message }, error.status);
    console.error("sarh_licensing_failed", { stage, code: error && typeof error === "object" && "code" in error ? String(error.code) : "unavailable" });
    return jsonResponse(request, { error: "تعذرت خدمة الترخيص؛ لم نؤكد نجاح العملية. حدّث الحساب قبل إعادة المحاولة." }, 503);
  }
}
