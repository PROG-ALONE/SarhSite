(function () {
  "use strict";

  if (window.SarhStore) return;

  const LEGACY_SESSION_KEY = "sarh-auth-session";
  const CLIENT_KEY = "SARH_SUPABASE_CLIENT";
  const config = window.SARH_CONFIG || {};
  let pendingAuth = null;
  let authOperationInProgress = false;
  let latestSession = null;
  let sessionVersion = 0;
  const invalidRefreshCodes = new Set([
    "refresh_token_not_found", "refresh_token_already_used", "session_expired",
    "session_not_found", "user_not_found",
  ]);

  try {
    window.localStorage.removeItem(LEGACY_SESSION_KEY);
  } catch {
    throw new Error("تعذّر إزالة جلسة الدخول القديمة؛ أعد تحميل الصفحة أو سجّل الدخول مجدداً.");
  }

  function t(key, fallback) {
    try {
      if (window && window.SarhI18n && typeof window.SarhI18n.t === "function") {
        return window.SarhI18n.t(key, fallback);
      }
    } catch (error) {}
    return fallback !== undefined ? fallback : key;
  }

  function isConfigured() {
    if (typeof config.supabaseUrl !== "string" || typeof config.supabaseAnonKey !== "string") {
      return false;
    }
    try {
      const url = new URL(config.supabaseUrl);
      const isSupabaseHost = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url.origin);
      const isLocalHost = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url.origin);
      return (isSupabaseHost || isLocalHost) && config.supabaseAnonKey.trim().length > 20;
    } catch {
      return false;
    }
  }

  function createClient() {
    if (!window.supabase?.createClient) {
      throw new Error("تعذّر تحميل مكتبة Supabase Auth SDK الرسمية.");
    }
    const tokenUrl = new URL(`${config.supabaseUrl.replace(/\/+$/, "")}/auth/v1/token`);
    const fetchImpl = window.fetch ? window.fetch.bind(window) : globalThis.fetch.bind(globalThis);
    async function guardedFetch(input, init) {
      const response = await fetchImpl(input, init);
      if (![400, 401, 403].includes(response.status)) return response;
      const address = typeof input === "string" ? input : input?.url || String(input);
      const url = new URL(address, tokenUrl);
      if (url.origin !== tokenUrl.origin || url.pathname !== tokenUrl.pathname ||
          url.searchParams.get("grant_type") !== "refresh_token" ||
          String(init?.method || input?.method || "GET").toUpperCase() !== "POST") return response;
      try {
        const attempted = JSON.parse(init?.body).refresh_token;
        const body = await response.clone().json();
        const code = body?.error_code || body?.code;
        if (typeof attempted === "string" && invalidRefreshCodes.has(code)) invalidateRefresh(attempted);
      } catch {
        console.error("تعذر فحص استجابة تجديد جلسة صَرح.");
      }
      return response;
    }
    return window.supabase.createClient(
      config.supabaseUrl.replace(/\/+$/, ""),
      config.supabaseAnonKey,
      {
        global: { fetch: guardedFetch },
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
          storage: window.localStorage,
        },
      },
    );
  }

  const supabase = isConfigured()
    ? (window[CLIENT_KEY] || (window[CLIENT_KEY] = createClient()))
    : null;

  if (supabase) {
    supabase.auth.onAuthStateChange((_event, session) => {
      latestSession = session;
      sessionVersion++;
    });
  }

  function client() {
    if (!supabase) throw new Error(t("auth.supabaseNotReady", "ربط Supabase غير مهيّأ بعد؛ لم تُرسل أي بيانات."));
    return supabase;
  }

  function invalidateRefresh(attempted) {
    if (latestSession?.refresh_token !== attempted) return;
    const version = sessionVersion;
    window.setTimeout(() => {
      (async () => {
        if (sessionVersion !== version || latestSession?.refresh_token !== attempted) return;
        const { data, error } = await client().auth.getSession();
        if (sessionVersion !== version || latestSession?.refresh_token !== attempted) return;
        if (!error && data.session?.refresh_token !== attempted) return;
        window.dispatchEvent(new Event("sarh:session-expired"));
        const { error: signOutError } = await client().auth.signOut({ scope: "local" });
        if (signOutError) {
          console.error("تعذر إنهاء جلسة صَرح محلياً.");
          window.dispatchEvent(new Event("sarh:session-cleanup-failed"));
        }
      })().catch(() => {
        console.error("تعذر التحقق من جلسة صَرح بعد فشل التجديد.");
        if (sessionVersion === version && latestSession?.refresh_token === attempted) {
          window.dispatchEvent(new Event("sarh:session-cleanup-failed"));
        }
      });
    }, 0);
  }

  async function withAuthOperation(operation) {
    if (authOperationInProgress) throw new Error(t("auth.waitCurrentAuth", "انتظر حتى تكتمل عملية الدخول الحالية."));
    authOperationInProgress = true;
    try {
      return await operation();
    } finally {
      authOperationInProgress = false;
    }
  }

  async function requestOtp(identity, username, method = "") {
    return withAuthOperation(() => requestOtpUnlocked(identity, username, method));
  }

  async function requestOtpUnlocked(identity, username, method) {
    pendingAuth = null;
    const value = String(identity || "").trim();
    const name = String(username || "").trim();
    if (name && (name.length < 2 || name.length > 60)) {
      throw new Error(t("auth.nameLength", "الاسم اختياري، أو اكتب حرفين إلى 60 حرفاً."));
    }
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    const isPhone = /^\+[1-9]\d{7,14}$/.test(value);
    if (method === "email" && !isEmail) throw new Error(t("auth.invalidEmail", "أدخل بريداً إلكترونياً صحيحاً."));
    if (method === "phone" && !isPhone) throw new Error(t("auth.invalidPhone", "أدخل رقماً دولياً صحيحاً (مثال: +9647701234567)."));
    if (!["email", "phone"].includes(method) && !isEmail && !isPhone) {
      throw new Error(t("auth.invalidIdentity", "أدخل بريداً صحيحاً أو رقماً دولياً صحيحاً (مثال: +9647701234567)."));
    }

    const { error } = await client().auth.signInWithOtp({
      [isEmail ? "email" : "phone"]: value,
      options: {
        shouldCreateUser: true,
        data: name ? { username: name } : {},
        ...(isEmail && window.location ? { emailRedirectTo: `${String(window.location.origin || "").replace(/\/+$/, "")}/account.html` } : {}),
      },
    });
    if (error) throw error;
    pendingAuth = { isEmail, identity: value, username: name };
    return { channel: isEmail ? t("auth.emailChannel", "البريد الإلكتروني") : t("auth.phoneChannel", "الهاتف") };
  }

  async function saveProfile(user, username) {
    const { error } = await client()
      .from("profiles")
      .upsert({ id: user.id, username }, { onConflict: "id" });
    if (error) throw error;
  }

  async function verifyOtp(code) {
    return withAuthOperation(() => verifyOtpUnlocked(code));
  }

  async function verifyOtpUnlocked(code) {
    if (!pendingAuth) throw new Error(t("auth.requestOtpFirst", "اطلب رمز تحقق جديداً أولاً."));
    const token = String(code || "").trim();
    if (!/^\d{6,8}$/.test(token)) throw new Error(t("auth.enterOtpAsReceived", "أدخل رمز التحقق كما وصلك."));
    const attempt = pendingAuth;
    const { data, error } = await client().auth.verifyOtp({
      [attempt.isEmail ? "email" : "phone"]: attempt.identity,
      token,
      type: attempt.isEmail ? "email" : "sms",
    });
    if (error) throw error;
    if (!data.user || !data.session) {
      throw new Error(t("auth.incompleteLoginResponse", "استجابة الدخول غير مكتملة. أعد طلب رمز تحقق جديد."));
    }

    const username = attempt.username;
    pendingAuth = null;
    try {
      if (username) await saveProfile(data.user, username);
    } catch (error) {
      const { error: signOutError } = await client().auth.signOut();
      if (signOutError) {
        throw new Error(`${t("auth.saveAccountOrSignOutFailed", "تعذّر حفظ الحساب أو إنهاء الجلسة:")} ${error.message}; ${signOutError.message}`);
      }
      throw new Error(`${t("auth.completeSignupFailed", "تعذّر إكمال التسجيل وحفظ اسم المستخدم:")} ${error.message}`);
    }
    return data.user;
  }

  async function resendOtp() {
    return withAuthOperation(() => resendOtpUnlocked());
  }

  async function resendOtpUnlocked() {
    if (!pendingAuth) throw new Error(t("auth.requestOtpFirst", "اطلب رمز تحقق جديداً أولاً."));
    const attempt = pendingAuth;
    let error = null;
    if (attempt.purpose === "signup") {
      const payload = { type: attempt.isEmail ? "signup" : "sms" };
      payload[attempt.isEmail ? "email" : "phone"] = attempt.identity;
      ({ error } = await client().auth.resend(payload));
    } else {
      ({ error } = await client().auth.signInWithOtp({
        [attempt.isEmail ? "email" : "phone"]: attempt.identity,
        options: {
          shouldCreateUser: true,
          data: attempt.username ? { username: attempt.username } : {},
          ...(attempt.isEmail && window.location ? { emailRedirectTo: `${String(window.location.origin || "").replace(/\/+$/, "")}/account.html` } : {}),
        },
      }));
    }
    if (error) throw error;
    return { channel: attempt.isEmail ? t("auth.emailChannel", "البريد الإلكتروني") : t("auth.phoneChannel", "الهاتف") };
  }

  async function currentUser() {
    const auth = client().auth;
    const { data: sessionData, error: sessionError } = await auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) return null;

    const { data: userData, error: userError } = await auth.getUser();
    if (userError) throw userError;
    const { data: profile, error: profileError } = await client()
      .from("profiles")
      .select("username")
      .eq("id", userData.user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    return { user: userData.user, profile };
  }

  async function signOut() {
    return withAuthOperation(async () => {
      pendingAuth = null;
      const { error } = await client().auth.signOut();
      if (error) throw error;
    });
  }

  async function signUpWithPassword(identity, password, username = "", method = "") {
    return withAuthOperation(async () => {
      pendingAuth = null;
      const value = String(identity || "").trim();
      const secret = String(password || "");
      const name = String(username || "").trim();
      if (secret.length < 8) throw new Error(t("auth.passwordMinLength", "كلمة المرور يجب أن تكون 8 أحرف على الأقل."));
      if (name && (name.length < 2 || name.length > 60)) throw new Error(t("auth.nameLength", "الاسم اختياري، أو اكتب حرفين إلى 60 حرفاً."));
      const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
      const isPhone = /^\+[1-9]\d{7,14}$/.test(value);
      if (method === "email" && !isEmail) throw new Error(t("auth.invalidEmail", "أدخل بريداً إلكترونياً صحيحاً."));
      if (method === "phone" && !isPhone) throw new Error(t("auth.invalidPhone", "أدخل رقماً دولياً صحيحاً (مثال: +9647701234567)."));
      if (![ "email", "phone" ].includes(method) && !isEmail && !isPhone) throw new Error(t("auth.invalidIdentity", "أدخل بريداً صحيحاً أو رقماً دولياً صحيحاً (مثال: +9647701234567)."));

      const payload = { password: secret, options: { data: name ? { username: name } : {} } };
      payload[isEmail ? "email" : "phone"] = value;
      const { data, error } = await client().auth.signUp(payload);
      if (error) throw error;
      if (data.session && data.user) {
        if (name) await saveProfile(data.user, name);
        return { user: data.user, needsVerification: false };
      }
      pendingAuth = { isEmail, identity: value, username: name, purpose: "signup" };
      return { user: data.user || null, needsVerification: true, channel: isEmail ? "البريد الإلكتروني" : "الهاتف" };
    });
  }

  async function signInWithPassword(identity, password, method = "") {
    return withAuthOperation(async () => {
      pendingAuth = null;
      const value = String(identity || "").trim();
      const secret = String(password || "");
      if (!secret) throw new Error(t("auth.enterPassword", "أدخل كلمة المرور."));
      const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
      const isPhone = /^\+[1-9]\d{7,14}$/.test(value);
      if (method === "email" && !isEmail) throw new Error(t("auth.invalidEmail", "أدخل بريداً إلكترونياً صحيحاً."));
      if (method === "phone" && !isPhone) throw new Error(t("auth.invalidPhone", "أدخل رقماً دولياً صحيحاً (مثال: +9647701234567)."));
      if (![ "email", "phone" ].includes(method) && !isEmail && !isPhone) throw new Error(t("auth.invalidIdentity", "أدخل بريداً صحيحاً أو رقماً دولياً صحيحاً (مثال: +9647701234567)."));

      const payload = { password: secret };
      payload[isEmail ? "email" : "phone"] = value;
      const { data, error } = await client().auth.signInWithPassword(payload);
      if (error) throw error;
      if (!data.user || !data.session) throw new Error(t("auth.incompleteSignInResponse", "استجابة الدخول غير مكتملة. أعد المحاولة."));
      return data.user;
    });
  }

  async function signInWithGoogle() {
    return withAuthOperation(async () => {
      const { data, error } = await client().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.href },
      });
      if (error) {
        const message = String(error.message || "");
        if (/unsupported provider|provider is not enabled/i.test(message)) {
          throw new Error(t("auth.googleNotEnabled", "تسجيل الدخول عبر Google غير مفعّل في Supabase؛ فعّله من لوحة التحكم (Authentication → Providers → Google)."));
        }
        throw error;
      }
      return data;
    });
  }

  async function verifySignup(code) {
    return withAuthOperation(async () => {
      if (!pendingAuth || pendingAuth.purpose !== "signup") throw new Error(t("auth.startSignupFirst", "ابدأ التسجيل أولاً."));
      const attempt = pendingAuth;
      const token = String(code || "").trim();
      if (!/^\d{6,8}$/.test(token)) throw new Error(t("auth.enterActivationCode", "أدخل رمز التفعيل كما وصلك."));
      const { data, error } = await client().auth.verifyOtp({
        [attempt.isEmail ? "email" : "phone"]: attempt.identity,
        token,
        type: attempt.isEmail ? "signup" : "sms",
      });
      if (error) throw error;
      if (!data.user || !data.session) throw new Error(t("auth.incompleteActivationResponse", "استجابة التفعيل غير مكتملة. أعد طلب رمز جديد."));
      const username = attempt.username;
      pendingAuth = null;
      if (username) {
        try { await saveProfile(data.user, username); }
        catch (error) { console.error(t("auth.saveUsernameFailed", "تعذّر حفظ اسم المستخدم:"), error); }
      }
      return data.user;
    });
  }

  async function validateCoupon(code, productSlugs) {
    const value = String(code || "").trim();
    if (!value) throw new Error("اكتب كود الخصم أولاً.");
    if (!Array.isArray(productSlugs) || productSlugs.length === 0) {
      throw new Error("اختر منتجاً واحداً على الأقل قبل التحقق من الخصم.");
    }
    return rpc("validate_store_coupon", { p_code: value, p_products: productSlugs });
  }

  async function rpc(name, payload, requireSignIn = false) {
    const api = client();
    if (requireSignIn) {
      const { data, error } = await api.auth.getSession();
      if (error) throw error;
      if (!data.session) throw new Error(t("auth.signInFirst", "سجّل الدخول أولاً."));
    }
    const { data, error } = await api.rpc(name, payload);
    if (error) throw error;
    return data;
  }

  async function functionRequest(name, payload = {}) {
    const api = client();
    const { data: sessionData, error: sessionError } = await api.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) throw new Error(t("auth.signInFirst", "سجّل الدخول أولاً."));
    const { data, error } = await api.functions.invoke(name, { body: payload });
    if (!error) return data;
    if (error.name === "FunctionsFetchError") {
      throw new Error("تعذّر الاتصال بخدمة الحساب؛ تحقق من اتصال الشبكة ثم أعد المحاولة.");
    }
    if (error.context instanceof Response) {
      const body = await error.context.clone().text();
      if (body) {
        try {
          const details = JSON.parse(body);
          throw new Error(details?.error || details?.msg || details?.message || error.message);
        } catch (parseError) {
          if (parseError instanceof SyntaxError) throw new Error(body);
          throw parseError;
        }
      }
    }
    throw error;
  }

  function isCheckoutEnabled() {
    return isConfigured() && config.checkoutEnabled === true;
  }

  function getProductUrl(slug) {
    const value = config.productUrls?.[slug];
    if (typeof value !== "string" || !value.trim()) return "";
    try {
      const url = new URL(value);
      const localPage = ["localhost", "127.0.0.1"].includes(window.location.hostname);
      const localProduct = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
      return url.protocol === "https:" || (localPage && localProduct) ? url.href : "";
    } catch {
      return "";
    }
  }

  async function createCheckout(productSlugs, couponCode, idempotencyKey) {
    if (!isCheckoutEnabled()) throw new Error("الدفع غير مفعّل حتى اكتمال إعداد Wayl والتحقق منه.");
    if (!Array.isArray(productSlugs) || productSlugs.length < 1 || productSlugs.length > 5) {
      throw new Error("اختر من منتج إلى خمسة منتجات.");
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey || "")) {
      throw new Error("تعذّر بدء جلسة الدفع؛ أعد المحاولة.");
    }
    return functionRequest("create-store-checkout", {
      products: productSlugs,
      couponCode: String(couponCode || "").trim(),
      idempotencyKey,
    });
  }

  async function getMyAccount() {
    return functionRequest("store-account");
  }

  async function resendActivationEmail(entitlementId) {
    return functionRequest("store-activation-email", {
      action: "resend",
      entitlement_id: entitlementId,
    });
  }

  async function getActivationEmailStatuses() {
    return rpc("get_store_activation_email_statuses", {}, true);
  }

  async function activateProduct(code, productSlug) {
    const value = String(code || "").trim().toUpperCase();
    if (!value) throw new Error("أدخل كود التفعيل.");
    const result = await rpc("redeem_store_activation_code", {
      p_code: value,
      p_product_slug: productSlug,
    }, true);
    if (!result || result.valid !== true) {
      throw new Error(result?.message || "تعذّر التحقق من كود التفعيل.");
    }
    return result;
  }

  async function submitRefundRequest(orderId, reason) {
    return rpc("submit_store_refund_request", {
      p_order_id: orderId,
      p_reason: String(reason || "").trim(),
    }, true);
  }

  async function getPublicProductStats(productSlug = null) {
    if (!isConfigured()) return [];
    return rpc("get_public_store_product_stats", { p_product_slug: productSlug });
  }

  async function recordStoreVisit() {
    if (!isConfigured()) return { recorded: false };
    const { data, error } = await client().auth.getSession();
    if (error) throw error;
    if (!data.session) return { recorded: false };
    let visitKey = sessionStorage.getItem("sarh-store-visit-key");
    if (!visitKey) {
      visitKey = crypto.randomUUID();
      sessionStorage.setItem("sarh-store-visit-key", visitKey);
    }
    return rpc("record_store_visit", { p_visit_key: visitKey }, true);
  }

  async function recordProductView(productSlug) {
    if (!isConfigured()) return { recorded: false };
    const { data, error } = await client().auth.getSession();
    if (error) throw error;
    if (!data.session) return { recorded: false };
    return rpc("record_store_product_view", { p_product_slug: productSlug }, true);
  }

  async function recordProductInteraction(productSlug, eventType, eventKey = "") {
    if (!isConfigured()) return { recorded: false };
    const { data, error } = await client().auth.getSession();
    if (error) throw error;
    if (!data.session) return { recorded: false };
    return rpc("record_store_product_interaction", {
      p_product_slug: productSlug,
      p_event_type: eventType,
      p_event_key: String(eventKey).slice(0, 80),
    }, true);
  }

  async function getApprovedReviews(productSlug) {
    if (!isConfigured()) return [];
    return rpc("get_approved_store_reviews", { p_product_slug: productSlug });
  }

  async function submitReview(productSlug, rating, comment) {
    return rpc("submit_store_review", {
      p_product_slug: productSlug,
      p_rating: Number(rating),
      p_comment: String(comment || "").trim(),
    }, true);
  }

  async function adminAnalytics() {
    return rpc("get_store_admin_analytics", {}, true);
  }

  async function getAdminCoupons() {
    return rpc("sarh_admin_list_coupons", {}, true);
  }

  async function saveAdminCoupon(payload) {
    return rpc("sarh_admin_save_coupon", payload, true);
  }

  async function getCouponEvents(code = null) {
    return rpc("sarh_admin_coupon_events", { p_code: code }, true);
  }

  async function moderateReview(userId, productSlug, status) {
    return rpc("moderate_store_review", {
      p_user_id: userId,
      p_product_slug: productSlug,
      p_status: status,
    }, true);
  }

  async function getRefundRequests() {
    return rpc("get_store_refund_requests", {}, true);
  }

  async function reviewRefundRequest(requestId, decision, note = "") {
    return rpc("review_store_refund_request", {
      p_request_id: requestId,
      p_decision: decision,
      p_note: String(note || "").trim(),
    }, true);
  }

  async function completeRefundRequest(requestId, amount, reference) {
    return rpc("complete_store_refund_request", {
      p_request_id: requestId,
      p_actual_amount_iqd: Number(amount),
      p_manual_reference: String(reference || "").trim(),
    }, true);
  }

  async function getPlatformProducts() {
    return rpc("get_platform_products", {}, false);
  }

  async function getPlatformPageSections(page) {
    return rpc("get_platform_page_sections", { p_page: String(page || "") }, false);
  }

  async function listPlatformProducts() {
    return rpc("sarh_admin_list_products", {}, true);
  }

  async function savePlatformProduct(payload) {
    return rpc("sarh_admin_save_product", {
      p_slug: String(payload?.slug || "").trim(),
      p_name: String(payload?.name || "").trim(),
      p_description: String(payload?.description || ""),
      p_price_iqd: Number(payload?.price_iqd || 0),
      p_active: payload?.active !== false,
      p_featured: Boolean(payload?.featured),
      p_sort_order: Number(payload?.sort_order || 0),
      p_image_url: payload?.image_url || null,
    }, true);
  }

  async function deletePlatformProduct(slug) {
    return rpc("sarh_admin_delete_product", { p_slug: String(slug || "").trim() }, true);
  }

  async function listPlatformSections(page) {
    return rpc("sarh_admin_list_sections", { p_page: page == null ? null : String(page) }, true);
  }

  async function savePlatformSection(payload) {
    return rpc("sarh_admin_save_section", {
      p_page: String(payload?.page_slug || payload?.page || "").trim(),
      p_key: String(payload?.section_key || payload?.key || "").trim(),
      p_title: String(payload?.title || ""),
      p_body: String(payload?.body || ""),
      p_sort_order: Number(payload?.sort_order || 0),
      p_visible: payload?.visible !== false,
    }, true);
  }

  async function deletePlatformSection(id) {
    return rpc("sarh_admin_delete_section", { p_id: id }, true);
  }

  async function listPlatformUsers() {
    return rpc("sarh_admin_list_users", {}, true);
  }

  async function assignPlatformRole(userId, role) {
    return rpc("sarh_admin_assign_role", { p_user_id: userId, p_role_slug: String(role || "").trim() }, true);
  }

  async function revokePlatformRole(userId, role) {
    return rpc("sarh_admin_revoke_role", { p_user_id: userId, p_role_slug: String(role || "").trim() }, true);
  }

  async function getPlatformSettings() {
    return rpc("sarh_admin_get_settings", {}, true);
  }

  async function savePlatformSetting(key, value) {
    return rpc("sarh_admin_save_setting", { p_key: String(key || "").trim(), p_value: value }, true);
  }

  async function savePlatformSettings(settings) {
    return rpc("sarh_admin_save_settings", { p_settings: settings }, true);
  }

  async function listPlatformAudit(limit) {
    return rpc("sarh_admin_list_audit", { p_limit: Number(limit || 100) }, true);
  }

  function onAuthStateChange(callback) {
    if (typeof callback !== "function") throw new TypeError("يوفر onAuthStateChange دالة استماع مطلوبة.");
    return client().auth.onAuthStateChange(callback).data.subscription;
  }

  window.SarhStore = Object.freeze({
    isConfigured,
    isCheckoutEnabled,
    getProductUrl,
    requestOtp,
    verifyOtp,
    resendOtp,
    signUpWithPassword,
    signInWithPassword,
    signInWithGoogle,
    verifySignup,
    currentUser,
    signOut,
    onAuthStateChange,
    validateCoupon,
    createCheckout,
    getMyAccount,
    licenseRequest: (action, payload = {}) => functionRequest("sarh-licensing", { ...payload, action }),
    resendActivationEmail,
    getActivationEmailStatuses,
    activateProduct,
    submitRefundRequest,
    getPublicProductStats,
    recordStoreVisit,
    recordProductView,
    recordProductInteraction,
    getApprovedReviews,
    submitReview,
    adminAnalytics,
    getAdminCoupons,
    saveAdminCoupon,
    getCouponEvents,
    moderateReview,
    getRefundRequests,
    reviewRefundRequest,
    completeRefundRequest,
    getPlatformProducts,
    getPlatformPageSections,
    listPlatformProducts,
    savePlatformProduct,
    deletePlatformProduct,
    listPlatformSections,
    savePlatformSection,
    deletePlatformSection,
    listPlatformUsers,
    assignPlatformRole,
    revokePlatformRole,
    getPlatformSettings,
    savePlatformSetting,
    savePlatformSettings,
    listPlatformAudit,
  });
})();
