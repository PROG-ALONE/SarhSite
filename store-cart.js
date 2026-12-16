(() => {
  const t = (key, fallback) => (window.SarhI18n && typeof window.SarhI18n.t === "function") ? window.SarhI18n.t(key, fallback) : (fallback !== undefined ? fallback : key);
  const prices = { khizana: 45000, dhura: 35000, darb: 40000, mihwer: 17500, myschool: 25000 };
  const bundlePrice = 115000;
  const productSlugs = Object.keys(prices);
  const boxes = [...document.querySelectorAll("[data-product]")];
  const cartBar = document.getElementById("cartBar");
  const cartCloseButton = document.getElementById("cartCloseBtn");
  const cartReopenButton = document.getElementById("cartReopenBtn");
  const cartReopenCount = document.getElementById("cartReopenCount");
  const countElement = document.getElementById("cartCount");
  const totalElement = document.getElementById("cartTotal");
  const offerElement = document.getElementById("cartOffer");
  const checkoutButton = document.getElementById("checkoutBtn");
  const couponInput = document.getElementById("couponCode");
  const couponButton = document.getElementById("applyCouponBtn");
  const couponStatus = document.getElementById("couponStatus");
  const checkoutStatus = document.getElementById("checkoutStatus");
  const loginLink = document.getElementById("cartLoginLink");
  const headerAccountLink = document.querySelector(".header-account-link");
  const paymentReturnNotice = document.getElementById("paymentReturnNotice");
  const backendReady = window.SarhStore?.isConfigured() === true;
  const paymentReturn = new URLSearchParams(location.search).get("payment") === "return";
  let activeCoupon = null;
  let signedInUser = null;
  let cartDismissed = false;

  const formatMoney = (value) => `${Math.round(Number(value) || 0).toLocaleString("en-US")} د.ع`;

  function selectedProducts() {
    return boxes.filter((box) => !box.disabled && box.checked).map((box) => box.dataset.product);
  }

  function couponProductSlugs(selected) {
    return selected.length === productSlugs.length ? ["bundle"] : selected;
  }

  function updateCartPadding() {
    const height = !cartBar.hidden
      ? cartBar.getBoundingClientRect().height
      : !cartReopenButton.hidden ? cartReopenButton.getBoundingClientRect().height : 0;
    document.body.style.paddingBottom = `${Math.max(28, height + 24)}px`;
  }

  function updateCheckout() {
    const hasProducts = selectedProducts().length > 0;
    const paymentReady = window.SarhStore?.isCheckoutEnabled() === true;
    checkoutButton.disabled = !hasProducts || !signedInUser || !paymentReady;
    loginLink.hidden = !hasProducts || Boolean(signedInUser);
    if (headerAccountLink) {
      headerAccountLink.textContent = signedInUser ? t("cart.myAccount", "حسابي") : t("cart.login", "تسجيل أو دخول");
    }

    if (!hasProducts) checkoutButton.textContent = t("cart.chooseProduct", "اختر منتجاً للمتابعة");
    else if (!backendReady) checkoutButton.textContent = t("cart.paymentNotConfigured", "الدفع غير مهيّأ");
    else if (!signedInUser) checkoutButton.textContent = t("cart.signInToBuy", "سجّل الدخول للشراء");
    else if (!paymentReady) checkoutButton.textContent = t("cart.waylPending", "الدفع عبر Wayl قيد الإعداد");
    else checkoutButton.textContent = t("cart.proceedToWayl", "المتابعة إلى الدفع عبر Wayl");

    if (hasProducts && !backendReady) {
      checkoutStatus.textContent = t("cart.supabaseIncomplete", "ربط Supabase لم يكتمل؛ لن تُرسل بيانات الشراء.");
    } else if (hasProducts && !signedInUser) {
      checkoutStatus.textContent = t("cart.signInFirstToSaveOrder", "سجّل الدخول أولاً لحفظ الطلب في حسابك.");
    } else if (hasProducts && !paymentReady) {
      checkoutStatus.textContent = t("cart.paymentAfterWayl", "سيُفتح الدفع بعد اختبار Wayl وإعداد الخادم.");
    } else {
      checkoutStatus.textContent = "";
    }
  }

  function render() {
    const selected = selectedProducts();
    if (!selected.length) {
      cartBar.hidden = true;
      cartReopenButton.hidden = true;
      cartDismissed = false;
      updateCheckout();
      updateCartPadding();
      return;
    }
    const baseTotal = selected.length === productSlugs.length
      ? bundlePrice
      : selected.reduce((sum, slug) => sum + prices[slug], 0);
    const productKey = couponProductSlugs(selected).slice().sort().join(",");
    const couponApplies = activeCoupon?.productKey === productKey;
    const total = couponApplies ? activeCoupon.total_iqd : baseTotal;
    cartBar.hidden = cartDismissed;
    cartReopenButton.hidden = !cartDismissed;
    countElement.textContent = t("cart.selectedCount", "المحدد: {n} من {total}").replace("{n}", selected.length).replace("{total}", productSlugs.length);
    cartReopenCount.textContent = String(selected.length);
    cartReopenButton.setAttribute("aria-label", t("cart.reopenAriaDynamic", "عرض السلة، {n} {unit}").replace("{n}", selected.length).replace("{unit}", selected.length === 1 ? t("cart.productSingular", "منتج") : t("cart.productPlural", "منتجات")));
    totalElement.textContent = formatMoney(total);
    offerElement.textContent = couponApplies
      ? `${selected.length === productSlugs.length ? t("cart.bundlePriceLabel", "سعر الباقة للأنظمة الخمسة · ") : ""}${t("cart.discountLabel", "الخصم")} ${formatMoney(activeCoupon.discount_iqd)}`
      : selected.length === productSlugs.length ? t("cart.bundlePriceLabelShort", "سعر الباقة للأنظمة الخمسة") : "";
    updateCheckout();
    updateCartPadding();
  }

  function restoreCart() {
    if (paymentReturn) {
      sessionStorage.removeItem("sarh-cart-selection");
      sessionStorage.removeItem("sarh-checkout-request");
      paymentReturnNotice.hidden = false;
      return;
    }
    try {
      const saved = JSON.parse(sessionStorage.getItem("sarh-cart-selection") || "[]");
      if (!Array.isArray(saved)) return;
      boxes.forEach((box) => { box.checked = !box.disabled && saved.includes(box.dataset.product); });
    } catch (error) {
      console.error(t("cart.restoreCartFailed", "تعذّرت استعادة السلة:"), error);
      sessionStorage.removeItem("sarh-cart-selection");
    }
  }

  boxes.forEach((box) => box.addEventListener("change", () => {
    cartDismissed = false;
    activeCoupon = null;
    sessionStorage.setItem("sarh-cart-selection", JSON.stringify(selectedProducts()));
    couponStatus.textContent = couponInput.value
            ? t("cart.selectionChanged", " تغيّر الاختيار؛ أعد التحقق من الكود.")
      : backendReady ? "" : t("cart.couponUnavailable", "تحقق الخصم غير متاح حتى تهيئة Supabase.");
    couponStatus.dataset.state = "";
    render();
  }));

  cartCloseButton.addEventListener("click", () => {
    cartDismissed = true;
    render();
  });
  cartReopenButton.addEventListener("click", () => {
    cartDismissed = false;
    render();
  });

  couponButton.addEventListener("click", async () => {
    const selected = selectedProducts();
    if (!selected.length) {
      couponStatus.textContent = t("cart.chooseAtLeastOne", "اختر منتجاً واحداً على الأقل.");
      couponStatus.dataset.state = "error";
      return;
    }
    if (!backendReady) {
      couponStatus.textContent = t("cart.couponUnavailable", "تحقق الخصم غير متاح حتى تهيئة Supabase.");
      couponStatus.dataset.state = "error";
      return;
    }
    couponButton.disabled = true;
          couponStatus.textContent = t("cart.verifyingCoupon", "جارٍ التحقق من الكود في المتجر…");
    couponStatus.dataset.state = "";
    try {
      const selectedForCoupon = couponProductSlugs(selected).sort();
      const result = await window.SarhStore.validateCoupon(couponInput.value, selectedForCoupon);
      if (!result?.valid) {
        activeCoupon = null;
        couponStatus.textContent = result?.message || t("cart.invalidCoupon", "هذا الكود غير صالح.");
        couponStatus.dataset.state = "error";
        render();
        return;
      }
      const expectedSubtotal = selected.length === productSlugs.length
        ? bundlePrice
        : selected.reduce((sum, slug) => sum + prices[slug], 0);
      if (![result.subtotal_iqd, result.discount_iqd, result.total_iqd].every(Number.isSafeInteger) ||
          result.subtotal_iqd !== expectedSubtotal ||
          result.discount_iqd < 0 ||
          result.total_iqd !== result.subtotal_iqd - result.discount_iqd) {
        throw new Error(t("cart.priceMismatch", "أسعار السلة لا تطابق بيانات المتجر؛ أعد تحميل الصفحة."));
      }
      activeCoupon = { ...result, productKey: selectedForCoupon.join(",") };
      couponStatus.textContent = `${t("cart.couponVerified", "تم التحقق من")} ${result.code} · ${t("cart.discountLabel", "الخصم")} ${formatMoney(result.discount_iqd)}.`;
      couponStatus.dataset.state = "success";
      render();
    } catch (error) {
      activeCoupon = null;
      couponStatus.textContent = error.message || t("cart.couponVerifyFailed", "تعذّر التحقق من كود الخصم.");
      couponStatus.dataset.state = "error";
      render();
    } finally {
      couponButton.disabled = !window.SarhStore?.isConfigured();
    }
  });

  checkoutButton.addEventListener("click", async () => {
    if (!signedInUser) {
      location.assign("account.html?return=index.html");
      return;
    }
    if (!window.SarhStore?.isCheckoutEnabled()) {
      checkoutStatus.textContent = t("cart.paymentClosed", "الدفع مغلق حتى إعداد Wayl والتحقق من تجربة كاملة.");
      return;
    }
    const selected = selectedProducts();
    if (!selected.length) return;
    checkoutButton.disabled = true;
          checkoutButton.textContent = t("cart.creatingPaymentLink", "جارٍ إنشاء رابط دفع آمن…");
    selected.forEach((slug) => {
      window.SarhStore.recordProductInteraction(slug, "checkout_click", "checkout")
        .catch((error) => console.error("تعذّر تسجيل تفاعل الشراء:", error));
    });
    try {
      let idempotencyKey = sessionStorage.getItem("sarh-checkout-request");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey || "")) {
        idempotencyKey = crypto.randomUUID();
        sessionStorage.setItem("sarh-checkout-request", idempotencyKey);
      }
      const order = await window.SarhStore.createCheckout(selected, couponInput.value, idempotencyKey);
      const checkoutUrl = new URL(order.checkoutUrl);
      if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== "checkout.thewayl.com") {
        throw new Error(t("cart.untrustedPaymentLink", "استلم المتجر رابط دفع غير موثوق ولم يفتحه."));
      }
      sessionStorage.removeItem("sarh-cart-selection");
      location.assign(checkoutUrl.href);
    } catch (error) {
      console.error("تعذّر بدء الدفع:", error);
      if (/انتهت صلاحية رابط الدفع|انتهت صلاحية جلسة الدفع/.test(error.message || "")) {
        sessionStorage.removeItem("sarh-checkout-request");
      }
      checkoutStatus.textContent = error.message || t("cart.createPaymentFailed", "تعذّر إنشاء رابط الدفع.");
      updateCheckout();
    }
  });

  restoreCart();
  render();
  window.addEventListener("resize", updateCartPadding);
  if ("ResizeObserver" in window) new ResizeObserver(updateCartPadding).observe(cartBar);

  if (backendReady) {
    window.SarhStore.currentUser()
      .then((session) => {
        signedInUser = session?.user ?? null;
        updateCheckout();
        if (signedInUser) {
          window.SarhStore.recordStoreVisit()
            .catch((error) => console.error("تعذّر تسجيل زيارة المتجر:", error));
        }
      })
      .catch((error) => {
        console.error("تعذّر استعادة جلسة حساب المتجر:", error);
        signedInUser = null;
        updateCheckout();
      });
  }
})();
