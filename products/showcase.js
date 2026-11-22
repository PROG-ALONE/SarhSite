const previewTab = document.querySelector('.tabs [data-panel="p-demo"]');
const toggle = document.querySelector("[data-showcase-toggle]");
const status = document.querySelector("[data-showcase-status]");
const gallery = document.querySelector("[data-real-app]");
const phone = gallery?.querySelector(".real-phone");
const image = gallery?.querySelector("[data-real-screen]");
const screenTabList = gallery?.querySelector("[data-real-tabs]");
const screenTabs = [...(screenTabList?.querySelectorAll(".real-screen-tab") || [])];
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function panelItems(id) {
  const panel = document.getElementById(id);
  if (!panel) return [];
  return [...panel.querySelectorAll(".bl > li, .feat-grid > *")]
    .map((item) => {
      const heading = item.querySelector("b, h3, h4, h5")?.textContent.trim();
      const detail = item.querySelector("small, p")?.textContent.trim();
      return heading && detail
        ? { heading, detail }
        : { heading: "", detail: item.textContent.replace(/\s+/g, " ").trim() };
    })
    .filter((item) => item.heading || item.detail);
}

function cardDuration(item) {
  const text = `${item.heading || ""} ${item.detail || ""}`;
  const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(8000, Math.max(3500, 3000 + wordCount * 100));
}

function buildStoryChapters() {
  const chapters = [
    { title: "فكرة النظام", items: panelItems("p-idea"), detailsOnly: true },
    { title: "المشكلة التي يعالجها", items: panelItems("p-problem"), detailsOnly: true },
    { title: "كيف يساعدك النظام", items: panelItems("p-solution"), detailsOnly: true },
  ].filter((chapter) => chapter.items.length);

  return chapters;
}

function buildClosingChapters() {
  const chapters = [];
  const audienceItems = panelItems("p-who");
  if (audienceItems.length) {
    chapters.push({ title: "لمن يناسب؟", items: audienceItems, detailsOnly: true });
  }
  const faqItems = [...document.querySelectorAll("#p-faq details")]
    .map((item) => ({
      heading: item.querySelector("summary")?.textContent.trim() || "",
      detail: item.querySelector("p")?.textContent.replace(/\s+/g, " ").trim() || "",
    }))
    .filter((item) => item.heading || item.detail);
  if (faqItems.length) chapters.push({ title: "أسئلة شائعة", items: faqItems });

  const price = document.querySelector("#p-price .price-box, #p-price .price");
  if (price) {
    const priceText = [...price.querySelectorAll(".now, .deal, p")]
      .map((item) => item.textContent.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (priceText.length) {
      chapters.push({
        title: "السعر والشراء",
        items: priceText.slice(0, 2).map((detail) => ({ heading: "", detail })),
        detailsOnly: true,
      });
    }
  }
  return chapters;
}

if (previewTab && toggle && status && gallery && phone && image && screenTabs.length) {
  const storyChapters = buildStoryChapters();
  const closingChapters = buildClosingChapters();
  const storySteps = [...storyChapters, ...closingChapters]
    .flatMap((chapter) => chapter.items.map((item) => ({
      kind: "story",
      title: chapter.title,
      item,
      detailsOnly: chapter.detailsOnly,
      duration: cardDuration(item),
    })));
  const steps = [
    ...storySteps.slice(0, storyChapters.reduce((total, chapter) => total + chapter.items.length, 0)),
    ...screenTabs.map((tab) => ({
      kind: "screen",
      tab,
      title: tab.textContent.trim(),
      duration: 5000,
    })),
    ...storySteps.slice(storyChapters.reduce((total, chapter) => total + chapter.items.length, 0)),
  ];
  const story = document.createElement("div");
  story.className = "showcase-story";
  story.hidden = true;
  story.setAttribute("aria-live", "polite");
  story.setAttribute("aria-label", "بطاقات تعريف النظام");
  const storyTitle = document.createElement("h3");
  const storyPoints = document.createElement("ul");
  story.append(storyTitle, storyPoints);
  phone.append(story);
  const controls = document.createElement("div");
  controls.className = "showcase-player-controls";
  controls.hidden = true;
  controls.setAttribute("aria-label", "أدوات التحكم في العرض");
  const previous = document.createElement("button");
  previous.type = "button";
  previous.className = "showcase-control";
  previous.textContent = "السابق";
  previous.setAttribute("aria-label", "المشهد السابق");
  const next = document.createElement("button");
  next.type = "button";
  next.className = "showcase-control";
  next.textContent = "التالي";
  next.setAttribute("aria-label", "المشهد التالي");
  const seek = document.createElement("input");
  seek.type = "range";
  seek.min = "0";
  seek.max = String(steps.length - 1);
  seek.step = "1";
  seek.value = "0";
  seek.dir = "ltr";
  seek.className = "showcase-seek";
  seek.setAttribute("aria-label", "التنقل بين مشاهد العرض");
  const counter = document.createElement("output");
  counter.className = "showcase-counter";
  counter.setAttribute("aria-live", "polite");
  controls.append(previous, seek, next, counter);
  const controlHost = toggle.closest(".showcase-controls");
  controlHost?.insertBefore(controls, status);

  toggle.textContent = "تشغيل العرض";
  let timer = null;
  let currentIndex = -1;
  let playing = false;
  let starting = false;
  let advancing = false;
  let stepDeadline = 0;
  let remainingDuration = 0;

  function clearStepTimer() {
    if (timer) window.clearTimeout(timer);
    timer = null;
  }

  function setStatus(message) {
    status.textContent = message;
  }

  function updateControls() {
    controls.hidden = currentIndex < 0;
    seek.value = String(Math.max(0, currentIndex));
    previous.disabled = currentIndex <= 0;
    next.disabled = currentIndex < 0 || currentIndex >= steps.length - 1;
    counter.value = currentIndex < 0 ? "" : `مشهد ${currentIndex + 1} من ${steps.length}`;
  }

  function stop(message = "ابدأ العرض، أو اختر أحد تبويبات النظام لمشاهدة شاشته.") {
    clearStepTimer();
    playing = false;
    currentIndex = -1;
    remainingDuration = 0;
    controls.hidden = true;
    story.hidden = true;
    image.hidden = false;
    screenTabList.hidden = false;
    toggle.setAttribute("aria-pressed", "false");
    toggle.textContent = "تشغيل العرض";
    setStatus(message);
  }

  function renderStoryCard(step) {
    const point = step.item;
    const item = document.createElement("li");
    if (!step.detailsOnly && point.heading) {
      const heading = document.createElement("strong");
      heading.textContent = point.heading;
      item.append(heading);
    }
    const detail = document.createElement("span");
    detail.textContent = point.detail || point.heading;
    item.append(detail);
    storyPoints.append(item);
  }

  function finishStep() {
    clearStepTimer();
    if (currentIndex + 1 < steps.length) {
      showStep(currentIndex + 1);
    } else {
      stop("اكتمل العرض. يمكنك تشغيله مجدداً أو تصفح اللقطات يدوياً.");
    }
  }

  function showStep(index) {
    const step = steps[index];
    if (!step) return;
    clearStepTimer();
    currentIndex = index;
    remainingDuration = step.duration;
    stepDeadline = Date.now() + remainingDuration;
    advancing = true;
    if (step.kind === "story") {
      image.hidden = true;
      screenTabList.hidden = true;
      story.hidden = false;
      storyTitle.textContent = step.title;
      storyPoints.replaceChildren();
      renderStoryCard(step);
    } else {
      story.hidden = true;
      image.hidden = false;
      screenTabList.hidden = false;
      step.tab.click();
    }
    advancing = false;
    updateControls();
    setStatus(`عرض متحرك · ${index + 1} من ${steps.length} · ${step.title}`);
    if (playing) {
      timer = window.setTimeout(finishStep, remainingDuration);
    }
  }

  function pause() {
    if (!playing) return;
    remainingDuration = Math.max(0, stepDeadline - Date.now());
    clearStepTimer();
    playing = false;
    toggle.setAttribute("aria-pressed", "false");
    toggle.textContent = "متابعة العرض";
    setStatus(`العرض متوقف مؤقتاً · ${currentIndex + 1} من ${steps.length} · ${steps[currentIndex].title}`);
  }

  function resume() {
    if (currentIndex < 0) {
      start();
      return;
    }
    const step = steps[currentIndex];
    playing = true;
    stepDeadline = Date.now() + remainingDuration;
    timer = window.setTimeout(finishStep, remainingDuration);
    toggle.setAttribute("aria-pressed", "true");
    toggle.textContent = "إيقاف مؤقت";
    setStatus(`عرض متحرك · ${currentIndex + 1} من ${steps.length} · ${step.title}`);
  }

  function start() {
    if (reducedMotion.matches) {
      setStatus("الحركة التلقائية متوقفة حسب إعداد تقليل الحركة.");
      return;
    }
    if (playing) return;
    if (currentIndex >= 0) {
      resume();
      return;
    }
    starting = true;
    if (previewTab.getAttribute("aria-selected") !== "true") previewTab.click();
    starting = false;
    playing = true;
    toggle.setAttribute("aria-pressed", "true");
    toggle.textContent = "إيقاف مؤقت";
    showStep(0);
  }

  function selectStep(index) {
    if (!steps[index]) return;
    if (playing) {
      showStep(index);
    } else {
      clearStepTimer();
      showStep(index);
    }
    if (playing) {
      toggle.setAttribute("aria-pressed", "true");
      toggle.textContent = "إيقاف مؤقت";
    } else {
      toggle.setAttribute("aria-pressed", "false");
      toggle.textContent = "متابعة العرض";
    }
  }

  toggle.addEventListener("click", () => playing ? pause() : start());
  previous.addEventListener("click", () => selectStep(Math.max(0, currentIndex - 1)));
  next.addEventListener("click", () => selectStep(Math.min(steps.length - 1, currentIndex + 1)));
  seek.addEventListener("input", () => selectStep(Number(seek.value)));
  document.querySelector(".tabs")?.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-panel]");
    if (!tab) return;
    if (tab === previewTab && !reducedMotion.matches && !starting) start();
    else if (tab !== previewTab) stop();
  });
  gallery.addEventListener("real-screen-change", (event) => {
    if (advancing) return;
    stop();
    story.hidden = true;
    image.hidden = false;
    screenTabList.hidden = false;
    setStatus(`اللقطة الحالية: ${event.detail.label}.`);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop("أُوقف العرض عند مغادرة الصفحة.");
  });
  reducedMotion.addEventListener?.("change", () => {
    if (reducedMotion.matches) stop("الحركة التلقائية متوقفة حسب إعداد تقليل الحركة.");
  });
}
