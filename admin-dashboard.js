(() => {
  const status = document.getElementById("status");
  const dashboard = document.getElementById("dashboard");
  const loginLink = document.getElementById("loginLink");
  const statsRoot = document.getElementById("stats");
  const productsRoot = document.getElementById("products");
  const reviewsRoot = document.getElementById("pendingReviews");
  const refundsRoot = document.getElementById("refundRequests");
  const activationEmailsRoot = document.getElementById("activationEmails");
  const productNames = {
    khizana: "خِزانة",
    dhura: "ذُرى",
    darb: "دَرْب",
    mihwer: "مِحوَر",
    myschool: "درجاتي",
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
      const [data, refunds, emails] = await Promise.all([
        window.SarhStore.adminAnalytics(),
        window.SarhStore.getRefundRequests(),
        window.SarhStore.getActivationEmailStatuses(),
      ]);
      renderStats(data);
      renderRefundRequests(refunds);
      renderActivationEmails(emails);
      dashboard.hidden = false;
      setStatus("تم تحميل الإحصاءات من Supabase.");
    } catch (error) {
      console.error("تعذّر تحميل لوحة المتجر:", error);
      setStatus(error.message || "هذا الحساب غير مخوّل لعرض لوحة الإدارة.", true);
      loginLink.hidden = false;
    }
  }

  loadDashboard();
})();
