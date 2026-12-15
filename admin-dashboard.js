(() => {
  const status = document.getElementById("status");
  const dashboard = document.getElementById("dashboard");
  const loginLink = document.getElementById("loginLink");
  const statsRoot = document.getElementById("stats");
  const productsRoot = document.getElementById("products");
  const reviewsRoot = document.getElementById("pendingReviews");
  const refundsRoot = document.getElementById("refundRequests");
  const activationEmailsRoot = document.getElementById("activationEmails");
  const couponForm = document.getElementById("couponForm");
  const couponCodeInput = document.getElementById("couponCode");
  const couponTypeInput = document.getElementById("couponType");
  const couponValueInput = document.getElementById("couponValue");
  const couponMinInput = document.getElementById("couponMin");
  const couponMaxInput = document.getElementById("couponMax");
  const couponFromInput = document.getElementById("couponFrom");
  const couponUntilInput = document.getElementById("couponUntil");
  const couponActiveInput = document.getElementById("couponActive");
  const couponSaveBtn = document.getElementById("couponSaveBtn");
  const couponResetBtn = document.getElementById("couponResetBtn");
  const couponListRoot = document.getElementById("couponList");
  const couponEventsRoot = document.getElementById("couponEvents");
  const productNames = {
    khizana: "خِزانة",
    dhura: "ذُرى",
    darb: "دَرْب",
    mihwer: "مِحوَر",
    myschool: "درجاتي",
    bundle: "الباقة الكاملة",
  };
  const couponActions = {
    created: "أُنشئ",
    updated: "حُدّث",
    enabled: "فُعّل",
    disabled: "عُطّل",
  };
  const format = (value) => Number(value || 0).toLocaleString("ar");
  const refundStatusLabels = {
    submitted: "بانتظار المراجعة",
    approved: "معتمد للمعالجة اليدوية",
    rejected: "مرفوض",
    completed: "مكتمل بعد التحقق",
  };

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.dataset.state = isError ? "error" : "success";
  }

  function renderStats(data) {
    const entries = [
      ["الحسابات", data.accounts],
      ["جلسات الزيارة", data.visit_sessions],
      ["زيارات اليوم", data.visits_today],
      ["حسابات نشطة اليوم", data.accounts_visited_today],
      ["فتح بطاقات المنتجات", data.product_opens],
      ["التفاعلات الفريدة", data.interactions],
      ["كل الطلبات", data.orders_total],
      ["طلبات مدفوعة", data.orders_paid],
      ["طلبات بانتظار الدفع", data.orders_pending],
      ["الإيراد المسجل (د.ع)", data.revenue_iqd],
      ["التفعيلات", data.licenses_issued],
      ["تقييمات بانتظار المراجعة", data.reviews_pending],
      ["تقييمات منشورة", data.reviews_approved],
    ];
    statsRoot.replaceChildren();
    entries.forEach(([label, value]) => {
      const card = document.createElement("article");
      card.className = "stat";
      const heading = document.createElement("span");
      const number = document.createElement("strong");
      heading.textContent = label;
      number.textContent = format(value);
      card.append(heading, number);
      statsRoot.append(card);
    });

    productsRoot.replaceChildren();
    (data.products || []).forEach((product) => {
      const row = document.createElement("tr");
      [
        productNames[product.product_slug] || product.product_slug,
        format(product.open_count),
        format(product.interaction_count),
        Number(product.review_count) ? Number(product.rating_average).toFixed(1) : "—",
        format(product.review_count),
      ].forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        row.append(cell);
      });
      productsRoot.append(row);
    });

    reviewsRoot.replaceChildren();
    if (!Array.isArray(data.pending_review_items) || data.pending_review_items.length === 0) {
      const empty = document.createElement("p");
      empty.textContent = "لا توجد تقييمات تنتظر المراجعة.";
      reviewsRoot.append(empty);
      return;
    }
    data.pending_review_items.forEach((review) => {
      const card = document.createElement("article");
      card.className = "review";
      const heading = document.createElement("header");
      const product = document.createElement("strong");
      product.textContent = `${productNames[review.product_slug] || review.product_slug} · ${"★".repeat(Number(review.rating) || 0)}`;
      const date = document.createElement("small");
      date.textContent = new Date(review.created_at).toLocaleDateString("ar");
      heading.append(product, date);
      const comment = document.createElement("p");
      comment.textContent = review.comment;
      const actions = document.createElement("div");
      actions.className = "actions";
      for (const [label, nextStatus, secondary] of [
        ["نشر", "approved", false],
        ["رفض", "rejected", true],
      ]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        if (secondary) button.className = "secondary";
        button.addEventListener("click", async () => {
          button.disabled = true;
          try {
            await window.SarhStore.moderateReview(review.user_id, review.product_slug, nextStatus);
            await loadDashboard();
          } catch (error) {
            setStatus(error.message || "تعذّرت مراجعة التقييم.", true);
            button.disabled = false;
          }
        });
        actions.append(button);
      }
      card.append(heading, comment, actions);
      reviewsRoot.append(card);
    });
  }

  function renderRefundRequests(requests) {
    refundsRoot.replaceChildren();
    if (!Array.isArray(requests) || requests.length === 0) {
      const empty = document.createElement("p");
      empty.textContent = "لا توجد طلبات استرجاع.";
      refundsRoot.append(empty);
      return;
    }

    requests.forEach((request) => {
      const card = document.createElement("article");
      card.className = "refund";
      const heading = document.createElement("strong");
      heading.textContent = `${refundStatusLabels[request.status] || request.status} · ${format(request.requested_amount_iqd)} د.ع`;
      card.append(heading);
      for (const [label, value] of [
        ["الطلب", request.reference_id],
        ["معرف المستخدم", request.user_id],
        ["السبب", request.reason],
        ["ملاحظة الإدارة", request.review_note],
        ["المبلغ المعاد", request.actual_amount_iqd ? `${format(request.actual_amount_iqd)} د.ع` : ""],
        ["مرجع المعالجة", request.manual_reference],
      ]) {
        if (!value) continue;
        const detail = document.createElement("p");
        detail.textContent = `${label}: ${value}`;
        card.append(detail);
      }

      if (request.status === "submitted") {
        const actions = document.createElement("div");
        actions.className = "actions";
        for (const [label, decision, secondary] of [
          ["اعتماد للمعالجة اليدوية", "approved", false],
          ["رفض", "rejected", true],
        ]) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = label;
          if (secondary) button.className = "secondary";
          button.addEventListener("click", async () => {
            const note = decision === "rejected" ? window.prompt("اكتب سبب رفض الطلب:") : "";
            if (decision === "rejected" && note === null) return;
            button.disabled = true;
            try {
              await window.SarhStore.reviewRefundRequest(request.id, decision, note || "");
              await loadDashboard();
            } catch (error) {
              setStatus(error.message || "تعذّرت مراجعة طلب الاسترجاع.", true);
              button.disabled = false;
            }
          });
          actions.append(button);
        }
        card.append(actions);
      } else if (request.status === "approved") {
        const instruction = document.createElement("p");
        instruction.textContent = "نفّذ الاسترجاع يدوياً في لوحة تاجر Wayl، ثم أدخل المبلغ والمرجع بعد تأكيد نجاحه.";
        card.append(instruction);
        const form = document.createElement("form");
        const amount = document.createElement("input");
        amount.type = "number";
        amount.min = "1";
        amount.max = String(request.requested_amount_iqd);
        amount.step = "1";
        amount.value = String(request.requested_amount_iqd);
        amount.required = true;
        amount.setAttribute("aria-label", "المبلغ الذي تم استرجاعه فعلياً");
        const reference = document.createElement("input");
        reference.type = "text";
        reference.maxLength = 160;
        reference.required = true;
        reference.placeholder = "مرجع العملية في لوحة Wayl";
        reference.setAttribute("aria-label", "مرجع العملية في لوحة Wayl");
        const submit = document.createElement("button");
        submit.type = "submit";
        submit.textContent = "تسجيل الاسترجاع بعد التحقق";
        form.append(amount, reference, submit);
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          if (!window.confirm("هل تحققت من نجاح الاسترجاع فعلياً في لوحة Wayl؟ سيُسجّل المبلغ، ويُلغى الترخيص عند بلوغ سقف الاسترجاع المعتمد.")) return;
          submit.disabled = true;
          try {
            await window.SarhStore.completeRefundRequest(request.id, amount.value, reference.value);
            await loadDashboard();
          } catch (error) {
            setStatus(error.message || "تعذّر تسجيل نتيجة الاسترجاع.", true);
            submit.disabled = false;
          }
        });
        card.append(form);
      }
      refundsRoot.append(card);
    });
  }

  function renderActivationEmails(items) {
    activationEmailsRoot.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("p");
      empty.textContent = "لا توجد تراخيص.";
      activationEmailsRoot.append(empty);
      return;
    }
    const statuses = { not_queued: "لم يُطلب الإرسال", pending: "قيد الانتظار", sent: "أُرسلت", failed: "فشل الإرسال", failed_final: "فشلت المحاولات وتحتاج مراجعة" };
    const errors = {
      email_unavailable: "لا يوجد بريد موثق للحساب.",
      configuration: "إعداد البريد غير مكتمل.",
      delivery_failed: "تعذّر تسليم الرسالة.",
    };
    items.forEach((item) => {
      const card = document.createElement("article");
      card.className = "refund";
      const title = document.createElement("strong");
      title.textContent = `${productNames[item.product_slug] || item.product_slug} · ${statuses[item.delivery_status] || item.delivery_status}`;
      card.append(title);
      for (const text of [
        `الطلب: ${item.order_id}`,
        `حالة الترخيص: ${item.license_status}`,
        `المحاولات: ${item.attempts}`,
        item.last_attempt_at ? `آخر محاولة: ${new Date(item.last_attempt_at).toLocaleString("ar")}` : "",
        item.last_error ? (errors[item.last_error] || "تعذّر الإرسال.") : "",
      ]) {
        if (!text) continue;
        const detail = document.createElement("p");
        detail.textContent = text;
        card.append(detail);
      }
      if (item.license_status !== "revoked") {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "إعادة محاولة الإرسال";
        button.addEventListener("click", async () => {
          button.disabled = true;
          try {
            const result = await window.SarhStore.resendActivationEmail(item.entitlement_id);
            await loadDashboard();
            setStatus(result.status === "sent" ? "أُرسلت رسالة التفعيل." : "طلب الإرسال قيد المعالجة.");
          } catch (error) {
            setStatus(error.message || "تعذّرت إعادة المحاولة.", true);
            button.disabled = false;
          }
        });
        card.append(button);
      }
      activationEmailsRoot.append(card);
    });
  }

  function couponValueLabel(coupon) {
    return coupon.discount_type === "percent"
      ? `${format(coupon.discount_value)}%`
      : `${format(coupon.discount_value)} د.ع`;
  }

  function couponProductsLabel(products) {
    if (!Array.isArray(products) || products.length === 0) return "كل منتجات المتجر";
    return products.map((slug) => productNames[slug] || slug).join("، ");
  }

  function toIsoOrNull(value) {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error("تاريخ الصلاحية غير صالح.");
    return date.toISOString();
  }

  function toLocalInput(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
  }

  function couponPayload(coupon, active) {
    return {
      p_code: coupon.code,
      p_discount_type: coupon.discount_type,
      p_discount_value: Number(coupon.discount_value),
      p_active: active,
      p_valid_from: coupon.valid_from || null,
      p_valid_until: coupon.valid_until || null,
      p_min_subtotal_iqd: Number(coupon.min_subtotal_iqd || 0),
      p_max_redemptions: coupon.max_redemptions ?? null,
      p_products: Array.isArray(coupon.products) ? coupon.products : [],
    };
  }

  function resetCouponForm() {
    couponForm.reset();
    couponCodeInput.value = "";
    couponValueInput.value = "10";
    couponMinInput.value = "0";
    couponActiveInput.checked = true;
    document.querySelectorAll("[data-coupon-product]").forEach((box) => { box.checked = false; });
    couponSaveBtn.textContent = "حفظ كود الخصم";
  }

  function fillCouponForm(coupon) {
    couponCodeInput.value = coupon.code;
    couponTypeInput.value = coupon.discount_type;
    couponValueInput.value = String(coupon.discount_value);
    couponMinInput.value = String(coupon.min_subtotal_iqd || 0);
    couponMaxInput.value = coupon.max_redemptions == null ? "" : String(coupon.max_redemptions);
    couponFromInput.value = toLocalInput(coupon.valid_from);
    couponUntilInput.value = toLocalInput(coupon.valid_until);
    couponActiveInput.checked = Boolean(coupon.active);
    const products = new Set(Array.isArray(coupon.products) ? coupon.products : []);
    document.querySelectorAll("[data-coupon-product]").forEach((box) => {
      box.checked = products.has(box.value);
    });
    couponSaveBtn.textContent = "تحديث كود الخصم";
    couponForm.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function renderCoupons(coupons) {
    couponListRoot.replaceChildren();
    if (!Array.isArray(coupons) || coupons.length === 0) {
      const empty = document.createElement("p");
      empty.textContent = "لا توجد أكواد خصم بعد. أنشئ كوداً من النموذج أعلاه، ولا تنسَ ضبط «مفعّل».";
      couponListRoot.append(empty);
      return;
    }
    coupons.forEach((coupon) => {
      const card = document.createElement("article");
      card.className = "refund";
      const heading = document.createElement("strong");
      const state = document.createElement("span");
      state.className = "coupon-state";
      state.dataset.active = String(Boolean(coupon.active));
      state.textContent = coupon.active ? " — مفعّل" : " — معطّل";
      heading.textContent = coupon.code;
      heading.append(state);
      card.append(heading);
      const usage = coupon.max_redemptions == null
        ? `${format(coupon.redeemed_count)} استرداد · بلا حد كلي`
        : `${format(coupon.redeemed_count)} من ${format(coupon.max_redemptions)} استرداد`;
      for (const text of [
        `الخصم: ${couponValueLabel(coupon)}`,
        `الاستخدام: ${usage}${coupon.reserved_count ? ` · محجوز حالياً: ${format(coupon.reserved_count)}` : ""}`,
        `الحد الأدنى للسلة: ${format(coupon.min_subtotal_iqd)} د.ع`,
        coupon.valid_from ? `يبدأ: ${new Date(coupon.valid_from).toLocaleString("ar")}` : "",
        coupon.valid_until ? `ينتهي: ${new Date(coupon.valid_until).toLocaleString("ar")}` : "",
        `المنتجات: ${couponProductsLabel(coupon.products)}`,
        coupon.updated_at ? `آخر تحديث: ${new Date(coupon.updated_at).toLocaleString("ar")}` : "",
      ]) {
        if (!text) continue;
        const detail = document.createElement("p");
        detail.textContent = text;
        card.append(detail);
      }
      const actions = document.createElement("div");
      actions.className = "actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "secondary";
      edit.textContent = "تعديل";
      edit.addEventListener("click", () => fillCouponForm(coupon));
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = coupon.active ? "secondary" : "";
      toggle.textContent = coupon.active ? "تعطيل الكود" : "تفعيل الكود";
      toggle.addEventListener("click", async () => {
        if (!window.confirm(`${coupon.active ? "تعطيل" : "تفعيل"} كود ${coupon.code}؟`)) return;
        toggle.disabled = true;
        try {
          await window.SarhStore.saveAdminCoupon(couponPayload(coupon, !coupon.active));
          await loadDashboard();
          setStatus(`تم ${coupon.active ? "تعطيل" : "تفعيل"} كود ${coupon.code}.`);
        } catch (error) {
          setStatus(error.message || "تعذّر تغيير حالة الكود.", true);
          toggle.disabled = false;
        }
      });
      actions.append(edit, toggle);
      card.append(actions);
      couponListRoot.append(card);
    });
  }

  function renderCouponEvents(events) {
    couponEventsRoot.replaceChildren();
    if (!Array.isArray(events) || events.length === 0) {
      const empty = document.createElement("p");
      empty.textContent = "لا تغييرات مسجلة على أكواد الخصم بعد.";
      couponEventsRoot.append(empty);
      return;
    }
    events.forEach((event) => {
      const row = document.createElement("p");
      const when = new Date(event.created_at).toLocaleString("ar");
      row.textContent = `${couponActions[event.action] || event.action} · ${event.code} · ${when}`;
      couponEventsRoot.append(row);
    });
  }

  async function loadDashboard() {
    if (!window.SarhStore?.isConfigured()) {
      setStatus("إعداد Supabase غير مكتمل.", true);
      loginLink.hidden = false;
      return;
    }
    try {
      const user = await window.SarhStore.currentUser();
      if (!user) {
        setStatus("سجّل الدخول بالحساب المضاف إلى صلاحيات الإدارة.", true);
        loginLink.hidden = false;
        return;
      }
      const [data, refunds, emails, coupons, couponEvents] = await Promise.all([
        window.SarhStore.adminAnalytics(),
        window.SarhStore.getRefundRequests(),
        window.SarhStore.getActivationEmailStatuses(),
        window.SarhStore.getAdminCoupons(),
        window.SarhStore.getCouponEvents(),
      ]);
      renderStats(data);
      renderRefundRequests(refunds);
      renderActivationEmails(emails);
      renderCoupons(coupons);
      renderCouponEvents(couponEvents);
      dashboard.hidden = false;
      setStatus("تم تحميل الإحصاءات من Supabase.");
    } catch (error) {
      console.error("تعذّر تحميل لوحة المتجر:", error);
      setStatus(error.message || "هذا الحساب غير مخوّل لعرض لوحة الإدارة.", true);
      loginLink.hidden = false;
    }
  }

  couponForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const products = [...document.querySelectorAll("[data-coupon-product]")]
      .filter((box) => box.checked)
      .map((box) => box.value);
    let payload;
    try {
      payload = {
        p_code: couponCodeInput.value,
        p_discount_type: couponTypeInput.value,
        p_discount_value: Number(couponValueInput.value),
        p_active: couponActiveInput.checked,
        p_valid_from: toIsoOrNull(couponFromInput.value),
        p_valid_until: toIsoOrNull(couponUntilInput.value),
        p_min_subtotal_iqd: Number(couponMinInput.value || 0),
        p_max_redemptions: couponMaxInput.value === "" ? null : Number(couponMaxInput.value),
        p_products: products,
      };
    } catch (error) {
      setStatus(error.message, true);
      return;
    }
    couponSaveBtn.disabled = true;
    try {
      const result = await window.SarhStore.saveAdminCoupon(payload);
      await loadDashboard();
      resetCouponForm();
      setStatus(`تم حفظ كود ${result.code} (${couponActions[result.action] || result.action}). كود الخصم لا يمنح ترخيصاً.`);
    } catch (error) {
      setStatus(error.message || "تعذّر حفظ كود الخصم.", true);
    } finally {
      couponSaveBtn.disabled = false;
    }
  });

  couponResetBtn.addEventListener("click", resetCouponForm);

  loadDashboard();
})();
