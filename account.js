(() => {
  const t = (key, fallback) => (window.SarhI18n && typeof window.SarhI18n.t === "function") ? window.SarhI18n.t(key, fallback) : (fallback !== undefined ? fallback : key);
  const backendReady = window.SarhStore?.isConfigured() === true;
  const verifyForm = document.getElementById("verifyForm");
  const accountDashboard = document.getElementById("accountDashboard");
  const accountOrders = document.getElementById("accountOrders");
  const productLicenseSummary = document.getElementById("productLicenseSummary");
  const accountStatus = document.getElementById("accountStatus");
  const accountConfigNote = document.getElementById("accountConfigNote");
  const accountAdminLink = document.getElementById("accountAdminLink");
  const verifyButton = document.getElementById("verifyOtpBtn");
  const signOutButton = document.getElementById("signOutBtn");
  const refreshButton = document.getElementById("refreshAccountBtn");
  const displayName = document.getElementById("accountDisplayName");
  const identityDisplay = document.getElementById("accountIdentityDisplay");
  let authMethod = "email";
  let currentUser = null;
  let accountLoadGeneration = 0;
  const requestedReturn = new URLSearchParams(location.search).get("return");
  const allowedReturns = new Set(["index.html"]);
  const returnTo = allowedReturns.has(requestedReturn) ? requestedReturn : null;
  const currentLang = () => (window.SarhI18n && window.SarhI18n.lang === "en") ? "en" : "ar";
  const locale = () => (currentLang() === "en" ? "en-GB" : "ar");
  const fill = (template, vars) => String(template).replace(/\{(\w+)\}/g, (match, key) => (vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : match));

  const productNames = {
    khizana: t("product.khizana", "خِزانة"),
    dhura: t("product.dhura", "ذُرى"),
    darb: t("product.darb", "دَرْب"),
    mihwer: t("product.mihwer", "مِحوَر"),
    myschool: t("product.myschool", "نظام درجاتي"),
    bundle: t("product.bundle", "الباقة الكاملة"),
  };
  const statusLabels = {
    pending: t("order.status.pending", "بانتظار الدفع"),
    paid: t("order.status.paid", "مدفوع"),
    partially_refunded: t("order.status.partially_refunded", "تم استرجاع جزء من المبلغ"),
    cancelled: t("order.status.cancelled", "ملغي"),
    failed: t("order.status.failed", "تعذّر الدفع"),
    refunded: t("order.status.refunded", "مسترد"),
  };
  const refundStatusLabels = {
    submitted: t("refund.status.submitted", "بانتظار المراجعة"),
    approved: t("refund.status.approved", "معتمد للمعالجة اليدوية عبر Wayl"),
    rejected: t("refund.status.rejected", "مرفوض"),
    completed: t("refund.status.completed", "اكتمل الاسترجاع بعد التحقق"),
  };
  const productPages = {
    khizana: "products/khizana.html",
    dhura: "products/dhura.html",
    darb: "products/darb.html",
    mihwer: "products/mihwer.html",
    myschool: "products/myschool.html",
  };
  const formatMoney = (value) => `${Number(value || 0).toLocaleString(currentLang() === "en" ? "en-US" : "ar")} ${t("account.currency", "د.ع")}`;
  const formatDate = (value) => new Date(value).toLocaleDateString(locale());

  function setStatus(message, state = "") {
    accountStatus.textContent = message;
    accountStatus.dataset.state = state;
  }

  function idleButtonLabel(button) {
    if (button === loginBtn) return useOtpLogin?.checked ? t("auth.loginSendCode", "دخول (سيُرسل رمز)") : t("auth.loginButton", "دخول");
    if (button === requestLoginOtpBtn) return t("auth.requestOtp", "إرسال رمز التحقق");
    if (button === registerBtn) return t("auth.registerButton", "إنشاء حساب");
    if (button === verifyButton) return t("auth.verifyButton", "تأكيد");
    if (button === resendOtpBtn) return t("auth.resendOtp", "إعادة إرسال الرمز");
    return button.textContent;
  }

  function setButtonLoading(button, loading, loadingKey, loadingFallback) {
    if (!button) return;
    if (loading) {
      button.textContent = t(loadingKey, loadingFallback);
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
    } else {
      button.removeAttribute("aria-busy");
      button.textContent = idleButtonLabel(button);
      button.disabled = !backendReady;
    }
  }

  function showSignedOut() {
    currentUser = null;
    accountLoadGeneration++;
    accountOrders.replaceChildren();
    productLicenseSummary.replaceChildren();
    window.SarhLicensingUI.reset();
    accountDashboard.hidden = true;
    accountAdminLink.hidden = true;
    loginForm.hidden = false;
    registerForm.hidden = true;
    verifyForm.hidden = true;
  }

  function appendText(parent, tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = String(text ?? "");
    parent.append(element);
    return element;
  }

  function renderLicenseSummary(orders) {
    productLicenseSummary.replaceChildren();
    const byProduct = new Map();
    orders.forEach((order) => {
      (Array.isArray(order.entitlements) ? order.entitlements : []).forEach((license) => {
        if (!license?.product_slug) return;
        const current = byProduct.get(license.product_slug);
        if (!current || license.status === "activated") byProduct.set(license.product_slug, license);
      });
    });
    Object.entries(productNames)
      .filter(([slug]) => slug !== "bundle")
      .forEach(([slug, name]) => {
        const license = byProduct.get(slug);
        const state = license ? (license.status === "activated" ? "activated" : "ready") : "none";
        const card = document.createElement("div");
        card.className = "account-license-card";
        card.dataset.state = state;
        appendText(card, "strong", "", name);
        appendText(card, "span", "", state === "activated"
          ? t("account.licenseActiveCard", "مفعّل على حسابك")
          : state === "ready"
            ? t("account.licenseReadyCard", "صادر وجاهز للتفعيل")
            : t("account.licenseNoneCard", "لا يوجد ترخيص بعد"));
        productLicenseSummary.append(card);
      });
  }

  function renderOrders(account) {
    accountOrders.replaceChildren();
    const orders = Array.isArray(account.orders) ? account.orders : [];
    renderLicenseSummary(orders);
    if (!orders.length) {
      appendText(accountOrders, "p", "account-empty", t("account.noOrders", "لا توجد طلبات بعد. اختر نظاماً من المتجر للبدء."));
      return;
    }

    orders.forEach((order) => {
      const card = document.createElement("article");
      card.className = "account-order";
      const heading = document.createElement("div");
      heading.className = "account-order-head";
      appendText(heading, "strong", "", statusLabels[order.status] || t("order.status.default", "طلب"));
      appendText(heading, "span", "", `${formatMoney(order.total_iqd)} · ${new Date(order.created_at).toLocaleDateString(locale())}`);
      card.append(heading);
      appendText(card, "p", "", fill(t("account.orderNumber", "رقم الطلب: {id}"), { id: order.id }));
      if (order.paid_at) appendText(card, "p", "", fill(t("account.paidAt", "تاريخ الدفع: {date}"), { date: formatDate(order.paid_at) }));
      if (Number(order.discount_iqd) > 0) {
        appendText(card, "small", "", fill(t("account.discountApplied", "خصم مطبّق: {amount}"), { amount: formatMoney(order.discount_iqd) }));
      }

      const items = document.createElement("ul");
      items.className = "account-order-items";
      (order.items || []).forEach((item) => {
        appendText(items, "li", "", `${item.label || productNames[item.product_slug] || item.product_slug} · ${formatMoney(item.unit_price_iqd)}`);
      });
      card.append(items);

      if (order.checkout_url) {
        try {
          const paymentUrl = new URL(order.checkout_url);
          if (paymentUrl.protocol === "https:" && paymentUrl.hostname === "checkout.thewayl.com") {
            const link = document.createElement("a");
            link.href = paymentUrl.href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = order.status === "pending" ? t("account.continueWayl", "متابعة الدفع عبر Wayl") : t("account.openWayl", "فتح رابط Wayl المرتبط بالطلب");
            card.append(link);
          }
        } catch (error) {
          console.error(t("console.invalidPaymentLink", "رابط الدفع المحفوظ غير صالح:"), error);
        }
      }

      const licenses = Array.isArray(order.entitlements) ? order.entitlements : [];
      if (licenses.length) {
        const section = document.createElement("div");
        appendText(section, "strong", "", t("account.activationCodes", "أكواد التفعيل"));
        const list = document.createElement("ul");
        list.className = "account-licenses";
        licenses.forEach((license) => {
          const row = document.createElement("li");
          row.className = "account-license";
          appendText(row, "span", "", `${productNames[license.product_slug] || license.product_slug} · ${license.status === "activated" ? t("account.licenseStateActivated", "مفعّل") : t("account.licenseStateReady", "جاهز")}`);
          if (license.issued_at) appendText(row, "span", "", fill(t("account.issuedAt", "تاريخ الإصدار: {date}"), { date: formatDate(license.issued_at) }));
          if (license.activated_at) appendText(row, "span", "", fill(t("account.activatedAt", "تاريخ التفعيل: {date}"), { date: formatDate(license.activated_at) }));
          appendText(row, "code", "", license.activation_code);
          const copy = document.createElement("button");
          copy.type = "button";
          copy.className = "account-refresh";
          copy.textContent = t("account.copy", "نسخ");
          copy.addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(license.activation_code);
              setStatus(t("account.copied", "نُسخ كود التفعيل."), "success");
            } catch (error) {
              console.error(t("console.copyFailed", "تعذّر نسخ كود التفعيل:"), error);
              setStatus(t("account.copyFailed", "تعذّر النسخ التلقائي؛ حدّد الكود وانسخه يدوياً."), "error");
            }
          });
          row.append(copy);
          const resend = document.createElement("button");
          resend.type = "button";
          resend.className = "account-refresh";
          resend.textContent = t("account.resendActivation", "إعادة إرسال كود التفعيل");
          resend.addEventListener("click", async () => {
            resend.disabled = true;
            try {
              const result = await window.SarhStore.resendActivationEmail(license.id);
              setStatus(result.status === "sent"
                ? t("account.activationSent", "أُرسلت رسالة التفعيل إلى بريد الحساب الموثق.")
                : t("account.activationQueued", "طلب الإرسال قيد المعالجة."), "success");
            } catch (error) {
              setStatus(error.message || t("account.resendFailed", "تعذّرت إعادة إرسال الكود."), "error");
            } finally {
              resend.disabled = false;
            }
          });
          row.append(resend);
          if (productPages[license.product_slug]) {
            const instructions = document.createElement("a");
            instructions.href = productPages[license.product_slug];
            instructions.textContent = t("account.activationInstructions", "تعليمات التفعيل");
            row.append(instructions);
          }
          list.append(row);
        });
        section.append(list);
        card.append(section);
      }

      const refunds = Array.isArray(order.refund_requests) ? order.refund_requests : [];
      refunds.forEach((refund) => {
        const request = document.createElement("section");
        request.className = "account-refund";
        appendText(
          request,
          "strong",
          "",
          fill(t("account.refundRequestTitle", "طلب الاسترجاع: {status}"), { status: refundStatusLabels[refund.status] || t("refund.status.default", "قيد المتابعة") }),
        );
        appendText(request, "p", "", fill(t("account.refundEstimated", "المبلغ التقديري: {amount}"), { amount: formatMoney(refund.requested_amount_iqd) }));
        if (refund.actual_amount_iqd) {
          appendText(request, "p", "", fill(t("account.refundVerified", "المبلغ الذي تم التحقق من استرجاعه: {amount}"), { amount: formatMoney(refund.actual_amount_iqd) }));
        }
        if (refund.review_note) appendText(request, "p", "", fill(t("account.adminNote", "ملاحظة الإدارة: {note}"), { note: refund.review_note }));
        if (refund.manual_reference) {
          appendText(request, "small", "", fill(t("account.manualReference", "مرجع المعالجة اليدوية: {ref}"), { ref: refund.manual_reference }));
        }
        card.append(request);
      });

      const hasOpenRefund = refunds.some((refund) => ["submitted", "approved"].includes(refund.status));
      if (["paid", "partially_refunded"].includes(order.status) && !hasOpenRefund) {
        const refundedAmount = refunds
          .filter((refund) => refund.status === "completed")
          .reduce((sum, refund) => sum + Number(refund.actual_amount_iqd || 0), 0);
        const estimatedAmount = Math.max(
          0,
          Math.floor(Number(order.total_iqd) * 7 / 10) - refundedAmount,
        );
        if (estimatedAmount > 0) {
          const form = document.createElement("form");
          form.className = "account-refund-form";
          appendText(form, "strong", "", t("account.refundFormTitle", "طلب استرجاع"));
          appendText(
            form,
            "p",
            "",
            fill(t("account.refundEstimateNote", "المبلغ الافتراضي المقترح: {amount} (70% من المدفوع، مع مراعاة الحقوق الإلزامية). لا يعد الطلب استرجاعاً مكتملاً."), { amount: formatMoney(estimatedAmount) }),
          );
          const label = document.createElement("label");
          label.textContent = t("account.refundReason", "سبب الطلب");
          const reason = document.createElement("textarea");
          reason.name = "reason";
          reason.minLength = 10;
          reason.maxLength = 1500;
          reason.required = true;
          reason.rows = 3;
          label.append(reason);
          const submit = document.createElement("button");
          submit.type = "submit";
          submit.className = "account-refresh";
          submit.textContent = t("account.refundSubmit", "إرسال طلب للمراجعة");
          form.append(label, submit);
          form.addEventListener("submit", async (event) => {
            event.preventDefault();
            submit.disabled = true;
            try {
              await window.SarhStore.submitRefundRequest(order.id, reason.value);
              setStatus(t("account.refundSubmitted", "أُرسل طلب الاسترجاع للمراجعة؛ لم تُنفذ أي عملية مالية بعد."), "success");
              await loadAccount();
            } catch (error) {
              setStatus(error.message || t("account.refundSubmitFailed", "تعذّر إرسال طلب الاسترجاع."), "error");
              submit.disabled = false;
            }
          });
          card.append(form);
        }
      }
      accountOrders.append(card);
    });
  }

  async function loadAccount() {
    const expectedUser = currentUser?.id;
    const generation = ++accountLoadGeneration;
    const [account] = await Promise.all([
      window.SarhStore.getMyAccount(),
      window.SarhLicensingUI.load(expectedUser),
    ]);
    if (currentUser?.id !== expectedUser || generation !== accountLoadGeneration) return;
    displayName.textContent = account.profile?.username || currentUser?.email || currentUser?.phone || t("account.yourAccount", "حسابك");
    identityDisplay.textContent = currentUser?.email || currentUser?.phone || "";
    accountAdminLink.hidden = !account.is_admin;
    renderOrders(account);
    await window.SarhStore.recordStoreVisit();
  }

  async function showSignedInUser(user) {
    currentUser = user;
    loginForm.hidden = true;
    registerForm.hidden = true;
    verifyForm.hidden = true;
    accountDashboard.hidden = false;
    displayName.textContent = user.email || user.phone || t("account.yourAccount", "حسابك");
    identityDisplay.textContent = user.email || user.phone || "";
    accountAdminLink.hidden = true;
    accountOrders.replaceChildren();
    appendText(accountOrders, "p", "account-empty", t("account.loadingOrders", "جارٍ تحميل الطلبات والتفعيلات…"));
    const loading = loadAccount();
    const generation = accountLoadGeneration;
    try {
      await loading;
      if (currentUser?.id !== user.id || generation !== accountLoadGeneration) return;
      setStatus(t("auth.signedIn", "تم تسجيل الدخول؛ طلباتك وأكوادك محفوظة في هذا الحساب."), "success");
    } catch (error) {
      if (currentUser?.id !== user.id || generation !== accountLoadGeneration) return;
      console.error(t("console.loadAccountFailed", "تعذّر تحميل حساب المتجر:"), error);
      accountOrders.replaceChildren();
      appendText(accountOrders, "p", "account-empty", t("account.loadOrdersFailed", "تعذّر تحميل الطلبات؛ أعد المحاولة لاحقاً."));
      setStatus(error.message || t("auth.loadAccountFailed", "تعذّر تحميل بيانات الحساب."), "error");
    }
  }

  const authTabs = document.querySelectorAll("[data-auth-view]");
  const loginForm = document.getElementById("loginForm");
  const registerForm = document.getElementById("registerForm");
  const loginIdentity = document.getElementById("loginIdentity");
  const loginPassword = document.getElementById("loginPassword");
  const registerIdentity = document.getElementById("registerIdentity");
  const registerPassword = document.getElementById("registerPassword");
  const registerPasswordConfirm = document.getElementById("registerPasswordConfirm");
  const registerUsername = document.getElementById("registerUsername");
  const accountOtp = document.getElementById("accountOtp");
  const verifyHint = document.getElementById("verifyHint");
  const googleBtn = document.getElementById("googleBtn");
  const loginBtn = document.getElementById("loginBtn");
  const registerBtn = document.getElementById("registerBtn");
  const useOtpLogin = document.getElementById("useOtpLogin");
  const requestLoginOtpBtn = document.getElementById("requestLoginOtpBtn");
  const resendOtpBtn = document.getElementById("resendOtpBtn");
  const backToIdentity = document.getElementById("backToIdentity");

  let registerMethod = "email";
  let verificationPurpose = "login";

  function setMethod(method, scope) {
    if (scope === "register") {
      registerMethod = method;
      document.querySelectorAll("[data-register-method]").forEach((item) =>
        item.setAttribute("aria-pressed", String(item.dataset.registerMethod === method)));
      const isEmail = method === "email";
      document.getElementById("registerIdentityLabel").firstChild.textContent = isEmail ? t("auth.emailLabel", "البريد الإلكتروني") : t("auth.phoneInternational", "رقم الهاتف الدولي");
      registerIdentity.type = isEmail ? "email" : "tel";
      registerIdentity.autocomplete = isEmail ? "email" : "tel";
      registerIdentity.placeholder = isEmail ? "name@example.com" : "+964…";
      registerIdentity.value = "";
      return;
    }
    authMethod = method;
    document.querySelectorAll("[data-account-method]").forEach((item) =>
      item.setAttribute("aria-pressed", String(item.dataset.accountMethod === method)));
    const isEmail = method === "email";
    document.getElementById("loginIdentityLabel").firstChild.textContent = isEmail ? t("auth.emailLabel", "البريد الإلكتروني") : t("auth.phoneInternational", "رقم الهاتف الدولي");
    loginIdentity.type = isEmail ? "email" : "tel";
    loginIdentity.autocomplete = isEmail ? "email" : "tel";
    loginIdentity.placeholder = isEmail ? "name@example.com" : "+964…";
    loginIdentity.value = "";
  }

  function showView(view) {
    authTabs.forEach((tab) => tab.setAttribute("aria-pressed", String(tab.dataset.authView === view)));
    loginForm.hidden = view !== "login";
    registerForm.hidden = view !== "register";
    verifyForm.hidden = true;
    setStatus("");
  }

  authTabs.forEach((tab) => {
    tab.addEventListener("click", () => showView(tab.dataset.authView));
  });

  document.querySelectorAll("[data-account-method]").forEach((button) => {
    button.addEventListener("click", () => setMethod(button.dataset.accountMethod, "login"));
  });
  document.querySelectorAll("[data-register-method]").forEach((button) => {
    button.addEventListener("click", () => setMethod(button.dataset.registerMethod, "register"));
  });

  useOtpLogin.addEventListener("change", () => {
    const useOtp = useOtpLogin.checked;
    loginPassword.hidden = useOtp;
    loginPassword.required = !useOtp;
    requestLoginOtpBtn.hidden = !useOtp;
    loginBtn.textContent = useOtp ? t("auth.loginSendCode", "دخول (سيُرسل رمز)") : t("auth.loginButton", "دخول");
  });

  async function requestLoginCode() {
    if (!backendReady) {
      setStatus(t("auth.backendNotReady", "Supabase غير مهيّأ؛ لم تُرسل أي بيانات."), "error");
      return;
    }
    const useOtp = useOtpLogin.checked;
    setButtonLoading(requestLoginOtpBtn, true, "auth.sendingCode", "جارٍ الإرسال…");
    if (useOtp) {
      loginBtn.disabled = true;
      loginBtn.setAttribute("aria-busy", "true");
    }
    setStatus(t("auth.sendingCodeStatus", "جارٍ إرسال رمز التحقق…"), "loading");
    try {
      const result = await window.SarhStore.requestOtp(loginIdentity.value, "", authMethod);
      verificationPurpose = "login";
      loginForm.hidden = true;
      verifyForm.hidden = false;
      accountOtp.value = "";
      const message = t("auth.otpSentTo", "أرسلنا رمز تحقق إلى {channel}.").replace("{channel}", result.channel);
      verifyHint.textContent = message;
      accountOtp.focus();
      setStatus(message, "success");
    } catch (error) {
      setStatus(error.message || t("auth.otpSendFailed", "تعذّر إرسال رمز التحقق."), "error");
    } finally {
      setButtonLoading(requestLoginOtpBtn, false);
      if (useOtp) {
        loginBtn.removeAttribute("aria-busy");
        loginBtn.disabled = !backendReady;
      }
    }
  }

  requestLoginOtpBtn.addEventListener("click", requestLoginCode);

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!backendReady) {
      setStatus(t("auth.backendNotReady", "Supabase غير مهيّأ؛ لم تُرسل أي بيانات."), "error");
      return;
    }
    if (useOtpLogin.checked) {
      requestLoginCode();
      return;
    }
    setButtonLoading(loginBtn, true, "auth.signingIn", "جارٍ تسجيل الدخول…");
    setStatus(t("auth.signingIn", "جارٍ تسجيل الدخول…"), "loading");
    try {
      const user = await window.SarhStore.signInWithPassword(loginIdentity.value, loginPassword.value, authMethod);
      await showSignedInUser(user);
      if (returnTo === "index.html") location.replace("index.html");
    } catch (error) {
      setStatus(error.message || t("auth.loginFailed", "تعذّر تسجيل الدخول."), "error");
    } finally {
      setButtonLoading(loginBtn, false);
    }
  });

  registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!backendReady) {
      setStatus(t("auth.backendNotReady", "Supabase غير مهيّأ؛ لم تُرسل أي بيانات."), "error");
      return;
    }
    if (registerPassword.value !== registerPasswordConfirm.value) {
      setStatus(t("auth.passwordMismatch", "كلمتا المرور غير متطابقتين."), "error");
      return;
    }
    setButtonLoading(registerBtn, true, "auth.creatingAccount", "جارٍ إنشاء الحساب…");
    setStatus(t("auth.creatingAccount", "جارٍ إنشاء الحساب…"), "loading");
    try {
      const result = await window.SarhStore.signUpWithPassword(
        registerIdentity.value,
        registerPassword.value,
        registerUsername.value,
        registerMethod,
      );
      if (result.needsVerification) {
        verificationPurpose = "signup";
        registerForm.hidden = true;
        verifyForm.hidden = false;
        accountOtp.value = "";
        const message = t("auth.activationSentTo", "أرسلنا رمز تفعيل إلى {channel}.").replace("{channel}", result.channel);
        verifyHint.textContent = message;
        accountOtp.focus();
        setStatus(message, "success");
      } else if (result.user) {
        await showSignedInUser(result.user);
        if (returnTo === "index.html") location.replace("index.html");
      }
    } catch (error) {
      setStatus(error.message || t("auth.registerFailed", "تعذّر إنشاء الحساب."), "error");
    } finally {
      setButtonLoading(registerBtn, false);
    }
  });

  verifyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!backendReady) {
      setStatus(t("auth.backendNotReady", "Supabase غير مهيّأ؛ لم تُرسل أي بيانات."), "error");
      return;
    }
    setButtonLoading(verifyButton, true, "auth.verifyingCode", "جارٍ تأكيد الرمز…");
    setStatus(t("auth.verifyingCode", "جارٍ تأكيد الرمز…"), "loading");
    try {
      const code = accountOtp.value;
      const user = verificationPurpose === "signup"
        ? await window.SarhStore.verifySignup(code)
        : await window.SarhStore.verifyOtp(code);
      await showSignedInUser(user);
      if (returnTo === "index.html") location.replace("index.html");
    } catch (error) {
      setStatus(error.message || t("auth.verifyFailed", "تعذّر تأكيد الرمز."), "error");
    } finally {
      setButtonLoading(verifyButton, false);
    }
  });

  resendOtpBtn.addEventListener("click", async () => {
    if (!backendReady) {
      setStatus(t("auth.backendNotReady", "Supabase غير مهيّأ؛ لم تُرسل أي بيانات."), "error");
      return;
    }
    if (typeof window.SarhStore?.resendOtp !== "function") {
      setStatus(t("auth.resendFailed", "تعذّرت إعادة إرسال الرمز."), "error");
      return;
    }
    setButtonLoading(resendOtpBtn, true, "auth.resendingCode", "جارٍ إعادة الإرسال…");
    setStatus(t("auth.sendingCodeStatus", "جارٍ إرسال رمز التحقق…"), "loading");
    try {
      const result = await window.SarhStore.resendOtp();
      const isSignup = verificationPurpose === "signup";
      const message = t(
        isSignup ? "auth.activationResentTo" : "auth.otpResentTo",
        isSignup ? "أعدنا إرسال رمز التفعيل إلى {channel}." : "أعدنا إرسال رمز التحقق إلى {channel}.",
      ).replace("{channel}", result.channel);
      verifyHint.textContent = message;
      setStatus(message, "success");
    } catch (error) {
      setStatus(error.message || t("auth.resendFailed", "تعذّرت إعادة إرسال الرمز."), "error");
    } finally {
      setButtonLoading(resendOtpBtn, false);
    }
  });

  backToIdentity.addEventListener("click", () => {
    verifyForm.hidden = true;
    accountOtp.value = "";
    showView(verificationPurpose === "signup" ? "register" : "login");
    setStatus(t("auth.enterCredentialsForNewCode", "أدخل بيانات الدخول لطلب رمز جديد."));
  });

  googleBtn.addEventListener("click", async () => {
    if (!backendReady) {
      setStatus(t("auth.backendNotReady", "Supabase غير مهيّأ؛ لم تُرسل أي بيانات."), "error");
      return;
    }
    googleBtn.disabled = true;
    try {
      await window.SarhStore.signInWithGoogle();
    } catch (error) {
      setStatus(error.message || t("auth.googleFailed", "تعذّر الدخول عبر Google."), "error");
      googleBtn.disabled = false;
    }
  });

  const originalShowSignedOut = showSignedOut;
  showSignedOut = function patchedShowSignedOut() {
    originalShowSignedOut();
    loginForm.hidden = false;
    registerForm.hidden = true;
    verifyForm.hidden = true;
    setStatus("");
  };

  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    try {
      await window.SarhStore.signOut();
      currentUser = null;
      accountLoadGeneration++;
      window.SarhLicensingUI.reset();
      accountOrders.replaceChildren();
      accountDashboard.hidden = true;
      loginForm.hidden = false;
      registerForm.hidden = true;
      verifyForm.hidden = true;
      accountAdminLink.hidden = true;
      setStatus(t("auth.signedOut", "تم تسجيل الخروج."), "success");
    } catch (error) {
      setStatus(error.message || t("account.signOutFailed", "تعذّر تسجيل الخروج."), "error");
    } finally {
      signOutButton.disabled = false;
    }
  });

  refreshButton.addEventListener("click", async () => {
    refreshButton.disabled = true;
    try {
      await loadAccount();
      setStatus(t("account.refreshed", "تم تحديث الطلبات والتفعيلات."), "success");
    } catch (error) {
      console.error(t("console.refreshFailed", "تعذّر تحديث حساب المتجر:"), error);
      setStatus(error.message || t("account.refreshFailed", "تعذّر تحديث الحساب."), "error");
    } finally {
      refreshButton.disabled = false;
    }
  });

  const themeSelect = document.getElementById("themeSelect");
  const langSelect = document.getElementById("langSelect");
  const savePrefs = document.getElementById("savePrefs");
  const resetPrefs = document.getElementById("resetPrefs");
  if (themeSelect && window.SarhPrefs) themeSelect.value = window.SarhPrefs.getTheme();
  if (langSelect && window.SarhPrefs) langSelect.value = window.SarhPrefs.getLang();
  savePrefs?.addEventListener("click", () => {
    if (!window.SarhPrefs) return;
    window.SarhPrefs.setTheme(themeSelect.value);
    window.SarhPrefs.setLang(langSelect.value);
  });
  resetPrefs?.addEventListener("click", () => {
    if (window.SarhPrefs) window.SarhPrefs.reset();
  });

  if (!backendReady) {
    accountConfigNote.hidden = false;
    loginBtn.disabled = true;
    registerBtn.disabled = true;
    googleBtn.disabled = true;
    setStatus(t("auth.setupSupabase", "أكمل إعداد Supabase قبل تفعيل التسجيل الحقيقي؛ لم تُرسل أي بيانات."));
  } else {
    loginBtn.disabled = false;
    registerBtn.disabled = false;
    googleBtn.disabled = false;
    window.addEventListener("sarh:session-expired", () => {
      showSignedOut();
      setStatus(t("auth.sessionExpired", "انتهت الجلسة أو أُبطلت. سجّل الدخول مجدداً."), "error");
    });
    window.addEventListener("sarh:session-cleanup-failed", () => {
      showSignedOut();
      setStatus(t("auth.sessionCleanupFailed", "تعذر إنهاء الجلسة محلياً؛ أعد تحميل الصفحة وسجّل الدخول مجدداً."), "error");
    });
    window.SarhStore.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        showSignedOut();
      } else if (event === "SIGNED_IN" && currentUser && currentUser.id !== session?.user?.id) {
        accountLoadGeneration++;
        window.SarhLicensingUI.reset();
        setTimeout(() => showSignedInUser(session.user), 0);
      }
    });
    window.SarhStore.currentUser()
      .then(async (session) => {
        if (session?.user) {
          await showSignedInUser(session.user);
          if (returnTo === "index.html") location.replace("index.html");
        }
      })
      .catch((error) => {
        console.error(t("console.restoreSessionFailed", "تعذّر استعادة جلسة حساب المتجر:"), error);
        setStatus(error.message || t("auth.restoreSessionFailed", "تعذّر استعادة الجلسة؛ سجّل الدخول مجدداً."), "error");
      });
  }
})();
