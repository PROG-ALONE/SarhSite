(() => {
  const t = (key, fallback) => (window.SarhI18n && typeof window.SarhI18n.t === "function") ? window.SarhI18n.t(key, fallback) : (fallback !== undefined ? fallback : key);
  const locale = (window.SarhI18n && window.SarhI18n.lang === "en") ? "en-US" : "ar";
  const cards = [...document.querySelectorAll("[data-product-card]")];
  const filters = [...document.querySelectorAll("[data-product-filter]")];
  const statsByProduct = new Map();
  const formatCount = (value) => Number(value || 0).toLocaleString(locale);
  const formatRating = (value) => Number(value || 0).toFixed(1);

  function applyFilter(filter, centerActive = false) {
    cards.forEach((card) => {
      card.hidden = filter !== "all" && card.dataset.category !== filter;
    });
    filters.forEach((button) => {
      const selected = button.dataset.productFilter === filter;
      button.setAttribute("aria-selected", String(selected));
      button.classList.toggle("is-active", selected);
      if (selected && centerActive) {
        button.scrollIntoView({
          block: "nearest",
          inline: "center",
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        });
      }
    });
  }

  filters.forEach((button) => {
    button.addEventListener("click", () => {
      const filter = button.dataset.productFilter || "all";
      applyFilter(filter, true);
      if (window.SarhStore?.isConfigured()) {
        cards.filter((card) => !card.hidden).forEach((card) => {
          window.SarhStore.recordProductInteraction(card.dataset.productCard, "details_tab", `catalog-${filter}`)
            .catch((error) => console.error("تعذّر تسجيل تفاعل المتجر:", error));
        });
      }
    });
  });
  document.querySelector(".product-filter-tabs")?.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const buttons = [...document.querySelectorAll("[data-product-filter]")];
    const current = buttons.indexOf(event.target.closest("[data-product-filter]"));
    if (current < 0 || !buttons.length) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0
      : event.key === "End" ? buttons.length - 1
        : (current + (event.key === "ArrowRight" ? -1 : 1) + buttons.length) % buttons.length;
    buttons[next].focus();
    buttons[next].click();
  });

  function renderProductStat(card, stats) {
    const opens = card.querySelector("[data-product-opens]");
    const rating = card.querySelector("[data-product-rating]");
    const reviews = card.querySelector("[data-product-reviews]");
    const interactions = card.querySelector("[data-product-interactions]");
    const stars = card.querySelector("[data-product-stars]");
    if (!opens || !rating || !reviews || !interactions) return;
    opens.textContent = formatCount(stats?.open_count);
    rating.textContent = Number(stats?.review_count) ? formatRating(stats.rating_average) : t("products.new", "جديد");
    reviews.textContent = formatCount(stats?.review_count);
    interactions.textContent = formatCount(stats?.interaction_count);
    if (stars) {
      const filled = Number(stats?.review_count) ? Math.round(Number(stats.rating_average)) : 0;
      stars.textContent = `${"★".repeat(filled)}${"☆".repeat(5 - filled)}`;
      stars.setAttribute("aria-label", window.SarhI18n && window.SarhI18n.lang === "en" ? `${filled} of 5 stars` : `${filled} من 5 نجوم`);
    }
  }

  function renderFiveStarReviews(card, reviews, emptyMessage = t("products.noFiveStarReviews", "لا توجد مراجعات ٥ نجوم منشورة بعد.")) {
    const container = card.querySelector("[data-five-star-reviews]");
    if (!container) return;
    container.replaceChildren();
    if (!Array.isArray(reviews) && !emptyMessage) {
      container.hidden = true;
      return;
    }
    container.hidden = false;
    if (!Array.isArray(reviews)) {
      container.append(Object.assign(document.createElement("p"), {
        className: "five-star-empty",
        textContent: emptyMessage,
      }));
      return;
    }
    const fiveStarReviews = reviews.filter((review) => Number(review.rating) === 5).slice(0, 2);
    if (!fiveStarReviews.length) {
      container.append(Object.assign(document.createElement("p"), {
        className: "five-star-empty",
        textContent: t("products.noFiveStarReviews", "لا توجد مراجعات ٥ نجوم منشورة بعد."),
      }));
      return;
    }
    fiveStarReviews.forEach((review) => {
      const item = document.createElement("article");
      item.className = "five-star-review";
      const stars = document.createElement("strong");
      stars.textContent = "★★★★★";
      stars.setAttribute("aria-label", "٥ من ٥ نجوم");
      const comment = document.createElement("p");
      comment.textContent = review.comment;
      item.append(stars, comment);
      container.append(item);
    });
  }

  async function loadStats() {
    const summary = document.querySelector("[data-store-summary]");
    if (!window.SarhStore?.isConfigured()) {
      if (summary) summary.textContent = t("products.statsAfterSetup", "تظهر الإحصاءات بعد تهيئة قاعدة المتجر.");
      cards.forEach((card) => {
        ["opens", "rating", "reviews", "interactions"].forEach((key) => {
          const value = card.querySelector(`[data-product-${key}]`);
          if (value) value.textContent = "—";
        });
        renderFiveStarReviews(card, null, "");
      });
      return;
    }

    try {
      const rows = await window.SarhStore.getPublicProductStats();
      const reviewResults = await Promise.allSettled(cards.map(async (card) => ({
        slug: card.dataset.productCard,
        reviews: await window.SarhStore.getApprovedReviews(card.dataset.productCard),
      })));
      const cardSlugs = new Set(cards.map((card) => card.dataset.productCard));
      const list = Array.isArray(rows) ? rows.filter((row) => cardSlugs.has(row.product_slug)) : [];
      list.forEach((row) => statsByProduct.set(row.product_slug, row));
      cards.forEach((card) => renderProductStat(card, statsByProduct.get(card.dataset.productCard)));
      reviewResults.forEach((result, index) => {
        const card = cards[index];
        if (result.status === "fulfilled") {
          renderFiveStarReviews(card, result.value.reviews);
        } else {
          console.error(`${t("products.loadReviewsFailed", "تعذّر تحميل تقييمات")} ${card.dataset.productCard}:`, result.reason);
          renderFiveStarReviews(card, null, t("products.loadReviewsError", "تعذّر تحميل التقييمات حالياً."));
        }
      });
      const totalOpens = list.reduce((sum, row) => sum + Number(row.open_count || 0), 0);
      const totalReviews = list.reduce((sum, row) => sum + Number(row.review_count || 0), 0);
      const weightedRating = list.reduce((sum, row) =>
        sum + Number(row.rating_average || 0) * Number(row.review_count || 0), 0);
      const average = totalReviews ? formatRating(weightedRating / totalReviews) : "—";
      if (summary) {
        summary.replaceChildren();
        [
          [`${formatCount(totalOpens)}`, t("products.totalOpens", "فتحاً مسجلاً للحسابات")],
          [`${formatCount(totalReviews)}`, t("products.totalReviews", "تقييماً منشوراً")],
          [average, t("products.averageRating", "متوسط التقييم")],
        ].forEach(([value, label]) => {
          const item = document.createElement("article");
          const strong = document.createElement("strong");
          const span = document.createElement("span");
          strong.textContent = value;
          span.textContent = label;
          item.append(strong, span);
          summary.append(item);
        });
      }
    } catch (error) {
      console.error("تعذّر تحميل إحصاءات المنتجات:", error);
      if (summary) summary.textContent = t("products.statsLoadFailed", "تعذّر تحميل الإحصاءات الآن.");
    }
  }

  applyFilter("all");
  loadStats();
})();
