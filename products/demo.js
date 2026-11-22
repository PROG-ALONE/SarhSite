const SARH_REAL_SCREENS = {
  khizana: [
    ["الرئيسية المبسطة", "home-simple.png", "راتب ومصروفات أساسية بواجهة خالية من البطاقات."],
    ["الرئيسية المتقدمة", "home.png", "نظرة سريعة على ملخص أموالك وأدوات الإدارة."],
    ["المحافظ", "wallets.png", "تنظيم أرصدتك ومحافظك المالية."],
    ["الحركات", "transactions.png", "مراجعة الحركات المالية ومتابعة تفاصيلها."],
    ["الأقسام", "sections.png", "الوصول إلى أقسام الإدارة المالية المختلفة."],
    ["الجمعيات", "associations.png", "متابعة الاشتراكات والأدوار والمدفوعات."],
    ["العقارات", "properties.png", "إدارة الوحدات والإيجارات ومتابعة العقود."],
    ["الزكاة", "zakat.png", "حساب الزكاة ومراجعة تفاصيلها."],
  ],
  dhura: [
    ["اليوم", "today.png", "متابعة أنشطة اليوم والتقدم في مكان واحد."],
    ["المصحف", "quran.png", "قراءة القرآن ومتابعة وردك."],
    ["مساري", "path.png", "استعراض المسار التعليمي وخطواته."],
    ["المكتبة", "library.png", "العثور على المواد والمصادر التعليمية."],
    ["الاختبارات", "tests.png", "التدرب على الاختبارات ومراجعة مستواك."],
  ],
  darb: [
    ["اليوم", "../images/apps/captured/darb/home.png", "ملخص يومك الدراسي وما ينتظرك من مهام."],
    ["خطة الدراسة", "../darb-journey-player/shots/13-plan-ready.png", "تنظيم خطة الدراسة وتوزيع خطواتها."],
    ["المواد والفصول", "../darb-journey-player/shots/101-physics-subject.png", "اختيار المادة والفصل للوصول إلى الدرس."],
    ["شرح الموضوع", "../darb-journey-player/shots/103-topic-explain.png", "فهم الفكرة قبل الانتقال إلى التطبيق."],
    ["التعاريف", "../darb-journey-player/shots/104-topic-defs.png", "مراجعة التعاريف الأساسية للموضوع."],
    ["المسائل", "../darb-journey-player/shots/108-topic-problems.png", "التدرب على المسائل مع خطوات الحل."],
    ["اختبر نفسك", "../darb-journey-player/shots/109-topic-quiz.png", "اختبار فهمك بأسئلة قصيرة."],
    ["نتيجة الاختبار", "../darb-journey-player/shots/102-quiz-attempt1-result.png", "مراجعة النتيجة ومعرفة ما يحتاج إلى تحسين."],
    ["المراجعة", "../darb-journey-player/shots/102-review-tab.png", "العودة إلى المواد التي تحتاج إلى تثبيت."],
    ["أنا", "../images/apps/captured/darb/profile.png", "متابعة ملف الطالب وتقدمه."],
  ],
  mihwer: [
    ["اليوم", "today.png", "نظرة يومية تجمع مهامك وعاداتك."],
    ["المهام", "tasks.png", "تنظيم المهام ومتابعة إنجازها."],
    ["العادات", "habits.png", "بناء العادات وملاحظة الاستمرارية."],
    ["تقدّمي", "reports.png", "مراجعة إحصاءات التقدم والإنجاز."],
    ["التركيز", "focus.png", "تخصيص جلسة تركيز لمهمة محددة."],
  ],
  myschool: [
    ["الرئيسية", "home.png", "ملخص سريع لأهم مؤشرات المدرسة."],
    ["الطلاب", "students.png", "الوصول إلى ملفات الطلاب وتنظيمها."],
    ["الدرجات الشهرية", "monthly-grades.png", "إدخال الدرجات ومراجعتها شهرياً."],
    ["السجل السنوي", "annual.png", "متابعة نتائج الطالب على مدار العام."],
    ["الغيابات", "attendance.png", "تسجيل الحضور والغياب ومراجعته."],
    ["التقييم والأوائل", "ranking.png", "عرض التقييمات وترتيب الطلاب."],
    ["الجدول الأسبوعي", "weekly.png", "تنظيم جدول الدروس الأسبوعي."],
    ["توزيع القاعات", "halls.png", "توزيع الطلاب على القاعات."],
    ["الإعدادات", "settings.png", "تخصيص إعدادات المدرسة والنظام."],
  ],
};
const SARH_APP_NAMES = {
  khizana: "خِزانة",
  dhura: "ذُرى",
  darb: "دَرْب",
  mihwer: "مِحوَر",
  myschool: "نظام درجاتي",
};

function installRealGallery(gallery) {
  const appId = gallery.dataset.realApp;
  const appName = SARH_APP_NAMES[appId];
  const screens = SARH_REAL_SCREENS[appId];
  const phone = gallery.querySelector(".real-phone");
  const image = gallery.querySelector("[data-real-screen]");
  const tabs = gallery.querySelector("[data-real-tabs]");
  const caption = gallery.querySelector("[data-real-caption]");
  if (!screens || !phone || !image || !tabs || !caption) {
    console.error("تعذر تهيئة معرض لقطات التطبيق:", appId);
    return;
  }

  tabs.hidden = false;
  caption.remove();
  const demoNotice = document.createElement("p");
  demoNotice.className = "real-gallery-note";
  demoNotice.textContent = "اختر تبويباً لمشاهدة شاشته، واقرأ شرح الميزة أسفلها.";
  demoNotice.setAttribute("role", "status");
  gallery.insertBefore(demoNotice, phone);
  gallery.setAttribute("aria-label", `لقطات ${appName}`);
  const folder = `../images/apps/captured/${appId}/`;
  let activeIndex = -1;
  const buttons = screens.map(([label], index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "real-screen-tab";
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", "false");
    button.setAttribute("aria-controls", `${appId}-screen`);
    button.textContent = label;
    button.addEventListener("click", () => selectScreen(index));
    tabs.append(button);
    return button;
  });

  function selectScreen(index) {
    const screen = screens[index];
    if (!screen) return;
    activeIndex = index;
    image.classList.add("is-changing");
    image.onload = () => {
      image.classList.remove("is-changing");
      image.onload = null;
      image.onerror = null;
    };
    image.onerror = () => {
      demoNotice.textContent = `تعذّر تحميل لقطة «${screen[0]}».`;
      image.classList.remove("is-changing");
      image.onerror = null;
      image.onload = null;
    };
    image.src = screen[1].startsWith("../")
      ? screen[1]
      : folder + screen[1];
    phone.classList.toggle("real-phone--trim-capture", !screen[1].startsWith("../darb-journey-player/"));
    image.alt = `${appName} — ${screen[0]}`;
    image.id = `${appId}-screen`;
    buttons.forEach((button, buttonIndex) => {
      const selected = buttonIndex === index;
      button.classList.toggle("is-active", selected);
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    const tabsRect = tabs.getBoundingClientRect();
    const buttonRect = buttons[index].getBoundingClientRect();
    tabs.scrollBy({
      left: buttonRect.left + buttonRect.width / 2 - (tabsRect.left + tabsRect.width / 2),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
    gallery.dispatchEvent(new CustomEvent("real-screen-change", { detail: { label: screen[0] } }));
    if (image.complete) requestAnimationFrame(() => image.classList.remove("is-changing"));
  }

  tabs.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0
      : event.key === "End" ? buttons.length - 1
        : (activeIndex + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
    selectScreen(next);
  });

  selectScreen(0);
}

document.querySelectorAll("[data-real-app]").forEach(installRealGallery);
