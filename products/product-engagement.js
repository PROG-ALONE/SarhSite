(() => {
  const gallery = document.querySelector("[data-real-app]");
  const navigation = document.querySelector(".tabs");
  const footer = document.querySelector(".foot");
  if (!gallery || !navigation || !footer) return;

  const productSlug = gallery.dataset.realApp;
  const storeReady = window.SarhStore?.isConfigured() === true;
  const create = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  document.documentElement.dataset.theme = "light";
  document.querySelectorAll(".hero-mark, .nav .product-name .app-mark, .panel .app-mark")
    .forEach((mark) => mark.remove());
  const addTab = (label, panelId) => {
    const button = create("button", "tab", label);
    button.type = "button";
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", "false");
    button.dataset.panel = panelId;
    navigation.append(button);
  };
  const addPanel = (id, title) => {
    const panel = create("section", "panel");
    panel.id = id;
    panel.hidden = true;
    panel.setAttribute("role", "tabpanel");
    panel.append(create("h2", "", title));
    footer.before(panel);
    return panel;
  };
  navigation.querySelectorAll(
    '[data-panel="p-idea"], [data-panel="p-problem"], [data-panel="p-solution"]',
  ).forEach((tab) => tab.remove());
  const hero = document.querySelector("main > .hero");
  const ratingSummary = create("aside", "product-rating-summary");
  ratingSummary.setAttribute("aria-label", "تقييمات المنتج");
  const ratingStars = create("span", "rating-stars", "☆☆☆☆☆");
  ratingStars.setAttribute("aria-hidden", "true");
  const ratingCaption = create("span", "rating-caption", "جارٍ تحميل التقييمات المنشورة…");
  const topReviews = create("div", "engagement-review-list");
  ratingSummary.append(ratingStars, ratingCaption, topReviews);
  hero?.after(ratingSummary);

  addTab("التقييمات", "p-reviews");
  addTab("التفعيل", "p-activation");

  const reviewsPanel = addPanel("p-reviews", "آراء وتقييمات المشترين");
  const reviewStats = create("div", "engagement-stats");
  const reviewList = create("div", "engagement-review-list");
  const reviewStatus = create("p", "engagement-status");
  reviewStatus.setAttribute("role", "status");
  reviewStatus.setAttribute("aria-live", "polite");
  const reviewForm = create("form", "engagement-form");
  reviewForm.dataset.reviewForm = "";
  const ratingLabel = create("label", "", "تقييمك");
  const rating = document.createElement("select");
  rating.name = "rating";
  rating.required = true;
  [
    ["5", "5 — ممتاز"],
    ["4", "4 — جيد جداً"],
    ["3", "3 — جيد"],
    ["2", "2 — مقبول"],
    ["1", "1 — يحتاج تحسين"],
  ].forEach(([value, label]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    rating.append(option);
  });
  ratingLabel.append(rating);
  const commentLabel = create("label", "", "تعليقك");
  const comment = document.createElement("textarea");
  comment.name = "comment";
  comment.required = true;
  comment.minLength = 3;
  comment.maxLength = 1000;
  comment.rows = 4;
  comment.placeholder = "اكتب رأيك بعد استخدام المنتج";
  commentLabel.append(comment);
  const reviewSubmit = create("button", "engagement-submit", "إرسال التقييم");
  reviewSubmit.type = "submit";
  reviewForm.append(ratingLabel, commentLabel, reviewSubmit);
  const reviewLogin = create("a", "engagement-login", "تسجيل الدخول أو إنشاء حساب");
  reviewLogin.href = "../account.html#login";
  reviewsPanel.append(
    create("p", "engagement-intro", "التقييمات المنشورة من أصحاب التفعيلات فقط؛ يظهر تعليقك بعد المراجعة."),
    reviewStats,
    reviewForm,
    reviewLogin,
    reviewStatus,
    reviewList,
  );

  const activationPanel = addPanel("p-activation", "تفعيل المنتج");
  const activationForm = create("form", "engagement-form");
  activationForm.dataset.activationForm = "";
  const activationLabel = create("label", "", "كود التفعيل");
  const activationInput = document.createElement("input");
  activationInput.name = "activationCode";
  activationInput.autocomplete = "one-time-code";
  activationInput.maxLength = 32;
  activationInput.placeholder = "SARH-XXXX-XXXX-XXXX-XXXX";
  activationInput.required = true;
  activationLabel.append(activationInput);
  const activationSubmit = create("button", "engagement-submit", "التحقق من الكود");
  activationSubmit.type = "submit";
  const activationStatus = create("p", "engagement-status");
  activationStatus.setAttribute("role", "status");
  activationStatus.setAttribute("aria-live", "polite");
  const openApp = create("a", "engagement-submit", "فتح التطبيق");
  openApp.hidden = true;
  openApp.target = "_blank";
  openApp.rel = "noopener noreferrer";
  activationForm.append(activationLabel, activationSubmit);
  const activationLogin = create("a", "engagement-login", "تسجيل الدخول أو إنشاء حساب");
  activationLogin.href = "../account.html#login";
  reviewLogin.hidden = true;
  activationLogin.hidden = true;
  const activationHint = create("p", "engagement-hint");
  activationHint.append(
    "هذا حقل رمز تفعيل منتج من صَرح، وليس كود خصم. كود الخصم يُدخل في سلة المتجر قبل الدفع. ",
    Object.assign(create("a", "", "الفرق بين الرمزين"), { href: "../help.html#codes" }),
  );
  activationPanel.append(
    create("p", "engagement-intro", "يرتبط رمز التفعيل بالحساب الذي اشترى المنتج. ستظهر وصلة التطبيق هنا بعد إعدادها."),
    activationForm,
    activationHint,
    activationLogin,
    activationStatus,
    openApp,
  );

  function selectPanel(tab) {
    const panelId = tab.dataset.panel;
    document.querySelectorAll(".tabs .tab").forEach((item) =>
      item.setAttribute("aria-selected", String(item === tab)));
    document.querySelectorAll("main .panel").forEach((panel) => {
      panel.hidden = panel.id !== panelId;
    });
    const panel = document.getElementById(panelId);
    if (!panel) return;
    tab.scrollIntoView({
      block: "nearest",
      inline: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
    panel.classList.remove("seq");
    void panel.offsetWidth;
    [...panel.querySelectorAll(".bl > li, .feat-grid > *, .who-list > *, .faq-list > *, .stats > *, .cap, .shot, .pad, details, .price > *, .engagement-stats > *, .engagement-review-list > *, .engagement-review")]
      .forEach((item, index) => item.style.setProperty("--i", String(index)));
    panel.classList.add("seq");
  }

  navigation.addEventListener("click", (event) => {
    const tab = event.target.closest(".tab[data-panel]");
    if (tab) selectPanel(tab);
  });
  navigation.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const tabs = [...navigation.querySelectorAll(".tab")];
    const current = tabs.indexOf(event.target.closest(".tab"));
    if (current < 0 || !tabs.length) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0
      : event.key === "End" ? tabs.length - 1
        : (current + (event.key === "ArrowRight" ? -1 : 1) + tabs.length) % tabs.length;
    tabs[next].focus();
    selectPanel(tabs[next]);
  });
  const showcaseTab = navigation.querySelector('[data-panel="p-demo"]');
  if (showcaseTab) selectPanel(showcaseTab);

  async function loadPublicReviews() {
    if (!window.SarhStore?.isConfigured()) {
      reviewStats.textContent = "التقييمات والإحصاءات ستظهر بعد تهيئة المتجر.";
      ratingCaption.textContent = "ستظهر التقييمات المنشورة بعد تهيئة المتجر.";
      return;
    }
    try {
      const [statsRows, reviews] = await Promise.all([
        window.SarhStore.getPublicProductStats(productSlug),
        window.SarhStore.getApprovedReviews(productSlug),
      ]);
      const stats = Array.isArray(statsRows)
        ? statsRows.find((row) => row.product_slug === productSlug)
        : null;
      const reviewCount = Number(stats?.review_count || 0);
      const average = reviewCount ? Number(stats.rating_average) : 0;
      const filledStars = Math.max(0, Math.min(5, Math.round(average)));
      ratingStars.textContent = `${"★".repeat(filledStars)}${"☆".repeat(5 - filledStars)}`;
      ratingCaption.textContent = reviewCount
        ? `${average.toFixed(1)} من 5 · ${reviewCount.toLocaleString("ar")} تقييم منشور`
        : "لا توجد تقييمات منشورة بعد.";
      topReviews.replaceChildren();
      const fiveStarReviews = Array.isArray(reviews)
        ? reviews.filter((review) => Number(review.rating) === 5).slice(0, 2)
        : [];
      fiveStarReviews.forEach((review) => {
        const comment = create("p", "five-star-comment", `★★★★★  ${review.comment}`);
        topReviews.append(comment);
      });
      reviewStats.replaceChildren();
      const values = [
        [stats?.rating_average ? Number(stats.rating_average).toFixed(1) : "—", "متوسط النجوم"],
        [Number(stats?.review_count || 0).toLocaleString("ar"), "تقييم منشور"],
        [Number(stats?.open_count || 0).toLocaleString("ar"), "فتح مسجل للحسابات"],
      ];
      values.forEach(([value, label]) => {
        const item = create("article");
        item.append(create("strong", "", value), create("span", "", label));
        reviewStats.append(item);
      });

      reviewList.replaceChildren();
      if (!Array.isArray(reviews) || reviews.length === 0) {
        reviewList.append(create("p", "engagement-empty", "لا توجد تقييمات منشورة بعد."));
        return;
      }
      reviews.forEach((review) => {
        const card = create("article", "engagement-review");
        card.append(
          create("strong", "", `${"★".repeat(Number(review.rating) || 0)}${"☆".repeat(5 - (Number(review.rating) || 0))}`),
          create("p", "", review.comment),
          create("small", "", new Date(review.created_at).toLocaleDateString("ar")),
        );
        reviewList.append(card);
      });
    } catch (error) {
      console.error("تعذّر تحميل تقييمات المنتج:", error);
      reviewStatus.textContent = "تعذّر تحميل التقييمات حالياً.";
      ratingCaption.textContent = "تعذّر تحميل التقييمات حالياً.";
    }
  }

  if (storeReady) {
    window.SarhStore.recordStoreVisit()
      .catch((error) => console.error("تعذّر تسجيل زيارة المتجر:", error));
    window.SarhStore.recordProductView(productSlug)
      .catch((error) => console.error("تعذّر تسجيل فتح المنتج:", error));
    window.SarhStore.currentUser()
      .then((session) => {
        if (!session) {
          reviewLogin.hidden = false;
          activationLogin.hidden = false;
          reviewStatus.textContent = "سجّل الدخول واشترِ المنتج لإرسال تقييم.";
          activationStatus.textContent = "سجّل الدخول بالحساب الذي اشترى المنتج قبل إدخال الكود.";
        }
      })
      .catch((error) => {
        console.error("تعذّر التحقق من حساب المتجر:", error);
        reviewLogin.hidden = false;
        activationLogin.hidden = false;
        reviewStatus.textContent = "تعذّر التحقق من حالة الدخول؛ أعد تحميل الصفحة.";
      });
  } else {
    reviewSubmit.disabled = true;
    activationSubmit.disabled = true;
    reviewStatus.textContent = "التقييمات تُفتح بعد تهيئة المتجر.";
    activationStatus.textContent = "تفعيل الأكواد يُفتح بعد تهيئة المتجر.";
  }

  navigation.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-panel]");
    if (!tab || !storeReady) return;
    const type = tab.dataset.panel === "p-demo" ? "preview_tab" : "details_tab";
    window.SarhStore.recordProductInteraction(productSlug, type, tab.dataset.panel)
      .catch((error) => console.error("تعذّر تسجيل تفاعل تبويب المنتج:", error));
  });
  gallery.addEventListener("real-screen-change", (event) => {
    if (!storeReady) return;
    window.SarhStore.recordProductInteraction(productSlug, "preview_tab", event.detail?.label ?? "")
      .catch((error) => console.error("تعذّر تسجيل تفاعل لقطة المنتج:", error));
  });
  document.querySelectorAll("#p-faq details").forEach((item, index) => {
    item.addEventListener("toggle", () => {
      if (item.open) {
        window.SarhStore?.recordProductInteraction(productSlug, "faq_open", String(index))
          .catch((error) => console.error("تعذّر تسجيل فتح السؤال:", error));
      }
    });
  });

  reviewForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!storeReady) {
      reviewStatus.textContent = "التقييمات تُفتح بعد تهيئة المتجر.";
      return;
    }
    reviewSubmit.disabled = true;
    reviewStatus.textContent = "جارٍ إرسال التقييم للمراجعة…";
    try {
      await window.SarhStore.submitReview(productSlug, rating.value, comment.value);
      reviewForm.reset();
      reviewStatus.textContent = "وصل تقييمك، وسيظهر بعد مراجعته.";
    } catch (error) {
      reviewStatus.textContent = error.message || "تعذّر إرسال التقييم.";
    } finally {
      reviewSubmit.disabled = false;
    }
  });

  activationForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!storeReady) {
      activationStatus.textContent = "تفعيل الأكواد يُفتح بعد تهيئة المتجر.";
      return;
    }
    activationSubmit.disabled = true;
    activationStatus.textContent = "جارٍ التحقق من الكود والحساب…";
    openApp.hidden = true;
    try {
      await window.SarhStore.activateProduct(activationInput.value, productSlug);
      activationStatus.textContent = "تم ربط التفعيل بحسابك.";
      const appUrl = window.SarhStore.getProductUrl(productSlug);
      if (appUrl) {
        openApp.href = appUrl;
        openApp.hidden = false;
      } else {
        activationStatus.textContent = "تم ربط التفعيل بحسابك. سيظهر رابط التطبيق هنا بعد إعداد رابط المنتج.";
      }
    } catch (error) {
      activationStatus.textContent = error.message || "تعذّر التحقق من كود التفعيل.";
    } finally {
      activationSubmit.disabled = false;
    }
  });

  loadPublicReviews();
})();
