(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const labels = {
    lifetime: "ترخيص دائم", trial_not_started: "لم تبدأ التجربة", trial_active: "تجربة فعالة",
    trial_expired: "انتهت التجربة — قراءة فقط", revoked: "الترخيص مسحوب — قراءة فقط"
  };
  const kindLabels = { owner: "المالك", gift: "إهداء", paid: "شراء" };
  let userId = null;
  let generation = 0;
  let linkAttempt = null;
  let linkTimer = null;
  let trialTimer = null;
  const request = (action, payload) => window.SarhStore.licenseRequest(action, payload);
  const status = (text, error = false) => {
    byId("centralLicenseStatus").textContent = text;
    byId("centralLicenseStatus").dataset.state = error ? "error" : "success";
  };
  function text(parent, tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    parent.append(node);
    return node;
  }
  function button(parent, label, action) {
    const node = text(parent, "button", label);
    node.type = "button";
    node.className = "account-refresh";
    node.addEventListener("click", () => operate(node, action));
    return node;
  }
  function expiryFromInput(input) {
    if (!input.value) return null;
    const date = new Date(input.value);
    if (Number.isNaN(date.getTime())) throw new Error("تاريخ انتهاء الهدية غير صالح.");
    return date.toISOString();
  }
  function expiryForInput(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error("تعذر قراءة تاريخ انتهاء الهدية من الخادم.");
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
  }
  function clearLink() {
    if (linkTimer) clearInterval(linkTimer);
    linkTimer = null;
    linkAttempt?.popup?.close();
    linkAttempt = null;
  }
  function reset() {
    userId = null;
    generation++;
    clearLink();
    if (trialTimer !== null) clearTimeout(trialTimer);
    trialTimer = null;
    ["centralLicenses", "centralLicenseEvents", "centralOwnerRequests", "centralGiftPolicies", "issuedGiftCode"].forEach(id => byId(id).replaceChildren());
    byId("centralActivationCode").value = "";
    byId("giftExpiresAt").value = "";
    byId("centralLicenseAdmin").hidden = true;
    byId("openMihwarLink").hidden = true;
    status("");
  }
  async function operate(node, action) {
    const version = generation;
    node.disabled = true;
    try {
      await action();
    } catch (error) {
      if (version === generation) status(error.message || "تعذر تنفيذ طلب الترخيص.", true);
    } finally {
      node.disabled = false;
    }
  }
  async function load(expectedUserId) {
    if (userId !== expectedUserId) { reset(); userId = expectedUserId; }
    const version = generation;
    if (trialTimer !== null) clearTimeout(trialTimer);
    trialTimer = null;
    status("جارٍ تحميل التراخيص…");
    const account = await request("account");
    if (version !== generation || userId !== expectedUserId) return;
    const receivedAt = window.performance.now();
    const products = byId("centralLicenses");
    products.replaceChildren();
    for (const product of account.products) {
      text(products, "p", `مِحوَر — ${labels[product.status] || product.status} — ${product.linked ? "الحساب مرتبط" : "الربط مطلوب"}`);
      if (product.trial_expires_at) {
        text(products, "p", `نهاية التجربة: ${new Date(product.trial_expires_at).toLocaleString("ar")}`);
      }
    }
    for (const license of account.licenses) {
      text(products, "p", `${kindLabels[license.kind] || license.kind} · ${license.status === "active" ? "دائم وفعال" : "مسحوب"} · ${new Date(license.issued_at).toLocaleString("ar")}`);
    }
    const events = byId("centralLicenseEvents");
    events.replaceChildren();
    if (!account.events.length) text(events, "p", "لا توجد عمليات تفعيل بعد.");
    for (const event of account.events) {
      text(events, "p", `${event.action} · ${event.result} · ${new Date(event.created_at).toLocaleString("ar")}`);
    }
    const url = window.SarhStore.getProductUrl("mihwer");
    byId("openMihwarLink").hidden = !url;
    if (url) byId("openMihwarLink").href = url;
    byId("linkMihwarBtn").disabled = !url;
    byId("requestOwnerBtn").disabled = account.owner_requested;
    byId("requestOwnerBtn").textContent = account.owner_requested ? "طلب المالك مسجل للمراجعة" : "طلب اعتماد ترخيص المالك";
    byId("centralLicenseAdmin").hidden = !account.is_admin;
    if (account.is_admin) {
      const [requests, gifts] = await Promise.all([request("admin-owner-requests"), request("admin-gifts")]);
      if (version !== generation) return;
      const owners = byId("centralOwnerRequests");
      owners.replaceChildren();
      for (const owner of requests) {
        const row = text(owners, "div", owner.user_id);
        if (owner.approved_at) text(row, "span", " — معتمد");
        else text(row, "span", " — بانتظار تحقق مستقل من هوية المالك");
      }
      const policies = byId("centralGiftPolicies");
      policies.replaceChildren();
      for (const gift of gifts) {
        const row = document.createElement("section");
        row.className = "gift-policy";
        policies.append(row);
        text(row, "strong", `هدية ${gift.id} — الاستردادات ${gift.use_count}/${gift.max_uses}`);
        const controls = document.createElement("div");
        controls.className = "gift-policy-actions";
        row.append(controls);
        const limitLabel = text(controls, "label", "حد الاسترداد");
        const limit = document.createElement("input");
        limit.type = "number"; limit.min = String(Math.max(1, gift.use_count)); limit.max = "1000"; limit.value = gift.max_uses;
        limitLabel.append(limit);
        button(controls, "حفظ الحد", async () => {
          await request("admin-update-gift", { id: gift.id, maxUses: Number(limit.value), disabled: gift.disabled });
          if (version === generation) await load(expectedUserId);
        });
        button(controls, gift.disabled ? "إتاحة الاسترداد" : "إيقاف الاسترداد", async () => {
          await request("admin-update-gift", { id: gift.id, maxUses: gift.max_uses, disabled: !gift.disabled });
          if (version === generation) await load(expectedUserId);
        });
        const expiryLabel = text(row, "label", "انتهاء الصلاحية حسب وقت جهازك (اتركه فارغاً لإلغاء الموعد)");
        const expiry = document.createElement("input");
        expiry.type = "datetime-local"; expiry.step = "1"; expiry.value = expiryForInput(gift.expires_at);
        expiryLabel.append(expiry);
        button(row, "حفظ الصلاحية", async () => {
          await request("admin-set-gift-expiry", { id: gift.id, expiresAt: expiryFromInput(expiry) });
          if (version === generation) await load(expectedUserId);
        });
      }
    }
    const remaining = account.products
      .filter(product => product.status === "trial_active")
      .map(product => {
        const duration = Date.parse(product.trial_expires_at) - Date.parse(product.server_now) -
          Math.max(0, window.performance.now() - receivedAt);
        if (!Number.isFinite(duration)) {
          const message = "تعذر التحقق من توقيت التجربة من الخادم.";
          status(message, true);
          throw new Error(message);
        }
        return duration;
      });
    if (remaining.length) {
      trialTimer = setTimeout(() => {
        trialTimer = null;
        if (version === generation && userId === expectedUserId) {
          load(expectedUserId).catch(error => {
            if (version === generation) status(error.message || "تعذر تحديث حالة التجربة.", true);
          });
        }
      }, Math.max(100, Math.min(2_147_483_647, Math.min(...remaining) + 100)));
    }
    status(url ? "التراخيص من الخادم. الدخول الحالي لمِحوَر يبقى مطلوباً عند الربط الأول." : "التراخيص محمّلة؛ رابط مِحوَر لم يُضبط بعد.");
  }
  byId("centralRedeemForm").addEventListener("submit", event => {
    event.preventDefault();
    const owner = userId;
    const version = generation;
    operate(event.submitter, async () => {
      const result = await request("redeem", { code: byId("centralActivationCode").value });
      if (version !== generation) return;
      if (!result.valid) throw new Error(result.message || "تعذر استرداد الرمز.");
      byId("centralActivationCode").value = "";
      await load(owner);
      if (version === generation) status("تم حفظ الترخيص الدائم في حسابك.");
    });
  });
  byId("requestOwnerBtn").addEventListener("click", event => {
    const owner = userId;
    const version = generation;
    operate(event.currentTarget, async () => {
      await request("request-owner");
      if (version === generation) {
        await load(owner);
        status("سُجل الطلب؛ منح ترخيص المالك متوقف حتى يتوفر تحقق مستقل من هويته.");
      }
    });
  });
  byId("issueGiftForm").addEventListener("submit", event => {
    event.preventDefault();
    const version = generation;
    operate(event.submitter, async () => {
      byId("issuedGiftCode").textContent = "";
      const result = await request("admin-issue-gift", {
        maxUses: Number(byId("giftMaxUses").value),
        expiresAt: expiryFromInput(byId("giftExpiresAt"))
      });
      if (version !== generation) return;
      byId("issuedGiftCode").textContent = result.code;
      status("انسخ الرمز الآن إلى مكان خاص. لا يمكن استعراضه مجدداً؛ لا تشاركه إلا مع المستفيد المقصود.");
    });
  });
  byId("linkMihwarBtn").addEventListener("click", event => {
    if (!userId) return;
    const owner = userId;
    const version = generation;
    operate(event.currentTarget, async () => {
      clearLink();
      const url = new URL("sarh-link.html", window.SarhStore.getProductUrl("mihwer"));
      const popup = window.open("about:blank", "sarh-mihwar-link", "popup,width=560,height=760");
      if (!popup) throw new Error("اسمح بنافذة الربط المنبثقة ثم أعد المحاولة.");
      try {
        const challenge = await request("begin-link");
        if (version !== generation || owner !== userId) { popup.close(); return; }
        if (typeof challenge?.nonce !== "string" || !/^[0-9a-f]{64}$/i.test(challenge.nonce)) {
          throw new Error("تعذر إنشاء تحدي ربط آمن؛ أعد المحاولة.");
        }
        linkAttempt = { popup, origin: url.origin, nonce: challenge.nonce, userId: owner, generation: version };
        popup.location.replace(url.href);
        const started = Date.now();
        linkTimer = setInterval(() => {
          if (!linkAttempt || popup.closed || Date.now() - started > 300000) {
            clearLink();
            status("انتهت نافذة الربط؛ يمكنك المحاولة مجدداً.");
            return;
          }
          popup.postMessage({ type: "sarh:link-request", nonce: challenge.nonce }, url.origin);
        });
        status("سجّل الدخول إلى مِحوَر في النافذة الجديدة، ثم وافق على ربط الحساب الحالي.");
      } catch (error) {
        popup.close();
        throw error;
      }
    }, 750);
  });
  window.addEventListener("message", event => {
    const pending = linkAttempt;
    if (!pending || event.origin !== pending.origin || event.source !== pending.popup ||
        event.data?.type !== "mihwar:link-proof" || event.data.nonce !== pending.nonce ||
        pending.userId !== userId || pending.generation !== generation) return;
    const productToken = event.data.productToken;
    if (typeof productToken !== "string" || productToken.length > 16384) {
      clearLink(); status("استجابة ربط غير صالحة.", true); return;
    }
    clearLink();
    operate(byId("linkMihwarBtn"), async () => {
      await request("link", { productToken, nonce: pending.nonce });
      if (pending.generation === generation) {
        await load(pending.userId);
        status("تم ربط الحسابين دون نقل بيانات مِحوَر. افتح مِحوَر لبدء التحقق من التجربة أو الترخيص.");
      }
    });
  });
  window.addEventListener("pagehide", clearLink);
  window.SarhLicensingUI = Object.freeze({ load, reset });
})();
