import { processActivationEmail } from "../_shared/activation-email.ts";
import { bearerToken, jsonResponse, optionsResponse } from "../_shared/http.ts";
import { authenticatedUser, env, publicClient, serviceClient } from "../_shared/supabase.ts";

async function workerSecretMatches(provided: string | null): Promise<boolean> {
  const expected = env("STORE_EMAIL_WORKER_SECRET");
  if (expected.length < 32 || !provided || provided.length > 256) return false;
  const encode = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encode.encode(expected)),
    crypto.subtle.digest("SHA-256", encode.encode(provided)),
  ]);
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left[i] ^ right[i];
  return mismatch === 0;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse(request);
  if (request.method !== "POST") return jsonResponse(request, { error: "الطريقة غير مدعومة." }, 405);
  const token = bearerToken(request);
  if (!token) return jsonResponse(request, { error: "سجّل الدخول أولاً." }, 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body");
  } catch {
    return jsonResponse(request, { error: "بيانات الطلب غير صالحة." }, 400);
  }
  if (body.action === "process") {
    let authorized: boolean;
    try {
      authorized = await workerSecretMatches(request.headers.get("x-sarh-worker-secret"));
    } catch {
      console.error("Activation email worker is not configured.");
      return jsonResponse(request, { error: "إعداد معالجة البريد غير مكتمل." }, 503);
    }
    if (!authorized || Object.keys(body).length !== 1) {
      return jsonResponse(request, { error: "غير مصرح." }, 403);
    }
    try {
      const service = serviceClient();
      let processed = 0;
      while (processed < 20) {
        const result = await processActivationEmail(service);
        if (result === "not_due") break;
        processed++;
      }
      return jsonResponse(request, { processed });
    } catch {
      console.error("Activation email worker failed.");
      return jsonResponse(request, { error: "تعذّرت معالجة البريد." }, 500);
    }
  }

  if (body.action !== "resend" || Object.keys(body).some((key) => !["action", "entitlement_id"].includes(key)) ||
      typeof body.entitlement_id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.entitlement_id)) {
    return jsonResponse(request, { error: "بيانات الطلب غير صالحة." }, 400);
  }
  try {
    await authenticatedUser(token);
  } catch {
    return jsonResponse(request, { error: "انتهت جلسة الدخول؛ سجّل الدخول مجدداً." }, 401);
  }
  const { error } = await publicClient(token).rpc("request_store_activation_email", {
    p_entitlement_id: body.entitlement_id,
  });
  if (error) {
    if (error.code === "P0001") return jsonResponse(request, { error: "انتظر دقيقة قبل إعادة المحاولة." }, 429);
    if (error.code === "42501") return jsonResponse(request, { error: "الترخيص غير متاح لإعادة الإرسال." }, 403);
    console.error("Activation email request failed.");
    return jsonResponse(request, { error: "تعذّر طلب إعادة الإرسال." }, 500);
  }
  try {
    const status = await processActivationEmail(serviceClient(), body.entitlement_id);
    if (status === "sent") return jsonResponse(request, { status });
    if (status === "not_due") return jsonResponse(request, { status: "pending" }, 202);
    return jsonResponse(request, { error: "تعذّر إرسال البريد؛ ستبقى المحاولة مسجلة." }, 503);
  } catch {
    console.error("Activation email processing failed.");
    return jsonResponse(request, { error: "تعذّرت معالجة البريد؛ ستبقى المحاولة مسجلة." }, 503);
  }
});
